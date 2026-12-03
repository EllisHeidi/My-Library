import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BUCKETS, errorMessage, supabase } from '@/lib/supabase';
import { removeFiles, uploadResumable, uploadSmall, type UploadHandle } from '@/lib/storage';
import { slugify } from '@/lib/format';
import { titleFromFilename } from '@/lib/format';

const pdfPathFor = (uid: string, id: string, title: string) => `${uid}/${id}/${Date.now()}-${slugify(title)}.pdf`;
const coverPathFor = (uid: string, id: string) => `${uid}/${id}/cover-${Date.now()}.jpg`;
import type { Book } from '@/lib/types';
import { useAuth } from './AuthContext';
import { useLibrary } from './LibraryContext';
import { useSettings } from './SettingsContext';

export type UploadStage = 'analysing' | 'ready' | 'queued' | 'uploading' | 'saving' | 'done' | 'error' | 'cancelled' | 'invalid';

export interface UploadMeta {
  title: string;
  author: string;
  description: string;
  isbn: string;
  publishedYear: string;
  favourite: boolean;
  collectionIds: string[];
}

export interface UploadItem {
  id: string; // becomes the book id
  file: File;
  stage: UploadStage;
  progress: number;
  error: string | null;
  totalPages: number;
  meta: UploadMeta;
  generatedCover: Blob | null;
  customCover: Blob | null;
  coverPreview: string | null;
}

interface UploadState {
  items: UploadItem[];
  dialogOpen: boolean;
  openDialog: (files?: File[]) => void;
  closeDialog: () => void;
  addFiles: (files: File[] | FileList) => void;
  updateMeta: (id: string, patch: Partial<UploadMeta>) => void;
  setCustomCover: (id: string, blob: Blob | null) => void;
  start: (id: string) => void;
  startAll: () => void;
  cancel: (id: string) => void;
  retry: (id: string) => void;
  remove: (id: string) => void;
  clearFinished: () => void;
  activeCount: number;
}

const UploadContext = createContext<UploadState | null>(null);
const CONCURRENCY = 2;

export function UploadProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { addBookLocal } = useLibrary();
  const { prefs } = useSettings();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const handles = useRef(new Map<string, UploadHandle>());
  const running = useRef(new Set<string>());
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const patch = useCallback((id: string, p: Partial<UploadItem> | ((i: UploadItem) => Partial<UploadItem>)) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...(typeof p === 'function' ? p(i) : p) } : i)));
  }, []);

  const addFiles = useCallback(
    (list: File[] | FileList) => {
      const files = Array.from(list);
      const fresh: UploadItem[] = files.map((file) => ({
        id: crypto.randomUUID(),
        file,
        stage: 'analysing',
        progress: 0,
        error: null,
        totalPages: 0,
        meta: {
          title: titleFromFilename(file.name),
          author: '',
          description: '',
          isbn: '',
          publishedYear: '',
          favourite: false,
          collectionIds: prefs.defaultCollectionId ? [prefs.defaultCollectionId] : [],
        },
        generatedCover: null,
        customCover: null,
        coverPreview: null,
      }));
      setItems((prev) => [...prev, ...fresh]);

      // Validate and read metadata one at a time (keeps memory low with many large PDFs).
      (async () => {
        // pdf.js is large; load it only when the first file arrives.
        const { extractMetadata, validatePdfFile } = await import('@/lib/pdf');
        for (const item of fresh) {
          const invalid = await validatePdfFile(item.file);
          if (invalid) {
            patch(item.id, { stage: 'invalid', error: invalid });
            continue;
          }
          try {
            const m = await extractMetadata(item.file);
            patch(item.id, (cur) => ({
              stage: cur.stage === 'analysing' ? 'ready' : cur.stage,
              totalPages: m.totalPages,
              generatedCover: m.cover,
              coverPreview: cur.coverPreview ?? (m.cover ? URL.createObjectURL(m.cover) : null),
              meta: {
                ...cur.meta,
                title: m.title || cur.meta.title,
                author: cur.meta.author || m.author,
                description: cur.meta.description || m.description,
                publishedYear: cur.meta.publishedYear || (m.publishedYear ? String(m.publishedYear) : ''),
              },
            }));
          } catch (e) {
            const msg = (e as Error)?.name === 'PasswordException' ? 'This PDF is password-protected.' : 'This PDF could not be read. It may be damaged.';
            patch(item.id, { stage: 'invalid', error: msg });
          }
        }
      })();
    },
    [patch, prefs.defaultCollectionId],
  );

  const run = useCallback(
    async (item: UploadItem) => {
      if (!user) return;
      running.current.add(item.id);
      patch(item.id, { stage: 'uploading', progress: 0, error: null });
      const title = item.meta.title.trim() || titleFromFilename(item.file.name);
      const pdfPath = pdfPathFor(user.id, item.id, title);
      let coverPath: string | null = null;
      let uploadedPdf = false;
      try {
        const handle = uploadResumable(BUCKETS.books, pdfPath, item.file, 'application/pdf', (f) =>
          patch(item.id, { progress: f * 0.95 }),
        );
        handles.current.set(item.id, handle);
        await handle.promise;
        uploadedPdf = true;
        handles.current.delete(item.id);

        patch(item.id, { stage: 'saving', progress: 0.96 });
        const cover = item.customCover ?? item.generatedCover;
        if (cover) {
          coverPath = coverPathFor(user.id, item.id);
          await uploadSmall(BUCKETS.covers, coverPath, cover, cover.type || 'image/jpeg');
        }

        const year = parseInt(item.meta.publishedYear, 10);
        const { data, error } = await supabase
          .from('books')
          .insert({
            id: item.id,
            title: title.slice(0, 500),
            author: item.meta.author.trim() || null,
            description: item.meta.description.trim() || null,
            isbn: item.meta.isbn.trim() || null,
            published_year: Number.isFinite(year) ? year : null,
            favourite: item.meta.favourite,
            cover_url: coverPath,
            pdf_storage_path: pdfPath,
            file_size: item.file.size,
            total_pages: item.totalPages,
          })
          .select()
          .single();
        if (error) throw error;

        if (item.meta.collectionIds.length) {
          const { error: e2 } = await supabase
            .from('book_collections')
            .insert(item.meta.collectionIds.map((collection_id) => ({ book_id: item.id, collection_id })));
          if (e2) console.warn('Collection assignment failed', e2);
        }
        addBookLocal(data as Book, item.meta.collectionIds);
        patch(item.id, { stage: 'done', progress: 1 });
      } catch (e) {
        handles.current.delete(item.id);
        const cancelled = (e as Error)?.name === 'AbortError' || itemsRef.current.find((i) => i.id === item.id)?.stage === 'cancelled';
        // Never leave files behind without a matching database record.
        if (uploadedPdf) await removeFiles(BUCKETS.books, [pdfPath]).catch(() => undefined);
        if (coverPath) await removeFiles(BUCKETS.covers, [coverPath]).catch(() => undefined);
        patch(item.id, cancelled ? { stage: 'cancelled', progress: 0 } : { stage: 'error', error: errorMessage(e, 'Upload failed.') });
      } finally {
        running.current.delete(item.id);
        // Nudge the scheduler.
        setItems((prev) => [...prev]);
      }
    },
    [user, patch, addBookLocal],
  );

  // Scheduler: keep up to CONCURRENCY uploads in flight.
  useEffect(() => {
    const free = CONCURRENCY - running.current.size;
    if (free <= 0) return;
    items
      .filter((i) => i.stage === 'queued' && !running.current.has(i.id))
      .slice(0, free)
      .forEach((i) => run(i));
  }, [items, run]);

  const start = useCallback(
    (id: string) => patch(id, (i) => (i.stage === 'ready' ? { stage: 'queued', error: null } : {})),
    [patch],
  );
  const startAll = useCallback(
    () => setItems((prev) => prev.map((i) => (i.stage === 'ready' ? { ...i, stage: 'queued' as const } : i))),
    [],
  );
  const cancel = useCallback(
    (id: string) => {
      handles.current.get(id)?.abort();
      patch(id, (i) => (['queued', 'uploading', 'ready', 'analysing'].includes(i.stage) ? { stage: 'cancelled', progress: 0 } : {}));
    },
    [patch],
  );
  const retry = useCallback(
    (id: string) => patch(id, (i) => (i.stage === 'error' || i.stage === 'cancelled' ? { stage: 'queued', error: null, progress: 0 } : {})),
    [patch],
  );
  const remove = useCallback((id: string) => {
    handles.current.get(id)?.abort();
    setItems((prev) => {
      const it = prev.find((i) => i.id === id);
      if (it?.coverPreview) URL.revokeObjectURL(it.coverPreview);
      return prev.filter((i) => i.id !== id);
    });
  }, []);
  const clearFinished = useCallback(
    () =>
      setItems((prev) => {
        prev.filter((i) => ['done', 'invalid', 'cancelled'].includes(i.stage)).forEach((i) => i.coverPreview && URL.revokeObjectURL(i.coverPreview));
        return prev.filter((i) => !['done', 'invalid', 'cancelled'].includes(i.stage));
      }),
    [],
  );
  const updateMeta = useCallback((id: string, p: Partial<UploadMeta>) => patch(id, (i) => ({ meta: { ...i.meta, ...p } })), [patch]);
  const setCustomCover = useCallback(
    (id: string, blob: Blob | null) =>
      patch(id, (i) => {
        if (i.coverPreview) URL.revokeObjectURL(i.coverPreview);
        const src = blob ?? i.generatedCover;
        return { customCover: blob, coverPreview: src ? URL.createObjectURL(src) : null };
      }),
    [patch],
  );

  const openDialog = useCallback(
    (files?: File[]) => {
      if (files?.length) addFiles(files);
      setDialogOpen(true);
    },
    [addFiles],
  );
  const closeDialog = useCallback(() => setDialogOpen(false), []);

  // Warn before closing the tab mid-upload.
  const activeCount = items.filter((i) => ['queued', 'uploading', 'saving'].includes(i.stage)).length;
  useEffect(() => {
    if (!activeCount) return;
    const fn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', fn);
    return () => window.removeEventListener('beforeunload', fn);
  }, [activeCount]);

  const value = useMemo<UploadState>(
    () => ({
      items, dialogOpen, openDialog, closeDialog, addFiles, updateMeta, setCustomCover, start, startAll, cancel, retry, remove,
      clearFinished, activeCount,
    }),
    [items, dialogOpen, openDialog, closeDialog, addFiles, updateMeta, setCustomCover, start, startAll, cancel, retry, remove, clearFinished, activeCount],
  );

  return <UploadContext.Provider value={value}>{children}</UploadContext.Provider>;
}

export function useUploads() {
  const ctx = useContext(UploadContext);
  if (!ctx) throw new Error('useUploads must be used inside <UploadProvider>');
  return ctx;
}
