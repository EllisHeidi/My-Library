import type { ReactNode } from 'react';

/** Large editorial page title used at the top of each section. */
export function PageHeader({ eyebrow, title, intro, actions }: { eyebrow: string; title: ReactNode; intro?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-10 animate-rise sm:mb-14">
      <p className="eyebrow mb-5 flex items-center gap-3">
        <span className="inline-block h-px w-8 bg-wine-ink" />
        {eyebrow}
      </p>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <h1 className="display text-5xl sm:text-6xl lg:text-7xl">{title}</h1>
          {intro && <p className="serif mt-5 max-w-xl text-lg leading-relaxed text-muted sm:text-xl">{intro}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
      </div>
    </header>
  );
}
