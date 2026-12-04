import { useEffect, useRef, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLibrary } from '@/contexts/LibraryContext';
import { useToast } from '@/contexts/ToastContext';
import { PageHeader } from '@/components/ui/PageHeader';
import { Spinner } from '@/components/ui/Spinner';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { BUCKETS, errorMessage, supabase } from '@/lib/supabase';
import { getSignedUrl, removeFiles, uploadSmall } from '@/lib/storage';
import { normaliseCoverImage, validateImageFile } from '@/lib/images';
import { formatDate } from '@/lib/format';
import { pagesRead } from './HomePage';

export function Avatar({ size = 96 }: { size?: number }) {
  const { profile } = useAuth();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (profile?.avatar_url) getSignedUrl(BUCKETS.avatars, profile.avatar_url).then(setUrl);
    else setUrl(null);
  }, [profile?.avatar_url]);
  const initial = (profile?.username || profile?.email || '?')[0].toUpperCase();
  return (
    <div className="relative overflow-hidden rounded-full border border-line-strong bg-wine" style={{ width: size, height: size }}>
      {url ? (
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        <span className="display flex h-full w-full items-center justify-center text-paper italic" style={{ fontSize: size * 0.45 }}>
          {initial}
        </span>
      )}
    </div>
  );
}

export function ProfilePage() {
  useDocumentTitle('Profile');
  const { user, profile, updateProfile } = useAuth();
  const { books, collections } = useLibrary();
  const { error, success } = useToast();
  const [username, setUsername] = useState(profile?.username ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setUsername(profile?.username ?? '');
  }, [profile?.username]);

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = username.trim();
    if (name.length > 60) return error('Please keep your name under 60 characters.');
    setBusy('name');
    try {
      await updateProfile({ username: name || null });
      success('Name saved.');
    } catch (err) {
      error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const saveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return error('Please enter a valid email address.');
    setBusy('email');
    const { error: err } = await supabase.auth.updateUser({ email: email.trim() });
    setBusy(null);
    if (err) error(errorMessage(err));
    else success('Check both inboxes — Supabase sends a confirmation link before the change takes effect.');
  };

  const uploadAvatar = async (file: File) => {
    const invalid = await validateImageFile(file, 15);
    if (invalid) return error(invalid);
    if (!user) return;
    setBusy('avatar');
    try {
      const blob = await normaliseCoverImage(file, 512);
      const path = `${user.id}/avatar-${Date.now()}.jpg`;
      await uploadSmall(BUCKETS.avatars, path, blob);
      const old = profile?.avatar_url;
      await updateProfile({ avatar_url: path });
      if (old) await removeFiles(BUCKETS.avatars, [old]).catch(() => undefined);
      success('Portrait updated.');
    } catch (e) {
      error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const removeAvatar = async () => {
    if (!profile?.avatar_url) return;
    setBusy('avatar');
    try {
      const old = profile.avatar_url;
      await updateProfile({ avatar_url: null });
      await removeFiles(BUCKETS.avatars, [old]).catch(() => undefined);
    } catch (e) {
      error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="max-w-4xl">
      <PageHeader eyebrow="Ex libris" title={<>The <em className="text-wine-ink">reader</em></>} />

      <div className="grid gap-14 md:grid-cols-[14rem_1fr]">
        <div className="flex flex-col items-start gap-5">
          <div className="relative">
            <Avatar size={160} />
            {busy === 'avatar' && (
              <div className="absolute inset-0 flex items-center justify-center rounded-full bg-canvas/60">
                <Spinner />
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <button className="btn btn-ghost btn-sm" onClick={() => input.current?.click()} disabled={!!busy}>
              <Camera size={13} /> {profile?.avatar_url ? 'Change' : 'Add portrait'}
            </button>
            {profile?.avatar_url && (
              <button className="btn btn-quiet btn-icon btn-sm" onClick={removeAvatar} aria-label="Remove portrait" disabled={!!busy}>
                <Trash2 size={13} />
              </button>
            )}
          </div>
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) uploadAvatar(f);
            }}
          />
          <p className="text-xs text-faint">Member since {formatDate(profile?.created_at ?? user?.created_at)}</p>
        </div>

        <div className="space-y-14">
          <form onSubmit={saveName} className="space-y-5">
            <label className="block">
              <span className="eyebrow label">How should the room greet you?</span>
              <input className="field serif !text-3xl" value={username} maxLength={60} onChange={(e) => setUsername(e.target.value)} placeholder="Your name" />
            </label>
            <button className="btn btn-ghost btn-sm" disabled={busy === 'name'}>
              {busy === 'name' && <Spinner size={12} />} Save name
            </button>
          </form>

          <form onSubmit={saveEmail} className="space-y-5">
            <label className="block">
              <span className="eyebrow label">Email address</span>
              <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button className="btn btn-ghost btn-sm" disabled={busy === 'email' || email.trim() === user?.email}>
              {busy === 'email' && <Spinner size={12} />} Change email
            </button>
          </form>

          <dl className="grid grid-cols-2 border-t border-l border-line sm:grid-cols-4">
            {[
              ['Books', books.length],
              ['Finished', books.filter((b) => b.status === 'finished').length],
              ['Collections', collections.length],
              ['Pages read', pagesRead(books)],
            ].map(([k, v]) => (
              <div key={k} className="border-r border-b border-line p-5">
                <dd className="numeral text-3xl">{Number(v).toLocaleString('en-GB')}</dd>
                <dt className="eyebrow mt-2 !text-[11.5px]">{k}</dt>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}
