import { memo, useEffect, useRef, useState, type CSSProperties } from 'react';
import { pdfjs, type PDFDocumentProxy } from '@/lib/pdf';
import type { Note } from '@/lib/types';

const MAX_CANVAS_PIXELS = 16_000_000; // keep mobile Safari happy

interface Props {
  doc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  /** Base (scale = 1) size used until this page's real size is known. */
  estimate: { w: number; h: number };
  /** Render now? (continuous mode only renders pages near the viewport) */
  active: boolean;
  query: string;
  highlights: Note[];
  onHighlightClick?: (note: Note) => void;
  bookmarked?: boolean;
}

function PdfPageImpl({ doc, pageNumber, scale, estimate, active, query, highlights, onHighlightClick, bookmarked }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [base, setBase] = useState<{ w: number; h: number } | null>(null);
  const [rendered, setRendered] = useState(false);
  const [failed, setFailed] = useState(false);
  const textDivs = useRef<HTMLElement[]>([]);
  const queryRef = useRef(query);
  queryRef.current = query;
  const markHits = () => {
    const q = queryRef.current.trim().toLowerCase();
    for (const div of textDivs.current) {
      div.classList.toggle('search-hit', q.length > 1 && (div.textContent ?? '').toLowerCase().includes(q));
    }
  };

  const size = base ?? estimate;
  const width = Math.floor(size.w * scale);
  const height = Math.floor(size.h * scale);

  useEffect(() => {
    if (!active) {
      // Release memory for pages far from view.
      const c = canvasRef.current;
      if (c && rendered) {
        c.width = 0;
        c.height = 0;
        if (textRef.current) textRef.current.replaceChildren();
        textDivs.current = [];
        setRendered(false);
      }
      return;
    }
    let cancelled = false;
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | null = null;
    let textLayer: InstanceType<typeof pdfjs.TextLayer> | null = null;

    (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        const unscaled = page.getViewport({ scale: 1 });
        setBase((b) => (b && b.w === unscaled.width && b.h === unscaled.height ? b : { w: unscaled.width, h: unscaled.height }));
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current!;
        const dpr = window.devicePixelRatio || 1;
        let outputScale = Math.min(dpr, 2.5);
        const pixels = viewport.width * viewport.height * outputScale * outputScale;
        if (pixels > MAX_CANVAS_PIXELS) outputScale = Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height));
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const ctx = canvas.getContext('2d', { alpha: false })!;
        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
        });
        await renderTask.promise;
        if (cancelled) return;

        // Text layer: invisible, selectable text positioned over the canvas.
        const container = textRef.current!;
        container.replaceChildren();
        textLayer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container, viewport });
        await textLayer.render();
        if (cancelled) return;
        textDivs.current = textLayer.textDivs;
        markHits(); // re-apply after every render (zoom/resize re-renders keep 'rendered' true)
        setRendered(true);
        setFailed(false);
      } catch (e) {
        if ((e as Error)?.name !== 'RenderingCancelledException' && !cancelled) {
          console.error(e);
          setFailed(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, pageNumber, scale, active]);

  // Mark text runs that contain the search query.
  useEffect(() => {
    markHits();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, rendered]);

  return (
    <div
      data-page={pageNumber}
      className="relative mx-auto bg-white shadow-[0_2px_6px_rgb(0_0_0/0.25),0_18px_50px_-12px_rgb(0_0_0/0.5)]"
      style={{ width, height, '--total-scale-factor': scale } as CSSProperties}
      onClick={(e) => {
        // Clicking a saved highlight (with no new selection) opens its note.
        if (!onHighlightClick || !highlights.length) return;
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) return;
        const box = e.currentTarget.getBoundingClientRect();
        const x = (e.clientX - box.left) / box.width;
        const y = (e.clientY - box.top) / box.height;
        const hit = highlights.find((n) => n.rects?.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h));
        if (hit) {
          e.stopPropagation();
          onHighlightClick(hit);
        }
      }}
    >
      <canvas ref={canvasRef} className="absolute inset-0 block" aria-hidden />
      {!rendered && !failed && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="numeral text-sm text-neutral-300">{pageNumber}</span>
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-neutral-500">
          This page could not be displayed.
        </div>
      )}
      {/* Saved highlights, stored as fractions of the page so they fit any zoom. */}
      <div className="pointer-events-none absolute inset-0 z-[1]">
        {highlights.flatMap((n) =>
          (n.rects ?? []).map((r, i) => (
            <span
              key={`${n.id}-${i}`}
              className="absolute rounded-[1px]"
              style={{
                left: `${r.x * 100}%`,
                top: `${r.y * 100}%`,
                width: `${r.w * 100}%`,
                height: `${r.h * 100}%`,
                background: `${n.color ?? '#d6a43c'}59`,
                mixBlendMode: 'multiply',
              }}
            />
          )),
        )}
      </div>
      <div ref={textRef} className="textLayer" />
      {bookmarked && (
        <span aria-label="Bookmarked page" className="absolute -top-1 right-6 z-[3] h-10 w-5 bg-wine [clip-path:polygon(0_0,100%_0,100%_100%,50%_78%,0_100%)]" />
      )}
    </div>
  );
}

export const PdfPage = memo(PdfPageImpl);
