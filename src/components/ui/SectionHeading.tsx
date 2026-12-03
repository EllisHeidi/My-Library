import type { ReactNode } from 'react';

/** "No. 02 — Continue reading" style section header with a hairline rule. */
export function SectionHeading({ index, title, action, kicker }: { index?: number; title: ReactNode; action?: ReactNode; kicker?: string }) {
  return (
    <div className="mb-7 flex items-end justify-between gap-6 border-b border-line pb-4">
      <div className="flex items-baseline gap-5">
        {index !== undefined && <span className="numeral text-sm text-faint">{String(index).padStart(2, '0')}</span>}
        <div>
          {kicker && <p className="eyebrow mb-1.5">{kicker}</p>}
          <h2 className="display text-[1.9rem] sm:text-4xl">{title}</h2>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
