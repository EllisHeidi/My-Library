import { Wordmark } from '@/components/layout/Wordmark';

/** Shown when the Supabase environment variables are missing. */
export function SetupNotice() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-6 py-16">
      <Wordmark size="lg" />
      <h1 className="display mt-16 mb-6 text-4xl">The room is not yet <em className="text-wine-ink">connected</em>.</h1>
      <p className="serif mb-8 text-lg leading-relaxed text-muted">
        Add your Supabase project URL and anon key as environment variables, then restart or redeploy. See the README for the full setup.
      </p>
      <pre className="overflow-x-auto border border-line bg-surface p-5 text-sm text-ink-soft">
{`VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key`}
      </pre>
    </div>
  );
}
