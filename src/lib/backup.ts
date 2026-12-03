import { BUCKETS, supabase } from './supabase';
import { downloadWithProgress, listUserFiles, removeFiles, uploadResumable, uploadSmall } from './storage';
import { slugify } from './format';
import type { Book, BookCollection, Bookmark, Collection, Note, ReadingActivity, ReadingProgress } from './types';

export interface BackupData {
  app: 'the-reading-room';
  version: 1;
  exported_at: string;
  includes_files: boolean;
  data: {
    books: Book[];
    reading_progress: ReadingProgress[];
    collections: Collection[];
    book_collections: BookCollection[];
    bookmarks: Bookmark[];
    notes: Note[];
    reading_activity: ReadingActivity[];
    preferences: Record<string, unknown>;
  };
}

async function all<T>(table: string): Promise<T[]> {
  const out: T[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await supabase.from(table).select('*').range(from, from + size - 1);
    if (error) throw error;
    out.push(...(data as T[]));
    if (!data || data.length < size) break;
  }
  return out;
}

export async function collectBackup(includesFiles: boolean): Promise<BackupData> {
  const { data: session } = await supabase.auth.getSession();
  const uid = session.session?.user.id;
  const [books, reading_progress, collections, book_collections, bookmarks, notes, reading_activity, profile] = await Promise.all([
    all<Book>('books'),
    all<ReadingProgress>('reading_progress'),
    all<Collection>('collections'),
    all<BookCollection>('book_collections'),
    all<Bookmark>('bookmarks'),
    all<Note>('notes'),
    all<ReadingActivity>('reading_activity'),
    supabase.from('profiles').select('preferences').eq('id', uid!).maybeSingle(),
  ]);
  return {
    app: 'the-reading-room',
    version: 1,
    exported_at: new Date().toISOString(),
    includes_files: includesFiles,
    data: {
      books, reading_progress, collections, book_collections, bookmarks, notes, reading_activity,
      preferences: (profile.data?.preferences as Record<string, unknown>) ?? {},
    },
  };
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const stamp = () => new Date().toISOString().slice(0, 10);

export async function exportMetadata() {
  const backup = await collectBackup(false);
  saveBlob(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }), `reading-room-metadata-${stamp()}.json`);
  return backup.data.books.length;
}

/** A ZIP with metadata.json plus every PDF and cover. Built in memory, so it suits personal-size libraries. */
export async function exportFull(onProgress: (label: string, fraction: number) => void) {
  const { default: JSZip } = await import('jszip');
  const backup = await collectBackup(true);
  const zip = new JSZip();
  zip.file('metadata.json', JSON.stringify(backup, null, 2));
  const books = backup.data.books;
  for (let i = 0; i < books.length; i++) {
    const b = books[i];
    onProgress(`Packing “${b.title}”`, i / books.length);
    const pdf = await downloadWithProgress(BUCKETS.books, b.pdf_storage_path);
    zip.file(`files/books/${b.id}.pdf`, pdf);
    if (b.cover_url) {
      const cover = await downloadWithProgress(BUCKETS.covers, b.cover_url).catch(() => null);
      if (cover) zip.file(`files/covers/${b.id}.jpg`, cover);
    }
  }
  onProgress('Compressing…', 0.98);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  saveBlob(blob, `reading-room-backup-${stamp()}.zip`);
  return books.length;
}

export interface RestoreSummary {
  booksCreated: number;
  booksMatched: number;
  booksSkipped: number;
  collections: number;
  notes: number;
  bookmarks: number;
}

/** Restore from a metadata .json or a full .zip backup. Never deletes anything; merges into the current library. */
export async function restoreBackup(file: File, onProgress: (label: string, fraction: number) => void): Promise<RestoreSummary> {
  const { data: session } = await supabase.auth.getSession();
  const uid = session.session?.user.id;
  if (!uid) throw new Error('Please sign in again.');

  let backup: BackupData;
  let zip: import('jszip') | null = null;
  if (/\.zip$/i.test(file.name)) {
    const { default: JSZip } = await import('jszip');
    zip = await JSZip.loadAsync(file);
    const meta = zip.file('metadata.json');
    if (!meta) throw new Error('This ZIP does not contain a Reading Room backup.');
    backup = JSON.parse(await meta.async('string'));
  } else {
    backup = JSON.parse(await file.text());
  }
  if (backup?.app !== 'the-reading-room' || !backup.data) throw new Error('This file is not a Reading Room backup.');
  const d = backup.data;
  const summary: RestoreSummary = { booksCreated: 0, booksMatched: 0, booksSkipped: 0, collections: 0, notes: 0, bookmarks: 0 };

  // 1. Collections — matched by name.
  onProgress('Restoring collections…', 0.02);
  const existingCols = await all<Collection>('collections');
  const colMap = new Map<string, string>();
  for (const c of d.collections ?? []) {
    const match = existingCols.find((e) => e.id === c.id || e.name.trim().toLowerCase() === c.name.trim().toLowerCase());
    if (match) colMap.set(c.id, match.id);
    else {
      const { data, error } = await supabase.from('collections').insert({ name: c.name, description: c.description }).select().single();
      if (!error && data) {
        colMap.set(c.id, (data as Collection).id);
        summary.collections++;
      }
    }
  }

  // 2. Books — matched by id, then by title + author; otherwise re-created from the ZIP.
  const existingBooks = await all<Book>('books');
  const bookMap = new Map<string, string>();
  const books = d.books ?? [];
  for (let i = 0; i < books.length; i++) {
    const b = books[i];
    onProgress(`Restoring “${b.title}”`, 0.05 + (i / Math.max(1, books.length)) * 0.8);
    const match =
      existingBooks.find((e) => e.id === b.id) ??
      existingBooks.find((e) => e.title.trim().toLowerCase() === b.title.trim().toLowerCase() && (e.author ?? '').toLowerCase() === (b.author ?? '').toLowerCase());
    if (match) {
      bookMap.set(b.id, match.id);
      summary.booksMatched++;
      continue;
    }
    const pdf = zip?.file(`files/books/${b.id}.pdf`);
    if (!pdf) {
      summary.booksSkipped++;
      continue;
    }
    const newId = crypto.randomUUID();
    const pdfPath = `${uid}/${newId}/${Date.now()}-${slugify(b.title)}.pdf`;
    const pdfBlob = new Blob([await pdf.async('arraybuffer')], { type: 'application/pdf' });
    await uploadResumable(BUCKETS.books, pdfPath, pdfBlob, 'application/pdf', () => undefined).promise;
    let coverPath: string | null = null;
    const cover = zip?.file(`files/covers/${b.id}.jpg`);
    if (cover) {
      coverPath = `${uid}/${newId}/cover-${Date.now()}.jpg`;
      await uploadSmall(BUCKETS.covers, coverPath, new Blob([await cover.async('arraybuffer')], { type: 'image/jpeg' })).catch(() => (coverPath = null));
    }
    const { error } = await supabase.from('books').insert({
      id: newId,
      title: b.title,
      author: b.author,
      description: b.description,
      isbn: b.isbn,
      published_year: b.published_year,
      favourite: b.favourite,
      total_pages: b.total_pages,
      file_size: pdfBlob.size,
      pdf_storage_path: pdfPath,
      cover_url: coverPath,
      created_at: b.created_at,
    });
    if (error) {
      await removeFiles(BUCKETS.books, [pdfPath]).catch(() => undefined);
      await removeFiles(BUCKETS.covers, [coverPath]).catch(() => undefined);
      summary.booksSkipped++;
      continue;
    }
    bookMap.set(b.id, newId);
    summary.booksCreated++;
  }

  onProgress('Restoring notes, bookmarks and progress…', 0.9);
  const mapBook = (id: string | null) => (id ? (bookMap.get(id) ?? null) : null);

  // 3. Collection membership.
  const links = (d.book_collections ?? [])
    .map((l) => ({ book_id: mapBook(l.book_id), collection_id: colMap.get(l.collection_id) }))
    .filter((l): l is { book_id: string; collection_id: string } => Boolean(l.book_id && l.collection_id));
  if (links.length) await supabase.from('book_collections').upsert(links, { onConflict: 'book_id,collection_id', ignoreDuplicates: true });

  // 4. Progress — through the same "newest position wins" function devices use.
  for (const p of d.reading_progress ?? []) {
    const bid = mapBook(p.book_id);
    if (!bid) continue;
    await supabase.rpc('sync_reading_progress', {
      p_book_id: bid,
      p_current_page: p.current_page,
      p_progress_percentage: p.progress_percentage,
      p_completed: p.completed,
      p_last_read_at: p.last_read_at,
    });
  }

  // 5. Bookmarks.
  const bms = (d.bookmarks ?? [])
    .map((b) => ({ book_id: mapBook(b.book_id), page_number: b.page_number, note: b.note, created_at: b.created_at }))
    .filter((b) => b.book_id);
  if (bms.length) {
    const { error } = await supabase.from('bookmarks').upsert(bms, { onConflict: 'user_id,book_id,page_number', ignoreDuplicates: true });
    if (!error) summary.bookmarks = bms.length;
  }

  // 6. Notes & journal (kept by id so restoring twice does not duplicate).
  const ns = (d.notes ?? [])
    .filter((n) => !n.book_id || mapBook(n.book_id))
    .map((n) => ({
      id: n.id, book_id: mapBook(n.book_id), page_number: n.book_id ? n.page_number : null, kind: n.kind, content: n.content,
      quote: n.quote, color: n.color, rects: n.rects, created_at: n.created_at,
    }));
  if (ns.length) {
    const { error } = await supabase.from('notes').upsert(ns, { onConflict: 'id', ignoreDuplicates: true });
    if (!error) summary.notes = ns.length;
  }

  // 7. Activity history.
  const acts = (d.reading_activity ?? [])
    .map((a) => ({ book_id: mapBook(a.book_id), activity_date: a.activity_date, pages_read: a.pages_read, seconds_read: a.seconds_read }))
    .filter((a) => a.book_id);
  if (acts.length) await supabase.from('reading_activity').upsert(acts, { onConflict: 'user_id,book_id,activity_date', ignoreDuplicates: true });

  onProgress('Done', 1);
  return summary;
}

/** Files in storage that no book record points to (left behind by interrupted operations). */
export async function findOrphanedFiles(userId: string, books: Pick<Book, 'pdf_storage_path' | 'cover_url'>[]) {
  const pdfs = new Set(books.map((b) => b.pdf_storage_path));
  const covers = new Set(books.map((b) => b.cover_url).filter(Boolean) as string[]);
  const [bookFiles, coverFiles] = await Promise.all([listUserFiles(BUCKETS.books, userId), listUserFiles(BUCKETS.covers, userId)]);
  return {
    pdfs: bookFiles.filter((f) => !pdfs.has(f.path)),
    covers: coverFiles.filter((f) => !covers.has(f.path)),
    usage: {
      pdfBytes: bookFiles.reduce((s, f) => s + f.size, 0),
      coverBytes: coverFiles.reduce((s, f) => s + f.size, 0),
    },
  };
}
