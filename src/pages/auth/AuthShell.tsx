import type { ReactNode } from 'react';
import { Wordmark } from '@/components/layout/Wordmark';

/** Split editorial layout shared by the sign-in screens. */
export function AuthShell({ children }: { children: ReactNode }) {
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.15fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden border-r border-line p-14 lg:flex">
        <div className="flex items-center justify-between">
          <p className="eyebrow">Private collection</p>
          <p className="eyebrow">{today}</p>
        </div>
        <div className="animate-rise">
          <Wordmark size="lg" />
          <div className="mt-16 max-w-lg border-l border-wine-ink pl-6">
            <p className="serif text-2xl leading-snug text-ink-soft italic">
              “I have always imagined that Paradise will be a kind of library.”
            </p>
            <p className="eyebrow mt-4">Jorge Luis Borges</p>
          </div>
        </div>
        <p className="text-xs text-faint">Admission by key only.</p>
        {/* A quiet stack of spines, purely decorative */}
        <div aria-hidden className="pointer-events-none absolute right-10 bottom-0 flex items-end gap-[3px] opacity-60">
          {[62, 78, 54, 88, 70, 96, 58, 74, 84, 66].map((h, i) => (
            <span
              key={i}
              className="block w-[14px] border-t border-line-strong"
              style={{
                height: `${h * 2.2}px`,
                background: `var(--bind-${i % 5}-bg, ${['#672d3f', '#1f1e1d', '#a65d46', '#2a2f2b', '#171717'][i % 5]})`,
                opacity: 0.55 + (i % 3) * 0.15,
              }}
            />
          ))}
        </div>
      </section>
      <section className="flex flex-col justify-center px-6 py-16 safe-top sm:px-14">
        <div className="mx-auto w-full max-w-sm animate-rise">
          <div className="mb-14 lg:hidden">
            <Wordmark />
          </div>
          {children}
        </div>
      </section>
    </div>
  );
}
