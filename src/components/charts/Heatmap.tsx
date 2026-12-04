import { useMemo, useState } from 'react';
import { localDateKey } from '@/lib/format';

/**
 * Calendar of reading days. One hue (rust), lighter → darker by pages read.
 * Weeks run left to right, Monday at the top.
 */
export function Heatmap({ days, weeks = 26 }: { days: Map<string, { pages: number; seconds: number }>; weeks?: number }) {
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null);

  const { cols, max, months } = useMemo(() => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - (weeks * 7 - 1));
    // Align to Monday.
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const cols: { key: string; date: Date; future: boolean }[][] = [];
    const months: { col: number; label: string }[] = [];
    const d = new Date(start);
    let max = 1;
    while (d <= end || cols[cols.length - 1]?.length < 7) {
      if (!cols.length || cols[cols.length - 1].length === 7) {
        cols.push([]);
        if (d.getDate() <= 7) months.push({ col: cols.length - 1, label: d.toLocaleDateString('en-GB', { month: 'short' }) });
      }
      const key = localDateKey(d);
      max = Math.max(max, days.get(key)?.pages ?? 0);
      cols[cols.length - 1].push({ key, date: new Date(d), future: d > end });
      d.setDate(d.getDate() + 1);
    }
    return { cols, max, months };
  }, [days, weeks]);

  const level = (pages: number) => (pages <= 0 ? 0 : Math.min(4, Math.ceil((pages / max) * 4)));
  const fill = ['var(--line)', 'color-mix(in oklab, var(--rust-ink) 30%, var(--canvas))', 'color-mix(in oklab, var(--rust-ink) 55%, var(--canvas))', 'color-mix(in oklab, var(--rust-ink) 80%, var(--canvas))', 'var(--rust-ink)'];
  const hv = hover ? days.get(hover.key) : null;

  return (
    <div className="relative">
      <div className="scroll-x pb-2">
        <div className="min-w-[640px]">
          <div className="relative mb-2 h-3 text-[11.5px] text-faint">
            {months.map((m) => (
              <span key={m.col} className="absolute" style={{ left: `${(m.col / cols.length) * 100}%` }}>
                {m.label}
              </span>
            ))}
          </div>
          <div className="flex w-full gap-[3px]" onMouseLeave={() => setHover(null)}>
            {cols.map((col, ci) => (
              <div key={ci} className="flex min-w-0 flex-1 flex-col gap-[3px]">
                {col.map((c) => {
                  const pages = days.get(c.key)?.pages ?? 0;
                  return (
                    <span
                      key={c.key}
                      className="block aspect-square w-full rounded-[2px]"
                      style={{ background: c.future ? 'transparent' : fill[level(pages)] }}
                      onMouseEnter={(e) => {
                        const r = (e.target as HTMLElement).getBoundingClientRect();
                        const p = (e.currentTarget.closest('.relative') as HTMLElement).getBoundingClientRect();
                        setHover({ key: c.key, x: r.left - p.left + 6, y: r.top - p.top });
                      }}
                      aria-label={`${c.date.toDateString()}: ${pages} pages`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-end gap-1.5 text-[11.5px] text-faint">
        Less {fill.map((f, i) => <span key={i} className="h-2.5 w-2.5 rounded-[2px]" style={{ background: f }} />)} More
      </div>
      {hover && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full border border-line-strong bg-surface px-3 py-2 text-xs whitespace-nowrap shadow-xl"
          style={{ left: hover.x, top: hover.y - 6 }}
        >
          <span className="text-muted">{new Date(hover.key + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
          {' · '}
          {hv?.pages ?? 0} pages{hv && hv.seconds >= 60 ? ` · ${Math.round(hv.seconds / 60)} min` : ''}
        </div>
      )}
    </div>
  );
}
