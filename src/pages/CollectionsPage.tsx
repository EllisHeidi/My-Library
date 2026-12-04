import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Plus } from 'lucide-react';
import { useLibrary } from '@/contexts/LibraryContext';
import { useSettings } from '@/contexts/SettingsContext';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { BookCover } from '@/components/books/BookCover';
import { CollectionFormDialog } from '@/components/books/CollectionFormDialog';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { pluralise } from '@/lib/format';

const SUGGESTIONS = ['Fiction', 'Non-fiction', 'Personal Development', 'Business', 'Technology', 'Education', 'German Learning'];

export function CollectionsPage() {
  useDocumentTitle('Collections');
  const { collections, books, createCollection } = useLibrary();
  const { prefs } = useSettings();
  const [creating, setCreating] = useState(false);

  const cards = useMemo(
    () =>
      collections
        .map((c) => ({ c, books: books.filter((b) => b.collectionIds.includes(c.id)) }))
        .filter((x) => prefs.showEmptyCollections || x.books.length > 0),
    [collections, books, prefs.showEmptyCollections],
  );
  const missing = SUGGESTIONS.filter((s) => !collections.some((c) => c.name.toLowerCase() === s.toLowerCase()));

  return (
    <div>
      <PageHeader
        eyebrow="Curated shelves"
        title={<><em className="text-wine-ink">Collections</em></>}
        intro="Group your books however you think — by subject, mood, season or purpose. A book can live on many shelves."
        actions={
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Plus size={15} /> New collection
          </button>
        }
      />

      {!collections.length ? (
        <EmptyState
          mark="¶"
          title="No collections yet"
          body="Start a shelf of your own, or begin with one of these."
          action={
            <div className="flex max-w-xl flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="chip" onClick={() => createCollection(s)}>
                  <Plus size={11} /> {s}
                </button>
              ))}
            </div>
          }
        />
      ) : (
        <>
          <div className="grid gap-x-10 gap-y-16 sm:grid-cols-2 xl:grid-cols-3">
            {cards.map(({ c, books: list }, i) => (
              <Link key={c.id} to={`/collections/${c.id}`} className="group animate-rise" style={{ animationDelay: `${i * 50}ms` }}>
                {/* A fanned stack of the first covers */}
                <div className="relative mb-7 flex h-56 items-end border-b border-line px-6 pb-0">
                  {list.length ? (
                    list.slice(0, 5).map((b, j) => (
                      <div
                        key={b.id}
                        className="w-[30%] shrink-0 transition-transform duration-700 ease-[var(--ease-editorial)] group-hover:-translate-y-2"
                        style={{
                          marginLeft: j ? '-12%' : 0,
                          zIndex: 10 - j,
                          transform: `rotate(${(j - 2) * 2.5}deg) translateY(${Math.abs(j - 2) * 4}px)`,
                          transitionDelay: `${j * 40}ms`,
                        }}
                      >
                        <BookCover book={b} compact />
                      </div>
                    ))
                  ) : (
                    <p className="serif mb-10 text-lg text-faint italic">An empty shelf, waiting.</p>
                  )}
                </div>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="display text-3xl">
                      <span className="link-underline">{c.name}</span>
                    </h2>
                    {c.description && <p className="serif mt-2 line-clamp-2 text-muted">{c.description}</p>}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="numeral text-2xl">{list.length}</p>
                    <p className="eyebrow !text-[11.5px]">{list.length === 1 ? 'book' : 'books'}</p>
                  </div>
                </div>
                <ArrowUpRight size={14} className="mt-3 text-faint transition-colors group-hover:text-ink" />
              </Link>
            ))}
          </div>
          {missing.length > 0 && collections.length < 4 && (
            <div className="mt-20 border-t border-line pt-8">
              <p className="eyebrow mb-4">Suggested shelves</p>
              <div className="flex flex-wrap gap-2">
                {missing.map((s) => (
                  <button key={s} className="chip" onClick={() => createCollection(s)}>
                    <Plus size={11} /> {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="eyebrow mt-16">{pluralise(collections.length, 'collection')}</p>
        </>
      )}

      <CollectionFormDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
