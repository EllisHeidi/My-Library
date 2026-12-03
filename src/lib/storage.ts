import * as tus from 'tus-js-client';
import { BUCKETS, supabase, supabaseAnonKey, supabaseUrl } from './supabase';

type Bucket = (typeof BUCKETS)[keyof typeof BUCKETS];

// ----------------------------------------------------------------------------
// Signed URLs — every bucket is private, so files are only reachable through
// short-lived signed URLs generated for the signed-in owner.
// ----------------------------------------------------------------------------
const COVER_TTL = 60 * 60 * 24 * 6; // 6 days: stable URLs let the browser cache covers
const PDF_TTL = 60 * 60 * 2; // 2 hours: plenty for one reading session

interface CachedUrl {
  url: string;
  expires: number;
}
const urlCache = new Map<string, CachedUrl>();
const CACHE_KEY = 'rr.signed-urls';

try {
  const saved = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as Record<string, CachedUrl>;
  for (const [k, v] of Object.entries(saved)) if (v.expires > Date.now() + 60_000) urlCache.set(k, v);
} catch {
  /* ignore */
}

let persistTimer: number | undefined;
function persistCache() {
  clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    const obj: Record<string, CachedUrl> = {};
    urlCache.forEach((v, k) => {
      if (k.startsWith(`${BUCKETS.covers}:`) || k.startsWith(`${BUCKETS.avatars}:`)) obj[k] = v;
    });
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(obj));
    } catch {
      /* quota — not important */
    }
  }, 500);
}

export function clearSignedUrlCache() {
  urlCache.clear();
  localStorage.removeItem(CACHE_KEY);
}

// Batch: many covers asking for URLs in the same tick become one API request.
const pending = new Map<Bucket, Map<string, { resolve: (u: string | null) => void }[]>>();
let batchTimer: number | undefined;

function flushBatch() {
  batchTimer = undefined;
  const work = new Map(pending);
  pending.clear();
  work.forEach(async (paths, bucket) => {
    const list = [...paths.keys()];
    const ttl = bucket === BUCKETS.books ? PDF_TTL : COVER_TTL;
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(list, ttl);
    const byPath = new Map<string, string | null>();
    if (!error && data) {
      for (const item of data) {
        if (item.path && item.signedUrl && !item.error) {
          byPath.set(item.path, item.signedUrl);
          urlCache.set(`${bucket}:${item.path}`, { url: item.signedUrl, expires: Date.now() + ttl * 1000 });
        }
      }
      persistCache();
    }
    paths.forEach((waiters, path) => waiters.forEach((w) => w.resolve(byPath.get(path) ?? null)));
  });
}

export function getSignedUrl(bucket: Bucket, path: string): Promise<string | null> {
  const cached = urlCache.get(`${bucket}:${path}`);
  if (cached && cached.expires > Date.now() + 5 * 60_000) return Promise.resolve(cached.url);
  return new Promise((resolve) => {
    if (!pending.has(bucket)) pending.set(bucket, new Map());
    const m = pending.get(bucket)!;
    if (!m.has(path)) m.set(path, []);
    m.get(path)!.push({ resolve });
    if (!batchTimer) batchTimer = window.setTimeout(flushBatch, 16);
  });
}

export function peekSignedUrl(bucket: Bucket, path: string): string | null {
  const cached = urlCache.get(`${bucket}:${path}`);
  return cached && cached.expires > Date.now() + 5 * 60_000 ? cached.url : null;
}

// ----------------------------------------------------------------------------
// Uploads
// ----------------------------------------------------------------------------
export interface UploadHandle {
  promise: Promise<void>;
  abort: () => void;
}

/**
 * Resumable (TUS) upload straight to Supabase Storage. Supports progress,
 * cancellation, automatic retries and files far larger than a normal request.
 */
export function uploadResumable(
  bucket: Bucket,
  path: string,
  file: Blob,
  contentType: string,
  onProgress: (fraction: number) => void,
): UploadHandle {
  let upload: tus.Upload | null = null;
  let aborted = false;
  let rejectInner: ((e: unknown) => void) | null = null;

  const promise = (async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Your session has expired. Please sign in again.');
    if (aborted) throw new DOMException('Upload cancelled', 'AbortError');

    await new Promise<void>((resolve, reject) => {
      rejectInner = reject;
      upload = new tus.Upload(file, {
        endpoint: `${supabaseUrl}/storage/v1/upload/resumable`,
        retryDelays: [0, 1500, 4000, 10000, 20000],
        headers: { authorization: `Bearer ${token}`, apikey: supabaseAnonKey, 'x-upsert': 'false' },
        uploadDataDuringCreation: true,
        removeFingerprintOnSuccess: true,
        chunkSize: 6 * 1024 * 1024, // Supabase requires exactly 6 MB chunks
        metadata: { bucketName: bucket, objectName: path, contentType, cacheControl: '3600' },
        onError: (err) => {
          const body = (err as tus.DetailedError).originalResponse?.getBody?.() ?? '';
          if (/maximum allowed size|too large/i.test(body + err.message)) {
            reject(new Error('This file is larger than your Supabase storage limit allows.'));
          } else reject(err);
        },
        onProgress: (sent, total) => onProgress(total ? sent / total : 0),
        onSuccess: () => resolve(),
      });
      upload.findPreviousUploads().then((prev) => {
        if (prev.length) upload!.resumeFromPreviousUpload(prev[0]);
        upload!.start();
      });
    });
  })();

  return {
    promise,
    abort: () => {
      aborted = true;
      // `true` asks the server to discard the partial upload. tus does not call
      // onError on abort, so settle the promise ourselves.
      upload?.abort(true).catch(() => undefined);
      rejectInner?.(new DOMException('Upload cancelled', 'AbortError'));
    },
  };
}

/** Small files (covers, avatars) go up in a single request. */
export async function uploadSmall(bucket: Bucket, path: string, blob: Blob, contentType = 'image/jpeg') {
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType, upsert: true, cacheControl: '604800' });
  if (error) throw error;
}

export async function removeFiles(bucket: Bucket, paths: (string | null | undefined)[]) {
  const list = paths.filter(Boolean) as string[];
  if (!list.length) return;
  const { error } = await supabase.storage.from(bucket).remove(list);
  if (error) throw error;
  list.forEach((p) => urlCache.delete(`${bucket}:${p}`));
}

/** Download a private file with progress (used for offline copies and backups). */
export async function downloadWithProgress(
  bucket: Bucket,
  path: string,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const url = await getSignedUrl(bucket, path);
  if (!url) throw new Error('Could not access this file. It may have been removed.');
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}).`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total && onProgress) onProgress(received / total);
  }
  return new Blob(chunks, { type: res.headers.get('content-type') || 'application/octet-stream' });
}

/** All object paths under a user's folder in a bucket (two levels: <uid>/<bookId>/<file>). */
export async function listUserFiles(bucket: Bucket, userId: string): Promise<{ path: string; size: number }[]> {
  const out: { path: string; size: number }[] = [];
  const { data: folders, error } = await supabase.storage.from(bucket).list(userId, { limit: 1000 });
  if (error) throw error;
  for (const entry of folders ?? []) {
    if (entry.id) {
      out.push({ path: `${userId}/${entry.name}`, size: (entry.metadata as { size?: number })?.size ?? 0 });
      continue;
    }
    const { data: files } = await supabase.storage.from(bucket).list(`${userId}/${entry.name}`, { limit: 1000 });
    for (const f of files ?? []) {
      if (f.id) out.push({ path: `${userId}/${entry.name}/${f.name}`, size: (f.metadata as { size?: number })?.size ?? 0 });
    }
  }
  return out;
}
