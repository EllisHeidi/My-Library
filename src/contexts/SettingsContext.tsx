import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Preferences } from '@/lib/types';
import { useAuth } from './AuthContext';

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'blue',
  readerTint: 'auto',
  readerChrome: 'auto',
  readingMode: 'continuous',
  defaultZoom: 'fit-width',
  rememberPosition: true,
  libraryLayout: 'grid',
  librarySort: 'added',
  showEmptyCollections: true,
  defaultCollectionId: null,
  v: 3,
};

/**
 * Older versions saved every preference the first time any setting changed, so the
 * old defaults look like choices. Drop them so the newer defaults apply:
 *  v1 → v2: the old default theme (dark), so Blue applies.
 *  v2 → v3: the reader's interface and original page tone, so the reader follows the theme.
 */
function upgrade(saved: Partial<Preferences>): Partial<Preferences> {
  const v = saved.v ?? 1;
  if (v >= 3) return saved;
  const next: Partial<Preferences> = { ...saved, v: 3 };
  if (v < 2) delete next.theme;
  delete next.readerChrome;
  if (next.readerTint === 'original') delete next.readerTint;
  return next;
}

const STORAGE_KEY = 'rr.preferences';
const THEME_COLOR = { blue: '#f6f1ea', light: '#f3efe8', dark: '#12161c' } as const;

interface SettingsState {
  prefs: Preferences;
  setPref: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
  resolvedTheme: 'blue' | 'dark' | 'light';
}

const SettingsContext = createContext<SettingsState | null>(null);

function readLocal(): Preferences {
  try {
    return { ...DEFAULT_PREFERENCES, ...upgrade(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')) };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

/**
 * Preferences are kept in localStorage (instant, offline) and mirrored to
 * `profiles.preferences` so they follow you to other devices.
 */
export function SettingsProvider({ children }: { children: ReactNode }) {
  const { profile, updateProfile } = useAuth();
  const [prefs, setPrefs] = useState<Preferences>(readLocal);
  const [systemLight, setSystemLight] = useState(() => window.matchMedia('(prefers-color-scheme: light)').matches);
  const syncedFromProfile = useRef<string | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);

  // Adopt the preferences stored on the account whenever they change — the profile
  // may arrive twice (cached copy first, then the fresh one from the server).
  useEffect(() => {
    if (!profile) return;
    const key = profile.id + ':' + JSON.stringify(profile.preferences ?? {});
    if (syncedFromProfile.current === key) return;
    syncedFromProfile.current = key;
    if (profile.preferences && Object.keys(profile.preferences).length) {
      setPrefs((p) => {
        const merged = { ...p, ...upgrade(profile.preferences) };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
        return merged;
      });
    }
  }, [profile]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const fn = (e: MediaQueryListEvent) => setSystemLight(e.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  const resolvedTheme: SettingsState['resolvedTheme'] = prefs.theme === 'system' ? (systemLight ? 'light' : 'dark') : prefs.theme;

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[resolvedTheme]);
  }, [resolvedTheme]);

  const setPref = useCallback<SettingsState['setPref']>(
    (key, value) => {
      setPrefs((p) => {
        const next = { ...p, [key]: value };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => {
          if (navigator.onLine) updateProfile({ preferences: next }).catch(() => undefined);
        }, 1200);
        return next;
      });
    },
    [updateProfile],
  );

  const value = useMemo(() => ({ prefs, setPref, resolvedTheme }), [prefs, setPref, resolvedTheme]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside <SettingsProvider>');
  return ctx;
}
