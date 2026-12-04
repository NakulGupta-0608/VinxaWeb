import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertCircle, KeyRound, Lock } from 'lucide-react';
import { BackendHealthCard } from '../components/BackendHealthCard';
import { LayoutShell } from '../components/LayoutShell';
import { useAuth } from '../hooks/useAuth';

export function LoginPage() {
  const { user, loading, isConfigured, signIn, signUp } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!loading && user) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      if (mode === 'signin') {
        const result = await signIn(email.trim(), password);
        if (result.error) setError(result.error);
      } else {
        const result = await signUp(email.trim(), password);
        if (result.error) setError(result.error);
        if (result.message) setNotice(result.message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  const isRateLimitError = error?.toLowerCase().includes('rate limit') ?? false;

  return (
    <LayoutShell>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-white">
                  {mode === 'signin' ? 'Sign in to MeetScribe AI' : 'Create your account'}
                </h1>
                <p className="text-xs text-slate-400">Authenticated via Supabase Auth</p>
              </div>
            </div>

            {isConfigured && (
              <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    mode === 'signin'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    mode === 'signup'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sign Up
                </button>
              </div>
            )}
          </div>

          {!isConfigured ? (
            <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
              <div className="flex items-center gap-2 font-medium">
                <KeyRound className="h-4 w-4 shrink-0" />
                <span>Supabase Auth Configuration Required</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-amber-200/90">
                Set <code className="rounded bg-slate-950/60 px-1 py-0.5">VITE_SUPABASE_URL</code>{' '}
                and{' '}
                <code className="rounded bg-slate-950/60 px-1 py-0.5">VITE_SUPABASE_ANON_KEY</code>{' '}
                (plus server <code className="rounded bg-slate-950/60 px-1 py-0.5">SUPABASE_*</code>{' '}
                variables) in your root{' '}
                <code className="rounded bg-slate-950/60 px-1 py-0.5">.env</code> file to enable
                sign-in and Meeting CRUD.
              </p>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
              <div>
                <label htmlFor="email" className="block text-xs font-medium text-slate-300">
                  Email Address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-medium text-slate-300">
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="space-y-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                  {isRateLimitError && (
                    <p className="pl-6 text-[11px] text-amber-200">
                      Supabase&apos;s free email sender limits confirmation emails per hour. If your
                      account is already confirmed, use <strong>Sign In</strong>, disable{' '}
                      <strong>Confirm email</strong> in Supabase Dashboard → Authentication →
                      Providers → Email, or run{' '}
                      <code className="rounded bg-slate-950/60 px-1 py-0.5">
                        npm run dev:create-user -- &lt;email&gt; &lt;password&gt;
                      </code>
                      .
                    </p>
                  )}
                </div>
              )}

              {notice && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                  {notice}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? 'Please wait...' : mode === 'signin' ? 'Sign In' : 'Create Account'}
              </button>
            </form>
          )}
        </section>

        <BackendHealthCard />
      </div>
    </LayoutShell>
  );
}
