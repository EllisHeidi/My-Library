import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** False when the environment variables have not been provided yet. */
export const isSupabaseConfigured = Boolean(url && anonKey);
export const supabaseUrl = url ?? '';
export const supabaseAnonKey = anonKey ?? '';

/**
 * The browser only ever holds the public anon key. Every table is protected by
 * Row Level Security and every bucket is private, so this key alone grants nothing.
 */
export const supabase = createClient(url || 'http://localhost:54321', anonKey || 'not-configured', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'rr.auth',
  },
});

export const BUCKETS = { books: 'books', covers: 'covers', avatars: 'avatars' } as const;

export const MAX_UPLOAD_MB = Number(import.meta.env.VITE_MAX_UPLOAD_MB) || 50;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

/** Turn a Supabase/PostgREST/Storage error into one readable sentence. */
export function errorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  const e = err as { message?: string; error_description?: string; code?: string; statusCode?: string | number };
  const msg = e.message || e.error_description;
  if (!msg) return fallback;
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'You appear to be offline. Please check your connection.';
  if (/exceeded the maximum allowed size|Payload too large|413/i.test(msg))
    return 'This file is larger than your Supabase storage limit allows.';
  if (e.code === '23505') return 'That already exists.';
  return msg;
}
