import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, CalendarDays, CircleCheck, FileText, Flame, Layers, Plus, UserRound } from 'lucide-react';
import { useLibrary } from '@/contexts/LibraryContext';
import { useAuth } from '@/contexts/AuthContext';
import { useUploads } from '@/contexts/UploadContext';
import { BookCover } from '@/components/books/BookCover';
import { SurpriseButton } from '@/components/books/SurpriseDialog';
import { PageLoader } from '@/components/ui/Spinner';
import { byDay, lastNDays, streak, useActivity } from '@/hooks/useActivity';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { getSignedUrl } from '@/lib/storage';
import { BUCKETS } from '@/lib/supabase';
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

const card = 'rounded-[var(--card-radius)]';

function Avatar() {
  const { profile } = useAuth();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (profile?.avatar_url) void getSignedUrl(BUCKETS.avatars, profile.avatar_url).then(setUrl);
  }, [profile?.avatar_url]);
  return (
    <Link
      to="/profile"
      aria-label="Your profile"
      className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full sm:h-16 sm:w-16 bg-[var(--feature-bg)] text-[var(--feature-ink)] transition-transform hover:scale-105"
    >
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <UserRound size={28} strokeWidth={1.4} />}
    </Link>
  );
}

/** Drawn still life: a vase of blue blossoms beside a few standing books. Decorative only. */
function StillLife() {
  const blossoms: [number, number, number][] = [
    [176, 52, 15], [210, 40, 13], [232, 70, 14], [196, 84, 12], [150, 86, 11], [254, 44, 10], [126, 64, 9],
  ];
  const leaves: [number, number, number][] = [
    [140, 104, -30], [166, 112, 20], [214, 108, -20], [120, 90, 40], [244, 96, 30], [190, 64, -50], [104, 76, 10], [270, 66, -30],
  ];
  return (
    <svg viewBox="0 0 440 240" className="still-life h-full w-full" aria-hidden>
      {/* window light */}
      <g fill="#ffffff" style={{ opacity: 'var(--still-light, .35)' }}>
        <path d="M40 0 L120 0 L60 240 L-20 240Z" />
        <path d="M150 0 L190 0 L130 240 L90 240Z" />
      </g>
      {/* branch */}
      <g stroke="#55684a" strokeWidth="2" fill="none" strokeLinecap="round">
        <path d="M228 200 C220 160 200 120 176 52" />
        <path d="M222 170 C240 130 236 100 232 70" />
        <path d="M214 150 C190 130 160 110 150 86" />
        <path d="M200 120 C180 96 150 78 126 64" />
        <path d="M206 128 C214 90 214 64 210 40" />
        <path d="M230 120 C250 90 254 64 254 44" />
      </g>
      {leaves.map(([x, y, r], i) => (
        <ellipse key={i} cx={x} cy={y} rx="11" ry="4.5" fill="#6f845d" opacity=".85" transform={`rotate(${r} ${x} ${y})`} />
      ))}
      {blossoms.map(([x, y, r], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          {Array.from({ length: 5 }, (_, k) => {
            const a = (k / 5) * Math.PI * 2 + i;
            return <circle key={k} cx={Math.cos(a) * r * 0.55} cy={Math.sin(a) * r * 0.55} r={r * 0.55} fill={k % 2 ? '#6f93c4' : '#5a7fb4'} />;
          })}
          <circle r={r * 0.28} fill="#e9eef6" />
        </g>
      ))}
      {/* vase */}
      <path d="M208 196 C200 206 198 222 204 240 L252 240 C258 222 256 206 248 196 C246 190 246 186 248 182 L208 182 C210 186 210 190 208 196Z" fill="#f4efe7" stroke="#d9d0c2" />
      {/* books */}
      <g>
        <rect x="300" y="78" width="26" height="162" rx="2" fill="#e4dccd" />
        <rect x="328" y="92" width="22" height="148" rx="2" fill="#cfc4b2" />
        <rect x="352" y="70" width="28" height="170" rx="2" fill="#2f4a6b" />
        <rect x="382" y="84" width="20" height="156" rx="2" fill="#3c5a7c" />
        <rect x="404" y="76" width="24" height="164" rx="2" fill="#ece5d9" />
        <g stroke="#ffffff" strokeOpacity=".45" strokeWidth="1">
          <path d="M358 96 H374 M358 214 H374 M388 108 H396 M388 220 H396" />
        </g>
        <g stroke="#8a7f70" strokeOpacity=".35" strokeWidth="1">
          <path d="M306 100 H320 M306 218 H320 M410 98 H422 M410 220 H422 M333 114 H345" />
        </g>
      </g>
    </svg>
  );
}

function Stat({ icon, value, label, to, tone }: { icon: ReactNode; value: number; label: string; to: string; tone: 'a' | 'b' }) {
  return (
    <Link
      to={to}
      className={`${card} group flex flex-col justify-between gap-4 p-4 transition-transform duration-300 hover:-translate-y-0.5 sm:gap-6 sm:p-6`}
      style={{ background: tone === 'a' ? 'var(--tile-a)' : 'var(--tile-b)' }}
    >
      <span className="text-ink">{icon}</span>
      <span>
        <span className="numeral block text-3xl leading-none text-ink sm:text-4xl">{value.toLocaleString('en-GB')}</span>
        <span className="serif mt-1.5 block text-[15px] leading-snug text-ink-soft sm:mt-2 sm:text-[17px]">{label}</span>
      </span>
    </Link>
  );
}

function Featured({ book }: { book: LibraryBook }) {
  const pct = Number(book.progress?.progress_percentage ?? 0);
  return (
    <section
      className={`${card} relative grid items-center gap-6 overflow-hidden p-6 sm:grid-cols-[minmax(0,170px)_1fr] sm:gap-10 sm:p-10 lg:grid-cols-[minmax(0,190px)_1fr]`}
      style={{ background: 'var(--feature-bg)', color: 'var(--feature-ink)' }}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[.07]" style={{ background: 'linear-gradient(115deg, transparent 40%, #fff 40%, #fff 52%, transparent 52%, transparent 60%, #fff 60%, #fff 64%, transparent 64%)' }} />
      <Link to={`/read/${book.id}`} className="group relative mx-auto block w-[42%] max-w-[190px] sm:w-full">
        <div className="book-lift">
          <BookCover book={book} eager />
        </div>
      </Link>
      <div className="relative min-w-0">
        <p className="serif mb-3 text-lg opacity-85">Currently Reading</p>
        <h2 className="display mb-2 text-[2rem] leading-[1.05] sm:text-5xl">{book.title}</h2>
        {book.author && <p className="serif mb-7 text-xl opacity-85">{book.author}</p>}
        <div className="mb-3 flex max-w-md items-center gap-5">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/20" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${pct}%`, background: 'var(--feature-ink)' }} />
          </div>
          <span className="numeral text-lg">{Math.round(pct)}%</span>
        </div>
        <p className="serif mb-8 text-[17px] opacity-85">
          Page {book.progress?.current_page ?? 1} of {book.total_pages || '—'}
        </p>
        <Link
          to={`/read/${book.id}`}
          className="btn group h-12 px-6 text-[15px]"
          style={{ background: 'var(--feature-ink)', color: 'var(--feature-bg)' }}
        >
          <BookOpen size={17} strokeWidth={1.5} />
          <span className="serif text-[16px]">Continue Reading</span>
          <ArrowRight size={16} className="transition-transform group-hover:translate-x-1" />
        </Link>
      </div>
    </section>
  );
}

function NothingOpen() {
  return (
    <section
      className={`${card} flex flex-col justify-center p-8 sm:p-10`}
      style={{ background: 'var(--feature-bg)', color: 'var(--feature-ink)' }}
    >
      <p className="serif mb-3 text-lg opacity-85">Currently Reading</p>
      <h2 className="display mb-4 text-4xl">Nothing open just now.</h2>
      <p className="serif mb-8 max-w-md text-lg opacity-85">Pick something from your shelves and it will wait for you here.</p>
      <Link to="/want-to-read" className="btn h-12 self-start px-6" style={{ background: 'var(--feature-ink)', color: 'var(--feature-bg)' }}>
        <span className="serif text-[16px]">Choose a book</span> <ArrowRight size={16} />
      </Link>
    </section>
  );
}

export function HomePage() {
  useDocumentTitle();
  const { books, collections, loading } = useLibrary();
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
  const weekPages = lastNDays(7).reduce((s, d) => s + (days.get(d)?.pages ?? 0), 0);
  const currentStreak = streak(days);

  if (loading && !books.length) return <PageLoader />;

  const now = new Date();
  const finished = books.filter((b) => b.status === 'finished').length;

  return (
    <div className="space-y-12 sm:space-y-14">
      {/* Masthead */}
      <header className="home-masthead relative -mx-5 -mt-10 overflow-hidden px-5 pt-10 pb-4 sm:-mx-8 sm:px-8 lg:-mx-10 lg:-mt-12 lg:px-10 lg:pt-12 xl:-mx-14 xl:-mt-16 xl:px-14 xl:pt-14">
        <div className="pointer-events-none absolute top-0 right-0 hidden h-full w-[40%] max-w-[520px] xl:block">
          <div className="only-blue h-full w-full">
            <StillLife />
          </div>
        </div>
        <div className="relative flex items-start justify-between gap-6">
          <div className="animate-rise">
            <p className="home-greeting serif mb-3 text-xl text-ink-soft">{greeting()}</p>
            <h1 className="home-welcome display text-[2.35rem] leading-[1.04] sm:text-6xl lg:text-7xl">
              Welcome to your
              <br className="home-break" /> Reading Room.
            </h1>
            <span className="home-rule mt-7 block h-[2px] w-16 bg-ink" />
          </div>
          <div className="flex shrink-0 items-center gap-5 rounded-full xl:bg-canvas/70 xl:py-1 xl:pr-1 xl:pl-4 xl:backdrop-blur-sm">
            <p className="serif hidden items-center gap-2 text-[17px] text-ink sm:flex">
              <CalendarDays size={18} strokeWidth={1.4} />
              {now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
            </p>
            <Avatar />
          </div>
        </div>
      </header>

      {!books.length ? (
        <section className={`${card} animate-rise border border-dashed border-line-strong px-6 py-20 text-center`}>
          <p className="serif mb-4 text-lg text-muted">The shelves are bare</p>
          <h2 className="display mx-auto mb-6 max-w-2xl text-5xl">Every library begins with a single book.</h2>
          <p className="serif mx-auto mb-10 max-w-md text-lg text-muted">
            Add your first PDF — its title, author and cover will be read automatically.
          </p>
          <button className="btn btn-primary h-12 px-6" onClick={() => openDialog()}>
            <Plus size={16} /> Add your first book
          </button>
        </section>
      ) : (
        <>
          <div className="grid animate-rise gap-5 xl:grid-cols-[1.45fr_1fr]" style={{ animationDelay: '80ms' }}>
            {reading[0] ? <Featured book={reading[0]} /> : <NothingOpen />}
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <Stat tone="a" icon={<BookOpen size={26} strokeWidth={1.3} />} value={books.length} label="Total Books" to="/library" />
              <Stat tone="b" icon={<BookOpen size={26} strokeWidth={1.3} />} value={reading.length} label="Currently Reading" to="/reading" />
              <Stat tone="a" icon={<CircleCheck size={26} strokeWidth={1.3} />} value={finished} label="Completed" to="/finished" />
              <Stat tone="b" icon={<Layers size={26} strokeWidth={1.3} />} value={collections.length} label="Collections" to="/collections" />
            </div>
          </div>

          {/* Recently added */}
          <section className="animate-rise" style={{ animationDelay: '160ms' }}>
            <div className="mb-5 flex items-end justify-between gap-4">
              <h2 className="display text-3xl sm:text-4xl">Recently Added</h2>
              <div className="flex items-center gap-4 sm:gap-6">
                <SurpriseButton className="btn btn-ghost btn-sm" />
                <Link to="/library" className="serif group hidden items-center gap-2 text-[17px] text-ink sm:flex">
                  View Library <ArrowRight size={16} className="transition-transform group-hover:translate-x-1" />
                </Link>
              </div>
            </div>
            <div className="scroll-x -mx-5 flex gap-6 px-5 pt-2 pb-6 sm:-mx-8 sm:gap-8 sm:px-8 lg:mx-0 lg:px-0">
              {recent.map((b) => (
                <Link key={b.id} to={`/books/${b.id}`} className="group w-32 shrink-0 snap-start sm:w-40" title={b.title}>
                  <div className="book-lift">
                    <BookCover book={b} />
                  </div>
                  <p className="serif mt-3 line-clamp-1 text-[15px] text-ink-soft">{b.title}</p>
                </Link>
              ))}
            </div>
          </section>

          {/* Overview */}
          <section
            className={`${card} grid animate-rise overflow-hidden border border-line md:grid-cols-[minmax(0,1fr)_2fr]`}
            style={{ animationDelay: '240ms', background: 'var(--raised)' }}
          >
            <div className="relative flex items-center overflow-hidden px-7 py-8" style={{ background: 'var(--tile-b)' }}>
              <h2 className="display relative text-3xl">Your Reading Overview</h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4">
              {[
                { icon: <FileText size={22} strokeWidth={1.3} />, value: pagesRead(books), label: 'Pages Read' },
                { icon: <BookOpen size={22} strokeWidth={1.3} />, value: weekPages, label: 'Pages This Week' },
                { icon: <Flame size={22} strokeWidth={1.3} />, value: currentStreak, label: currentStreak === 1 ? 'Day Streak' : 'Days Streak' },
                { icon: <CircleCheck size={22} strokeWidth={1.3} />, value: finished, label: 'Completed' },
              ].map((s, i) => (
                <Link
                  key={s.label}
                  to="/statistics"
                  className={`flex flex-col items-center justify-center gap-2 px-3 py-7 text-center transition-colors hover:bg-[var(--tile-a)] ${i ? 'sm:border-l sm:border-line' : ''} ${i % 2 ? 'border-l border-line' : ''} ${i > 1 ? 'border-t border-line sm:border-t-0' : ''}`}
                >
                  <span className="text-ink">{s.icon}</span>
                  <span className="numeral text-3xl leading-none">{s.value.toLocaleString('en-GB')}</span>
                  <span className="serif text-[15px] text-ink-soft">{s.label}</span>
                </Link>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
