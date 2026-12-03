import type { ReactNode } from 'react';

export function EmptyState({ title, body, action, mark = '§' }: { title: string; body?: ReactNode; action?: ReactNode; mark?: string }) {
  return (
    <div className="flex flex-col items-center border border-dashed border-line-strong px-6 py-16 text-center sm:py-20">
      <span className="display mb-4 text-5xl text-wine-ink italic">{mark}</span>
      <h3 className="display mb-3 text-3xl">{title}</h3>
      {body && <p className="serif mb-8 max-w-md text-lg leading-relaxed text-muted">{body}</p>}
      {action}
    </div>
  );
}
