import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useLibrary } from '@/contexts/LibraryContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useToast } from '@/contexts/ToastContext';
import { BookCard } from '@/components/books/BookCard';
import { BookCover } from '@/components/books/BookCover';
import { CollectionFormDialog } from '@/components/books/CollectionFormDialog';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { PageLoader } from '@/components/ui/Spinner';
import { NotFoundPage } from './NotFoundPage';
import { sortBooks } from './LibraryPage';
import { useCoverColours } from '@/lib/coverColour';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { errorMessage } from '@/lib/supabase';
import { pluralise } from '@/lib/format';

export function CollectionDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const lib = useLibrary();
  const { prefs } = useSettings();
  const { error, success } = useToast();
  const collection = lib.collections.find((c) => c.id === id);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  useDocumentTitle(collection?.name);

  const colours = useCoverColours(lib.books, prefs.librarySort === 'colour');
  const books = useMemo(
    () => sortBooks(lib.books.filter((b) => b.collectionIds.includes(id!)), prefs.librarySort, colours),
    [lib.books, id, prefs.librarySort, colours],
  );
  const candidates = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return lib.books.filter((b) => !b.collectionIds.includes(id!) && (!q || `${b.title} ${b.author ?? ''}`.toLowerCase().includes(q)));
  }, [lib.books, id, filter]);

  if (lib.loading && !collection) return <PageLoader />;
  if (!collection) return <NotFoundPage />;

  const totalPages = books.reduce((s, b) => s + b.total_pages, 0);
  const finished = books.filter((b) => b.status === 'finished').length;

  return (
    <div>
      <Link to="/collections" className="mb-10 inline-flex items-center gap-2 text-xs text-muted hover:text-ink">
        <ArrowLeft size={13} /> All collections
      </Link>
      <header className="mb-14 animate-rise border-b border-line pb-10">
        <p className="eyebrow mb-5">Collection</p>
        <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <h1 className="display text-6xl sm:text-7xl">{collection.name}</h1>
            {collection.description && <p className="serif mt-5 text-xl leading-relaxed text-muted">{collection.description}</p>}
            <p className="eyebrow mt-8 flex flex-wrap gap-x-6 gap-y-2">
              <span>{pluralise(books.length, 'book')}</span>
              <span>{totalPages.toLocaleString('en-GB')} pages</span>
              <span>{finished} finished</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={() => (setPick([]), setFilter(''), setAdding(true))}>
              <Plus size={14} /> Add books
            </button>
            <button className="btn btn-ghost" onClick={() => setEditing(true)}>
              <Pencil size={13} /> Edit
            </button>
            <button className="btn btn-quiet text-danger!" onClick={() => setDeleting(true)} aria-label="Delete collection">
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      </header>

      {!books.length ? (
        <EmptyState
          title="This shelf is empty"
          body="Add books from your library — a book can belong to as many collections as you like."
          action={
            <button className="btn btn-primary" onClick={() => setAdding(true)}>
              <Plus size={14} /> Add books
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-x-6 gap-y-12 sm:grid-cols-3 sm:gap-x-8 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {books.map((b, i) => (
            <div key={b.id} className="group/remove relative">
              <BookCard book={b} index={i} />
              <button
                className="absolute top-2 right-2 z-10 bg-canvas/85 p-1.5 text-muted opacity-0 backdrop-blur transition-opacity group-hover/remove:opacity-100 hover:text-danger focus:opacity-100"
                aria-label={`Remove ${b.title} from ${collection.name}`}
                title="Remove from this collection"
                onClick={() =>
                  lib
                    .removeBookFromCollection(collection.id, b.id)
                    .then(() => success(`Removed from ${collection.name}.`))
                    .catch((e) => error(errorMessage(e)))
                }
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        eyebrow={collection.name}
        title="Add books"
        size="lg"
        footer={
          <>
            <span className="mr-auto text-xs text-muted">{pick.length} selected</span>
            <button className="btn btn-quiet" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              disabled={!pick.length || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await lib.addBooksToCollection(collection.id, pick);
                  success(`${pluralise(pick.length, 'book')} added.`);
                  setAdding(false);
                } catch (e) {
                  error(errorMessage(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Add {pick.length || ''}
            </button>
          </>
        }
      >
        <div className="relative mb-6">
          <Search size={14} className="absolute top-1/2 left-0 -translate-y-1/2 text-faint" />
          <input className="field pl-6" placeholder="Filter your library…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        {!candidates.length ? (
          <p className="serif py-8 text-center text-muted">Every book is already on this shelf.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            {candidates.map((b) => {
              const on = pick.includes(b.id);
              return (
                <li key={b.id}>
                  <button
                    onClick={() => setPick((p) => (on ? p.filter((x) => x !== b.id) : [...p, b.id]))}
                    className={`grid w-full grid-cols-[2.25rem_1fr_auto] items-center gap-4 border-b border-line py-3 text-left transition-colors ${on ? 'text-ink' : 'text-ink-soft'}`}
                    aria-pressed={on}
                  >
                    <BookCover book={b} compact />
                    <span className="min-w-0">
                      <span className="serif block truncate">{b.title}</span>
                      <span className="block truncate text-xs text-muted">{b.author || 'Unknown author'}</span>
                    </span>
                    <span className={`flex h-5 w-5 items-center justify-center border ${on ? 'border-rust bg-rust text-paper' : 'border-line-strong'}`}>
                      {on && <Check size={12} />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Modal>

      <CollectionFormDialog open={editing} onClose={() => setEditing(false)} collection={collection} />
      <ConfirmDialog
        open={deleting}
        danger
        title="Delete this collection?"
        confirmLabel="Delete collection"
        body={
          <>
            The shelf <em>{collection.name}</em> will be removed. The books themselves stay in your library.
          </>
        }
        onClose={() => setDeleting(false)}
        onConfirm={async () => {
          try {
            await lib.deleteCollection(collection.id);
            navigate('/collections', { replace: true });
          } catch (e) {
            error(errorMessage(e));
          }
        }}
      />
    </div>
  );
}
