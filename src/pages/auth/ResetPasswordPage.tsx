import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { errorMessage, supabase } from '@/lib/supabase';
import { Spinner, PageLoader } from '@/components/ui/Spinner';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { AuthShell } from './AuthShell';

export function validatePassword(pw: string): string | null {
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (!/[a-zA-Z]/.test(pw) || !/[0-9\W_]/.test(pw)) return 'Mix letters with numbers or symbols.';
  return null;
}

/** Reached from the password-reset email (Supabase signs you in with a recovery session). */
export function ResetPasswordPage() {
  useDocumentTitle('Choose a new password');
  const { session, loading, setRecovering } = useAuth();
  const navigate = useNavigate();
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <PageLoader />;

  if (!session) {
    return (
      <AuthShell>
        <p className="eyebrow mb-4">Link expired</p>
        <h1 className="display mb-6 text-5xl">This link has <em className="text-wine-ink">lapsed</em></h1>
        <p className="serif mb-10 text-lg text-muted">Reset links can only be used once and expire after an hour.</p>
        <Link to="/forgot-password" className="btn btn-primary">Send a new link</Link>
      </AuthShell>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const invalid = validatePassword(pw);
    if (invalid) return setError(invalid);
    if (pw !== confirm) return setError('The two passwords do not match.');
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (err) return setError(errorMessage(err));
    setRecovering(false);
    window.history.replaceState(null, '', '/');
    navigate('/', { replace: true });
  };

  return (
    <AuthShell>
      <p className="eyebrow mb-4">Password recovery</p>
      <h1 className="display mb-12 text-5xl">Choose a new <em className="text-wine-ink">key</em></h1>
      <form onSubmit={submit} className="space-y-8">
        <label className="block">
          <span className="eyebrow label">New password</span>
          <input className="field" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        </label>
        <label className="block">
          <span className="eyebrow label">Confirm password</span>
          <input className="field" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        {error && <p role="alert" className="border-l-2 border-danger pl-3 text-sm text-danger">{error}</p>}
        <button className="btn btn-primary w-full" disabled={busy}>
          {busy && <Spinner size={14} />} Save and enter
        </button>
      </form>
    </AuthShell>
  );
}
