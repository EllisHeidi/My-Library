import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

type Tone = 'neutral' | 'success' | 'error';
interface Toast {
  id: number;
  message: string;
  tone: Tone;
  action?: { label: string; onClick: () => void };
}

interface ToastApi {
  toast: (message: string, opts?: { tone?: Tone; action?: Toast['action']; duration?: number }) => void;
  error: (message: string) => void;
  success: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);
let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback<ToastApi['toast']>(
    (message, opts = {}) => {
      const id = nextId++;
      setToasts((t) => [...t.slice(-3), { id, message, tone: opts.tone ?? 'neutral', action: opts.action }]);
      window.setTimeout(() => dismiss(id), opts.duration ?? (opts.tone === 'error' ? 7000 : 4000));
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      toast,
      error: (m) => toast(m, { tone: 'error' }),
      success: (m) => toast(m, { tone: 'success' }),
    }),
    [toast],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[90] flex flex-col items-center gap-2 p-4 safe-bottom sm:items-end sm:p-6"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex w-full max-w-sm animate-rise items-start gap-3 border border-line-strong bg-surface px-4 py-3 text-sm shadow-2xl"
          >
            <span
              className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                t.tone === 'error' ? 'bg-danger' : t.tone === 'success' ? 'bg-success' : 'bg-rust'
              }`}
            />
            <p className="flex-1 leading-relaxed text-ink-soft">{t.message}</p>
            {t.action && (
              <button
                className="text-xs font-medium tracking-wide text-rust-ink uppercase hover:text-ink"
                onClick={() => {
                  t.action!.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
            <button aria-label="Dismiss" className="text-faint hover:text-ink" onClick={() => dismiss(t.id)}>
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
