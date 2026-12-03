import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

/**
 * Everything the app keeps on this device lives here:
 *  - files:     PDFs (and their covers) the user explicitly downloaded for offline reading
 *  - progress:  the latest reading position per book, with a `dirty` flag while unsynced
 *  - activity:  queued reading-activity increments waiting for a connection
 *  - kv:        small cached snapshots (library metadata) so the app can open offline
 */
export interface OfflineFile {
  bookId: string;
  storagePath: string;
  blob: Blob;
  size: number;
  coverBlob: Blob | null;
  savedAt: string;
}

export interface LocalProgress {
  bookId: string;
  current_page: number;
  progress_percentage: number;
  completed: boolean;
  last_read_at: string;
  dirty: boolean;
}

export interface PendingActivity {
  id?: number;
  book_id: string;
  date: string;
  pages: number;
  seconds: number;
}

interface RRSchema extends DBSchema {
  files: { key: string; value: OfflineFile };
  progress: { key: string; value: LocalProgress };
  activity: { key: number; value: PendingActivity };
  kv: { key: string; value: unknown };
}

let dbPromise: Promise<IDBPDatabase<RRSchema>> | null = null;

function db() {
  if (!dbPromise) {
    dbPromise = openDB<RRSchema>('reading-room', 1, {
      upgrade(d) {
        d.createObjectStore('files', { keyPath: 'bookId' });
        d.createObjectStore('progress', { keyPath: 'bookId' });
        d.createObjectStore('activity', { keyPath: 'id', autoIncrement: true });
        d.createObjectStore('kv');
      },
    });
  }
  return dbPromise;
}

// ---------------------------------------------------------------- offline files
const listeners = new Set<() => void>();
export function onOfflineFilesChanged(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = () => listeners.forEach((fn) => fn());

export async function saveOfflineFile(file: OfflineFile) {
  await (await db()).put('files', file);
  emit();
}

export async function getOfflineFile(bookId: string) {
  return (await db()).get('files', bookId);
}

export async function removeOfflineFile(bookId: string) {
  await (await db()).delete('files', bookId);
  emit();
}

/** Ids + sizes of everything downloaded, without loading the blobs' bytes. */
export async function listOfflineFiles(): Promise<{ bookId: string; size: number; storagePath: string; savedAt: string }[]> {
  const all = await (await db()).getAll('files');
  return all.map(({ bookId, size, storagePath, savedAt }) => ({ bookId, size, storagePath, savedAt }));
}

export async function getOfflineCover(bookId: string): Promise<Blob | null> {
  const f = await (await db()).get('files', bookId);
  return f?.coverBlob ?? null;
}

// ---------------------------------------------------------------- progress
export async function getLocalProgress(bookId: string) {
  return (await db()).get('progress', bookId);
}

export async function putLocalProgress(p: LocalProgress) {
  await (await db()).put('progress', p);
}

export async function getDirtyProgress() {
  return (await (await db()).getAll('progress')).filter((p) => p.dirty);
}

export async function getAllLocalProgress() {
  return (await db()).getAll('progress');
}

export async function deleteLocalProgress(bookId: string) {
  await (await db()).delete('progress', bookId);
}

// ---------------------------------------------------------------- activity queue
export async function queueActivity(a: PendingActivity) {
  await (await db()).add('activity', a);
}

export async function getQueuedActivity() {
  return (await db()).getAll('activity');
}

export async function deleteQueuedActivity(id: number) {
  await (await db()).delete('activity', id);
}

// ---------------------------------------------------------------- key/value
export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('kv', key)) as T | undefined;
}

export async function kvSet(key: string, value: unknown) {
  await (await db()).put('kv', value, key);
}

/** Wipe everything stored on this device (used on sign-out). */
export async function clearDeviceData() {
  const d = await db();
  await Promise.all([d.clear('files'), d.clear('progress'), d.clear('activity'), d.clear('kv')]);
  emit();
}

export async function storageEstimate() {
  if (!navigator.storage?.estimate) return null;
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  return { usage, quota };
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persisted && !(await navigator.storage.persisted())) {
      await navigator.storage.persist?.();
    }
  } catch {
    /* not supported — fine */
  }
}
