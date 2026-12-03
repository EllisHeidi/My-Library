import { useEffect, useRef, useState } from 'react';
import { FileUp, ImagePlus, RefreshCw } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Spinner } from '../ui/Spinner';
import { ProgressLine } from '../ui/ProgressLine';
import { CollectionPicker } from './CollectionPicker';
import { BookCover } from './BookCover';
import { useLibrary } from '@/contexts/LibraryContext';
import { useToast } from '@/contexts/ToastContext';
import { BUCKETS, errorMessage, MAX_UPLOAD_MB } from '@/lib/supabase';
import { normaliseCoverImage, validateImageFile } from '@/lib/images';
import { downloadWithProgress } from '@/lib/storage';
import { getOfflineFile } from '@/lib/offline';
import type { LibraryBook } from '@/lib/types';

export function EditBookDialog({ book, open, onClose }: { book: LibraryBook; open: boolean; onClose: () => void }) {
  const { updateBook, setBookCollections, setBookLocal } = useLibrary();
  const { error, success } = useToast();
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author ?? '');
  const [description, setDescription] = useState(book.description ?? '');
  const [isbn, setIsbn] = useState(book.isbn ?? '');
  const [year, setYear] = useState(book.published_year ? String(book.published_year) : '');
  const [collectionIds, setCollectionIds] = useState(book.collectionIds);
  const [busy, setBusy] = useState<string | null>(null);
  const [pdfProgress, setPdfProgress] = useState<number | null>(null);
  const abortRef = useRef<() => void>(undefined);
  const coverInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(book.title);
    setAuthor(book.author ?? '');
    setDescription(book.description ?? '');
    setIsbn(book.isbn ?? '');
    setYear(book.published_year ? String(book.published_year) : '');
    setCollectionIds(book.collectionIds);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!title.trim()) return error('A book needs a title.');
    if (isbn && !/^[0-9Xx\- ]{10,17}$/.test(isbn)) return error('That ISBN does not look right (10 or 13 digits).');
    const y = year ? parseInt(year, 10) : null;
    if (y !== null && (y < 0 || y > 2100)) return error('Please enter a valid year.');
    setBusy('save');
    try {
      await updateBook(book.id, {
        title: title.trim(),
        author: author.trim() || null,
        description: description.trim() || null,
        isbn: isbn.trim() || null,
        published_year: y,
      });
      await setBookCollections(book.id, collectionIds);
      success('Details saved.');
      onClose();
    } catch (e) {
      error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const changeCover = async (blob: Blob) => {
    setBusy('cover');
    try {
      const { replaceCover } = await import('@/lib/books');
      const path = await replaceCover(book, blob);
      await updateBook(book.id, { cover_url: path });
      success('Cover updated.');
    } catch (e) {
      error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const regenerateCover = async () => {
    setBusy('regen');
    try {
      const { coverFromPdfBlob } = await import('@/lib/books');
      const local = await getOfflineFile(book.id);
      const pdf = local?.blob ?? (await downloadWithProgress(BUCKETS.books, book.pdf_storage_path));
      await changeCover(await coverFromPdfBlob(pdf));
    } catch (e) {
      error(errorMessage(e));
      setBusy(null);
    }
  };

  const replacePdf = async (file: File) => {
    setBusy('pdf');
    setPdfProgress(0);
    try {
      const { replaceBookPdf } = await import('@/lib/books');
      const { handle, promise } = replaceBookPdf(book, file, setPdfProgress);
      abortRef.current = handle.abort;
      const updated = await promise;
      setBookLocal(updated);
      success('PDF replaced. Your reading position and notes were kept.');
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') error(errorMessage(e));
    } finally {
      setBusy(null);
      setPdfProgress(null);
      abortRef.current = undefined;
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={busy === 'pdf'}
      eyebrow="Catalogue entry"
      title="Edit details"
      size="lg"
      footer={
        <>
          <button className="btn btn-quiet" onClick={onClose} disabled={busy === 'pdf'}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save} disabled={!!busy}>
            {busy === 'save' && <Spinner size={14} />} Save details
          </button>
        </>
      }
    >
      <div className="grid gap-10 sm:grid-cols-[10rem_1fr]">
        <div className="space-y-3">
          <div className="relative">
            <BookCover book={book} />
            {(busy === 'cover' || busy === 'regen') && (
              <div className="absolute inset-0 flex items-center justify-center bg-canvas/60">
                <Spinner />
              </div>
            )}
          </div>
          <button className="btn btn-ghost btn-sm w-full" onClick={() => coverInput.current?.click()} disabled={!!busy}>
            <ImagePlus size={13} /> Upload cover
          </button>
          <button className="btn btn-quiet btn-sm w-full" onClick={regenerateCover} disabled={!!busy}>
            <RefreshCw size={13} /> Use first page
          </button>
          <input
            ref={coverInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const invalid = await validateImageFile(f, 15);
              if (invalid) return error(invalid);
              changeCover(await normaliseCoverImage(f));
            }}
          />
        </div>

        <div className="space-y-7">
          <label className="block">
            <span className="eyebrow label">Title</span>
            <input className="field serif !text-xl" value={title} maxLength={500} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="block">
            <span className="eyebrow label">Author</span>
            <input className="field" value={author} maxLength={300} onChange={(e) => setAuthor(e.target.value)} />
          </label>
          <label className="block">
            <span className="eyebrow label">Description</span>
            <textarea className="field-box min-h-32 resize-y" value={description} maxLength={10000} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-6">
            <label>
              <span className="eyebrow label">ISBN</span>
              <input className="field" value={isbn} maxLength={17} onChange={(e) => setIsbn(e.target.value.replace(/[^0-9Xx\- ]/g, ''))} />
            </label>
            <label>
              <span className="eyebrow label">Year published</span>
              <input className="field" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} />
            </label>
          </div>
          <div>
            <span className="eyebrow label mb-3">Collections</span>
            <CollectionPicker value={collectionIds} onChange={setCollectionIds} />
          </div>

          <div className="border-t border-line pt-6">
            <span className="eyebrow label mb-2">The PDF file</span>
            <p className="mb-4 text-sm text-muted">
              Replace the file with a new edition. Bookmarks, notes and progress are kept. Max {MAX_UPLOAD_MB} MB.
            </p>
            {pdfProgress !== null ? (
              <div className="flex items-center gap-4">
                <ProgressLine value={pdfProgress * 100} thick />
                <span className="numeral text-xs text-muted">{Math.round(pdfProgress * 100)}%</span>
                <button className="btn btn-quiet btn-sm" onClick={() => abortRef.current?.()}>
                  Cancel
                </button>
              </div>
            ) : (
              <button className="btn btn-ghost btn-sm" onClick={() => pdfInput.current?.click()} disabled={!!busy}>
                <FileUp size={13} /> Replace PDF…
              </button>
            )}
            <input
              ref={pdfInput}
              type="file"
              accept="application/pdf,.pdf"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) replacePdf(f);
              }}
            />
          </div>
        </div>
      </div>
    </Modal>
  );
}
