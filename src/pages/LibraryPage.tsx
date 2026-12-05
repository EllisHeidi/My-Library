import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Heart, LayoutGrid, LibraryBig, List, Plus, Search, X } from 'lucide-react';
import { useLibrary } from '@/contexts/LibraryContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useUploads } from '@/contexts/UploadContext';
import { BookCard, BookRow } from '@/components/books/BookCard';
import { Bookshelf } from '@/components/books/Bookshelf';
import { SurpriseButton } from '@/components/books/SurpriseDialog';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageLoader } from '@/components/ui/Spinner';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import type { LibraryBook, LibrarySort, ReadingStatus } from '@/lib/types';
import { pluralise } from '@/lib/format';
import { rainbowKey, useCoverColours, type Rgb } from '@/lib/coverColour';

type Preset = ReadingStatus | 'favourites';

const PRESETS: Record<Preset, { eyebrow: string; title: React.ReactNode; intro: string; empty: string }> = {
  reading: {
    eyebrow: 'On the nightstand',
    title: (
      <>
        Currently <em className="text-wine-ink">reading</em>
      </>
    ),
    intro: 'The books you have opened and not yet closed.',
    empty: 'Open any book and it will wait for you here, at the page you left it.',
  },
  want: {
    eyebrow: 'The pile',
    title: (
      <>
        Want to <em className="text-wine-ink">read</em>
      </>
    ),
    intro: 'Unopened, and full of promise.',
    empty: 'Every book you have yet to begin appears here.',
  },
  finished: {
    eyebrow: 'Read & remembered',
    title: (
      <>
        <em className="text-wine-ink">Finished</em>
      </>
    ),
    intro: 'Books you have read to the final page.',
    empty: 'When you reach the last page of a book, it will be shelved here.',
  },
  favourites: {
    eyebrow: 'Held dear',
    title: (
      <>
        <em className="text-wine-ink">Favourites</em>
      </>
    ),
    intro: 'The books you would rescue first.',
    empty: 'Tap the heart on any book to keep it here.',
  },
};

const SORTS: { value: LibrarySort; label: string }[] = [
  { value: 'added', label: 'Date added' },
  { value: 'recent', label: 'Recently read' },
  { value: 'title', label: 'Title A–Z' },
  { value: 'author', label: 'Author A–Z' },
  { value: 'colour', label: 'Colour' },
];

export function sortBooks(list: LibraryBook[], sort: LibrarySort, colours?: Map<string, Rgb | null>) {
  const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base', ignorePunctuation: true });
  const stripArticle = (s: string) => s.replace(/^(the|a|an)\s+/i, '');
  const authorKey = (b: LibraryBook) => {
    // Sort by surname where we can guess it ("Virginia Woolf" → "Woolf Virginia").
    const a = (b.author || '').split(/[,;&]| and /)[0].trim();
    if (!a) return '￿';
    const parts = a.split(/\s+/);
    return parts.length > 1 ? `${parts[parts.length - 1]} ${parts.slice(0, -1).join(' ')}` : a;
  };
  const out = [...list];
  switch (sort) {
    case 'title':
      return out.sort((a, b) => byText(stripArticle(a.title), stripArticle(b.title)));
    case 'author':
      return out.sort((a, b) => byText(authorKey(a), authorKey(b)) || byText(a.title, b.title));
    case 'colour':
      // Rainbow order by cover colour; books still being looked at wait at the end.
      return out.sort((a, b) => {
        const ka = colours?.has(a.id) ? rainbowKey(colours.get(a.id)) : ([4, 0] as const);
        const kb = colours?.has(b.id) ? rainbowKey(colours.get(b.id)) : ([4, 0] as const);
        return ka[0] - kb[0] || ka[1] - kb[1] || byText(stripArticle(a.title), stripArticle(b.title));
      });
    case 'recent':
      return out.sort((a, b) => {
        const ta = a.progress ? +new Date(a.progress.last_read_at) : 0;
        const tb = b.progress ? +new Date(b.progress.last_read_at) : 0;
        return tb - ta || +new Date(b.created_at) - +new Date(a.created_at);
      });
    default:
      return out.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  }
}

export function LibraryPage({ preset }: { preset?: Preset }) {
  const { books, collections, loading, error, refresh } = useLibrary();
  const { prefs, setPref } = useSettings();
  const { openDialog } = useUploads();
  const [params, setParams] = useSearchParams();
  const copy = preset ? PRESETS[preset] : null;
  useDocumentTitle(preset ? (preset === 'want' ? 'Want to Read' : preset[0].toUpperCase() + preset.slice(1)) : 'My Library');

  const urlQ = params.get('q') ?? '';
  // The search box keeps its own state (instant, never drops keystrokes) and is mirrored to the URL.
  const [q, setQ] = useState(urlQ);
  const lastPushed = useRef(urlQ);
  const field = (params.get('in') as 'all' | 'title' | 'author') ?? 'all';
  const status = (params.get('status') as ReadingStatus | null) ?? null;
  const collection = params.get('collection');
  const favOnly = params.get('fav') === '1';
  const sort = (params.get('sort') as LibrarySort) || prefs.librarySort;
  const layout = prefs.libraryLayout;

  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null || value === '') next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  useEffect(() => {
    if (urlQ !== lastPushed.current) setQ(urlQ); // e.g. 'Clear filters' or back/forward
  }, [urlQ]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (q === (params.get('q') ?? '')) return;
      lastPushed.current = q;
      set('q', q);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const colours = useCoverColours(books, sort === 'colour');
  const collectionNames = useMemo(() => new Map(collections.map((c) => [c.id, c.name])), [collections]);

  const visible = useMemo(() => {
    let list = books;
    if (preset === 'favourites') list = list.filter((b) => b.favourite);
    else if (preset) list = list.filter((b) => b.status === preset);
    if (status && !preset) list = list.filter((b) => b.status === status);
    if (favOnly && preset !== 'favourites') list = list.filter((b) => b.favourite);
    if (collection) list = list.filter((b) => b.collectionIds.includes(collection));
    const needle = q.trim().toLowerCase();
    if (needle) {
      const terms = needle.split(/\s+/);
      list = list.filter((b) => {
        const hay =
          field === 'title' ? b.title.toLowerCase() : field === 'author' ? (b.author ?? '').toLowerCase() : `${b.title} ${b.author ?? ''}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
    }
    return sortBooks(list, sort, colours);
  }, [books, preset, status, favOnly, collection, q, field, sort, colours]);

  if (loading && !books.length) return <PageLoader />;

  const filtersActive = Boolean(q || status || collection || favOnly);

  return (
    <div>
      <PageHeader
        eyebrow={copy?.eyebrow ?? 'The collection'}
        title={
          copy?.title ?? (
            <>
              My <em className="text-wine-ink">Library</em>
            </>
          )
        }
        intro={copy?.intro ?? `${pluralise(books.length, 'volume')}, carefully kept.`}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            {books.length > 0 && (!preset || preset === 'want') && <SurpriseButton />}
            <button className="btn btn-primary" onClick={() => openDialog()}>
              <Plus size={15} /> Add books
            </button>
          </div>
        }
      />

      {/* Toolbar */}
      <div className="sticky top-16 z-30 -mx-5 mb-10 border-y border-line bg-canvas/92 px-5 py-4 backdrop-blur-md sm:-mx-8 sm:px-8 lg:top-0 lg:mx-0 lg:px-0">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-1 items-center gap-3">
            <div className="relative max-w-md flex-1">
              <Search size={15} className="absolute top-1/2 left-0 -translate-y-1/2 text-faint" />
              <input
                type="search"
                className="field !py-2 pl-7"
                placeholder={field === 'author' ? 'Search authors…' : field === 'title' ? 'Search titles…' : 'Search titles and authors…'}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Search the library"
              />
            </div>
            <select className="field !w-auto !py-2 text-xs text-muted" value={field} onChange={(e) => set('in', e.target.value === 'all' ? null : e.target.value)} aria-label="Search in">
              <option value="all">All fields</option>
              <option value="title">Title</option>
              <option value="author">Author</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!preset && (
              <div className="segmented" role="group" aria-label="Reading status">
                {([null, 'reading', 'want', 'finished'] as const).map((s) => (
                  <button key={s ?? 'all'} aria-pressed={status === s} onClick={() => set('status', s)}>
                    {s === null ? 'All' : s === 'want' ? 'Unread' : s === 'reading' ? 'Reading' : 'Finished'}
                  </button>
                ))}
              </div>
            )}
            {collections.length > 0 && (
              <select className="field-box !w-auto !py-1.5 text-xs" value={collection ?? ''} onChange={(e) => set('collection', e.target.value || null)} aria-label="Filter by collection">
                <option value="">All collections</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            {preset !== 'favourites' && (
              <button className="chip" aria-pressed={favOnly} onClick={() => set('fav', favOnly ? null : '1')}>
                <Heart size={12} fill={favOnly ? 'currentColor' : 'none'} /> Favourites
              </button>
            )}
            <select
              className="field-box !w-auto !py-1.5 text-xs"
              value={sort}
              onChange={(e) => {
                setPref('librarySort', e.target.value as LibrarySort);
                set('sort', null);
              }}
              aria-label="Sort by"
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  Sort: {s.label}
                </option>
              ))}
            </select>
            <div className="segmented" role="group" aria-label="Layout">
              <button aria-pressed={layout === 'grid'} onClick={() => setPref('libraryLayout', 'grid')} aria-label="Grid view">
                <LayoutGrid size={13} />
              </button>
              <button aria-pressed={layout === 'list'} onClick={() => setPref('libraryLayout', 'list')} aria-label="List view">
                <List size={13} />
              </button>
              <button aria-pressed={layout === 'shelf'} onClick={() => setPref('libraryLayout', 'shelf')} aria-label="Bookshelf view" title="Bookshelf">
                <LibraryBig size={13} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {error && !books.length ? (
        <EmptyState title="The library could not be opened" body={error} action={<button className="btn btn-ghost" onClick={refresh}>Try again</button>} />
      ) : !books.length ? (
        <EmptyState
          title="Nothing on the shelves yet"
          body="Add your PDFs — drag them anywhere onto this window, or browse your device."
          action={
            <button className="btn btn-primary" onClick={() => openDialog()}>
              <Plus size={15} /> Add books
            </button>
          }
        />
      ) : !visible.length ? (
        <EmptyState
          title={filtersActive ? 'No books match' : 'Nothing here yet'}
          body={filtersActive ? 'Try a different search or clear the filters.' : copy?.empty}
          action={
            filtersActive && (
              <button className="btn btn-ghost" onClick={() => (setQ(''), (lastPushed.current = ''), setParams({}, { replace: true }))}>
                <X size={14} /> Clear filters
              </button>
            )
          }
        />
      ) : (
        <>
          <p className="eyebrow mb-8">
            {pluralise(visible.length, 'book')}
            {filtersActive && ' found'}
          </p>
          {layout === 'shelf' ? (
            <Bookshelf books={visible} />
          ) : layout === 'grid' ? (
            <div className="grid grid-cols-2 gap-x-6 gap-y-12 sm:grid-cols-3 sm:gap-x-8 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {visible.map((b, i) => (
                <BookCard key={b.id} book={b} index={i} />
              ))}
            </div>
          ) : (
            <div className="border-t border-line">
              {visible.map((b) => (
                <BookRow key={b.id} book={b} collectionNames={b.collectionIds.map((id) => collectionNames.get(id)!).filter(Boolean)} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
