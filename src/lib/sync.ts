import { supabase } from './supabase';
import type { ReadingProgress } from './types';
import {
  deleteQueuedActivity,
  getDirtyProgress,
  getLocalProgress,
  getQueuedActivity,
  putLocalProgress,
  queueActivity,
  type LocalProgress,
} from './offline';
import { localDateKey } from './format';

/**
 * Reading progress is written to IndexedDB first (instant, works offline) and
 * pushed to Supabase through `sync_reading_progress`, which applies
 * "newest reading position wins" so devices never clobber each other.
 */

type ProgressListener = (row: ReadingProgress) => void;
const progressListeners = new Set<ProgressListener>();
export function onRemoteProgress(fn: ProgressListener) {
  progressListeners.add(fn);
  return () => progressListeners.delete(fn);
}

export async function recordProgressLocally(input: {
  bookId: string;
  page: number;
  totalPages: number;
  completed?: boolean;
}): Promise<LocalProgress> {
  const prev = await getLocalProgress(input.bookId);
  const pct = input.totalPages > 0 ? Math.min(100, Math.round((input.page / input.totalPages) * 10000) / 100) : 0;
  const reachedEnd = input.totalPages > 0 && input.page >= input.totalPages;
  const local: LocalProgress = {
    bookId: input.bookId,
    current_page: Math.max(1, input.page),
    progress_percentage: pct,
    // Reaching the last page completes the book; it stays completed until explicitly reset.
    completed: input.completed ?? (reachedEnd || Boolean(prev?.completed)),
    last_read_at: new Date().toISOString(),
    dirty: true,
  };
  await putLocalProgress(local);
  return local;
}

/** Push one local progress entry. Returns the authoritative server row, or null if offline. */
export async function pushProgress(local: LocalProgress): Promise<ReadingProgress | null> {
  if (!navigator.onLine) return null;
  const { data, error } = await supabase.rpc('sync_reading_progress', {
    p_book_id: local.bookId,
    p_current_page: local.current_page,
    p_progress_percentage: local.progress_percentage,
    p_completed: local.completed,
    p_last_read_at: local.last_read_at,
  });
  if (error) {
    // The book was deleted elsewhere: drop the orphaned local entry.
    if (error.code === '23503') {
      await putLocalProgress({ ...local, dirty: false });
      return null;
    }
    throw error;
  }
  const row = data as ReadingProgress;
  // Only mark clean if nothing newer was written locally while we were sending.
  const current = await getLocalProgress(local.bookId);
  if (current && current.last_read_at === local.last_read_at) {
    await putLocalProgress({
      bookId: row.book_id,
      current_page: row.current_page,
      progress_percentage: Number(row.progress_percentage),
      completed: row.completed,
      last_read_at: row.last_read_at,
      dirty: false,
    });
  }
  progressListeners.forEach((fn) => fn(row));
  return row;
}

/** Store an activity increment locally; it is sent with the next flush. */
export async function recordActivity(bookId: string, pages: number, seconds: number) {
  if (pages <= 0 && seconds < 5) return;
  await queueActivity({ book_id: bookId, date: localDateKey(), pages, seconds: Math.round(seconds) });
}

let flushing: Promise<void> | null = null;
let flushAgain = false;

/** Send every unsynced progress entry and queued activity row. Safe to call often. */
export function flushPending(): Promise<void> {
  // A flush requested mid-flight (e.g. the network just came back while a failing
  // flush is running) must not be swallowed: run once more when the current one ends.
  if (flushing) {
    flushAgain = true;
    return flushing;
  }
  flushing = (async () => {
    if (!navigator.onLine) return;
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;

    for (const p of await getDirtyProgress()) {
      try {
        await pushProgress(p);
      } catch (e) {
        console.warn('[sync] progress', e);
      }
    }
    for (const a of await getQueuedActivity()) {
      try {
        const { error } = await supabase.rpc('log_reading_activity', {
          p_book_id: a.book_id,
          p_date: a.date,
          p_pages: a.pages,
          p_seconds: a.seconds,
        });
        // 23503 = book no longer exists; discard rather than retry forever.
        if (!error || error.code === '23503') await deleteQueuedActivity(a.id!);
      } catch (e) {
        console.warn('[sync] activity', e);
      }
    }
  })().finally(() => {
    flushing = null;
    if (flushAgain) {
      flushAgain = false;
      void flushPending();
    }
  });
  return flushing;
}

/** Choose between a local and a remote position: the most recently read wins. */
export function newestProgress(local: LocalProgress | undefined, remote: ReadingProgress | null) {
  if (!local) return remote ? { page: remote.current_page, completed: remote.completed } : null;
  if (!remote) return { page: local.current_page, completed: local.completed };
  return new Date(local.last_read_at) >= new Date(remote.last_read_at)
    ? { page: local.current_page, completed: local.completed }
    : { page: remote.current_page, completed: remote.completed };
}
