/** Hairline progress: rust on a faint rule. */
export function ProgressLine({ value, className = '', thick }: { value: number; className?: string; thick?: boolean }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`relative w-full overflow-hidden bg-line-strong ${thick ? 'h-[3px]' : 'h-px'} ${className}`}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="absolute inset-y-0 left-0 bg-rust transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }} />
    </div>
  );
}
