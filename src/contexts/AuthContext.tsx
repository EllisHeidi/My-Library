import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/lib/types';
import { clearDeviceData, kvGet, kvSet } from '@/lib/offline';
import { clearSignedUrlCache } from '@/lib/storage';
import { flushPending } from '@/lib/sync';

interface AuthState {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  /** True after arriving from a password-reset email link. */
  recovering: boolean;
  setRecovering: (v: boolean) => void;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfile: (patch: Partial<Pick<Profile, 'username' | 'avatar_url' | 'preferences'>>) => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(() => window.location.hash.includes('type=recovery'));

  const loadProfile = useCallback(async (userId: string) => {
    const cached = await kvGet<Profile>(`profile:${userId}`);
    if (cached) setProfile(cached);
    const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (!error && data) {
      setProfile(data as Profile);
      kvSet(`profile:${userId}`, data);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
      if (data.session) loadProfile(data.session.user.id);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      setSession(s);
      if (event === 'SIGNED_IN' && s) loadProfile(s.user.id);
      if (event === 'SIGNED_OUT') setProfile(null);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    // Send anything unsynced before leaving, then remove local copies from this device.
    await flushPending().catch(() => undefined);
    await supabase.auth.signOut({ scope: 'local' });
    await clearDeviceData().catch(() => undefined);
    clearSignedUrlCache();
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session) await loadProfile(session.user.id);
  }, [session, loadProfile]);

  const updateProfile = useCallback<AuthState['updateProfile']>(
    async (patch) => {
      if (!session) return;
      const { data, error } = await supabase.from('profiles').update(patch).eq('id', session.user.id).select().single();
      if (error) throw error;
      setProfile(data as Profile);
      kvSet(`profile:${session.user.id}`, data);
    },
    [session],
  );

  const value = useMemo<AuthState>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      loading,
      recovering,
      setRecovering,
      signIn,
      signOut,
      refreshProfile,
      updateProfile,
    }),
    [session, profile, loading, recovering, signIn, signOut, refreshProfile, updateProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
