import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { kvGet, kvSet } from '@/lib/offline';
import type { Bookmark, HighlightRect, Note, NoteKind } from '@/lib/types';

export interface NewNote {
  book_id: string | null;
  page_number: number | null;
  kind: NoteKind;
  content: string;
  quote?: string | null;
  color?: string | null;
  rects?: HighlightRect[] | null;
}

/** Bookmarks and notes for one book, with optimistic updates and an offline cache. */
export function useAnnotations(bookId: string | undefined) {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);

  const cacheKey = bookId ? `annotations:${bookId}` : null;

  const load = useCallback(async () => {
    if (!bookId || !cacheKey) return;
    const cached = await kvGet<{ bookmarks: Bookmark[]; notes: Note[] }>(cacheKey);
    if (cached) {
      setBookmarks(cached.bookmarks);
      setNotes(cached.notes);
      setLoading(false);
    }
    const [b, n] = await Promise.all([
      supabase.from('bookmarks').select('*').eq('book_id', bookId).order('page_number'),
      supabase.from('notes').select('*').eq('book_id', bookId).order('page_number', { ascending: true, nullsFirst: true }).order('created_at'),
    ]);
    if (!b.error && !n.error) {
      setBookmarks(b.data as Bookmark[]);
      setNotes(n.data as Note[]);
      kvSet(cacheKey, { bookmarks: b.data, notes: n.data });
    }
    setLoading(false);
  }, [bookId, cacheKey]);

  useEffect(() => {
    load();
  }, [load]);

  // Keep the offline cache current after every local change.
  useEffect(() => {
    if (cacheKey && !loading) kvSet(cacheKey, { bookmarks, notes });
  }, [cacheKey, bookmarks, notes, loading]);

  const addBookmark = useCallback(
    async (page: number, note: string | null = null) => {
      if (!bookId) return;
      const { data, error } = await supabase
        .from('bookmarks')
        .upsert({ book_id: bookId, page_number: page, note }, { onConflict: 'user_id,book_id,page_number' })
        .select()
        .single();
      if (error) throw error;
      setBookmarks((prev) => [...prev.filter((b) => b.page_number !== page), data as Bookmark].sort((a, b) => a.page_number - b.page_number));
    },
    [bookId],
  );

  const updateBookmark = useCallback(async (id: string, note: string | null) => {
    const { data, error } = await supabase.from('bookmarks').update({ note }).eq('id', id).select().single();
    if (error) throw error;
    setBookmarks((prev) => prev.map((b) => (b.id === id ? (data as Bookmark) : b)));
  }, []);

  const removeBookmark = useCallback(async (id: string) => {
    const { error } = await supabase.from('bookmarks').delete().eq('id', id);
    if (error) throw error;
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  const addNote = useCallback(async (n: NewNote) => {
    const { data, error } = await supabase.from('notes').insert(n).select().single();
    if (error) throw error;
    setNotes((prev) => [...prev, data as Note].sort((a, b) => (a.page_number ?? 0) - (b.page_number ?? 0)));
    return data as Note;
  }, []);

  const updateNote = useCallback(async (id: string, patch: Partial<Pick<Note, 'content' | 'kind' | 'page_number' | 'color'>>) => {
    const { data, error } = await supabase.from('notes').update(patch).eq('id', id).select().single();
    if (error) throw error;
    setNotes((prev) => prev.map((n) => (n.id === id ? (data as Note) : n)));
  }, []);

  const removeNote = useCallback(async (id: string) => {
    const { error } = await supabase.from('notes').delete().eq('id', id);
    if (error) throw error;
    setNotes((prev) => prev.filter((n) => n.id !== id));
  }, []);

  return { bookmarks, notes, loading, reload: load, addBookmark, updateBookmark, removeBookmark, addNote, updateNote, removeNote };
}
