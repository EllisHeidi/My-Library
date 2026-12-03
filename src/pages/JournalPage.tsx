import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useLibrary } from '@/contexts/LibraryContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { PageLoader, Spinner } from '@/components/ui/Spinner';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { errorMessage, supabase } from '@/lib/supabase';
import { kvGet, kvSet } from '@/lib/offline';
import { formatDate, pluralise } from '@/lib/format';
import type { Note, NoteKind } from '@/lib/types';

const KINDS: { value: NoteKind; label: string; plural: string }[] = [
  { value: 'reflection', label: 'Reflection', plural: 'Reflections' },
  { value: 'quote', label: 'Quote', plural: 'Quotes' },
  { value: 'idea', label: 'Idea', plural: 'Ideas' },
  { value: 'note', label: 'Note', plural: 'Notes' },
  { value: 'highlight', label: 'Highlight', plural: 'Highlights' },
];
const LABEL = Object.fromEntries(KINDS.map((k) => [k.value, k.label])) as Record<NoteKind, string>;

interface Draft {
  id?: string;
  kind: NoteKind;
  book_id: string;
  page: string;
  content: string;
  quote: string | null;
}

const emptyDraft: Draft = { kind: 'reflection', book_id: '', page: '', content: '', quote: null };

export function JournalPage() {
  useDocumentTitle('Reading Journal');
  const { user } = useAuth();
  const { books, byId } = useLibrary();
  const { error, success } = useToast();
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<NoteKind | null>(null);
  const [bookFilter, setBookFilter] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Note | null>(null);

  useEffect(() => {
    if (!user) return;
    const key = `journal:${user.id}`;
    (async () => {
      const cached = await kvGet<Note[]>(key);
      if (cached) {
        setNotes(cached);
        setLoading(false);
      }
      const { data, error: err } = await supabase.from('notes').select('*').order('created_at', { ascending: false });
      if (!err && data) {
        setNotes(data as Note[]);
        kvSet(key, data);
      }
      setLoading(false);
    })();
  }, [user]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return notes.filter((n) => {
      if (kind && n.kind !== kind) return false;
      if (bookFilter && n.book_id !== bookFilter) return false;
      if (!needle) return true;
      const book = n.book_id ? byId.get(n.book_id) : null;
      return `${n.content} ${n.quote ?? ''} ${book?.title ?? ''} ${book?.author ?? ''}`.toLowerCase().includes(needle);
    });
  }, [notes, q, kind, bookFilter, byId]);

  // Group by month, newest first.
  const groups = useMemo(() => {
    const m = new Map<string, Note[]>();
    for (const n of visible) {
      const key = new Date(n.created_at).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
      if (!m.has(key)) m.set(key, []);
      m.get(key)!.push(n);
    }
    return [...m.entries()];
  }, [visible]);

  const save = async () => {
    if (!draft) return;
    const content = draft.content.trim();
    if (!content && !draft.quote) return error('Write something first.');
    const page = draft.page ? parseInt(draft.page, 10) : null;
    if (page !== null && !draft.book_id) return error('Choose a book to attach a page number.');
    const book = draft.book_id ? byId.get(draft.book_id) : null;
    if (page !== null && book?.total_pages && page > book.total_pages) return error(`That book has ${book.total_pages} pages.`);
    setSaving(true);
    try {
      const payload = { kind: draft.kind, book_id: draft.book_id || null, page_number: page, content };
      if (draft.id) {
        const { data, error: err } = await supabase.from('notes').update(payload).eq('id', draft.id).select().single();
        if (err) throw err;
        setNotes((prev) => prev.map((n) => (n.id === draft.id ? (data as Note) : n)));
        success('Entry updated.');
      } else {
        const { data, error: err } = await supabase.from('notes').insert(payload).select().single();
        if (err) throw err;
        setNotes((prev) => [data as Note, ...prev]);
        success('Entry added to your journal.');
      }
      setDraft(null);
    } catch (e) {
      error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading && !notes.length) return <PageLoader />;

  const counts = Object.fromEntries(KINDS.map((k) => [k.value, notes.filter((n) => n.kind === k.value).length]));
  const booksWithNotes = books.filter((b) => notes.some((n) => n.book_id === b.id));

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow="Commonplace book"
        title={
          <>
            Reading <em className="text-wine-ink">Journal</em>
          </>
        }
        intro="Thoughts, favourite lines and small revelations — everything you have written in the margins."
        actions={
          <button className="btn btn-primary" onClick={() => setDraft({ ...emptyDraft })}>
            <Plus size={15} /> New entry
          </button>
        }
      />

      <div className="mb-12 space-y-5 border-y border-line py-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={14} className="absolute top-1/2 left-0 -translate-y-1/2 text-faint" />
            <input type="search" className="field pl-6" placeholder="Search your journal…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {booksWithNotes.length > 0 && (
            <select className="field-box !w-auto !py-1.5 text-xs" value={bookFilter} onChange={(e) => setBookFilter(e.target.value)} aria-label="Filter by book">
              <option value="">All books</option>
              {booksWithNotes.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="chip" aria-pressed={kind === null} onClick={() => setKind(null)}>
            Everything · {notes.length}
          </button>
          {KINDS.map((k) => (
            <button key={k.value} className="chip" aria-pressed={kind === k.value} onClick={() => setKind(kind === k.value ? null : k.value)}>
              {k.plural} · {counts[k.value]}
            </button>
          ))}
        </div>
      </div>

      {!notes.length ? (
        <EmptyState
          mark="✎"
          title="The first page is blank"
          body="Write a reflection here, or select text while reading to keep a highlight."
          action={
            <button className="btn btn-primary" onClick={() => setDraft({ ...emptyDraft })}>
              Write the first entry
            </button>
          }
        />
      ) : !visible.length ? (
        <p className="serif py-16 text-center text-lg text-muted">Nothing matches that search.</p>
      ) : (
        <div className="space-y-16">
          {groups.map(([month, list]) => (
            <section key={month}>
              <h2 className="eyebrow mb-6 flex items-center gap-4">
                {month}
                <span className="h-px flex-1 bg-line" />
                <span className="text-faint">{pluralise(list.length, 'entry', 'entries')}</span>
              </h2>
              <ol className="space-y-px">
                {list.map((n) => {
                  const book = n.book_id ? byId.get(n.book_id) : null;
                  return (
                    <li key={n.id} className="group grid gap-3 border-b border-line py-7 sm:grid-cols-[8rem_1fr_auto] sm:gap-8">
                      <div className="text-xs text-muted">
                        <p className="numeral text-2xl text-ink">{new Date(n.created_at).getDate()}</p>
                        <p className="mt-1">{formatDate(n.created_at, { weekday: 'long' })}</p>
                        <p className="mt-3 text-[10px] tracking-[0.16em] text-rust-ink uppercase">{LABEL[n.kind]}</p>
                      </div>
                      <div className="min-w-0">
                        {n.quote && (
                          <blockquote className="serif mb-3 border-l-2 border-rust pl-4 text-xl leading-snug italic">“{n.quote}”</blockquote>
                        )}
                        {n.content &&
                          (n.kind === 'quote' ? (
                            <blockquote className="serif text-2xl leading-snug italic">“{n.content}”</blockquote>
                          ) : (
                            <p className="serif text-lg leading-relaxed whitespace-pre-line text-ink-soft">{n.content}</p>
                          ))}
                        {book && (
                          <p className="mt-4 text-xs text-muted">
                            —{' '}
                            <Link to={`/books/${book.id}`} className="serif text-sm italic hover:text-ink">
                              {book.title}
                            </Link>
                            {n.page_number && (
                              <Link to={`/read/${book.id}?page=${n.page_number}`} className="ml-2 hover:text-ink">
                                p. {n.page_number}
                              </Link>
                            )}
                          </p>
                        )}
                      </div>
                      <div className="flex gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                        <button
                          className="btn btn-quiet btn-icon btn-sm"
                          aria-label="Edit entry"
                          onClick={() =>
                            setDraft({
                              id: n.id,
                              kind: n.kind,
                              book_id: n.book_id ?? '',
                              page: n.page_number ? String(n.page_number) : '',
                              content: n.content,
                              quote: n.quote,
                            })
                          }
                        >
                          <Pencil size={13} />
                        </button>
                        <button className="btn btn-quiet btn-icon btn-sm hover:text-danger!" aria-label="Delete entry" onClick={() => setDeleting(n)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}

      <Modal
        open={!!draft}
        onClose={() => setDraft(null)}
        eyebrow={draft?.id ? 'Edit entry' : 'New entry'}
        title={draft?.id ? 'Revise' : 'In the margin'}
        size="md"
        locked={saving}
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={save} disabled={saving}>
              {saving && <Spinner size={14} />} Save
            </button>
          </>
        }
      >
        {draft && (
          <div className="space-y-7">
            <div className="flex flex-wrap gap-2">
              {KINDS.filter((k) => k.value !== 'highlight' || draft.kind === 'highlight').map((k) => (
                <button key={k.value} className="chip" aria-pressed={draft.kind === k.value} onClick={() => setDraft({ ...draft, kind: k.value })}>
                  {k.label}
                </button>
              ))}
            </div>
            {draft.quote && <blockquote className="serif border-l-2 border-rust pl-4 text-lg italic">“{draft.quote}”</blockquote>}
            <textarea
              autoFocus
              className="field-box serif min-h-44 !text-lg leading-relaxed"
              placeholder={draft.kind === 'quote' ? 'The line you want to keep…' : 'What are you thinking?'}
              value={draft.content}
              maxLength={20000}
              onChange={(e) => setDraft({ ...draft, content: e.target.value })}
            />
            <div className="grid grid-cols-[1fr_6rem] gap-6">
              <label>
                <span className="eyebrow label">Book</span>
                <select className="field" value={draft.book_id} onChange={(e) => setDraft({ ...draft, book_id: e.target.value })}>
                  <option value="">Not about a particular book</option>
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="eyebrow label">Page</span>
                <input
                  className="field"
                  inputMode="numeric"
                  value={draft.page}
                  disabled={!draft.book_id}
                  onChange={(e) => setDraft({ ...draft, page: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                />
              </label>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        danger
        title="Delete this entry?"
        confirmLabel="Delete"
        body="This entry will be removed from your journal permanently."
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          const { error: err } = await supabase.from('notes').delete().eq('id', deleting.id);
          if (err) return error(errorMessage(err));
          setNotes((prev) => prev.filter((n) => n.id !== deleting.id));
        }}
      />
    </div>
  );
}
