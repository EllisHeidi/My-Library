import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCoverUrl } from './BookCover';
import type { LibraryBook } from '@/lib/types';

/**
 * The bookshelf view: every book stands on a wooden shelf as a spine, coloured from its
 * cover. Thicker books are wider; a ribbon peeks out of the ones you're reading.
 * Tap a spine and the book is pulled from the shelf.
 */

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const BINDING_FALLBACKS = ['#672d3f', '#1f1e1d', '#a65d46', '#2a2f2b', '#e8e1d4', '#3a2a2a'];
const DARK_INK_BINDINGS = new Set([2, 4]); // light cloth → dark lettering (see --bind-N-ink)

function spineSize(book: LibraryBook, small: boolean) {
  const h = hash(book.id + book.title);
  const pages = book.total_pages || 120 + (h % 260);
  const width = Math.round(Math.min(58, Math.max(26, 20 + pages / 11)) * (small ? 0.82 : 1));
  const height = Math.round((176 + (h % 46)) * (small ? 0.8 : 1));
  return { width, height };
}

function Spine({ book, width, height, onPull, pulled }: { book: LibraryBook; width: number; height: number; onPull: () => void; pulled: boolean }) {
  const { url, failed } = useCoverUrl(book);
  const i = hash(book.title) % 6;
  const image = url && !failed;
  const style: CSSProperties = {
    width,
    height,
    background: image ? `url("${url}") left center / auto 100% no-repeat, var(--bind-${i}-bg, ${BINDING_FALLBACKS[i]})` : `var(--bind-${i}-bg, ${BINDING_FALLBACKS[i]})`,
    color: image ? '#fbf8f3' : `var(--bind-${i}-ink, ${DARK_INK_BINDINGS.has(i) ? '#171717' : '#f3efe8'})`,
  };
  const titleSize = Math.max(10, Math.min(14, width * 0.36));
  return (
    <button
      type="button"
      onClick={onPull}
      className={`shelf-spine ${pulled ? 'is-pulled' : ''}`}
      style={style}
      title={book.author ? `${book.title} — ${book.author}` : book.title}
      aria-label={`${book.title}${book.author ? ` by ${book.author}` : ''}`}
    >
      {/* rounded spine shading */}
      <span className="shelf-spine-shade" aria-hidden />
      <span className="shelf-spine-band top-[7%]" aria-hidden />
      <span className="shelf-spine-band bottom-[7%]" aria-hidden />
      <span
        className={`shelf-spine-title ${image ? 'on-image' : ''}`}
        style={{ fontSize: titleSize, maxHeight: height * 0.7 }}
      >
        {book.title}
      </span>
      {book.status === 'reading' && <span className="shelf-ribbon" aria-hidden />}
      {book.favourite && <span className="shelf-heart" aria-hidden>♥</span>}
    </button>
  );
}

export function Bookshelf({ books }: { books: LibraryBook[] }) {
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pulled, setPulled] = useState<string | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    setWidth(Math.floor(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);

  const small = width > 0 && width < 640;
  const gap = 3;
  const inset = small ? 14 : 28; // room for the shelf's side posts

  // Pack spines into shelves that fit the width.
  const rows = useMemo(() => {
    if (!width) return [];
    const usable = width - inset * 2;
    const out: { book: LibraryBook; width: number; height: number }[][] = [[]];
    let used = 0;
    for (const b of books) {
      const s = spineSize(b, small);
      if (used + s.width > usable && out[out.length - 1].length) {
        out.push([]);
        used = 0;
      }
      out[out.length - 1].push({ book: b, ...s });
      used += s.width + gap;
    }
    return out;
  }, [books, width, small, inset]);

  const pull = (id: string) => {
    if (pulled) return;
    setPulled(id);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(() => navigate(`/books/${id}`), reduce ? 0 : 380);
  };

  return (
    <div ref={ref} className="bookcase" style={{ ['--shelf-inset' as string]: `${inset}px` }}>
      {rows.map((row, r) => (
        <div key={r} className="shelf-row" style={{ animationDelay: `${Math.min(r, 6) * 70}ms` }}>
          <div className="shelf-books" style={{ gap }}>
            {row.map(({ book, width: w, height: h }) => (
              <Spine key={book.id} book={book} width={w} height={h} pulled={pulled === book.id} onPull={() => pull(book.id)} />
            ))}
            {r === rows.length - 1 && <span className="shelf-bookend" aria-hidden />}
          </div>
          <div className="shelf-plank" aria-hidden />
        </div>
      ))}
    </div>
  );
}
