import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, BookOpen, Plus } from 'lucide-react';
import { useLibrary } from '@/contexts/LibraryContext';
import { useAuth } from '@/contexts/AuthContext';
import { useUploads } from '@/contexts/UploadContext';
import { BookCover } from '@/components/books/BookCover';
import { ProgressLine } from '@/components/ui/ProgressLine';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { PageLoader } from '@/components/ui/Spinner';
import { BarChart } from '@/components/charts/BarChart';
import { byDay, lastNDays, streak, useActivity } from '@/hooks/useActivity';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { formatRelative, roman } from '@/lib/format';
import type { LibraryBook } from '@/lib/types';

export function pagesRead(books: LibraryBook[]) {
  return books.reduce((sum, b) => {
    if (!b.progress) return sum;
    return sum + (b.progress.completed ? b.total_pages : Math.max(0, b.progress.current_page - 1));
  }, 0);
}

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

function Featured({ book }: { book: LibraryBook }) {
  const pct = Number(book.progress?.progress_percentage ?? 0);
  return (
    <section className="mb-20 grid animate-rise items-center gap-10 sm:mb-28 md:grid-cols-[minmax(0,320px)_1fr] lg:gap-20" style={{ animationDelay: '120ms' }}>
      <Link to={`/read/${book.id}`} className="group mx-auto block w-[62%] max-w-[320px] md:w-full">
        <div className="book-lift">
          <BookCover book={book} eager />
        </div>
      </Link>
      <div>
        <p className="eyebrow mb-6 flex items-center gap-3">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-rust" /> Now reading
        </p>
        <h2 className="display mb-4 text-5xl sm:text-6xl xl:text-7xl">{book.title}</h2>
        {book.author && <p className="serif mb-10 text-xl text-muted italic sm:text-2xl">{book.author}</p>}
        <div className="mb-10 max-w-md">
          <div className="mb-3 flex items-baseline justify-between">
            <span className="numeral text-5xl">
              {Math.round(pct)}
              <span className="text-2xl text-muted">%</span>
            </span>
            <span className="text-xs tracking-wide text-muted">
              Page {book.progress?.current_page ?? 1} of {book.total_pages || '—'}
            </span>
          </div>
          <ProgressLine value={pct} thick />
          <p className="mt-3 text-xs text-faint">Last opened {formatRelative(book.progress?.last_read_at)}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link to={`/read/${book.id}`} className="btn btn-accent group h-12 px-6">
            <BookOpen size={16} strokeWidth={1.5} /> Continue reading
            <ArrowRight size={15} className="transition-transform group-hover:translate-x-1" />
          </Link>
          <Link to={`/books/${book.id}`} className="btn btn-quiet h-12">
            About this book
          </Link>
        </div>
      </div>
    </section>
  );
}

export function HomePage() {
  useDocumentTitle();
  const { books, loading } = useLibrary();
  const { profile } = useAuth();
  const { openDialog } = useUploads();
  const { rows } = useActivity(30);

  const reading = useMemo(
    () =>
      books
        .filter((b) => b.status === 'reading')
        .sort((a, b) => +new Date(b.progress!.last_read_at) - +new Date(a.progress!.last_read_at)),
    [books],
  );
  const recent = useMemo(() => [...books].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)).slice(0, 12), [books]);
  const days = useMemo(() => byDay(rows), [rows]);
  const fortnight = lastNDays(14);
  const weekPages = lastNDays(7).reduce((s, d) => s + (days.get(d)?.pages ?? 0), 0);
  const currentStreak = streak(days);

  if (loading && !books.length) return <PageLoader />;

  const now = new Date();
  const dayOfYear = Math.floor((+now - +new Date(now.getFullYear(), 0, 0)) / 86_400_000);
  const featured = reading[0];
  const name = profile?.username;

  return (
    <div>
      {/* Masthead */}
      <header className="mb-16 animate-rise sm:mb-24">
        <div className="mb-10 flex items-center justify-between border-y border-line py-3">
          <p className="eyebrow">{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
          <p className="eyebrow hidden sm:block">
            Vol. {roman(Math.max(1, now.getFullYear() - 2025))} · No. {dayOfYear}
          </p>
        </div>
        <h1 className="display text-[3.4rem] sm:text-7xl lg:text-8xl">
          {greeting()}
          {name ? (
            <>
              , <em className="text-wine-ink">{name}</em>.
            </>
          ) : (
            '.'
          )}
        </h1>
        <p className="serif mt-5 text-xl text-muted sm:text-2xl">Welcome back to your reading room.</p>
      </header>

      {!books.length ? (
        <section className="animate-rise border border-dashed border-line-strong px-6 py-20 text-center">
          <p className="eyebrow mb-5">The shelves are bare</p>
          <h2 className="display mx-auto mb-6 max-w-2xl text-5xl">
            Every library begins with a <em className="text-wine-ink">single</em> book.
          </h2>
          <p className="serif mx-auto mb-10 max-w-md text-lg text-muted">
            Add your first PDF — its title, author and cover will be read automatically.
          </p>
          <button className="btn btn-primary h-12 px-6" onClick={() => openDialog()}>
            <Plus size={16} /> Add your first book
          </button>
        </section>
      ) : (
        <>
          {featured ? (
            <Featured book={featured} />
          ) : (
            <section className="mb-20 border-l border-wine-ink py-2 pl-6 sm:mb-28">
              <p className="eyebrow mb-3">Nothing open at the moment</p>
              <p className="serif max-w-xl text-2xl leading-snug">
                Choose something from your <Link to="/want-to-read" className="italic underline decoration-line-strong underline-offset-4 hover:decoration-ink">want to read</Link> shelf to begin.
              </p>
            </section>
          )}

          {/* Overview */}
          <section className="mb-20 grid grid-cols-2 border-y border-line sm:mb-28 lg:grid-cols-4">
            {[
              { label: 'Books in the library', value: books.length, to: '/library' },
              { label: 'Currently reading', value: reading.length, to: '/reading' },
              { label: 'Books completed', value: books.filter((b) => b.status === 'finished').length, to: '/finished' },
              { label: 'Pages read', value: pagesRead(books), to: '/statistics' },
            ].map((s, i) => (
              <Link
                key={s.label}
                to={s.to}
                className={`group relative px-1 py-8 transition-colors sm:px-6 ${i % 2 ? 'border-l border-line pl-5' : ''} ${i === 2 ? 'border-t border-line lg:border-t-0 lg:border-l lg:pl-6' : ''} ${i === 3 ? 'border-t border-line lg:border-t-0' : ''}`}
              >
                <p className="numeral text-5xl sm:text-6xl">{s.value.toLocaleString('en-GB')}</p>
                <p className="eyebrow mt-3 flex items-center gap-1.5 group-hover:text-ink">
                  {s.label} <ArrowUpRight size={11} className="opacity-0 transition-opacity group-hover:opacity-100" />
                </p>
              </Link>
            ))}
          </section>

          {/* Recently added */}
          <section className="mb-20 sm:mb-28">
            <SectionHeading
              index={1}
              kicker="New acquisitions"
              title="Recently added"
              action={
                <Link to="/library" className="btn btn-quiet btn-sm group">
                  Entire library <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
                </Link>
              }
            />
            <div className="scroll-x -mx-5 flex gap-7 px-5 pt-2 pb-6 sm:-mx-8 sm:gap-9 sm:px-8 lg:mx-0 lg:px-0">
              {recent.map((b) => (
                <Link key={b.id} to={`/books/${b.id}`} className="group w-32 shrink-0 snap-start sm:w-40">
                  <div className="book-lift">
                    <BookCover book={b} />
                  </div>
                  <p className="serif mt-4 line-clamp-2 text-[15px] leading-snug">{b.title}</p>
                  <p className="mt-1 truncate text-[11px] tracking-wide text-muted">{b.author || 'Unknown author'}</p>
                </Link>
              ))}
            </div>
          </section>

          <div className="grid gap-20 lg:grid-cols-[1.4fr_1fr] lg:gap-16">
            {/* Continue reading */}
            <section>
              <SectionHeading index={2} kicker="Where you left off" title="Continue reading" />
              {reading.length ? (
                <ol>
                  {reading.slice(0, 6).map((b) => {
                    const pct = Number(b.progress?.progress_percentage ?? 0);
                    return (
                      <li key={b.id}>
                        <Link
                          to={`/read/${b.id}`}
                          className="group grid grid-cols-[2.75rem_1fr_auto] items-center gap-5 border-b border-line py-4"
                        >
                          <BookCover book={b} compact />
                          <div className="min-w-0">
                            <p className="serif truncate text-lg">
                              <span className="link-underline">{b.title}</span>
                            </p>
                            <div className="mt-2 flex items-center gap-3">
                              <ProgressLine value={pct} className="max-w-48" />
                              <span className="text-[11px] text-muted">
                                p. {b.progress?.current_page} / {b.total_pages}
                              </span>
                            </div>
                          </div>
                          <span className="text-[11px] text-faint">{formatRelative(b.progress?.last_read_at)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="serif text-lg text-muted">Books you have started will gather here.</p>
              )}
            </section>

            {/* Activity */}
            <section>
              <SectionHeading
                index={3}
                kicker="The last fortnight"
                title="Reading activity"
                action={
                  <Link to="/statistics" className="btn btn-quiet btn-sm">
                    More
                  </Link>
                }
              />
              <div className="mb-10 grid grid-cols-2 gap-6">
                <div>
                  <p className="numeral text-4xl">{weekPages.toLocaleString('en-GB')}</p>
                  <p className="eyebrow mt-2">Pages this week</p>
                </div>
                <div>
                  <p className="numeral text-4xl">
                    {currentStreak} <span className="text-lg text-muted">{currentStreak === 1 ? 'day' : 'days'}</span>
                  </p>
                  <p className="eyebrow mt-2">Reading streak</p>
                </div>
              </div>
              <BarChart
                unit="pp."
                caption="Pages read per day over the last 14 days"
                height={120}
                bars={fortnight.map((d, i) => {
                  const date = new Date(d + 'T12:00');
                  const v = days.get(d)?.pages ?? 0;
                  return {
                    key: d,
                    label: i % 2 === 1 ? '' : date.toLocaleDateString('en-GB', { weekday: 'narrow' }),
                    value: v,
                    detail: `${date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · ${v} ${v === 1 ? 'page' : 'pages'}`,
                  };
                })}
              />
            </section>
          </div>
        </>
      )}
    </div>
  );
}
