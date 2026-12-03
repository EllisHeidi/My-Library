import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { kvGet, kvSet } from '@/lib/offline';
import { localDateKey } from '@/lib/format';
import type { ReadingActivity } from '@/lib/types';
import { useAuth } from '@/contexts/AuthContext';

/** Reading activity for the last `days` days (cached for offline use). */
export function useActivity(days = 365) {
  const { user } = useAuth();
  const [rows, setRows] = useState<ReadingActivity[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const key = `activity:${user.id}:${days}`;
    (async () => {
      const cached = await kvGet<ReadingActivity[]>(key);
      if (cached && !cancelled) {
        setRows(cached);
        setLoading(false);
      }
      const since = new Date();
      since.setDate(since.getDate() - days);
      const { data, error } = await supabase
        .from('reading_activity')
        .select('*')
        .gte('activity_date', localDateKey(since))
        .order('activity_date');
      if (!cancelled && !error && data) {
        setRows(data as ReadingActivity[]);
        kvSet(key, data);
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, days]);

  return { rows, loading };
}

/** Sum pages and seconds per calendar day. */
export function byDay(rows: ReadingActivity[]) {
  const m = new Map<string, { pages: number; seconds: number; books: Set<string> }>();
  for (const r of rows) {
    const d = m.get(r.activity_date) ?? { pages: 0, seconds: 0, books: new Set<string>() };
    d.pages += r.pages_read;
    d.seconds += r.seconds_read;
    d.books.add(r.book_id);
    m.set(r.activity_date, d);
  }
  return m;
}

export function lastNDays(n: number) {
  const out: string[] = [];
  const d = new Date();
  d.setDate(d.getDate() - (n - 1));
  for (let i = 0; i < n; i++) {
    out.push(localDateKey(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/** Consecutive days with any reading, ending today (or yesterday). */
export function streak(days: Map<string, { pages: number; seconds: number }>) {
  let count = 0;
  const d = new Date();
  if (!days.get(localDateKey(d))) d.setDate(d.getDate() - 1);
  for (;;) {
    const v = days.get(localDateKey(d));
    if (!v || (v.pages === 0 && v.seconds < 60)) break;
    count++;
    d.setDate(d.getDate() - 1);
  }
  return count;
}
