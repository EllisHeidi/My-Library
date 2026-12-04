import { useEffect, useRef, useState } from 'react';
import { Bookmark as BookmarkIcon, Highlighter, Pencil, Search, Trash2, X } from 'lucide-react';
import type { PDFDocumentProxy } from '@/lib/pdf';
import type { Bookmark, Note, NoteKind } from '@/lib/types';
import { Spinner } from '../ui/Spinner';

export type PanelTab = 'bookmarks' | 'notes' | 'search';

export interface SearchHit {
  page: number;
  snippet: [string, string, string]; // before, match, after
}

interface Props {
  tab: PanelTab;
  setTab: (t: PanelTab) => void;
  onClose: () => void;
  page: number;
  goTo: (page: number) => void;
  bookmarks: Bookmark[];
  notes: Note[];
  onToggleBookmark: () => void;
  onUpdateBookmark: (id: string, note: string | null) => Promise<void>;
  onRemoveBookmark: (id: string) => Promise<void>;
  onAddNote: (kind: NoteKind, content: string) => Promise<void>;
  onUpdateNote: (id: string, content: string) => Promise<void>;
  onRemoveNote: (id: string) => Promise<void>;
  doc: PDFDocumentProxy | null;
  query: string;
  setQuery: (q: string) => void;
  focusNoteId?: string | null;
}

const KIND_LABEL: Record<NoteKind, string> = { note: 'Note', quote: 'Quote', idea: 'Idea', reflection: 'Reflection', highlight: 'Highlight' };

// Page texts are cached per document so repeated searches are instant.
const textCache = new WeakMap<PDFDocumentProxy, Map<number, string>>();

async function pageText(doc: PDFDocumentProxy, n: number) {
  if (!textCache.has(doc)) textCache.set(doc, new Map());
  const cache = textCache.get(doc)!;
  if (cache.has(n)) return cache.get(n)!;
  const page = await doc.getPage(n);
  const tc = await page.getTextContent();
  const text = tc.items
    .map((it) => ('str' in it ? it.str + (it.hasEOL ? ' ' : '') : ''))
    .join('')
    .replace(/\s+/g, ' ');
  cache.set(n, text);
  return text;
}

function SearchTab({ doc, query, setQuery, goTo, page }: Pick<Props, 'doc' | 'query' | 'setQuery' | 'goTo' | 'page'>) {
  const [input, setInput] = useState(query);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const runId = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const run = async (q: string) => {
    const id = ++runId.current;
    setQuery(q);
    setHits([]);
    if (!doc || q.trim().length < 2) return setProgress(null);
    setProgress(0); // show 'Searching…' straight away rather than '0 results'
    const needle = q.trim().toLowerCase();
    const found: SearchHit[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      if (runId.current !== id) return;
      const text = await pageText(doc, n);
      const lower = text.toLowerCase();
      let idx = lower.indexOf(needle);
      let perPage = 0;
      while (idx !== -1 && perPage < 5) {
        found.push({
          page: n,
          snippet: [text.slice(Math.max(0, idx - 50), idx), text.slice(idx, idx + needle.length), text.slice(idx + needle.length, idx + needle.length + 70)],
        });
        perPage++;
        idx = lower.indexOf(needle, idx + needle.length);
      }
      if (n % 10 === 0 || n === doc.numPages) {
        setHits([...found]);
        setProgress(n / doc.numPages);
      }
    }
    if (runId.current === id) setProgress(null);
  };

  const pagesWithHits = [...new Set(hits.map((h) => h.page))];
  const next = pagesWithHits.find((p) => p > page) ?? pagesWithHits[0];

  return (
    <div className="flex h-full flex-col">
      <form
        className="border-b border-line px-6 pb-5"
        onSubmit={(e) => {
          e.preventDefault();
          run(input);
        }}
      >
        <div className="relative">
          <Search size={14} className="absolute top-1/2 left-0 -translate-y-1/2 text-faint" />
          <input
            ref={inputRef}
            className="field pl-6"
            type="search"
            placeholder="Search this book…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </div>
        <div className="mt-3 flex items-center justify-between text-[12.5px] text-muted">
          <span>
            {progress !== null ? (
              <span className="flex items-center gap-2">
                <Spinner size={11} /> Searching… {Math.round(progress * 100)}%
              </span>
            ) : query.trim().length > 1 ? (
              `${hits.length}${hits.length >= 5 * pagesWithHits.length && hits.length ? '+' : ''} results on ${pagesWithHits.length} pages`
            ) : (
              'Press Enter to search'
            )}
          </span>
          {next && (
            <button type="button" className="text-ink underline underline-offset-4" onClick={() => goTo(next)}>
              Next match →
            </button>
          )}
        </div>
      </form>
      <ul className="flex-1 overflow-y-auto">
        {hits.map((h, i) => (
          <li key={i}>
            <button
              onClick={() => goTo(h.page)}
              className={`block w-full border-b border-line px-6 py-3 text-left text-[13px] leading-relaxed transition-colors hover:bg-raised ${h.page === page ? 'bg-raised' : ''}`}
            >
              <span className="numeral mr-2 text-xs text-faint">p. {h.page}</span>
              <span className="text-muted">…{h.snippet[0]}</span>
              <mark className="bg-rust/40 text-ink">{h.snippet[1]}</mark>
              <span className="text-muted">{h.snippet[2]}…</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Editable({ value, onSave, placeholder }: { value: string; onSave: (v: string) => Promise<void>; placeholder: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (!editing)
    return (
      <button className="group flex w-full items-start gap-2 text-left" onClick={() => (setDraft(value), setEditing(true))}>
        <span className={`flex-1 text-sm leading-relaxed whitespace-pre-line ${value ? 'text-ink-soft' : 'text-faint italic'}`}>{value || placeholder}</span>
        <Pencil size={11} className="mt-1 shrink-0 text-faint opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100" />
      </button>
    );
  return (
    <div>
      <textarea autoFocus className="field-box min-h-20 text-sm" value={draft} maxLength={20000} onChange={(e) => setDraft(e.target.value)} />
      <div className="mt-2 flex justify-end gap-2">
        <button className="btn btn-quiet btn-sm" onClick={() => setEditing(false)}>
          Cancel
        </button>
        <button className="btn btn-primary btn-sm" onClick={() => onSave(draft.trim()).then(() => setEditing(false))}>
          Save
        </button>
      </div>
    </div>
  );
}

export function ReaderPanel(props: Props) {
  const { tab, setTab, onClose, page, goTo, bookmarks, notes } = props;
  const [kind, setKind] = useState<NoteKind>('note');
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const isBookmarked = bookmarks.some((b) => b.page_number === page);

  useEffect(() => {
    if (props.focusNoteId) document.getElementById(`note-${props.focusNoteId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [props.focusNoteId]);

  return (
    <aside className="flex h-full w-full flex-col border-l border-line bg-surface sm:w-[380px]" aria-label="Reader panel">
      <div className="flex items-center justify-between px-6 pt-5 pb-4">
        <div className="segmented" role="tablist">
          {(['bookmarks', 'notes', 'search'] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} aria-pressed={tab === t} onClick={() => setTab(t)} className="capitalize">
              {t}
            </button>
          ))}
        </div>
        <button className="btn btn-quiet btn-icon btn-sm" onClick={onClose} aria-label="Close panel">
          <X size={16} />
        </button>
      </div>

      {tab === 'search' && <SearchTab doc={props.doc} query={props.query} setQuery={props.setQuery} goTo={goTo} page={page} />}

      {tab === 'bookmarks' && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="border-b border-line px-6 pb-5">
            <button className={`btn w-full ${isBookmarked ? 'btn-ghost' : 'btn-accent'}`} onClick={props.onToggleBookmark}>
              <BookmarkIcon size={14} fill={isBookmarked ? 'currentColor' : 'none'} />
              {isBookmarked ? `Remove bookmark on page ${page}` : `Bookmark page ${page}`}
            </button>
          </div>
          <ul className="flex-1 overflow-y-auto">
            {!bookmarks.length && <li className="serif px-6 py-8 text-muted">No bookmarks yet. Press B to mark the page you are on.</li>}
            {bookmarks.map((b) => (
              <li key={b.id} className={`border-b border-line px-6 py-4 ${b.page_number === page ? 'bg-raised' : ''}`}>
                <div className="mb-1.5 flex items-center justify-between">
                  <button className="numeral text-sm text-ink hover:text-rust-ink" onClick={() => goTo(b.page_number)}>
                    Page {b.page_number}
                  </button>
                  <button className="text-faint hover:text-danger" aria-label="Delete bookmark" onClick={() => props.onRemoveBookmark(b.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
                <Editable value={b.note ?? ''} placeholder="Add a description…" onSave={(v) => props.onUpdateBookmark(b.id, v || null)} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'notes' && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <form
            className="border-b border-line px-6 pb-5"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!draft.trim()) return;
              setSaving(true);
              try {
                await props.onAddNote(kind, draft.trim());
                setDraft('');
              } finally {
                setSaving(false);
              }
            }}
          >
            <textarea
              className="field-box min-h-24 text-sm"
              placeholder={`A note on page ${page}…`}
              value={draft}
              maxLength={20000}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (e.currentTarget.form as HTMLFormElement).requestSubmit();
              }}
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <select className="field !w-auto !py-1 text-xs" value={kind} onChange={(e) => setKind(e.target.value as NoteKind)} aria-label="Kind of note">
                <option value="note">Note</option>
                <option value="quote">Quote</option>
                <option value="idea">Idea</option>
                <option value="reflection">Reflection</option>
              </select>
              <button className="btn btn-primary btn-sm" disabled={saving || !draft.trim()}>
                {saving && <Spinner size={12} />} Add to page {page}
              </button>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-faint">
              <Highlighter size={11} /> Tip: select text on the page to highlight it.
            </p>
          </form>
          <ul className="flex-1 overflow-y-auto">
            {!notes.length && <li className="serif px-6 py-8 text-muted">Your notes and highlights for this book will appear here.</li>}
            {notes.map((n) => (
              <li
                id={`note-${n.id}`}
                key={n.id}
                className={`border-b border-line px-6 py-4 ${props.focusNoteId === n.id ? 'bg-raised' : n.page_number === page ? 'bg-raised/50' : ''}`}
              >
                <div className="mb-2 flex items-center justify-between text-[12.5px] tracking-[0.12em] text-faint uppercase">
                  <span className="flex items-center gap-2">
                    {n.kind === 'highlight' && <span className="h-2 w-2 rounded-full" style={{ background: n.color ?? '#d6a43c' }} />}
                    {KIND_LABEL[n.kind]}
                    {n.page_number && (
                      <button className="hover:text-ink" onClick={() => goTo(n.page_number!)}>
                        · p. {n.page_number}
                      </button>
                    )}
                  </span>
                  <button className="text-faint hover:text-danger" aria-label="Delete note" onClick={() => props.onRemoveNote(n.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
                {n.quote && <blockquote className="serif mb-2 border-l-2 border-rust pl-3 text-[15px] leading-snug italic">“{n.quote}”</blockquote>}
                <Editable value={n.content} placeholder={n.kind === 'highlight' ? 'Add a thought…' : 'Empty note'} onSave={(v) => props.onUpdateNote(n.id, v)} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}
