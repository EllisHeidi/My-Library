/**
 * Cover search through Open Library (openlibrary.org), a free public catalogue.
 * Only the search words you type are sent — never your files or account details —
 * and only when you press Search.
 */

export interface CoverResult {
  coverId: number;
  title: string;
  author: string | null;
  year: number | null;
}

interface SearchDoc {
  cover_i?: number;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
}

export async function searchCovers(query: string, signal?: AbortSignal): Promise<CoverResult[]> {
  const q = query.trim();
  if (!q) return [];
  const isbn = q.replace(/[-\s]/g, '');
  const param = /^(\d{9}[\dXx]|\d{13})$/.test(isbn) ? `isbn=${isbn}` : `q=${encodeURIComponent(q)}`;
  const res = await fetch(
    `https://openlibrary.org/search.json?${param}&fields=title,author_name,cover_i,first_publish_year&limit=40`,
    { signal },
  );
  if (!res.ok) throw new Error('The cover search is not responding right now. Please try again later.');
  const data = (await res.json()) as { docs?: SearchDoc[] };
  const seen = new Set<number>();
  const out: CoverResult[] = [];
  for (const d of data.docs ?? []) {
    if (!d.cover_i || seen.has(d.cover_i)) continue;
    seen.add(d.cover_i);
    out.push({ coverId: d.cover_i, title: d.title ?? '', author: d.author_name?.[0] ?? null, year: d.first_publish_year ?? null });
    if (out.length >= 24) break;
  }
  return out;
}

// default=false makes missing covers fail (404) instead of returning a blank placeholder.
export const coverThumbUrl = (id: number) => `https://covers.openlibrary.org/b/id/${id}-M.jpg?default=false`;

/** Download the large version of a cover as an image blob. */
export async function downloadCover(id: number): Promise<Blob> {
  const res = await fetch(`https://covers.openlibrary.org/b/id/${id}-L.jpg?default=false`);
  if (!res.ok) throw new Error('That cover could not be downloaded. Please try another.');
  const blob = await res.blob();
  // Open Library answers missing covers with a 1×1 placeholder.
  if (blob.size < 1000) throw new Error('That cover is not available in a larger size. Please try another.');
  return blob;
}
