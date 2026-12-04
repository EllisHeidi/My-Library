import { Link } from 'react-router-dom';
import { BookOpen, ArrowDownToLine, Heart } from 'lucide-react';
import type { LibraryBook } from '@/lib/types';
import { useLibrary } from '@/contexts/LibraryContext';
import { useToast } from '@/contexts/ToastContext';
import { errorMessage } from '@/lib/supabase';
import { formatRelative } from '@/lib/format';
import { BookCover } from './BookCover';
import { ProgressLine } from '../ui/ProgressLine';

export const STATUS_LABEL = { want: 'Want to read', reading: 'Reading', finished: 'Finished' } as const;

function FavouriteButton({ book, className = '' }: { book: LibraryBook; className?: string }) {
  const { toggleFavourite } = useLibrary();
  const { error } = useToast();
  return (
    <button
      aria-label={book.favourite ? 'Remove from favourites' : 'Add to favourites'}
      aria-pressed={book.favourite}
      onClick={(e) => {
        e.preventDefault();
        toggleFavourite(book.id).catch((err) => error(errorMessage(err)));
      }}
      className={`transition-colors ${book.favourite ? 'text-wine-ink' : 'text-faint hover:text-ink'} ${className}`}
    >
      <Heart size={15} strokeWidth={1.6} fill={book.favourite ? 'currentColor' : 'none'} />
    </button>
  );
}

export function BookCard({ book, index = 0 }: { book: LibraryBook; index?: number }) {
  const { offlineIds } = useLibrary();
  const pct = Number(book.progress?.progress_percentage ?? 0);
  return (
    <article className="group relative animate-rise" style={{ animationDelay: `${Math.min(index, 12) * 40}ms` }}>
      <Link to={`/books/${book.id}`} tabIndex={-1} aria-hidden className="block">
        <div className="book-lift relative">
          <BookCover book={book} />
          {book.status === 'finished' && (
            <span className="absolute top-2 left-3 bg-canvas/85 px-1.5 py-0.5 text-[10.5px] font-medium tracking-[0.18em] text-ink uppercase backdrop-blur">
              Read
            </span>
          )}
        </div>
      </Link>
      <div className="mt-4 flex items-start gap-3">
        <Link to={`/books/${book.id}`} className="min-w-0 flex-1">
          <h3 className="serif line-clamp-2 text-[1.05rem] leading-snug text-ink">
            <span className="link-underline">{book.title}</span>
          </h3>
          <p className="mt-1 truncate text-xs tracking-wide text-muted">{book.author || 'Unknown author'}</p>
        </Link>
        <div className="flex shrink-0 flex-col items-center gap-2 pt-1">
          <FavouriteButton book={book} />
          {offlineIds.has(book.id) && (
            <span title="Available offline" className="text-faint">
              <ArrowDownToLine size={12} />
            </span>
          )}
        </div>
      </div>
      {book.status === 'reading' && (
        <div className="mt-3 flex items-center gap-3">
          <ProgressLine value={pct} />
          <span className="numeral shrink-0 text-[12.5px] text-muted">{Math.round(pct)}%</span>
        </div>
      )}
    </article>
  );
}

export function BookRow({ book, collectionNames }: { book: LibraryBook; collectionNames?: string[] }) {
  const { offlineIds } = useLibrary();
  const pct = Number(book.progress?.progress_percentage ?? 0);
  return (
    <article className="group relative grid grid-cols-[3rem_1fr_auto] items-center gap-5 border-b border-line py-4 sm:grid-cols-[3.5rem_minmax(0,2fr)_minmax(0,1fr)_8rem_auto] sm:gap-8">
      <Link to={`/books/${book.id}`} className="block">
        <BookCover book={book} compact />
      </Link>
      <Link to={`/books/${book.id}`} className="min-w-0">
        <h3 className="serif truncate text-lg leading-snug">
          <span className="link-underline">{book.title}</span>
        </h3>
        <p className="mt-0.5 truncate text-xs tracking-wide text-muted">
          {book.author || 'Unknown author'}
          {book.total_pages ? <span className="text-faint"> · {book.total_pages} pp.</span> : null}
        </p>
      </Link>
      <p className="hidden truncate text-xs text-muted sm:block">{collectionNames?.join(', ') || <span className="text-faint">—</span>}</p>
      <div className="hidden sm:block">
        {book.status === 'reading' ? (
          <div className="flex items-center gap-3">
            <ProgressLine value={pct} />
            <span className="numeral text-[12.5px] text-muted">{Math.round(pct)}%</span>
          </div>
        ) : (
          <span className={`eyebrow !tracking-[0.14em] ${book.status === 'finished' ? '!text-rust-ink' : ''}`}>{STATUS_LABEL[book.status]}</span>
        )}
        <p className="mt-1 text-[12.5px] text-faint">{book.progress ? formatRelative(book.progress.last_read_at) : ''}</p>
      </div>
      <div className="flex items-center gap-3">
        {offlineIds.has(book.id) && (
          <span title="Available offline" className="text-faint">
            <ArrowDownToLine size={13} />
          </span>
        )}
        <FavouriteButton book={book} />
        <Link to={`/read/${book.id}`} className="btn btn-quiet btn-sm hidden md:inline-flex" aria-label={`Read ${book.title}`}>
          <BookOpen size={14} strokeWidth={1.5} />
        </Link>
      </div>
    </article>
  );
}
