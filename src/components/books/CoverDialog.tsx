import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FileText, Globe, ImagePlus, Search, Trash2 } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Spinner } from '../ui/Spinner';
import { BookCover } from './BookCover';
import { useLibrary } from '@/contexts/LibraryContext';
import { useToast } from '@/contexts/ToastContext';
import { useOnline } from '@/hooks/useOnline';
import { BUCKETS, errorMessage } from '@/lib/supabase';
import { normaliseCoverImage, validateImageFile } from '@/lib/images';
import { downloadWithProgress, removeFiles } from '@/lib/storage';
import { getOfflineFile } from '@/lib/offline';
import { coverThumbUrl, downloadCover, searchCovers, type CoverResult } from '@/lib/coverSearch';
import type { LibraryBook } from '@/lib/types';

type Tab = 'online' | 'upload' | 'pdf';

/** Choose a book's cover: search online, upload/paste/drop an image, or use any page of the PDF. */
export function CoverDialog({ book, open, onClose }: { book: LibraryBook; open: boolean; onClose: () => void }) {
  const { updateBook } = useLibrary();
  const { error, success } = useToast();
  const online = useOnline();
  const [tab, setTab] = useState<Tab>('online');
  const [busy, setBusy] = useState(false);

  // Online search
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CoverResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [picking, setPicking] = useState<number | null>(null);
  const [broken, setBroken] = useState<Set<number>>(new Set());
  const [loaded, setLoaded] = useState<Set<number>>(new Set());
  const searchAbort = useRef<AbortController | null>(null);

  // Upload
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  // From PDF
  const [page, setPage] = useState('1');

  const defaultQuery = book.isbn || [book.title, book.author].filter(Boolean).join(' ');

  useEffect(() => {
    if (!open) return;
    setTab(online ? 'online' : 'upload');
    setQuery(defaultQuery);
    setResults(null);
    setPage('1');
    if (online) void runSearch(defaultQuery);
    return () => searchAbort.current?.abort();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = async (blob: Blob, message = 'Cover updated.') => {
    setBusy(true);
    try {
      const { replaceCover } = await import('@/lib/books');
      const path = await replaceCover(book, blob);
      await updateBook(book.id, { cover_url: path });
      success(message);
      onClose();
    } catch (e) {
      error(errorMessage(e));
    } finally {
      setBusy(false);
      setPicking(null);
    }
  };

  const runSearch = async (q: string) => {
    searchAbort.current?.abort();
    const ctrl = new AbortController();
    searchAbort.current = ctrl;
    setSearching(true);
    try {
      setBroken(new Set());
      setResults(await searchCovers(q, ctrl.signal));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setResults([]);
        error(errorMessage(e));
      }
    } finally {
      if (searchAbort.current === ctrl) setSearching(false);
    }
  };

  const pickResult = async (r: CoverResult) => {
    setPicking(r.coverId);
    try {
      const blob = await downloadCover(r.coverId);
      await apply(await normaliseCoverImage(blob));
    } catch (e) {
      error(errorMessage(e));
      setPicking(null);
    }
  };

  const takeImage = async (file: File) => {
    const invalid = await validateImageFile(file, 15);
    if (invalid) return error(invalid);
    try {
      await apply(await normaliseCoverImage(file));
    } catch (e) {
      error(errorMessage(e));
    }
  };

  // Paste an image straight from the clipboard while the dialog is open.
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith('image/'));
      const file = item?.getAsFile();
      if (!file) return;
      e.preventDefault();
      void takeImage(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }); // re-bind each render so the latest book is used

  const fromPdf = async () => {
    const n = parseInt(page, 10);
    if (!n || n < 1 || (book.total_pages && n > book.total_pages)) return error(`Choose a page between 1 and ${book.total_pages || 1}.`);
    setBusy(true);
    try {
      const { coverFromPdfBlob } = await import('@/lib/books');
      const local = await getOfflineFile(book.id);
      const pdf = local?.blob ?? (await downloadWithProgress(BUCKETS.books, book.pdf_storage_path));
      const blob = await coverFromPdfBlob(pdf, n);
      setBusy(false);
      await apply(blob);
    } catch (e) {
      error(errorMessage(e));
      setBusy(false);
    }
  };

  const removeCover = async () => {
    if (!book.cover_url) return;
    setBusy(true);
    try {
      await updateBook(book.id, { cover_url: null });
      await removeFiles(BUCKETS.covers, [book.cover_url]).catch(() => undefined);
      success('Cover removed.');
      onClose();
    } catch (e) {
      error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const tabs: { id: Tab; label: string; short: string; icon: typeof Globe }[] = [
    { id: 'online', label: 'Find online', short: 'Online', icon: Globe },
    { id: 'upload', label: 'Upload image', short: 'Upload', icon: ImagePlus },
    { id: 'pdf', label: 'Page of the PDF', short: 'PDF page', icon: FileText },
  ];

  return (
    <Modal open={open} onClose={onClose} locked={busy} eyebrow={book.title} title={book.cover_url ? 'Change cover' : 'Add a cover'} size="xl">
      <div className="grid gap-6 sm:grid-cols-[9rem_1fr] sm:gap-8">
        <div className="mx-auto w-24 space-y-2 sm:w-full sm:space-y-3">
          <div className="relative">
            <BookCover book={book} />
            {busy && (
              <div className="absolute inset-0 flex items-center justify-center bg-canvas/60">
                <Spinner />
              </div>
            )}
          </div>
          <p className="text-center text-[12.5px] text-muted">Current cover</p>
          {book.cover_url && (
            <button className="btn btn-quiet btn-sm w-full" onClick={removeCover} disabled={busy}>
              <Trash2 size={12} /> Remove cover
            </button>
          )}
        </div>

        <div className="min-w-0">
          <div className="segmented mb-6 flex w-full sm:inline-flex sm:w-auto" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-pressed={tab === t.id} aria-selected={tab === t.id} className="flex-1 justify-center whitespace-nowrap" onClick={() => setTab(t.id)}>
                <t.icon size={12} /> <span className="sm:hidden">{t.short}</span>
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            ))}
          </div>

          {tab === 'online' &&
            (online ? (
              <div>
                <form
                  className="mb-5 flex gap-3"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    void runSearch(query);
                  }}
                >
                  <input
                    className="field-box flex-1"
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Title, author or ISBN"
                    aria-label="Search for a cover"
                  />
                  <button className="btn btn-primary" type="submit" disabled={searching || !query.trim()}>
                    {searching ? <Spinner size={14} /> : <Search size={14} />} Search
                  </button>
                </form>
                {searching && !results ? (
                  <div className="flex justify-center py-16">
                    <Spinner />
                  </div>
                ) : results && results.filter((r) => !broken.has(r.coverId)).length === 0 ? (
                  <p className="serif py-10 text-center text-lg text-muted">
                    No covers found. Try fewer words, just the title, or the ISBN.
                  </p>
                ) : (
                  <div className={`grid max-h-[46vh] grid-cols-3 gap-4 overflow-y-auto pr-1 sm:grid-cols-4 lg:grid-cols-5 ${searching ? 'opacity-50' : ''}`}>
                    {results?.filter((r) => !broken.has(r.coverId)).map((r) => (
                      <button
                        key={r.coverId}
                        onClick={() => pickResult(r)}
                        disabled={busy || picking !== null}
                        className="group text-left"
                        title={`${r.title}${r.author ? ` — ${r.author}` : ''}${r.year ? ` (${r.year})` : ''}`}
                      >
                        <div className="cover relative aspect-[2/3] w-full transition-transform duration-300 group-hover:-translate-y-1">
                          <img
                            src={coverThumbUrl(r.coverId)}
                            alt=""
                            loading="lazy"
                            className="absolute inset-0 h-full w-full object-cover"
                            onError={() => setBroken((b) => new Set(b).add(r.coverId))}
                            onLoad={(e) => {
                              if (e.currentTarget.naturalWidth < 10) setBroken((b) => new Set(b).add(r.coverId));
                              else setLoaded((l) => new Set(l).add(r.coverId));
                            }}
                          />
                          {!loaded.has(r.coverId) && (
                            <div className="absolute inset-0 flex items-center justify-center">
                              <Spinner size={16} />
                            </div>
                          )}
                          {picking === r.coverId && (
                            <div className="absolute inset-0 flex items-center justify-center bg-canvas/60">
                              <Spinner />
                            </div>
                          )}
                        </div>
                        <p className="mt-2 line-clamp-1 text-[12.5px] text-muted">{r.year ?? r.author ?? r.title}</p>
                      </button>
                    ))}
                  </div>
                )}
                <p className="mt-4 text-[12.5px] text-faint">
                  Covers from Open Library. Only your search words are sent; click a cover to use it.
                </p>
              </div>
            ) : (
              <p className="serif py-10 text-lg text-muted">You are offline. Upload an image or use a page of the PDF instead.</p>
            ))}

          {tab === 'upload' && (
            <div
              data-dropzone
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void takeImage(f);
              }}
              className={`flex flex-col items-center justify-center rounded-[var(--card-radius)] border border-dashed px-6 py-14 text-center transition-colors ${
                dragOver ? 'border-ink bg-raised' : 'border-line-strong'
              }`}
            >
              <ImagePlus size={28} strokeWidth={1.2} className="mb-4 text-muted" />
              <p className="serif mb-2 text-xl">Drop an image here</p>
              <p className="mb-6 text-sm text-muted">or paste one you have copied (Ctrl + V) — JPEG, PNG or WebP</p>
              <button className="btn btn-primary" onClick={() => fileInput.current?.click()} disabled={busy}>
                Choose an image
              </button>
              <input
                ref={fileInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void takeImage(f);
                }}
              />
            </div>
          )}

          {tab === 'pdf' && (
            <div className="py-4">
              <p className="serif mb-6 max-w-md text-lg text-muted">
                If page 1 is blank or a plain title sheet, pick the page that shows the real cover.
              </p>
              <div className="flex items-end gap-4">
                <label className="block w-28">
                  <span className="eyebrow label">Page</span>
                  <input
                    className="field-box"
                    type="number"
                    min={1}
                    max={book.total_pages || undefined}
                    value={page}
                    onChange={(e) => setPage(e.target.value)}
                  />
                </label>
                <button className="btn btn-primary" onClick={fromPdf} disabled={busy}>
                  {busy ? <Spinner size={14} /> : <FileText size={14} />} Use this page
                </button>
              </div>
              {book.total_pages > 0 && <p className="mt-3 text-xs text-faint">This book has {book.total_pages} pages.</p>}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
