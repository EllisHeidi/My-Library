import { useEffect, useState } from 'react';
import { BUCKETS } from '@/lib/supabase';
import { getSignedUrl, peekSignedUrl } from '@/lib/storage';
import { getOfflineCover } from '@/lib/offline';

interface CoverBook {
  id: string;
  title: string;
  author: string | null;
  cover_url: string | null;
}

/** Resolve a private cover path to a displayable URL (signed, or the offline copy). */
export function useCoverUrl(book: Pick<CoverBook, 'id' | 'cover_url'>) {
  const [url, setUrl] = useState<string | null>(() => (book.cover_url ? peekSignedUrl(BUCKETS.covers, book.cover_url) : null));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    setFailed(false);
    if (!book.cover_url) {
      setUrl(null);
      return;
    }
    const cached = peekSignedUrl(BUCKETS.covers, book.cover_url);
    if (cached) {
      setUrl(cached);
      return;
    }
    const tryOffline = async () => {
      const blob = await getOfflineCover(book.id).catch(() => null);
      if (cancelled) return;
      if (blob) {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      } else setFailed(true);
    };
    if (!navigator.onLine) tryOffline();
    else
      getSignedUrl(BUCKETS.covers, book.cover_url).then((u) => {
        if (cancelled) return;
        if (u) setUrl(u);
        else tryOffline();
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [book.id, book.cover_url]);

  return { url, failed, onError: () => setFailed(true) };
}

// Typographic covers for books without artwork — a small, consistent set of bindings.
const BINDINGS = [
  { bg: '#672d3f', ink: '#f3efe8', rule: '#d48a9e' },
  { bg: '#1f1e1d', ink: '#f3efe8', rule: '#a65d46' },
  { bg: '#a65d46', ink: '#171717', rule: '#171717' },
  { bg: '#2a2f2b', ink: '#e8e2d6', rule: '#92908e' },
  { bg: '#e8e1d4', ink: '#171717', rule: '#672d3f' },
  { bg: '#3a2a2a', ink: '#f3efe8', rule: '#c97b62' },
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function TypographicCover({ title, author, compact }: { title: string; author: string | null; compact?: boolean }) {
  const i = hash(title) % BINDINGS.length;
  const d = BINDINGS[i];
  // Themes may re-bind the covers (see --bind-N-* in index.css).
  const b = { bg: `var(--bind-${i}-bg, ${d.bg})`, ink: `var(--bind-${i}-ink, ${d.ink})`, rule: `var(--bind-${i}-rule, ${d.rule})` };
  return (
    <div className="absolute inset-0 flex flex-col justify-between p-[9%]" style={{ background: b.bg, color: b.ink }}>
      <div className="h-px w-1/3" style={{ background: b.rule }} />
      <div>
        <p
          className="font-serif leading-[1.02] tracking-tight"
          style={{ fontSize: compact ? 'clamp(9px, 11cqw, 20px)' : 'clamp(12px, 12cqw, 34px)', fontVariationSettings: '"opsz" 60' }}
        >
          {title.length > 70 ? `${title.slice(0, 68)}…` : title}
        </p>
        {author && !compact && (
          <p className="mt-[8%] font-sans tracking-[0.18em] uppercase opacity-75" style={{ fontSize: 'clamp(6px, 4.2cqw, 11px)' }}>
            {author}
          </p>
        )}
      </div>
      <p className="font-serif italic opacity-50" style={{ fontSize: 'clamp(6px, 5cqw, 12px)' }}>
        The Reading Room
      </p>
    </div>
  );
}

interface BookCoverProps {
  book: CoverBook;
  className?: string;
  compact?: boolean;
  eager?: boolean;
}

/** The physical book: 2:3, spine shading, soft shadow. */
export function BookCover({ book, className = '', compact, eager }: BookCoverProps) {
  const { url, failed, onError } = useCoverUrl(book);
  const [loaded, setLoaded] = useState(false);
  const showImage = url && !failed;
  return (
    <div className={`cover aspect-[2/3] w-full [container-type:inline-size] ${className}`}>
      {(!showImage || !loaded) && <TypographicCover title={book.title} author={book.author} compact={compact} />}
      {showImage && (
        <img
          src={url}
          alt={`Cover of ${book.title}`}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={onError}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </div>
  );
}
