import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from './supabase';
import { titleFromFilename } from './format';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export { pdfjs };
export type { PDFDocumentProxy };

/** Open a PDF from bytes or from a (signed) URL. URLs stream with range requests. */
export function openPdf(source: { data: ArrayBuffer } | { url: string }) {
  return pdfjs.getDocument({
    ...source,
    enableXfa: false,
    disableAutoFetch: 'url' in source, // fetch only what is needed for large remote files
    disableStream: false,
  });
}

/** Reject anything that is not really a PDF, or is too large, before uploading. */
export async function validatePdfFile(file: File): Promise<string | null> {
  const looksPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!looksPdf) return 'Only PDF files can be added.';
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return `This file is larger than the ${MAX_UPLOAD_MB} MB limit.`;
  // Magic bytes: every PDF starts with "%PDF-" (allow a little leading junk, as readers do).
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const text = new TextDecoder('latin1').decode(head);
  if (!text.includes('%PDF-')) return 'This file does not appear to be a valid PDF.';
  return null;
}

export interface ExtractedMetadata {
  title: string;
  author: string;
  description: string;
  totalPages: number;
  publishedYear: number | null;
  cover: Blob | null;
}

function clean(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.replace(/\u0000/g, '').trim();
  // Ignore the useless titles many tools write ("Microsoft Word - foo.docx", "untitled").
  if (/^(untitled|microsoft word|document\d*|\.?pdf)$/i.test(s)) return '';
  return s.replace(/^Microsoft Word - /i, '').replace(/\.(docx?|indd|pages)$/i, '');
}

/** Read title, author, page count and a first-page cover from a PDF file. */
export async function extractMetadata(file: File): Promise<ExtractedMetadata> {
  const data = await file.arrayBuffer();
  const doc = await openPdf({ data }).promise;
  try {
    let title = '';
    let author = '';
    let description = '';
    let publishedYear: number | null = null;
    try {
      const { info } = (await doc.getMetadata()) as { info: Record<string, unknown> };
      title = clean(info?.Title);
      author = clean(info?.Author);
      description = clean(info?.Subject);
      const created = typeof info?.CreationDate === 'string' ? info.CreationDate : '';
      const m = created.match(/D:(\d{4})/);
      if (m) publishedYear = Number(m[1]);
    } catch {
      /* metadata is optional */
    }
    const cover = await renderPageToBlob(doc, 1, 720).catch(() => null);
    return {
      title: title || titleFromFilename(file.name),
      author,
      description,
      totalPages: doc.numPages,
      publishedYear,
      cover,
    };
  } finally {
    await doc.loadingTask.destroy();
  }
}

/** Render a page to a JPEG at the given pixel width (used for covers). */
export async function renderPageToBlob(doc: PDFDocumentProxy, pageNumber: number, width: number): Promise<Blob> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  page.cleanup();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not render cover'))), 'image/jpeg', 0.86),
  );
}
