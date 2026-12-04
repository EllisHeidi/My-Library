export function Wordmark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const big = size === 'lg';
  return (
    <span className="wordmark inline-flex flex-col leading-none select-none">
      <span className={`wordmark-the font-sans font-medium tracking-[0.42em] text-muted uppercase ${big ? 'text-xs' : 'text-[10.5px]'}`}>The</span>
      <span
        className={`display mt-1 ${big ? 'text-6xl sm:text-7xl' : size === 'sm' ? 'text-xl' : 'text-[1.7rem]'}`}
        style={{ fontVariationSettings: '"opsz" 72' }}
      >
        Reading <em className="text-wine-ink">Room</em>
      </span>
    </span>
  );
}
