import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useLibrary } from '@/contexts/LibraryContext';
import { PageHeader } from '@/components/ui/PageHeader';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { BookCover } from '@/components/books/BookCover';
import { BarChart } from '@/components/charts/BarChart';
import { Heatmap } from '@/components/charts/Heatmap';
import { byDay, streak, useActivity } from '@/hooks/useActivity';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { pagesRead } from './HomePage';
import { formatDate, formatDuration, localDateKey } from '@/lib/format';

export default function StatisticsPage() {
  useDocumentTitle('Statistics');
  const { books, byId } = useLibrary();
  const { rows } = useActivity(365);
  const days = useMemo(() => byDay(rows), [rows]);

  const finished = useMemo(
    () =>
      books
        .filter((b) => b.status === 'finished')
        .sort((a, b) => +new Date(b.progress?.completed_at ?? b.progress?.last_read_at ?? 0) - +new Date(a.progress?.completed_at ?? a.progress?.last_read_at ?? 0)),
    [books],
  );
  const totalSeconds = rows.reduce((s, r) => s + r.seconds_read, 0);
  const activeDays = [...days.values()].filter((d) => d.pages > 0 || d.seconds >= 60).length;

  const longestStreak = useMemo(() => {
    const keys = [...days.entries()].filter(([, v]) => v.pages > 0 || v.seconds >= 60).map(([k]) => k).sort();
    let best = 0;
    let run = 0;
    let prev: Date | null = null;
    for (const k of keys) {
      const d = new Date(k + 'T12:00');
      run = prev && Math.round((+d - +prev) / 86_400_000) === 1 ? run + 1 : 1;
      best = Math.max(best, run);
      prev = d;
    }
    return best;
  }, [days]);

  // Pages per week, last 12 weeks (weeks start Monday).
  const weekly = useMemo(() => {
    const out: { key: string; label: string; value: number; detail: string }[] = [];
    const start = new Date();
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - 7 * 11);
    for (let w = 0; w < 12; w++) {
      let total = 0;
      const d = new Date(start);
      d.setDate(start.getDate() + w * 7);
      const weekStart = new Date(d);
      for (let i = 0; i < 7; i++) {
        total += days.get(localDateKey(d))?.pages ?? 0;
        d.setDate(d.getDate() + 1);
      }
      const label = weekStart.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      out.push({ key: localDateKey(weekStart), label: w % 2 === 0 ? label : '', value: total, detail: `Week of ${label} · ${total} pages` });
    }
    return out;
  }, [days]);

  // Books finished per month, last 12 months.
  const monthly = useMemo(() => {
    const out: { key: string; label: string; value: number; detail: string }[] = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const m = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const count = finished.filter((b) => {
        const at = b.progress?.completed_at ?? b.progress?.last_read_at;
        if (!at) return false;
        const d = new Date(at);
        return d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth();
      }).length;
      const name = m.toLocaleDateString('en-GB', { month: 'short' });
      out.push({ key: `${m.getFullYear()}-${m.getMonth()}`, label: name[0], value: count, detail: `${m.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })} · ${count} ${count === 1 ? 'book' : 'books'} finished` });
    }
    return out;
  }, [finished]);

  // Reading history: most recent days with their books.
  const history = useMemo(() => {
    const m = new Map<string, { book_id: string; pages: number; seconds: number }[]>();
    for (const r of rows) {
      if (!m.has(r.activity_date)) m.set(r.activity_date, []);
      m.get(r.activity_date)!.push({ book_id: r.book_id, pages: r.pages_read, seconds: r.seconds_read });
    }
    return [...m.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 14);
  }, [rows]);

  const figures = [
    { label: 'Books in the library', value: books.length.toLocaleString('en-GB') },
    { label: 'Books completed', value: finished.length.toLocaleString('en-GB') },
    { label: 'Currently reading', value: books.filter((b) => b.status === 'reading').length.toLocaleString('en-GB') },
    { label: 'Pages read', value: pagesRead(books).toLocaleString('en-GB') },
    { label: 'Time reading · 12 mo.', value: formatDuration(totalSeconds) },
    { label: 'Current streak', value: `${streak(days)} d` },
    { label: 'Longest streak', value: `${longestStreak} d` },
    { label: 'Days with reading', value: activeDays.toLocaleString('en-GB') },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="The ledger"
        title={
          <>
            Reading <em className="text-wine-ink">Statistics</em>
          </>
        }
        intro="A quiet record of the time you have spent between the covers."
      />

      <section className="mb-20 grid grid-cols-2 border-t border-l border-line sm:grid-cols-4">
        {figures.map((f) => (
          <div key={f.label} className="border-r border-b border-line px-5 py-7">
            <p className="numeral text-4xl sm:text-5xl">{f.value}</p>
            <p className="eyebrow mt-3 !text-[11.5px]">{f.label}</p>
          </div>
        ))}
      </section>

      <section className="mb-20">
        <SectionHeading index={1} kicker="Every day you opened a book" title="Reading activity" />
        <Heatmap days={days} weeks={52} />
      </section>

      <div className="mb-20 grid gap-16 lg:grid-cols-2">
        <section>
          <SectionHeading index={2} kicker="Last twelve weeks" title="Pages per week" />
          <div className="pt-6">
            <BarChart bars={weekly} unit="pp." caption="Pages read per week over the last twelve weeks" height={180} />
          </div>
        </section>
        <section>
          <SectionHeading index={3} kicker="Last twelve months" title="Books finished" />
          <div className="pt-6">
            <BarChart bars={monthly} unit="books" caption="Books finished per month over the last twelve months" height={180} />
          </div>
        </section>
      </div>

      <div className="grid gap-16 lg:grid-cols-[1.3fr_1fr]">
        <section>
          <SectionHeading index={4} kicker="Read to the last page" title="Recently completed" />
          {finished.length ? (
            <div className="grid grid-cols-3 gap-6 sm:grid-cols-4">
              {finished.slice(0, 8).map((b) => (
                <Link key={b.id} to={`/books/${b.id}`} className="group">
                  <div className="book-lift">
                    <BookCover book={b} />
                  </div>
                  <p className="serif mt-3 line-clamp-2 text-sm leading-snug">{b.title}</p>
                  <p className="mt-1 text-[12.5px] text-faint">{formatDate(b.progress?.completed_at ?? b.progress?.last_read_at, { month: 'short', year: 'numeric' })}</p>
                </Link>
              ))}
            </div>
          ) : (
            <p className="serif text-lg text-muted">Finished books will be listed here.</p>
          )}
        </section>

        <section>
          <SectionHeading index={5} kicker="Day by day" title="Reading history" />
          {history.length ? (
            <ol>
              {history.map(([date, items]) => (
                <li key={date} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-4 border-b border-line py-4">
                  <p className="text-xs text-muted">{formatDate(date + 'T12:00', { weekday: 'short', day: 'numeric', month: 'short' })}</p>
                  <ul className="min-w-0 space-y-1.5">
                    {items.map((it) => {
                      const b = byId.get(it.book_id);
                      return (
                        <li key={it.book_id} className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="serif truncate">{b?.title ?? 'A removed book'}</span>
                          <span className="numeral shrink-0 text-xs text-muted">
                            {it.pages} pp.{it.seconds >= 60 ? ` · ${Math.round(it.seconds / 60)} min` : ''}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ol>
          ) : (
            <p className="serif text-lg text-muted">Your reading sessions will be recorded here as you read.</p>
          )}
        </section>
      </div>
    </div>
  );
}
