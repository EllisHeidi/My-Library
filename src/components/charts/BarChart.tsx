import { useState } from 'react';

export interface Bar {
  key: string;
  label: string; // axis label (may be empty to skip)
  value: number;
  detail: string; // tooltip text
}

/**
 * Single-series bar chart: thin rust bars on a recessive baseline, rounded data
 * ends, a tooltip on hover/focus, and a visually-hidden table for screen readers.
 */
export function BarChart({ bars, height = 160, unit, caption }: { bars: Bar[]; height?: number; unit: string; caption: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...bars.map((b) => b.value));
  const a = active !== null ? bars[active] : null;

  return (
    <figure className="relative">
      <div className="relative flex items-end gap-[2px]" style={{ height }} onMouseLeave={() => setActive(null)}>
        {/* quiet gridline at the max */}
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-line" />
        <span className="numeral pointer-events-none absolute -top-5 right-0 text-[11.5px] text-faint">
          {max.toLocaleString('en-GB')} {unit}
        </span>
        {bars.map((b, i) => {
          const h = b.value ? Math.max(3, (b.value / max) * height) : 0;
          return (
            <button
              key={b.key}
              type="button"
              className="group relative flex h-full flex-1 items-end justify-center focus-visible:outline-none"
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              aria-label={b.detail}
            >
              <span
                className={`block w-full max-w-[22px] rounded-t-[4px] transition-colors duration-200 ${
                  active === i ? 'bg-ink' : 'bg-rust-ink'
                }`}
                style={{ height: h, opacity: b.value ? 1 : 0 }}
              />
              {!b.value && <span className="absolute bottom-0 h-px w-full max-w-[22px] bg-line-strong" />}
            </button>
          );
        })}
        {a && active !== null && (
          <div
            className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full border border-line-strong bg-surface px-3 py-2 text-xs whitespace-nowrap shadow-xl"
            style={{ left: `${((active + 0.5) / bars.length) * 100}%` }}
          >
            {a.detail}
          </div>
        )}
      </div>
      <div className="mt-2 flex gap-[2px] border-t border-line-strong pt-2">
        {bars.map((b) => (
          <span key={b.key} className="flex-1 text-center text-[11.5px] text-faint">
            {b.label}
          </span>
        ))}
      </div>
      <figcaption className="sr-only">{caption}</figcaption>
      <div className="sr-only"><table>
        <caption>{caption}</caption>
        <tbody>
          {bars.map((b) => (
            <tr key={b.key}>
              <th scope="row">{b.key}</th>
              <td>{b.value} {unit}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </figure>
  );
}
