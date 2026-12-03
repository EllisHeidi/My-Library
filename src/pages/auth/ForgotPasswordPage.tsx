import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { errorMessage, supabase } from '@/lib/supabase';
import { Spinner } from '@/components/ui/Spinner';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { AuthShell } from './AuthShell';

export function ForgotPasswordPage() {
  useDocumentTitle('Reset password');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Please enter a valid email address.');
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (err) setError(errorMessage(err));
    else setSent(true);
  };

  return (
    <AuthShell>
      <Link to="/login" className="mb-10 inline-flex items-center gap-2 text-xs text-muted hover:text-ink">
        <ArrowLeft size={13} /> Back to sign in
      </Link>
      <p className="eyebrow mb-4">Password recovery</p>
      <h1 className="display mb-6 text-5xl">
        A new <em className="text-wine-ink">key</em>
      </h1>
      {sent ? (
        <p className="serif text-lg leading-relaxed text-ink-soft">
          If that address belongs to this library, a reset link is on its way. Open it on this device to choose a new password.
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-8">
          <p className="serif text-lg leading-relaxed text-muted">Enter your email and we will send you a link to set a new password.</p>
          <label className="block">
            <span className="eyebrow label">Email</span>
            <input className="field" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {error && <p role="alert" className="border-l-2 border-danger pl-3 text-sm text-danger">{error}</p>}
          <button className="btn btn-primary w-full" disabled={busy}>
            {busy && <Spinner size={14} />} Send reset link
          </button>
        </form>
      )}
    </AuthShell>
  );
}
