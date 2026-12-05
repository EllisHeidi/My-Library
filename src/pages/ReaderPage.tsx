import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AArrowDown,
  AArrowUp,
  ArrowLeft,
  RotateCcw,
  Bookmark as BookmarkIcon,
  ChevronLeft,
  ChevronRight,
  Copy,
  Expand,
  Minimize,
  Minus,
  NotebookPen,
  Plus,
  Search,
  SlidersHorizontal,
  StickyNote,
} from 'lucide-react';
import { useLibrary } from '@/contexts/LibraryContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useToast } from '@/contexts/ToastContext';
import { useAnnotations } from '@/hooks/useAnnotations';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { PdfPage } from '@/components/reader/PdfPage';
import { ReaderPanel, type PanelTab } from '@/components/reader/ReaderPanel';
import { Spinner } from '@/components/ui/Spinner';
import { ProgressLine } from '@/components/ui/ProgressLine';
import { openPdf, type PDFDocumentProxy } from '@/lib/pdf';
import { getLocalProgress, getOfflineFile } from '@/lib/offline';
import { getSignedUrl } from '@/lib/storage';
import { BUCKETS, errorMessage } from '@/lib/supabase';
import { flushPending, newestProgress, recordActivity, recordProgressLocally } from '@/lib/sync';
import { clamp } from '@/lib/format';
import type { HighlightRect, Note, NoteKind, ReaderTint, ReadingMode, ZoomPreference } from '@/lib/types';

const CSS_UNITS = 96 / 72; // pdf.js: 100% zoom = 96 dpi
const MAX_FIT_WIDTH_PX = 1150; // keep lines a comfortable length on very wide screens
const HIGHLIGHT_COLOURS = ['#d6a43c', '#c97b62', '#7f9a76', '#7d8fb3'];

type Zoom = Exclude<ZoomPreference, '100' | '125' | '150'> | number;

const ZOOM_KEY = 'rr.readerZoom'; // the text size you last chose, per device

function initialZoomFromPref(pref: ZoomPreference): Zoom {
  return pref === 'fit-width' || pref === 'fit-page' ? pref : Number(pref);
}

function initialZoom(pref: ZoomPreference): Zoom {
  const saved = localStorage.getItem(ZOOM_KEY);
  if (saved === 'fit-width' || saved === 'fit-page') return saved;
  if (saved && Number.isFinite(Number(saved))) return clamp(Number(saved), 25, 400);
  return pref === 'fit-width' || pref === 'fit-page' ? pref : Number(pref);
}

interface SelectionInfo {
  text: string;
  page: number;
  rects: HighlightRect[];
  x: number;
  y: number;
}

/** Merge per-glyph client rects into one rectangle per line. */
function mergeRects(rects: HighlightRect[]): HighlightRect[] {
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: HighlightRect[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.y - r.y) < Math.min(last.h, r.h) * 0.5 && r.x <= last.x + last.w + 0.01) {
      const right = Math.max(last.x + last.w, r.x + r.w);
      const top = Math.min(last.y, r.y);
      const bottom = Math.max(last.y + last.h, r.y + r.h);
      last.x = Math.min(last.x, r.x);
      last.w = right - last.x;
      last.y = top;
      last.h = bottom - top;
    } else out.push({ ...r });
  }
  return out.map((r) => ({ x: +r.x.toFixed(5), y: +r.y.toFixed(5), w: +r.w.toFixed(5), h: +r.h.toFixed(5) }));
}

export default function ReaderPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const lib = useLibrary();
  const book = id ? lib.byId.get(id) : undefined;
  const { prefs, setPref, resolvedTheme } = useSettings();
  const { error, toast, success } = useToast();
  const ann = useAnnotations(book?.id);
  useDocumentTitle(book?.title);

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error' | 'offline'>('loading');
  const [loadError, setLoadError] = useState('');
  const [loadProgress, setLoadProgress] = useState(0);
  const [page, setPage] = useState(1);
  const [estimate, setEstimate] = useState({ w: 612, h: 792 });
  const [zoom, setZoom] = useState<Zoom>(() => initialZoom(prefs.defaultZoom));
  const [mode, setMode] = useState<ReadingMode>(prefs.readingMode);
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const [focusNoteId, setFocusNoteId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [chrome, setChrome] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [selection, setSelection] = useState<SelectionInfo | null>(null);
  const [pageInput, setPageInput] = useState('1');

  const scrollRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const hoveringChrome = useRef(false);
  const ready = loadState === 'ready' && doc !== null;
  const numPages = doc?.numPages ?? book?.total_pages ?? 0;
  // Auto: Night pages in Dark mode, the original pages otherwise.
  const tint: Exclude<ReaderTint, 'auto'> = prefs.readerTint === 'auto' ? (resolvedTheme === 'dark' ? 'dim' : 'original') : prefs.readerTint;

  // ------------------------------------------------------------------ load the PDF
  const storagePath = book?.pdf_storage_path;
  const bookId = book?.id;
  useEffect(() => {
    if (!bookId || !storagePath) return;
    let cancelled = false;
    let task: ReturnType<typeof openPdf> | null = null;
    setLoadState('loading');
    setLoadProgress(0);
    (async () => {
      try {
        const local = await getOfflineFile(bookId);
        let source: { data: ArrayBuffer } | { url: string };
        if (local && (local.storagePath === storagePath || !navigator.onLine)) {
          source = { data: await local.blob.arrayBuffer() };
        } else if (!navigator.onLine) {
          if (!cancelled) setLoadState('offline');
          return;
        } else {
          const url = await getSignedUrl(BUCKETS.books, storagePath);
          if (!url) throw new Error('This book’s file could not be found in storage.');
          source = { url };
        }
        if (cancelled) return;
        task = openPdf(source);
        task.onProgress = ({ loaded, total }: { loaded: number; total: number }) => total && setLoadProgress(loaded / total);
        const d = await task.promise;
        if (cancelled) return;
        const first = await d.getPage(1);
        const vp = first.getViewport({ scale: 1 });
        setEstimate({ w: vp.width, h: vp.height });

        // Where to open: an explicit ?page=, else the most recent position across devices.
        let start = 1;
        const asked = Number(params.get('page'));
        if (asked >= 1) start = asked;
        else if (prefs.rememberPosition) {
          const best = newestProgress(await getLocalProgress(bookId), lib.byId.get(bookId)?.progress ?? null);
          if (best) start = best.completed && best.page >= d.numPages ? 1 : best.page;
        }
        start = clamp(start, 1, d.numPages);
        initialPage.current = start;
        pageEntered.current = { page: start, at: Date.now() };
        setDoc(d);
        setPage(start);
        setLoadState('ready');
      } catch (e) {
        if (cancelled) return;
        const err = e as Error;
        setLoadError(
          err?.name === 'PasswordException' ? 'This PDF is password-protected and cannot be opened here.' : errorMessage(e, 'The book could not be opened.'),
        );
        setLoadState('error');
      }
    })();
    return () => {
      cancelled = true;
      task?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, storagePath]);

  // Correct a missing/incorrect page count recorded at upload time.
  useEffect(() => {
    if (doc && book && book.total_pages !== doc.numPages) lib.updateBook(book.id, { total_pages: doc.numPages }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  // ------------------------------------------------------------------ layout & scale
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setBox({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [loadState]);

  const narrow = box.w < 640;
  // Touch screens (tablets, phones): pages get the space, with slim margins.
  const isTouch = useMemo(() => window.matchMedia('(any-pointer: coarse)').matches, []);
  // Two facing pages, like an open book, in page-by-page mode on a wide landscape screen.
  // On tablets the text would be small, so one big page is the default there; the spread is opt-in.
  const spreadOn = prefs.spread ?? !isTouch;
  const padSide = narrow ? 12 : isTouch ? 32 : 96;
  // Space above and below the pages in page-by-page mode — the page area uses exactly this.
  const padTopBottom = narrow ? 24 : isTouch ? 40 : 120;
  // A bigger text size that won't fit two pages across shows one page instead.
  const spreadFits = typeof zoom !== 'number' || 2 * estimate.w * (zoom / 100) * CSS_UNITS + padSide <= box.w;
  const spread = mode === 'single' && spreadOn && spreadFits && !narrow && box.w >= 820 && box.w > box.h * 1.1 && numPages > 1;
  const scale = useMemo(() => {
    if (!box.w) return 1;
    const padX = narrow ? 12 : isTouch ? 32 : 96;
    const padY = padTopBottom;
    // A spread always fits the screen (both pages fully visible) unless a zoom % is chosen.
    if (spread && typeof zoom !== 'number') return Math.min((box.w - padX) / 2 / estimate.w, (box.h - padY) / estimate.h);
    const fitWidth = Math.min(box.w - padX, MAX_FIT_WIDTH_PX) / estimate.w;
    if (zoom === 'fit-width') return fitWidth;
    if (zoom === 'fit-page') return Math.min(fitWidth, (box.h - padY) / estimate.h);
    return (zoom / 100) * CSS_UNITS;
  }, [box, estimate, zoom, narrow, spread, isTouch]);
  const percent = Math.round((scale / CSS_UNITS) * 100);

  const defaultZoom = initialZoomFromPref(prefs.defaultZoom);
  const zoomChanged = zoom !== defaultZoom;
  useEffect(() => {
    if (zoomChanged) localStorage.setItem(ZOOM_KEY, String(zoom));
    else localStorage.removeItem(ZOOM_KEY);
  }, [zoom, zoomChanged]);
  /** Put the reader back as it came: text size, page tone, interface, two-page view. */
  const resetReader = () => {
    setZoom(defaultZoom);
    setPref('readerTint', 'auto');
    setPref('readerChrome', 'auto');
    setPref('spread', undefined);
  };

  const zoomBy = (dir: 1 | -1) => {
    const next = dir > 0 ? percent * 1.2 : percent / 1.2;
    setZoom(clamp(Math.round(next / 5) * 5, 25, 400));
  };

  // ------------------------------------------------------------------ navigation
  const initialPage = useRef(1);
  const suppressScrollSync = useRef(false);

  const scrollToPage = useCallback((n: number, smooth = false) => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-wrapper="${n}"]`);
    const sc = scrollRef.current;
    if (!el || !sc) return;
    suppressScrollSync.current = true;
    // Land just below the top bar so the head of the page is visible.
    sc.scrollTo({ top: Math.max(0, el.offsetTop - 72), behavior: smooth ? "smooth" : "auto" });
    window.setTimeout(() => (suppressScrollSync.current = false), smooth ? 600 : 50);
  }, []);

  const goTo = useCallback(
    (n: number) => {
      if (!numPages) return;
      const target = clamp(Math.round(n), 1, numPages);
      setPage(target);
      if (mode === 'continuous') scrollToPage(target);
      else scrollRef.current?.scrollTo({ top: 0 });
    },
    [numPages, mode, scrollToPage],
  );

  // Which pages are on screen in page-by-page mode. In a spread the first page sits
  // alone on the right (like a cover), then 2–3, 4–5 …
  const spreadLeft = page <= 1 ? 1 : page % 2 === 0 ? page : page - 1;
  const shownPages = !spread ? [page] : page <= 1 ? [1] : [spreadLeft, spreadLeft + 1].filter((n) => n <= numPages);
  const lastShown = mode === 'single' ? shownPages[shownPages.length - 1] : page;

  const [turnDir, setTurnDir] = useState<1 | -1 | 0>(0);
  /** Turn one page (or one spread) forwards or back, with the page-turn animation. */
  const turn = useCallback(
    (dir: 1 | -1) => {
      if (!numPages) return;
      const target = !spread || mode !== 'single' ? page + dir : dir > 0 ? (page <= 1 ? 2 : spreadLeft + 2) : spreadLeft <= 2 ? 1 : spreadLeft - 2;
      if (target < 1 || target > numPages) return;
      setTurnDir(dir);
      goTo(target);
    },
    [numPages, spread, mode, page, spreadLeft, goTo],
  );

  // Keep the reading position when zoom or mode changes.
  useLayoutEffect(() => {
    if (ready && mode === 'continuous') scrollToPage(page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, mode, scale]);

  // Continuous mode: the page under the upper third of the screen is "current".
  const onScroll = useCallback(() => {
    if (mode !== 'continuous' || suppressScrollSync.current) return;
    const sc = scrollRef.current;
    const list = listRef.current;
    if (!sc || !list) return;
    const mark = sc.scrollTop + sc.clientHeight * 0.35;
    const kids = list.children as HTMLCollectionOf<HTMLElement>;
    let lo = 0;
    let hi = kids.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (kids[mid].offsetTop <= mark) lo = mid;
      else hi = mid - 1;
    }
    const n = lo + 1;
    setPage((p) => (p === n ? p : n));
  }, [mode]);

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

  // ------------------------------------------------------------------ progress & activity
  const pageEntered = useRef({ page: 1, at: Date.now() });
  const pagesCounted = useRef(new Set<number>());
  const pendingPages = useRef(0);
  const activeSeconds = useRef(0);
  const lastInteraction = useRef(Date.now());
  const saveTimer = useRef<number | undefined>(undefined);
  const announcedFinish = useRef(false);

  const persist = useCallback(
    async (p: number) => {
      if (!book || !doc) return;
      const local = await recordProgressLocally({ bookId: book.id, page: p, totalPages: doc.numPages });
      lib.applyProgress({
        id: book.progress?.id ?? `local-${book.id}`,
        user_id: book.user_id,
        book_id: book.id,
        current_page: local.current_page,
        progress_percentage: local.progress_percentage,
        completed: local.completed,
        completed_at: local.completed ? (book.progress?.completed_at ?? local.last_read_at) : null,
        last_read_at: local.last_read_at,
        updated_at: local.last_read_at,
      });
      const pages = pendingPages.current;
      const secs = activeSeconds.current;
      pendingPages.current = 0;
      activeSeconds.current = 0;
      await recordActivity(book.id, pages, secs);
      flushPending().catch(() => undefined);
      if (local.completed && book.status !== 'finished' && !announcedFinish.current) {
        announcedFinish.current = true;
        success(`Finished — “${book.title}” has been moved to your finished shelf.`);
      }
    },
    [book, doc, lib, success],
  );
  // Effects call the latest persist through a ref, so they only re-run when the page changes
  // (persist itself changes every time progress is applied — depending on it would loop).
  const persistRef = useRef(persist);
  persistRef.current = persist;
  const progressPageRef = useRef(lastShown);
  progressPageRef.current = lastShown;

  // Debounced save whenever the page changes (one request after you settle, not one per page).
  useEffect(() => {
    if (!ready) return;
    lastInteraction.current = Date.now();
    const prev = pageEntered.current;
    if (prev.page !== page) {
      // A page counts as read once you have spent a few seconds on it.
      if (Date.now() - prev.at >= 4000 && !pagesCounted.current.has(prev.page)) {
        pagesCounted.current.add(prev.page);
        pendingPages.current++;
      }
      pageEntered.current = { page, at: Date.now() };
    }
    if (page === initialPage.current && !pendingPages.current) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => persistRef.current(progressPageRef.current), 2000);
  }, [page, ready]);

  // Time actually spent reading (visible tab, recent interaction).
  useEffect(() => {
    if (!ready) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - lastInteraction.current < 3 * 60_000) activeSeconds.current += 15;
    }, 15_000);
    return () => clearInterval(t);
  }, [ready]);

  // Save immediately when leaving the page or backgrounding the app.
  const pageRef = useRef(page);
  pageRef.current = lastShown;
  useEffect(() => {
    if (!ready) return;
    const flush = () => {
      clearTimeout(saveTimer.current);
      if (Date.now() - pageEntered.current.at >= 4000 && !pagesCounted.current.has(pageRef.current)) {
        pagesCounted.current.add(pageRef.current);
        pendingPages.current++;
      }
      pageEntered.current = { page: pageRef.current, at: Date.now() };
      persistRef.current(pageRef.current);
    };
    const onVis = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [ready]);

  // ------------------------------------------------------------------ chrome visibility
  // Right after "hide the bars", ignore the stray mouse events a tap produces.
  const quietUntil = useRef(0);
  // Touch screens also send pretend mouse moves after every tap; those mustn't show the bars.
  const lastTouchAt = useRef(0);
  const onMouseMove = () => {
    if (Date.now() - lastTouchAt.current > 1000) poke();
  };
  /** Touch: show the bars and keep them until the next tap. */
  const showBars = () => {
    clearTimeout(hideTimer.current);
    setChrome(true);
  };
  const poke = useCallback(() => {
    if (Date.now() < quietUntil.current) return;
    lastInteraction.current = Date.now();
    setChrome(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!hoveringChrome.current) setChrome(false);
    }, 3000);
  }, []);
  const pinned = panel !== null || settingsOpen || !ready;
  const showChrome = chrome || pinned;

  useEffect(() => {
    if (ready) poke();
  }, [ready, poke]);

  // ------------------------------------------------------------------ bookmarks & notes
  const pageBookmark = ann.bookmarks.find((b) => b.page_number === page);
  const toggleBookmark = useCallback(async () => {
    try {
      if (pageBookmark) {
        await ann.removeBookmark(pageBookmark.id);
        toast(`Bookmark on page ${page} removed.`);
      } else {
        await ann.addBookmark(page);
        toast(`Page ${page} bookmarked.`, { action: { label: 'Describe', onClick: () => setPanel('bookmarks') } });
      }
    } catch (e) {
      error(errorMessage(e));
    }
  }, [ann, page, pageBookmark, toast, error]);

  const highlightsByPage = useMemo(() => {
    const m = new Map<number, Note[]>();
    for (const n of ann.notes) {
      if (n.kind !== 'highlight' || !n.page_number || !n.rects?.length) continue;
      if (!m.has(n.page_number)) m.set(n.page_number, []);
      m.get(n.page_number)!.push(n);
    }
    return m;
  }, [ann.notes]);
  const bookmarkedPages = useMemo(() => new Set(ann.bookmarks.map((b) => b.page_number)), [ann.bookmarks]);
  const emptyNotes = useMemo<Note[]>(() => [], []);

  const onHighlightClick = useCallback((n: Note) => {
    setFocusNoteId(n.id);
    setPanel('notes');
  }, []);

  // Text selection → floating highlight toolbar.
  useEffect(() => {
    if (!ready) return;
    let t: number | undefined;
    const compute = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return setSelection(null);
      const range = sel.getRangeAt(0);
      const startEl = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest<HTMLElement>('[data-page]');
      if (!startEl || !scrollRef.current?.contains(startEl)) return setSelection(null);
      const pageBox = startEl.getBoundingClientRect();
      const rects = Array.from(range.getClientRects())
        .filter((r) => r.width > 1 && r.height > 1)
        .map((r) => ({
          x: (r.left - pageBox.left) / pageBox.width,
          y: (r.top - pageBox.top) / pageBox.height,
          w: r.width / pageBox.width,
          h: r.height / pageBox.height,
        }))
        .filter((r) => r.x >= -0.01 && r.y >= -0.01 && r.x + r.w <= 1.01 && r.y + r.h <= 1.01);
      const text = sel.toString().replace(/\s+/g, ' ').trim();
      if (!text || !rects.length) return setSelection(null);
      const bounds = range.getBoundingClientRect();
      setSelection({
        text: text.slice(0, 5000),
        page: Number(startEl.dataset.page),
        rects: mergeRects(rects),
        x: bounds.left + bounds.width / 2,
        y: bounds.top,
      });
    };
    const onChange = () => {
      clearTimeout(t);
      t = window.setTimeout(compute, 220);
    };
    document.addEventListener('selectionchange', onChange);
    return () => {
      clearTimeout(t);
      document.removeEventListener('selectionchange', onChange);
    };
  }, [ready]);

  const saveHighlight = async (color: string, openNote = false) => {
    if (!selection || !book) return;
    try {
      const note = await ann.addNote({
        book_id: book.id,
        page_number: selection.page,
        kind: 'highlight',
        content: '',
        quote: selection.text,
        color,
        rects: selection.rects,
      });
      window.getSelection()?.removeAllRanges();
      setSelection(null);
      if (openNote) {
        setFocusNoteId(note.id);
        setPanel('notes');
      }
    } catch (e) {
      error(errorMessage(e));
    }
  };

  // ------------------------------------------------------------------ fullscreen
  // Real full screen where the browser allows it (Safari on iPad uses the "webkit" names).
  // Where it doesn't (iPhone, some home-screen apps), the button hides the bars instead so
  // the page fills the screen; a tap on the page brings them back.
  type WebkitDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
  type WebkitEl = HTMLElement & { webkitRequestFullscreen?: () => void };
  const fsElement = () => document.fullscreenElement ?? (document as WebkitDoc).webkitFullscreenElement ?? null;
  const realFullscreen =
    typeof document !== 'undefined' && (!!document.documentElement.requestFullscreen || !!(document.documentElement as WebkitEl).webkitRequestFullscreen);
  useEffect(() => {
    const fn = () => setIsFullscreen(!!fsElement());
    document.addEventListener('fullscreenchange', fn);
    document.addEventListener('webkitfullscreenchange', fn);
    return () => {
      document.removeEventListener('fullscreenchange', fn);
      document.removeEventListener('webkitfullscreenchange', fn);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggleFullscreen = useCallback(() => {
    const el = document.documentElement as WebkitEl;
    const d = document as WebkitDoc;
    setSettingsOpen(false);
    if (fsElement()) {
      if (document.exitFullscreen) document.exitFullscreen().catch(() => undefined);
      else d.webkitExitFullscreen?.();
      return;
    }
    const focusMode = () => {
      quietUntil.current = Date.now() + 700;
      hoveringChrome.current = false;
      clearTimeout(hideTimer.current);
      setPanel(null);
      setChrome(false);
    };
    try {
      if (el.requestFullscreen) el.requestFullscreen().catch(focusMode);
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      else focusMode();
    } catch {
      focusMode();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------------ keyboard
  useEffect(() => {
    if (!ready) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setPanel('search');
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      lastInteraction.current = Date.now();
      switch (e.key) {
        case 'ArrowRight':
        case 'PageDown':
        case 'j':
          if (mode === 'single' || e.key !== 'PageDown') {
            e.preventDefault();
            turn(1);
          }
          break;
        case ' ':
          if (mode === 'single') {
            e.preventDefault();
            turn(e.shiftKey ? -1 : 1);
          }
          break;
        case 'ArrowLeft':
        case 'PageUp':
        case 'k':
          if (mode === 'single' || e.key !== 'PageUp') {
            e.preventDefault();
            turn(-1);
          }
          break;
        case 'Home':
          e.preventDefault();
          goTo(1);
          break;
        case 'End':
          e.preventDefault();
          goTo(numPages);
          break;
        case '+':
        case '=':
          zoomBy(1);
          break;
        case '-':
          zoomBy(-1);
          break;
        case '0':
          setZoom('fit-width');
          break;
        case 'f':
          toggleFullscreen();
          break;
        case 'b':
          toggleBookmark();
          break;
        case 'n':
          setPanel((p) => (p === 'notes' ? null : 'notes'));
          break;
        case '/':
          e.preventDefault();
          setPanel('search');
          break;
        case 'm':
          setMode((m) => (m === 'single' ? 'continuous' : 'single'));
          break;
        case 'Escape':
          if (selection) window.getSelection()?.removeAllRanges();
          else if (settingsOpen) setSettingsOpen(false);
          else if (panel) setPanel(null);
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, mode, page, numPages, goTo, turn, toggleBookmark, toggleFullscreen, panel, settingsOpen, selection, percent]);

  // ------------------------------------------------------------------ touch: swipe & tap
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const turnRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  // Page-by-page and nothing to pan sideways: horizontal swipes turn pages.
  const fitsWidth = box.w > 0 && estimate.w * scale * (mode === 'single' && spread ? 2 : 1) + (narrow ? 12 : isTouch ? 32 : 96) <= box.w + 2;
  // When the whole page (or both pages) fits on screen, hold it still: swipes only turn pages.
  const fitsHeight = box.h > 0 && estimate.h * scale + padTopBottom <= box.h + 2;
  const pageLocked = mode === 'single' && fitsWidth && fitsHeight;
  const pagesFit = mode === 'single' && fitsWidth;
  const resetDrag = (animate: boolean) => {
    const el = turnRef.current;
    if (!el) return;
    el.style.transition = animate ? 'transform .32s cubic-bezier(.22,1,.36,1), box-shadow .32s' : 'none';
    el.style.transform = '';
    el.style.removeProperty('--turn-shade');
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') touch.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    dragging.current = false;
  };
  // The page follows your finger, tilting slightly like a leaf being turned.
  const onPointerMove = (e: React.PointerEvent) => {
    const s = touch.current;
    const el = turnRef.current;
    if (!s || !el || e.pointerType === 'mouse' || !pagesFit) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!dragging.current) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.3 || !window.getSelection()?.isCollapsed) return;
      dragging.current = true;
    }
    const atEdge = (dx > 0 && page <= 1) || (dx < 0 && lastShown >= numPages);
    const d = atEdge ? dx * 0.2 : dx;
    el.style.transition = 'none';
    el.style.transformOrigin = d < 0 ? 'left center' : 'right center';
    el.style.transform = `perspective(2400px) translateX(${d}px) rotateY(${clamp(d / 22, -16, 16)}deg)`;
    el.style.setProperty('--turn-shade', String(Math.min(Math.abs(d) / 600, 0.35)));
  };
  const onPointerCancel = () => {
    touch.current = null;
    if (dragging.current) resetDrag(true);
    dragging.current = false;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = touch.current;
    touch.current = null;
    if (!s || e.pointerType === 'mouse') return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (dragging.current) {
      dragging.current = false;
      const dir: 1 | -1 = dx < 0 ? 1 : -1;
      const fast = Math.abs(dx) / Math.max(1, Date.now() - s.t) > 0.45;
      const blocked = (dir < 0 && page <= 1) || (dir > 0 && lastShown >= numPages);
      const el = turnRef.current;
      if (el && !blocked && (Math.abs(dx) > 70 || fast)) {
        // Let the page fly off in the direction of the swipe, then show the next one.
        el.style.transition = 'transform .2s ease-in, opacity .2s ease-in';
        el.style.transform = `perspective(2400px) translateX(${dir > 0 ? -45 : 45}%) rotateY(${dir > 0 ? -24 : 24}deg)`;
        el.style.opacity = '0';
        window.setTimeout(() => turn(dir), 170);
      } else resetDrag(true);
      return;
    }
    const hasSelection = !window.getSelection()?.isCollapsed;
    if (hasSelection) return;
    if (pagesFit && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - s.t < 600) {
      turn(dx < 0 ? 1 : -1);
    } else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      // A tap toggles the bars: tap to hide them, tap again to bring them back.
      if (showChrome && !pinned) {
        clearTimeout(hideTimer.current);
        setChrome(false);
      } else showBars();
    }
  };

  // Swipes everywhere else (scroll mode, or zoomed in): a quick sideways flick turns the
  // page, unless the page itself can still pan that way. Touch events are used because the
  // browser cancels pointer events once it starts scrolling.
  const flick = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    flick.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = flick.current;
    flick.current = null;
    if (!s || pagesFit || e.touches.length) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - s.x;
    const dy = p.clientY - s.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - s.t > 600) return;
    if (!window.getSelection()?.isCollapsed) return;
    const sc = scrollRef.current;
    const canPan = !!sc && (dx < 0 ? sc.scrollLeft + sc.clientWidth < sc.scrollWidth - 2 : sc.scrollLeft > 2);
    if (!canPan) turn(dx < 0 ? 1 : -1);
  };

  // ------------------------------------------------------------------ render
  if (lib.loading && !book) {
    return (
      <div className="flex h-dvh items-center justify-center bg-canvas text-muted">
        <Spinner />
      </div>
    );
  }
  if (!book) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-6 bg-canvas px-6 text-center">
        <p className="display text-4xl">This book is not in your library.</p>
        <Link to="/library" className="btn btn-ghost">
          Back to the library
        </Link>
      </div>
    );
  }

  const pct = numPages ? (page / numPages) * 100 : 0;
  const visibleRange = mode === 'continuous' ? [page - 2, page + 3] : [page, page];
  // Auto: the reader's controls follow the app theme.
  // A light reader always uses the Blue room's colours (cream and navy), never the old burgundy.
  const chosenChrome = prefs.readerChrome === 'auto' ? resolvedTheme : prefs.readerChrome;
  const chromeTheme = chosenChrome === 'dark' ? 'dark' : 'blue';
  const pagesBg = chromeTheme === 'dark' ? 'bg-[#0c0f13]' : 'bg-[#e6e0d5]';

  return (
    <div data-theme={chromeTheme} className={`fixed inset-0 flex overflow-hidden text-ink ${pagesBg}`}
      onMouseMove={onMouseMove}
      onPointerDownCapture={(e) => {
        if (e.pointerType !== 'mouse') lastTouchAt.current = Date.now();
      }}
    >
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header
          onMouseEnter={() => (hoveringChrome.current = true)}
          onMouseLeave={() => (hoveringChrome.current = false)}
          className={`absolute inset-x-0 top-0 ${settingsOpen ? 'z-50' : 'z-30'} border-b border-line bg-canvas/90 backdrop-blur-md safe-top transition-all duration-500 ease-[var(--ease-editorial)] ${
            showChrome ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-full opacity-0'
          }`}
        >
          <div className="flex h-14 items-center gap-2 px-2 sm:h-16 sm:gap-4 sm:px-5">
            <button
              className="btn btn-quiet btn-icon"
              aria-label="Leave the reader"
              onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(`/books/${book.id}`))}
            >
              <ArrowLeft size={18} strokeWidth={1.5} />
            </button>
            <div className="min-w-0 flex-1">
              <p className="serif truncate text-base leading-tight sm:text-lg">{book.title}</p>
              {book.author && <p className="truncate text-[12.5px] tracking-wide text-muted">{book.author}</p>}
            </div>
            <div className="flex items-center">
              <div className="mr-1 hidden items-center border-r border-line pr-1 sm:flex">
                <button className="btn btn-quiet btn-icon" aria-label="Smaller text (−)" title="Smaller text ( − )" onClick={() => zoomBy(-1)} disabled={!ready || percent <= 25}>
                  <AArrowDown size={19} strokeWidth={1.5} />
                </button>
                <button className="btn btn-quiet btn-icon" aria-label="Bigger text (+)" title="Bigger text ( + )" onClick={() => zoomBy(1)} disabled={!ready || percent >= 400}>
                  <AArrowUp size={19} strokeWidth={1.5} />
                </button>
                {zoomChanged && (
                  <button className="btn btn-quiet btn-icon" aria-label="Reset text size" title="Reset text size" onClick={() => setZoom(defaultZoom)}>
                    <RotateCcw size={16} strokeWidth={1.5} />
                  </button>
                )}
              </div>
              <button className="btn btn-quiet btn-icon" aria-label="Search in book (/)" title="Search ( / )" onClick={() => setPanel(panel === 'search' ? null : 'search')}>
                <Search size={17} strokeWidth={1.5} />
              </button>
              <button
                className={`btn btn-quiet btn-icon ${pageBookmark ? '!text-wine-ink' : ''}`}
                aria-label={pageBookmark ? 'Remove bookmark (B)' : 'Bookmark this page (B)'}
                title="Bookmark ( B )"
                onClick={toggleBookmark}
                disabled={!ready}
              >
                <BookmarkIcon size={17} strokeWidth={1.5} fill={pageBookmark ? 'currentColor' : 'none'} />
              </button>
              <button className="btn btn-quiet btn-icon" aria-label="Bookmarks list" title="Bookmarks" onClick={() => setPanel(panel === 'bookmarks' ? null : 'bookmarks')}>
                <StickyNote size={17} strokeWidth={1.5} />
              </button>
              <button className="btn btn-quiet btn-icon" aria-label="Notes (N)" title="Notes ( N )" onClick={() => setPanel(panel === 'notes' ? null : 'notes')}>
                <NotebookPen size={17} strokeWidth={1.5} />
              </button>
              <div className="relative">
                <button className="btn btn-quiet btn-icon" aria-label="Reading settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen((o) => !o)}>
                  <SlidersHorizontal size={17} strokeWidth={1.5} />
                </button>
                {settingsOpen && (
                  <>
                    <div className="fixed inset-0 z-0" onClick={() => setSettingsOpen(false)} />
                    <div className="absolute top-12 right-0 z-10 max-h-[calc(100dvh-4.5rem)] w-72 animate-rise space-y-6 overflow-y-auto overscroll-contain border border-line-strong bg-surface p-5 shadow-2xl">
                      <div>
                        <p className="eyebrow mb-2">Layout</p>
                        <div className="segmented w-full">
                          {(['single', 'continuous'] as const).map((m) => (
                            <button key={m} className="flex-1 justify-center capitalize" aria-pressed={mode === m} onClick={() => (setMode(m), setPref('readingMode', m))}>
                              {m === 'single' ? 'Page by page' : 'Continuous'}
                            </button>
                          ))}
                        </div>
                        {mode === 'single' && (
                          <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 text-[13px] text-ink-soft">
                            Two pages side by side when the screen is wide
                            <input
                              type="checkbox"
                              className="h-4 w-4 shrink-0 accent-[var(--rust)]"
                              checked={spreadOn}
                              onChange={(e) => setPref('spread', e.target.checked)}
                            />
                          </label>
                        )}
                      </div>
                      <div>
                        <p className="eyebrow mb-2">Zoom · {percent}%</p>
                        <div className="segmented w-full">
                          <button className="flex-1 justify-center" aria-pressed={zoom === 'fit-width'} onClick={() => setZoom('fit-width')}>
                            Fit width
                          </button>
                          <button className="flex-1 justify-center" aria-pressed={zoom === 'fit-page'} onClick={() => setZoom('fit-page')}>
                            Fit page
                          </button>
                          <button aria-label="Zoom out" onClick={() => zoomBy(-1)}>
                            <Minus size={12} />
                          </button>
                          <button aria-label="Zoom in" onClick={() => zoomBy(1)}>
                            <Plus size={12} />
                          </button>
                        </div>
                      </div>
                      <div>
                        <p className="eyebrow mb-2">Page tone</p>
                        <div className="grid grid-cols-4 gap-2">
                          {(
                            [
                              ['auto', 'Auto', '#dce5ef', '#1e3452'],
                              ['original', 'Original', '#ffffff', '#171717'],
                              ['sepia', 'Sepia', '#f1e5cc', '#3b2f22'],
                              ['dim', 'Night', '#1c1b1a', '#d8d2c7'],
                            ] as const
                          ).map(([v, label, bg, fg]) => (
                            <button
                              key={v}
                              onClick={() => setPref('readerTint', v)}
                              className={`flex h-14 flex-col items-center justify-center gap-0.5 border text-[12.5px] transition-colors ${prefs.readerTint === v ? 'border-rust-ink' : 'border-line-strong hover:border-ink'}`}
                              style={{ background: bg, color: fg }}
                              aria-pressed={prefs.readerTint === v}
                            >
                              <span className="font-serif text-base">Aa</span>
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="eyebrow mb-2">Interface</p>
                        <div className="segmented w-full">
                          {(['auto', 'dark', 'light'] as const).map((c) => (
                            <button key={c} className="flex-1 justify-center capitalize" aria-pressed={prefs.readerChrome === c} onClick={() => setPref('readerChrome', c)}>
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>
                      <button className="btn btn-ghost w-full justify-center" onClick={resetReader}>
                        <RotateCcw size={14} /> Reset to defaults
                      </button>
                      <p className="border-t border-line pt-4 text-[12.5px] leading-relaxed text-faint">
                        Keys: ← → pages · + − zoom · B bookmark · N notes · / search · F fullscreen · M layout
                      </p>
                    </div>
                  </>
                )}
              </div>
              {(
                <button
                  className="btn btn-quiet btn-icon"
                  aria-label={realFullscreen ? 'Full screen (F)' : 'Hide the bars (F)'}
                  title={realFullscreen ? 'Full screen ( F )' : 'Hide the bars — tap the page to bring them back'}
                  onClick={toggleFullscreen}
                >
                  {isFullscreen ? <Minimize size={17} strokeWidth={1.5} /> : <Expand size={17} strokeWidth={1.5} />}
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Pages */}
        <div
          ref={scrollRef}
          onScroll={onScroll}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          style={{ touchAction: pageLocked ? 'pinch-zoom' : fitsWidth ? 'pan-y pinch-zoom' : undefined, overflow: pageLocked ? 'hidden' : undefined }}
          className={`relative flex-1 overflow-auto overscroll-contain ${tint === 'dim' ? 'page-tint-dim' : tint === 'sepia' ? 'page-tint-sepia' : ''}`}
        >
          {loadState === 'loading' && (
            <div className="flex h-full flex-col items-center justify-center gap-5 text-muted">
              <Spinner />
              <p className="eyebrow">Opening {loadProgress > 0 && loadProgress < 1 ? `· ${Math.round(loadProgress * 100)}%` : ''}</p>
            </div>
          )}
          {loadState === 'offline' && (
            <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
              <p className="display text-4xl">Not available offline</p>
              <p className="serif max-w-md text-lg text-muted">
                This book has not been downloaded to this device. Reconnect, or choose “Download for offline” on its page next time.
              </p>
              <Link to={`/books/${book.id}`} className="btn btn-ghost mt-4">
                Back to the book
              </Link>
            </div>
          )}
          {loadState === 'error' && (
            <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
              <p className="display text-4xl">The book would not open</p>
              <p className="serif max-w-md text-lg text-muted">{loadError}</p>
              <button className="btn btn-ghost mt-4" onClick={() => window.location.reload()}>
                Try again
              </button>
            </div>
          )}
          {ready && doc && (
            <div
              ref={listRef}
              className={`mx-auto flex w-max min-w-full flex-col items-center ${narrow ? 'px-1.5' : isTouch ? 'px-4' : 'px-12'} ${mode === 'single' ? 'min-h-full justify-center' : 'pt-20 pb-28'}`}
              style={mode === 'single' ? { paddingTop: padTopBottom / 2, paddingBottom: padTopBottom / 2 } : undefined}
            >
              {mode === 'single' ? (
                <div
                  ref={turnRef}
                  key={shownPages.join('-')}
                  className={`book-leaf flex items-start ${spread ? 'is-spread' : ''} ${turnDir > 0 ? 'page-turn-next' : turnDir < 0 ? 'page-turn-prev' : ''}`}
                  style={spread && shownPages.length === 1 ? (shownPages[0] === 1 ? { marginLeft: estimate.w * scale } : { marginRight: estimate.w * scale }) : undefined}
                >
                  {shownPages.map((n, i) => (
                    <div
                      key={n}
                      data-wrapper={n}
                      className={`relative ${spread ? (shownPages.length === 1 ? (n === 1 ? 'leaf-right' : 'leaf-left') : i === 0 ? 'leaf-left' : 'leaf-right') : 'leaf-single'}`}
                    >
                      <PdfPage
                        doc={doc}
                        pageNumber={n}
                        scale={scale}
                        estimate={estimate}
                        active
                        query={query}
                        highlights={highlightsByPage.get(n) ?? emptyNotes}
                        onHighlightClick={onHighlightClick}
                        bookmarked={bookmarkedPages.has(n)}
                      />
                    </div>
                  ))}
                </div>
              ) : (
              Array.from({ length: doc.numPages }, (_, i) => i + 1).map((n) => (
                <div key={n} data-wrapper={n} className={narrow ? 'pb-2' : 'pb-6'}>
                  <PdfPage
                    doc={doc}
                    pageNumber={n}
                    scale={scale}
                    estimate={estimate}
                    active={n >= visibleRange[0] && n <= visibleRange[1]}
                    query={query}
                    highlights={highlightsByPage.get(n) ?? emptyNotes}
                    onHighlightClick={onHighlightClick}
                    bookmarked={bookmarkedPages.has(n)}
                  />
                </div>
              ))
              )}
            </div>
          )}
        </div>

        {/* Side arrows for single-page mode on larger screens */}
        {ready && mode === 'single' && !narrow && (
          <>
            <button
              aria-label="Previous page"
              onClick={() => turn(-1)}
              disabled={page <= 1}
              className={`absolute top-1/2 left-3 z-20 -translate-y-1/2 p-3 text-muted transition-opacity hover:text-ink disabled:opacity-0 ${showChrome ? 'opacity-100' : 'opacity-0'}`}
            >
              <ChevronLeft size={28} strokeWidth={1} />
            </button>
            <button
              aria-label="Next page"
              onClick={() => turn(1)}
              disabled={lastShown >= numPages}
              className={`absolute top-1/2 right-3 z-20 -translate-y-1/2 p-3 text-muted transition-opacity hover:text-ink disabled:opacity-0 ${showChrome ? 'opacity-100' : 'opacity-0'}`}
            >
              <ChevronRight size={28} strokeWidth={1} />
            </button>
          </>
        )}

        {/* Bottom bar */}
        {ready && (
          <footer
            onMouseEnter={() => (hoveringChrome.current = true)}
            onMouseLeave={() => (hoveringChrome.current = false)}
            className={`absolute inset-x-0 bottom-0 z-30 border-t border-line bg-canvas/90 backdrop-blur-md safe-bottom transition-all duration-500 ease-[var(--ease-editorial)] ${
              showChrome ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-full opacity-0'
            }`}
          >
            <div className="flex h-14 items-center gap-3 px-3 sm:h-16 sm:gap-5 sm:px-6">
              <button className="btn btn-quiet btn-icon btn-sm" onClick={() => turn(-1)} disabled={page <= 1} aria-label="Previous page">
                <ChevronLeft size={18} />
              </button>
              <input
                type="range"
                min={1}
                max={numPages}
                value={page}
                onChange={(e) => goTo(Number(e.target.value))}
                className="h-1 flex-1 cursor-pointer accent-[var(--rust)]"
                aria-label="Page"
              />
              <form
                className="flex items-baseline gap-1.5 text-sm"
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = parseInt(pageInput, 10);
                  if (Number.isFinite(n)) goTo(n);
                  (document.activeElement as HTMLElement)?.blur();
                }}
              >
                <input
                  className="numeral w-12 border-b border-line-strong bg-transparent text-center text-base focus:border-rust-ink focus:outline-none"
                  inputMode="numeric"
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
                  onBlur={() => setPageInput(String(page))}
                  aria-label="Go to page"
                />
                <span className="numeral text-muted">/ {numPages}</span>
              </form>
              <span className="numeral hidden w-10 text-right text-xs text-faint sm:block">{Math.round(pct)}%</span>
              <button className="btn btn-quiet btn-icon btn-sm" onClick={() => turn(1)} disabled={lastShown >= numPages} aria-label="Next page">
                <ChevronRight size={18} />
              </button>
            </div>
          </footer>
        )}

        {/* A whisper of progress when the controls are hidden */}
        {ready && !showChrome && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 safe-bottom">
            <ProgressLine value={pct} />
          </div>
        )}

        {/* Selection toolbar */}
        {selection && (
          <div
            className="fixed z-40 flex -translate-x-1/2 -translate-y-full animate-fade items-center gap-1 border border-line-strong bg-surface p-1.5 shadow-2xl"
            style={{ left: clamp(selection.x, 120, window.innerWidth - 120), top: Math.max(70, selection.y - 10) }}
            onMouseDown={(e) => e.preventDefault()}
          >
            {HIGHLIGHT_COLOURS.map((c) => (
              <button key={c} aria-label="Highlight" title="Highlight" className="h-7 w-7 p-1.5" onClick={() => saveHighlight(c)}>
                <span className="block h-full w-full rounded-full" style={{ background: c }} />
              </button>
            ))}
            <span className="mx-1 h-5 w-px bg-line-strong" />
            <button className="btn btn-quiet btn-sm" onClick={() => saveHighlight(HIGHLIGHT_COLOURS[0], true)}>
              <NotebookPen size={13} /> Note
            </button>
            <button
              className="btn btn-quiet btn-icon btn-sm"
              aria-label="Copy"
              onClick={() => {
                navigator.clipboard?.writeText(selection.text).then(() => toast('Copied.'));
              }}
            >
              <Copy size={13} />
            </button>
          </div>
        )}
      </div>

      {/* Side panel */}
      {panel && (
        <div className="absolute inset-0 z-40 flex animate-fade justify-end bg-black/40 sm:relative sm:inset-auto sm:bg-transparent">
          <div className="h-full w-full pt-[env(safe-area-inset-top)] sm:w-auto">
            <ReaderPanel
              tab={panel}
              setTab={setPanel}
              onClose={() => {
                setPanel(null);
                setFocusNoteId(null);
              }}
              page={page}
              goTo={(n) => {
                goTo(n);
                if (narrow) setPanel(null);
              }}
              bookmarks={ann.bookmarks}
              notes={ann.notes}
              onToggleBookmark={toggleBookmark}
              onUpdateBookmark={(bid, note) => ann.updateBookmark(bid, note).catch((e) => error(errorMessage(e)))}
              onRemoveBookmark={(bid) => ann.removeBookmark(bid).catch((e) => error(errorMessage(e)))}
              onAddNote={(kind: NoteKind, content: string) =>
                ann
                  .addNote({ book_id: book.id, page_number: page, kind, content })
                  .then(() => undefined)
                  .catch((e) => error(errorMessage(e)))
              }
              onUpdateNote={async (nid, content) => {
                const n = ann.notes.find((x) => x.id === nid);
                if (!content && !n?.quote) {
                  error('A note cannot be empty — delete it instead.');
                  throw new Error('empty');
                }
                await ann.updateNote(nid, { content }).catch((e) => error(errorMessage(e)));
              }}
              onRemoveNote={(nid) => ann.removeNote(nid).catch((e) => error(errorMessage(e)))}
              doc={doc}
              query={query}
              setQuery={setQuery}
              focusNoteId={focusNoteId}
            />
          </div>
        </div>
      )}
    </div>
  );
}
