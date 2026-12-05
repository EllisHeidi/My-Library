import { useEffect, useState } from 'react';
import { BUCKETS } from './supabase';
import { getSignedUrl } from './storage';
import { getOfflineCover } from './offline';

/**
 * Each cover's main colour, worked out on the device from a tiny copy of the image,
 * so books can be arranged in rainbow order. Results are remembered per cover.
 */

export type Rgb = [number, number, number];

interface CoverBook {
  id: string;
  cover_url: string | null;
}

const STORE = 'rr.coverColours';
const cache = new Map<string, Rgb | null>(
  (() => {
    try {
      return Object.entries(JSON.parse(localStorage.getItem(STORE) || '{}')) as [string, Rgb | null][];
    } catch {
      return [];
    }
  })(),
);
const jobs = new Map<string, Promise<Rgb | null>>();
const keyOf = (b: CoverBook) => `${b.id}:${b.cover_url}`;

function remember(key: string, c: Rgb | null) {
  cache.set(key, c);
  try {
    localStorage.setItem(STORE, JSON.stringify(Object.fromEntries([...cache].slice(-500))));
  } catch {
    /* storage full — kept for this visit only */
  }
}

/** The most common shade in the image, favouring colourful pixels over greys. */
function dominantColour(src: string): Promise<Rgb | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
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
        const d = ctx.getImageData(0, 0, w, h).data;
        const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
        for (let p = 0; p < d.length; p += 4) {
          const r = d[p], g = d[p + 1], b = d[p + 2];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const weight = 1 + (max ? (max - min) / max : 0) * 2.5;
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
        resolve(null); // the image couldn't be read
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function coverSource(book: CoverBook): Promise<{ src: string; revoke?: () => void } | null> {
  if (!book.cover_url) return null;
  const url = navigator.onLine ? await getSignedUrl(BUCKETS.covers, book.cover_url) : null;
  if (url) return { src: url };
  const blob = await getOfflineCover(book.id).catch(() => null);
  if (!blob) return null;
  const src = URL.createObjectURL(blob);
  return { src, revoke: () => URL.revokeObjectURL(src) };
}

function colourFor(book: CoverBook): Promise<Rgb | null> {
  const key = keyOf(book);
  if (cache.has(key)) return Promise.resolve(cache.get(key)!);
  let job = jobs.get(key);
  if (!job) {
    job = coverSource(book)
      .then(async (s) => {
        if (!s) return null;
        const c = await dominantColour(s.src);
        s.revoke?.();
        return c;
      })
      .catch(() => null)
      .then((c) => {
        // Don't remember a failure while offline — try again next time.
        if (c || navigator.onLine) remember(key, c);
        jobs.delete(key);
        return c;
      });
    jobs.set(key, job);
  }
  return job;
}

/**
 * Cover colours for a list of books, keyed by book id. Only works them out when
 * `enabled`; already-known colours are returned straight away.
 */
export function useCoverColours(books: CoverBook[], enabled: boolean) {
  const [colours, setColours] = useState<Map<string, Rgb | null>>(() => new Map());
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const known = new Map<string, Rgb | null>();
    const todo: CoverBook[] = [];
    for (const b of books) {
      if (!b.cover_url) known.set(b.id, null);
      else if (cache.has(keyOf(b))) known.set(b.id, cache.get(keyOf(b))!);
      else todo.push(b);
    }
    setColours(new Map(known));
    // A few at a time, updating the order in small batches as colours arrive.
    let flush: number | undefined;
    const queue = [...todo];
    const worker = async () => {
      while (live && queue.length) {
        const b = queue.shift()!;
        const c = await colourFor(b);
        if (!live) return;
        known.set(b.id, c);
        clearTimeout(flush);
        flush = window.setTimeout(() => live && setColours(new Map(known)), 120);
      }
    };
    for (let i = 0; i < 4; i++) void worker();
    return () => {
      live = false;
      clearTimeout(flush);
    };
  }, [books, enabled]);
  return colours;
}

/**
 * Where a colour belongs in rainbow order: colourful covers by hue (red → orange →
 * yellow → green → blue → purple → pink), then whites through greys to blacks, then
 * books without a cover picture.
 */
export function rainbowKey(c: Rgb | null | undefined): [number, number] {
  if (!c) return [3, 0];
  const [r, g, b] = c.map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  // How colourful it looks (cream and off-white count as white, near-black as black).
  const vivid = max ? (max - min) / max : 0;
  if (vivid < 0.2 || max < 0.16) return [2, -l]; // white → grey → black
  let h = 0;
  if (max === r) h = ((g - b) / (max - min)) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  h = (h * 60 + 360) % 360;
  return [1, (h + 18) % 360]; // start just before pure red so crimsons and reds sit together
}
