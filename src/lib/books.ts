import { BUCKETS, supabase } from './supabase';
import { removeFiles, uploadResumable, uploadSmall, type UploadHandle } from './storage';
import { openPdf, renderPageToBlob, validatePdfFile } from './pdf';
import { slugify } from './format';
import { removeOfflineFile } from './offline';
import type { Book } from './types';

export function pdfPathFor(userId: string, bookId: string, title: string) {
  return `${userId}/${bookId}/${Date.now()}-${slugify(title)}.pdf`;
}

export function coverPathFor(userId: string, bookId: string) {
  return `${userId}/${bookId}/cover-${Date.now()}.jpg`;
}

/** Upload a new cover and return its storage path. The old cover is removed. */
export async function replaceCover(book: Pick<Book, 'id' | 'user_id' | 'cover_url'>, blob: Blob): Promise<string> {
  const path = coverPathFor(book.user_id, book.id);
  await uploadSmall(BUCKETS.covers, path, blob, blob.type || 'image/jpeg');
  if (book.cover_url) await removeFiles(BUCKETS.covers, [book.cover_url]).catch(() => undefined);
  return path;
}

/** Make a cover from a page of the stored PDF (page 1 unless told otherwise). */
export async function coverFromPdfBlob(pdf: Blob, pageNumber = 1): Promise<Blob> {
  const doc = await openPdf({ data: await pdf.arrayBuffer() }).promise;
  try {
    return await renderPageToBlob(doc, Math.min(Math.max(1, pageNumber), doc.numPages), 720);
  } finally {
    await doc.loadingTask.destroy();
  }
}

/**
 * Replace a book's PDF: upload the new file under a new path, point the record at
 * it, then delete the old file. If any step fails, whatever was uploaded is removed
 * again so storage and database never drift apart.
 */
export function replaceBookPdf(
  book: Book,
  file: File,
  onProgress: (f: number) => void,
): { handle: Pick<UploadHandle, 'abort'>; promise: Promise<Book> } {
  let inner: UploadHandle | null = null;
  let aborted = false;
  const promise = (async () => {
    const invalid = await validatePdfFile(file);
    if (invalid) throw new Error(invalid);
    const doc = await openPdf({ data: await file.arrayBuffer() }).promise;
    const totalPages = doc.numPages;
    await doc.loadingTask.destroy();
    if (aborted) throw new DOMException('Cancelled', 'AbortError');

    const newPath = pdfPathFor(book.user_id, book.id, book.title);
    inner = uploadResumable(BUCKETS.books, newPath, file, 'application/pdf', onProgress);
    await inner.promise;

    const { data, error } = await supabase
      .from('books')
      .update({ pdf_storage_path: newPath, file_size: file.size, total_pages: totalPages })
      .eq('id', book.id)
      .select()
      .single();
    if (error) {
      await removeFiles(BUCKETS.books, [newPath]).catch(() => undefined);
      throw error;
    }
    await removeFiles(BUCKETS.books, [book.pdf_storage_path]).catch((e) => console.warn('Old PDF not removed', e));
    // A downloaded copy of the old file would now be stale.
    await removeOfflineFile(book.id).catch(() => undefined);
    return data as Book;
  })();
  return {
    handle: {
      abort: () => {
        aborted = true;
        inner?.abort();
      },
    },
    promise,
  };
}
