import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { errorMessage } from '@/lib/supabase';
import { Spinner } from '@/components/ui/Spinner';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { AuthShell } from './AuthShell';

export function LoginPage() {
  useDocumentTitle('Sign in');
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) return setError('Please enter your email and password.');
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (err) {
      const msg = errorMessage(err);
      setError(/invalid login credentials/i.test(msg) ? 'That email and password do not match.' : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <p className="eyebrow mb-4">Welcome back</p>
      <h1 className="display mb-12 text-5xl">
        Enter the <em className="text-wine-ink">room</em>
      </h1>
      <form onSubmit={submit} className="space-y-8" noValidate>
        <label className="block">
          <span className="eyebrow label">Email</span>
          <input className="field" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="block">
          <span className="eyebrow label">Password</span>
          <div className="relative">
            <input
              className="field pr-10"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              className="absolute top-1/2 right-0 -translate-y-1/2 p-2 text-faint hover:text-ink"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? 'Hide password' : 'Show password'}
            >
              {show ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </label>
        {error && (
          <p role="alert" className="border-l-2 border-danger pl-3 text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex items-center justify-between pt-2">
          <Link to="/forgot-password" className="text-xs text-muted underline-offset-4 hover:text-ink hover:underline">
            Forgotten your password?
          </Link>
          <button className="btn btn-primary group" disabled={busy}>
            {busy ? <Spinner size={14} /> : null}
            Sign in
            <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>
      </form>
    </AuthShell>
  );
}
