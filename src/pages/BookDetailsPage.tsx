import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookMarked,
  BookOpen,
  Check,
  CloudDownload,
  Heart,
  Pencil,
  RotateCcw,
  Trash2,
  Bookmark as BookmarkIcon,
  HardDrive,
  ImagePlus,
} from 'lucide-react';
import { useLibrary } from '@/contexts/LibraryContext';
import { useToast } from '@/contexts/ToastContext';
import { BookCover } from '@/components/books/BookCover';
import { STATUS_LABEL } from '@/components/books/BookCard';
import { EditBookDialog } from '@/components/books/EditBookDialog';
import { CoverDialog } from '@/components/books/CoverDialog';
import { CollectionPicker } from '@/components/books/CollectionPicker';
import { ProgressLine } from '@/components/ui/ProgressLine';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import { Spinner, PageLoader } from '@/components/ui/Spinner';
import { NotFoundPage } from './NotFoundPage';
import { useAnnotations } from '@/hooks/useAnnotations';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useOnline } from '@/hooks/useOnline';
import { errorMessage } from '@/lib/supabase';
import { formatBytes, formatDate, formatRelative } from '@/lib/format';

const KIND_LABEL = { note: 'Note', quote: 'Quote', idea: 'Idea', reflection: 'Reflection', highlight: 'Highlight' } as const;

export function BookDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const online = useOnline();
  const lib = useLibrary();
  const { error, success } = useToast();
  const book = id ? lib.byId.get(id) : undefined;
  const { bookmarks, notes } = useAnnotations(book?.id);
  const [editing, setEditing] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [collectionDraft, setCollectionDraft] = useState<string[]>([]);
  const [download, setDownload] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useDocumentTitle(book?.title);

  if (lib.loading && !book) return <PageLoader />;
  if (!book) return <NotFoundPage />;

  const pct = Number(book.progress?.progress_percentage ?? 0);
  const offline = lib.offlineIds.has(book.id);
  const collections = lib.collections.filter((c) => book.collectionIds.includes(c.id));
  const started = book.status !== 'want';

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) success(ok);
    } catch (e) {
      error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const colophon: [string, React.ReactNode][] = [
    ['Pages', book.total_pages || '—'],
    ['File', formatBytes(book.file_size)],
    ['Added', formatDate(book.created_at)],
    ['Published', book.published_year ?? '—'],
    ['ISBN', book.isbn ?? '—'],
    ['Last read', book.progress ? formatRelative(book.progress.last_read_at) : 'Not yet opened'],
  ];

  return (
    <article>
      <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/library'))} className="mb-10 inline-flex items-center gap-2 text-xs text-muted hover:text-ink">
        <ArrowLeft size={13} /> Back
      </button>

      <div className="grid gap-10 md:grid-cols-[minmax(0,260px)_1fr] md:gap-12 xl:grid-cols-[minmax(0,340px)_1fr] xl:gap-16 2xl:grid-cols-[minmax(0,380px)_1fr] 2xl:gap-20">
        {/* The object */}
        <div className="md:sticky md:top-24 md:self-start lg:top-10">
          <div className="group/cover relative mx-auto w-[60%] max-w-[380px] animate-rise md:w-full">
            <BookCover book={book} eager />
            <button
              onClick={() => setCoverOpen(true)}
              className={`btn btn-sm absolute bottom-4 left-1/2 -translate-x-1/2 bg-canvas/90 text-ink shadow-lg backdrop-blur-sm transition-opacity hover:bg-canvas ${
                book.cover_url ? 'opacity-0 group-hover/cover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100' : ''
              }`}
            >
              <ImagePlus size={13} /> {book.cover_url ? 'Change cover' : 'Add a cover'}
            </button>
          </div>
          <div className="mx-auto mt-10 max-w-[380px] space-y-3">
            <Link to={`/read/${book.id}`} className="btn btn-accent group h-12 w-full">
              <BookOpen size={16} strokeWidth={1.5} />
              {started && book.status !== 'finished' ? `Continue from page ${book.progress?.current_page}` : book.status === 'finished' ? 'Read again' : 'Begin reading'}
              <ArrowRight size={15} className="transition-transform group-hover:translate-x-1" />
            </Link>
            <div className="grid grid-cols-2 gap-3">
              <button className="btn btn-ghost" onClick={() => run(() => lib.toggleFavourite(book.id))} aria-pressed={book.favourite}>
                <Heart size={14} fill={book.favourite ? 'currentColor' : 'none'} className={book.favourite ? 'text-wine-ink' : ''} />
                {book.favourite ? 'Favourite' : 'Favourite'}
              </button>
              <button
                className="btn btn-ghost"
                onClick={() => {
                  setCollectionDraft(book.collectionIds);
                  setCollecting(true);
                }}
              >
                <BookMarked size={14} /> Collections
              </button>
            </div>
          </div>
        </div>

        {/* The profile */}
        <div className="min-w-0 animate-rise" style={{ animationDelay: '100ms' }}>
          <p className="eyebrow mb-6 flex items-center gap-3">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${book.status === 'finished' ? 'bg-success' : book.status === 'reading' ? 'bg-rust' : 'bg-faint'}`} />
            {STATUS_LABEL[book.status]}
            {offline && <span className="text-faint">· Available offline</span>}
          </p>
          <h1 className="display mb-5 text-[2.5rem] leading-[1.02] break-words sm:text-6xl xl:text-7xl">{book.title}</h1>
          <p className="serif mb-12 text-2xl text-muted italic">{book.author || 'Author unknown'}</p>

          {started && (
            <div className="mb-12 max-w-xl">
              <div className="mb-3 flex items-baseline justify-between">
                <span className="numeral text-4xl">
                  {Math.round(pct)}
                  <span className="text-xl text-muted">%</span>
                </span>
                <span className="text-xs text-muted">
                  Page {book.progress?.current_page} of {book.total_pages}
                </span>
              </div>
              <ProgressLine value={pct} thick />
            </div>
          )}

          {book.description ? (
            <div className="serif mb-14 max-w-2xl text-xl leading-[1.65] whitespace-pre-line text-ink-soft">
              {book.description}
            </div>
          ) : (
            <button onClick={() => setEditing(true)} className="serif mb-14 block text-lg text-faint italic hover:text-muted">
              Add a description…
            </button>
          )}

          {/* Colophon */}
          <section className="mb-14">
            <p className="eyebrow mb-4">Colophon</p>
            <dl className="grid grid-cols-2 border-t border-line sm:grid-cols-3">
              {colophon.map(([k, v]) => (
                <div key={k} className="border-b border-line py-4 pr-4">
                  <dt className="text-[12.5px] tracking-[0.14em] text-faint uppercase">{k}</dt>
                  <dd className="numeral mt-1.5 text-lg">{v}</dd>
                </div>
              ))}
            </dl>
            {collections.length > 0 && (
              <div className="mt-6 flex flex-wrap gap-2">
                {collections.map((c) => (
                  <Link key={c.id} to={`/collections/${c.id}`} className="chip">
                    {c.name}
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Actions */}
          <section className="mb-16 flex flex-wrap gap-2 border-y border-line py-5">
            <button className="btn btn-quiet btn-sm" onClick={() => setEditing(true)}>
              <Pencil size={13} /> Edit details
            </button>
            {book.status !== 'finished' ? (
              <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => run(() => lib.setFinished(book.id, true), 'Marked as finished.')}>
                <Check size={13} /> Mark as finished
              </button>
            ) : (
              <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => run(() => lib.setFinished(book.id, false), 'Marked as unfinished.')}>
                <RotateCcw size={13} /> Mark as unfinished
              </button>
            )}
            {started && (
              <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => run(() => lib.resetProgress(book.id), 'Progress reset.')}>
                <RotateCcw size={13} /> Start over
              </button>
            )}
            {offline ? (
              <button className="btn btn-quiet btn-sm" onClick={() => run(() => lib.removeOffline(book.id), 'Removed from this device.')}>
                <HardDrive size={13} /> Remove offline copy
              </button>
            ) : (
              <button
                className="btn btn-quiet btn-sm"
                disabled={download !== null || !online}
                onClick={async () => {
                  setDownload(0);
                  try {
                    await lib.downloadForOffline(book.id, setDownload);
                    success('Downloaded — this book can now be read offline.');
                  } catch (e) {
                    error(errorMessage(e));
                  } finally {
                    setDownload(null);
                  }
                }}
              >
                {download !== null ? <Spinner size={13} /> : <CloudDownload size={13} />}
                {download !== null ? `Downloading ${Math.round(download * 100)}%` : 'Download for offline'}
              </button>
            )}
            <button className="btn btn-quiet btn-sm text-danger! ml-auto" onClick={() => setDeleting(true)}>
              <Trash2 size={13} /> Delete
            </button>
          </section>

          {/* Marginalia */}
          <section>
            <div className="mb-6 flex items-end justify-between">
              <h2 className="display text-4xl">
                <em>Marginalia</em>
              </h2>
              <p className="eyebrow">
                {bookmarks.length} bookmarks · {notes.length} notes
              </p>
            </div>
            {!bookmarks.length && !notes.length ? (
              <p className="serif text-lg text-muted">Bookmarks, highlights and notes you make while reading will collect here.</p>
            ) : (
              <div className="grid gap-12 xl:grid-cols-[1fr_2fr]">
                <div>
                  <p className="eyebrow mb-3">Bookmarks</p>
                  {bookmarks.length ? (
                    <ul className="border-t border-line">
                      {bookmarks.map((b) => (
                        <li key={b.id}>
                          <Link to={`/read/${book.id}?page=${b.page_number}`} className="group flex items-baseline gap-4 border-b border-line py-3">
                            <BookmarkIcon size={12} className="shrink-0 text-wine-ink" />
                            <span className="numeral text-sm">p. {b.page_number}</span>
                            <span className="truncate text-sm text-muted group-hover:text-ink">{b.note || ''}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-faint">None yet.</p>
                  )}
                </div>
                <div>
                  <p className="eyebrow mb-3">Notes & highlights</p>
                  {notes.length ? (
                    <ul className="space-y-6">
                      {notes.map((n) => (
                        <li key={n.id} className="border-l border-line-strong pl-5">
                          <p className="mb-2 text-[12.5px] tracking-[0.14em] text-faint uppercase">
                            {KIND_LABEL[n.kind]}
                            {n.page_number && (
                              <>
                                {' · '}
                                <Link to={`/read/${book.id}?page=${n.page_number}`} className="hover:text-ink">
                                  page {n.page_number}
                                </Link>
                              </>
                            )}
                          </p>
                          {n.quote && <blockquote className="serif mb-2 text-lg leading-snug text-ink italic">“{n.quote}”</blockquote>}
                          {n.content && <p className="text-sm leading-relaxed whitespace-pre-line text-ink-soft">{n.content}</p>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-faint">None yet.</p>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      <EditBookDialog book={book} open={editing} onClose={() => setEditing(false)} />
      <CoverDialog book={book} open={coverOpen} onClose={() => setCoverOpen(false)} />

      <Modal
        open={collecting}
        onClose={() => setCollecting(false)}
        eyebrow={book.title}
        title="Collections"
        size="sm"
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setCollecting(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              disabled={busy}
              onClick={() => run(() => lib.setBookCollections(book.id, collectionDraft), 'Collections updated.').then(() => setCollecting(false))}
            >
              Save
            </button>
          </>
        }
      >
        <CollectionPicker value={collectionDraft} onChange={setCollectionDraft} />
      </Modal>

      <ConfirmDialog
        open={deleting}
        title="Delete this book?"
        danger
        confirmLabel="Delete permanently"
        body={
          <>
            <em>{book.title}</em> will be removed from your library together with its PDF, cover, reading progress, bookmarks and notes. This cannot be undone.
          </>
        }
        onClose={() => setDeleting(false)}
        onConfirm={async () => {
          try {
            await lib.deleteBook(book.id);
            success('Book deleted.');
            navigate('/library', { replace: true });
          } catch (e) {
            error(errorMessage(e));
          }
        }}
      />
    </article>
  );
}
