import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCoverUrl } from './BookCover';
import type { LibraryBook } from '@/lib/types';

/**
 * The bookshelf view: every book stands on a wooden shelf as a spine in its cover's
 * main colour. Thicker books are wider; a ribbon peeks out of the ones you're reading.
 * Tap a spine and the book is pulled from the shelf.
 */

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const BINDING_FALLBACKS = ['#672d3f', '#1f1e1d', '#a65d46', '#2a2f2b', '#e8e1d4', '#3a2a2a'];
const DARK_INK_BINDINGS = new Set([2, 4]); // light cloth → dark lettering (see --bind-N-ink)

// ------------------------------------------------------------------ cover colours
type Rgb = [number, number, number];
const COLOUR_STORE = 'rr.spineColours';
const colourCache = new Map<string, Rgb | null>(
  (() => {
    try {
      return Object.entries(JSON.parse(localStorage.getItem(COLOUR_STORE) || '{}')) as [string, Rgb | null][];
    } catch {
      return [];
    }
  })(),
);
const pending = new Map<string, Promise<Rgb | null>>();

function rememberColour(key: string, c: Rgb | null) {
  colourCache.set(key, c);
  try {
    localStorage.setItem(COLOUR_STORE, JSON.stringify(Object.fromEntries([...colourCache].slice(-400))));
  } catch {
    /* storage full — the colour is still kept for this visit */
  }
}

/** The cover's dominant colour: the most common shade, favouring colourful pixels. */
function dominantColour(url: string): Promise<Rgb | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const w = 24;
        const h = 36;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
        for (let p = 0; p < data.length; p += 4) {
          const r = data[p], g = data[p + 1], b = data[p + 2];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const sat = max ? (max - min) / max : 0;
          const weight = 1 + sat * 2.5;
          const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
          const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
          bin.n += weight;
          bin.r += r * weight;
          bin.g += g * weight;
          bin.b += b * weight;
          bins.set(key, bin);
        }
        let best: { n: number; r: number; g: number; b: number } | null = null;
        for (const bin of bins.values()) if (!best || bin.n > best.n) best = bin;
        resolve(best ? [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)] : null);
      } catch {
        resolve(null); // the image wasn't allowed to be read — use a cloth binding instead
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function useSpineColour(key: string | null, url: string | null): Rgb | null | undefined {
  const [colour, setColour] = useState<Rgb | null | undefined>(() => (key ? colourCache.get(key) : null));
  useEffect(() => {
    if (!key || !url) return setColour(null);
    if (colourCache.has(key)) return setColour(colourCache.get(key));
    let live = true;
    let job = pending.get(key);
    if (!job) {
      job = dominantColour(url).then((c) => {
        rememberColour(key, c);
        pending.delete(key);
        return c;
      });
      pending.set(key, job);
    }
    job.then((c) => live && setColour(c));
    return () => {
      live = false;
    };
  }, [key, url]);
  return colour;
}

const luminance = ([r, g, b]: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

// ------------------------------------------------------------------ spines
/** What fits on a spine: the main title, without its subtitle or series note. */
function spineTitle(title: string) {
  const main = title.split(/\s*[:—–]\s+|\s*\(/)[0].trim();
  return main.length >= 3 ? main : title;
}

function surname(author: string | null) {
  const first = (author || '').split(/[,;&]| and /)[0].trim();
  if (!first) return '';
  const parts = first.split(/\s+/);
  return parts[parts.length - 1];
}

function spineSize(book: LibraryBook, small: boolean) {
  const h = hash(book.id + book.title);
  const pages = book.total_pages || 140 + (h % 260);
  const width = Math.round(Math.min(64, Math.max(32, 24 + pages / 10)) * (small ? 0.85 : 1));
  const height = Math.round((182 + (h % 40)) * (small ? 0.82 : 1));
  return { width, height };
}

function Spine({ book, width, height, onPull, pulled }: { book: LibraryBook; width: number; height: number; onPull: () => void; pulled: boolean }) {
  const { url, failed } = useCoverUrl(book);
  const image = url && !failed ? url : null;
  const colour = useSpineColour(book.cover_url ? `${book.id}:${book.cover_url}` : null, image);
  const i = hash(book.title) % 6;

  let background: string;
  let ink: string;
  if (colour) {
    background = `rgb(${colour.join(' ')})`;
    ink = luminance(colour) > 0.6 ? '#1c1a18' : '#fbf8f3';
  } else {
    background = `var(--bind-${i}-bg, ${BINDING_FALLBACKS[i]})`;
    ink = `var(--bind-${i}-ink, ${DARK_INK_BINDINGS.has(i) ? '#171717' : '#f3efe8'})`;
  }

  const titleSize = Math.round(Math.max(11, Math.min(15, width * 0.3)));
  const lineHeight = Math.round(titleSize * 1.15);
  const lines = width >= 46 ? 2 : 1;
  const authorSize = Math.max(8, Math.round(titleSize * 0.62));
  const last = width >= 38 ? surname(book.author) : '';
  // Only print the author if the whole surname fits at the foot of the spine.
  const author = last && last.length * authorSize * 0.78 <= height * 0.2 ? last : '';
  const style: CSSProperties = { width, height, background, color: ink };

  return (
    <button
      type="button"
      onClick={onPull}
      className={`shelf-spine ${pulled ? 'is-pulled' : ''}`}
      style={style}
      title={book.author ? `${book.title} — ${book.author}` : book.title}
      aria-label={`${book.title}${book.author ? ` by ${book.author}` : ''}`}
    >
      {/* rounded spine shading and the two gilt bands */}
      <span className="shelf-spine-shade" aria-hidden />
      <span className="shelf-spine-band top-[6%]" aria-hidden />
      <span className="shelf-spine-band bottom-[6%]" aria-hidden />
      <span className="shelf-spine-text" style={{ top: '11%', bottom: author ? '31%' : '11%' }}>
        <span className="shelf-spine-title" style={{ fontSize: titleSize, lineHeight: `${lineHeight}px`, maxWidth: lines * lineHeight }}>
          {spineTitle(book.title)}
        </span>
      </span>
      {author && (
        <span className="shelf-spine-author" style={{ fontSize: authorSize }}>
          {author}
        </span>
      )}
      {book.status === 'reading' && <span className="shelf-ribbon" aria-hidden />}
      {book.favourite && (
        <span className="shelf-heart" aria-hidden>
          ♥
        </span>
      )}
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

  // Fill each shelf, then even out the last two so no shelf is left with a lonely
  // book or two at the end.
  const rows = useMemo(() => {
    if (!width) return [];
    const usable = width - inset * 2 - 46; // leave room for the bookend
    type Sized = { book: LibraryBook; width: number; height: number };
    const span = (row: Sized[]) => row.reduce((t, s) => t + s.width + gap, 0);
    const out: Sized[][] = [[]];
    for (const b of books) {
      const s = { book: b, ...spineSize(b, small) };
      if (out[out.length - 1].length && span(out[out.length - 1]) + s.width > usable) out.push([]);
      out[out.length - 1].push(s);
    }
    if (out.length > 1) {
      const prev = out[out.length - 2];
      const lastRow = out[out.length - 1];
      while (prev.length > 1 && span(lastRow) < span(prev) - prev[prev.length - 1].width * 1.5) lastRow.unshift(prev.pop()!);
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
            <span className="shelf-bookend" aria-hidden />
          </div>
          <div className="shelf-plank" aria-hidden />
        </div>
      ))}
    </div>
  );
}
