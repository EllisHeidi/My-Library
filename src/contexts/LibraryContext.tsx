import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BUCKETS, errorMessage, supabase } from '@/lib/supabase';
import type { Book, BookCollection, Collection, LibraryBook, ReadingProgress, ReadingStatus } from '@/lib/types';
import {
  deleteLocalProgress,
  getAllLocalProgress,
  getLocalProgress,
  kvGet,
  kvSet,
  listOfflineFiles,
  onOfflineFilesChanged,
  removeOfflineFile,
  saveOfflineFile,
  putLocalProgress,
} from '@/lib/offline';
import { downloadWithProgress, removeFiles } from '@/lib/storage';
import { flushPending, onRemoteProgress, pushProgress } from '@/lib/sync';
import { useAuth } from './AuthContext';

interface Snapshot {
  books: Book[];
  progress: ReadingProgress[];
  collections: Collection[];
  bookCollections: BookCollection[];
  at: number;
}

interface LibraryState {
  books: LibraryBook[];
  byId: Map<string, LibraryBook>;
  collections: Collection[];
  bookCollections: BookCollection[];
  loading: boolean;
  error: string | null;
  /** True when showing cached data because the network is unavailable. */
  stale: boolean;
  offlineIds: Set<string>;
  refresh: () => Promise<void>;
  addBookLocal: (book: Book, collectionIds: string[]) => void;
  setBookLocal: (book: Book) => void;
  updateBook: (id: string, patch: Partial<Book>) => Promise<Book>;
  toggleFavourite: (id: string) => Promise<void>;
  deleteBook: (id: string) => Promise<void>;
  setBookCollections: (bookId: string, collectionIds: string[]) => Promise<void>;
  createCollection: (name: string, description?: string | null) => Promise<Collection>;
  updateCollection: (id: string, patch: { name?: string; description?: string | null }) => Promise<void>;
  deleteCollection: (id: string) => Promise<void>;
  addBooksToCollection: (collectionId: string, bookIds: string[]) => Promise<void>;
  removeBookFromCollection: (collectionId: string, bookId: string) => Promise<void>;
  applyProgress: (row: ReadingProgress) => void;
  setFinished: (bookId: string, finished: boolean) => Promise<void>;
  resetProgress: (bookId: string) => Promise<void>;
  downloadForOffline: (bookId: string, onProgress?: (f: number) => void) => Promise<void>;
  removeOffline: (bookId: string) => Promise<void>;
}

const LibraryContext = createContext<LibraryState | null>(null);

export function statusOf(p: ReadingProgress | null): ReadingStatus {
  if (!p) return 'want';
  if (p.completed) return 'finished';
  if (p.current_page > 1 || Number(p.progress_percentage) > 0) return 'reading';
  return 'want';
}

export function LibraryProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const uid = user?.id;
  const [books, setBooks] = useState<Book[]>([]);
  const [progress, setProgress] = useState<Map<string, ReadingProgress>>(new Map());
  const [collections, setCollections] = useState<Collection[]>([]);
  const [bookCollections, setBookCollections] = useState<BookCollection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [offlineIds, setOfflineIds] = useState<Set<string>>(new Set());
  const lastRefresh = useRef(0);

  const applySnapshot = useCallback((s: Omit<Snapshot, 'at'>) => {
    setBooks(s.books);
    setProgress(new Map(s.progress.map((p) => [p.book_id, p])));
    setCollections(s.collections);
    setBookCollections(s.bookCollections);
  }, []);

  /** Overlay progress that is newer on this device than what the server returned. */
  const overlayLocalProgress = useCallback(async (userId: string) => {
    const locals = await getAllLocalProgress();
    if (!locals.length) return;
    setProgress((prev) => {
      const next = new Map(prev);
      for (const l of locals) {
        const r = next.get(l.bookId);
        if (!r || new Date(l.last_read_at) > new Date(r.last_read_at)) {
          next.set(l.bookId, {
            id: r?.id ?? `local-${l.bookId}`,
            user_id: userId,
            book_id: l.bookId,
            current_page: l.current_page,
            progress_percentage: l.progress_percentage,
            completed: l.completed,
            completed_at: l.completed ? (r?.completed_at ?? l.last_read_at) : null,
            last_read_at: l.last_read_at,
            updated_at: l.last_read_at,
          });
        }
      }
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    if (!uid) return;
    lastRefresh.current = Date.now();
    try {
      await flushPending().catch(() => undefined);
      const [b, p, c, bc] = await Promise.all([
        supabase.from('books').select('*').order('created_at', { ascending: false }),
        supabase.from('reading_progress').select('*'),
        supabase.from('collections').select('*').order('name'),
        supabase.from('book_collections').select('*'),
      ]);
      const err = b.error || p.error || c.error || bc.error;
      if (err) throw err;
      const snap = {
        books: b.data as Book[],
        progress: p.data as ReadingProgress[],
        collections: c.data as Collection[],
        bookCollections: bc.data as BookCollection[],
      };
      applySnapshot(snap);
      await overlayLocalProgress(uid);
      setError(null);
      setStale(false);
      kvSet(`library:${uid}`, { ...snap, at: Date.now() } satisfies Snapshot);
    } catch (e) {
      setStale(true);
      if (!books.length) setError(errorMessage(e, 'Could not load your library.'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, applySnapshot, overlayLocalProgress]);

  // Initial load: cached snapshot first (instant & offline), then the network.
  useEffect(() => {
    if (!uid) {
      applySnapshot({ books: [], progress: [], collections: [], bookCollections: [] });
      setLoading(true);
      return;
    }
    let cancelled = false;
    (async () => {
      const snap = await kvGet<Snapshot>(`library:${uid}`);
      if (snap && !cancelled) {
        applySnapshot(snap);
        await overlayLocalProgress(uid);
        setLoading(false);
      }
      if (!cancelled) await refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [uid, applySnapshot, overlayLocalProgress, refresh]);

  // Keep other devices' changes flowing in: refresh when the app regains focus or the network returns.
  useEffect(() => {
    if (!uid) return;
    const onFocus = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRefresh.current > 30_000) refresh();
    };
    const onOnline = () => refresh();
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [uid, refresh]);

  // Offline file index.
  useEffect(() => {
    const load = () => listOfflineFiles().then((l) => setOfflineIds(new Set(l.map((x) => x.bookId))));
    load();
    const off = onOfflineFilesChanged(load);
    return () => {
      off();
    };
  }, [uid]);

  const applyProgress = useCallback((row: ReadingProgress) => {
    setProgress((prev) => {
      const cur = prev.get(row.book_id);
      if (cur && new Date(cur.last_read_at) > new Date(row.last_read_at)) return prev;
      const next = new Map(prev);
      next.set(row.book_id, row);
      return next;
    });
  }, []);

  useEffect(() => {
    const off = onRemoteProgress(applyProgress);
    return () => {
      off();
    };
  }, [applyProgress]);

  // ------------------------------------------------------------------ derived
  const libraryBooks = useMemo<LibraryBook[]>(() => {
    const colMap = new Map<string, string[]>();
    for (const bc of bookCollections) {
      if (!colMap.has(bc.book_id)) colMap.set(bc.book_id, []);
      colMap.get(bc.book_id)!.push(bc.collection_id);
    }
    return books.map((b) => {
      const p = progress.get(b.id) ?? null;
      return { ...b, progress: p, status: statusOf(p), collectionIds: colMap.get(b.id) ?? [] };
    });
  }, [books, progress, bookCollections]);

  const byId = useMemo(() => new Map(libraryBooks.map((b) => [b.id, b])), [libraryBooks]);

  // ------------------------------------------------------------------ books
  const addBookLocal = useCallback((book: Book, collectionIds: string[]) => {
    setBooks((prev) => [book, ...prev.filter((b) => b.id !== book.id)]);
    setBookCollections((prev) => [
      ...prev,
      ...collectionIds.map((cid) => ({
        id: `local-${book.id}-${cid}`,
        user_id: book.user_id,
        book_id: book.id,
        collection_id: cid,
        created_at: new Date().toISOString(),
      })),
    ]);
  }, []);

  const setBookLocal = useCallback((book: Book) => setBooks((prev) => prev.map((b) => (b.id === book.id ? book : b))), []);

  const updateBook = useCallback(async (id: string, patch: Partial<Book>) => {
    const { data, error } = await supabase.from('books').update(patch).eq('id', id).select().single();
    if (error) throw error;
    setBooks((prev) => prev.map((b) => (b.id === id ? (data as Book) : b)));
    return data as Book;
  }, []);

  const toggleFavourite = useCallback(
    async (id: string) => {
      const book = books.find((b) => b.id === id);
      if (!book) return;
      const favourite = !book.favourite;
      setBooks((prev) => prev.map((b) => (b.id === id ? { ...b, favourite } : b)));
      const { error } = await supabase.from('books').update({ favourite }).eq('id', id);
      if (error) {
        setBooks((prev) => prev.map((b) => (b.id === id ? { ...b, favourite: !favourite } : b)));
        throw error;
      }
    },
    [books],
  );

  const deleteBook = useCallback(
    async (id: string) => {
      const book = books.find((b) => b.id === id);
      if (!book) return;
      // 1. Files first, so a failure leaves a visible book you can retry deleting
      //    instead of an invisible orphaned file.
      await removeFiles(BUCKETS.books, [book.pdf_storage_path]);
      await removeFiles(BUCKETS.covers, [book.cover_url]);
      // 2. The row — progress, bookmarks, notes and collection links cascade with it.
      const { error } = await supabase.from('books').delete().eq('id', id);
      if (error) throw error;
      // 3. This device.
      await removeOfflineFile(id).catch(() => undefined);
      await deleteLocalProgress(id).catch(() => undefined);
      setBooks((prev) => prev.filter((b) => b.id !== id));
      setBookCollections((prev) => prev.filter((bc) => bc.book_id !== id));
      setProgress((prev) => {
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
    },
    [books],
  );

  // ------------------------------------------------------------------ collections
  const reloadBookCollections = useCallback(async () => {
    const { data, error } = await supabase.from('book_collections').select('*');
    if (!error && data) setBookCollections(data as BookCollection[]);
  }, []);

  const setBookCollectionsFn = useCallback(
    async (bookId: string, collectionIds: string[]) => {
      const current = bookCollections.filter((bc) => bc.book_id === bookId).map((bc) => bc.collection_id);
      const toAdd = collectionIds.filter((c) => !current.includes(c));
      const toRemove = current.filter((c) => !collectionIds.includes(c));
      if (toAdd.length) {
        const { error } = await supabase
          .from('book_collections')
          .upsert(toAdd.map((collection_id) => ({ book_id: bookId, collection_id })), {
            onConflict: 'book_id,collection_id',
            ignoreDuplicates: true,
          });
        if (error) throw error;
      }
      if (toRemove.length) {
        const { error } = await supabase.from('book_collections').delete().eq('book_id', bookId).in('collection_id', toRemove);
        if (error) throw error;
      }
      await reloadBookCollections();
    },
    [bookCollections, reloadBookCollections],
  );

  const createCollection = useCallback(async (name: string, description?: string | null) => {
    const { data, error } = await supabase
      .from('collections')
      .insert({ name: name.trim(), description: description?.trim() || null })
      .select()
      .single();
    if (error) throw error.code === '23505' ? new Error('A collection with that name already exists.') : error;
    setCollections((prev) => [...prev, data as Collection].sort((a, b) => a.name.localeCompare(b.name)));
    return data as Collection;
  }, []);

  const updateCollection = useCallback(async (id: string, patch: { name?: string; description?: string | null }) => {
    const { data, error } = await supabase.from('collections').update(patch).eq('id', id).select().single();
    if (error) throw error.code === '23505' ? new Error('A collection with that name already exists.') : error;
    setCollections((prev) => prev.map((c) => (c.id === id ? (data as Collection) : c)).sort((a, b) => a.name.localeCompare(b.name)));
  }, []);

  const deleteCollection = useCallback(async (id: string) => {
    const { error } = await supabase.from('collections').delete().eq('id', id);
    if (error) throw error;
    setCollections((prev) => prev.filter((c) => c.id !== id));
    setBookCollections((prev) => prev.filter((bc) => bc.collection_id !== id));
  }, []);

  const addBooksToCollection = useCallback(
    async (collectionId: string, bookIds: string[]) => {
      if (!bookIds.length) return;
      const { error } = await supabase
        .from('book_collections')
        .upsert(bookIds.map((book_id) => ({ book_id, collection_id: collectionId })), {
          onConflict: 'book_id,collection_id',
          ignoreDuplicates: true,
        });
      if (error) throw error;
      await reloadBookCollections();
    },
    [reloadBookCollections],
  );

  const removeBookFromCollection = useCallback(async (collectionId: string, bookId: string) => {
    const { error } = await supabase.from('book_collections').delete().eq('collection_id', collectionId).eq('book_id', bookId);
    if (error) throw error;
    setBookCollections((prev) => prev.filter((bc) => !(bc.collection_id === collectionId && bc.book_id === bookId)));
  }, []);

  // ------------------------------------------------------------------ progress
  const writeProgress = useCallback(
    async (bookId: string, page: number, completed: boolean) => {
      const book = books.find((b) => b.id === bookId);
      const total = book?.total_pages || 1;
      const local = {
        bookId,
        current_page: page,
        progress_percentage: completed ? 100 : Math.round((page / total) * 10000) / 100,
        completed,
        last_read_at: new Date().toISOString(),
        dirty: true,
      };
      await putLocalProgress(local);
      applyProgress({
        id: progress.get(bookId)?.id ?? `local-${bookId}`,
        user_id: uid!,
        book_id: bookId,
        current_page: local.current_page,
        progress_percentage: local.progress_percentage,
        completed,
        completed_at: completed ? local.last_read_at : null,
        last_read_at: local.last_read_at,
        updated_at: local.last_read_at,
      });
      // Saved locally already; if the network fails it is retried by the next flush.
      await pushProgress(local).catch(() => undefined);
    },
    [books, progress, uid, applyProgress],
  );

  const setFinished = useCallback(
    async (bookId: string, finished: boolean) => {
      const book = books.find((b) => b.id === bookId);
      const local = await getLocalProgress(bookId);
      const page = finished ? book?.total_pages || 1 : (local?.current_page ?? progress.get(bookId)?.current_page ?? 1);
      await writeProgress(bookId, page, finished);
    },
    [books, progress, writeProgress],
  );

  const resetProgress = useCallback((bookId: string) => writeProgress(bookId, 1, false), [writeProgress]);

  // ------------------------------------------------------------------ offline
  const downloadForOffline = useCallback(
    async (bookId: string, onProgress?: (f: number) => void) => {
      const book = books.find((b) => b.id === bookId);
      if (!book) throw new Error('Book not found.');
      const blob = await downloadWithProgress(BUCKETS.books, book.pdf_storage_path, onProgress);
      let coverBlob: Blob | null = null;
      if (book.cover_url) coverBlob = await downloadWithProgress(BUCKETS.covers, book.cover_url).catch(() => null);
      await saveOfflineFile({
        bookId,
        storagePath: book.pdf_storage_path,
        blob: new Blob([blob], { type: 'application/pdf' }),
        size: blob.size,
        coverBlob,
        savedAt: new Date().toISOString(),
      });
    },
    [books],
  );

  const removeOffline = useCallback((bookId: string) => removeOfflineFile(bookId), []);

  const value = useMemo<LibraryState>(
    () => ({
      books: libraryBooks,
      byId,
      collections,
      bookCollections,
      loading,
      error,
      stale,
      offlineIds,
      refresh,
      addBookLocal,
      setBookLocal,
      updateBook,
      toggleFavourite,
      deleteBook,
      setBookCollections: setBookCollectionsFn,
      createCollection,
      updateCollection,
      deleteCollection,
      addBooksToCollection,
      removeBookFromCollection,
      applyProgress,
      setFinished,
      resetProgress,
      downloadForOffline,
      removeOffline,
    }),
    [
      libraryBooks, byId, collections, bookCollections, loading, error, stale, offlineIds, refresh, addBookLocal, setBookLocal,
      updateBook, toggleFavourite, deleteBook, setBookCollectionsFn, createCollection, updateCollection,
      deleteCollection, addBooksToCollection, removeBookFromCollection, applyProgress, setFinished, resetProgress,
      downloadForOffline, removeOffline,
    ],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary() {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibrary must be used inside <LibraryProvider>');
  return ctx;
}
