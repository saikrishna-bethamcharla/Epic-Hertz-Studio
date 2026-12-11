import { useState } from 'react';
import type { FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { X } from 'lucide-react';
import { accountProviders, supabase } from './client';
import { useModalA11y } from '../subtitle-tool/hooks/useModalA11y';

const actionClass =
  'flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-steel bg-ink-3 px-4 text-sm font-medium text-bone hover:border-amber-400/60 disabled:opacity-50';

export default function AccountDialog({
  user,
  onClose,
  beforeAccountChange,
  initialError,
  onOAuthRedirect,
}: {
  user: User | null;
  onClose: () => void;
  beforeAccountChange: () => Promise<void>;
  initialError?: string;
  onOAuthRedirect: (url: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(initialError ?? '');
  const ref = useModalA11y<HTMLDivElement>({ isOpen: true, onClose, closeOnEscape: !busy });
  const redirectTo = new URL(import.meta.env.BASE_URL, document.baseURI).href;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function signIn(provider: 'google' | 'github') {
    if (!supabase) return;
    const auth = supabase.auth;
    void run(async () => {
      await beforeAccountChange();
      const { data, error } = await auth.signInWithOAuth({
        provider,
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (error) throw error;
      if (!data.url) throw new Error('Could not start sign-in. Try again.');
      onOAuthRedirect(data.url);
    });
  }

  function emailLink(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    const auth = supabase.auth;
    void run(async () => {
      await beforeAccountChange();
      const { error } = await auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: redirectTo },
      });
      if (error) throw error;
      setMessage('Check your inbox. Open the sign-in link in this browser.');
    });
  }

  function signOut() {
    if (!supabase) return;
    const auth = supabase.auth;
    void run(async () => {
      await beforeAccountChange();
      const { error } = await auth.signOut({ scope: 'local' });
      if (error) throw error;
    });
  }

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-title"
        tabIndex={-1}
        className="w-full max-w-sm rounded-2xl border border-steel bg-ink-2 p-6 shadow-2xl sm:p-8"
      >
        <div className="flex items-start justify-between gap-4">
          <span className="grid size-10 place-items-center rounded-lg border border-amber-400/45 bg-ink text-xs font-bold tracking-wider text-amber-400">
            EH
          </span>
          <button
            type="button"
            aria-label="Close account"
            onClick={onClose}
            disabled={busy}
            className="rounded-md p-2 text-mist hover:bg-white/10 hover:text-bone"
          >
            <X className="size-4" />
          </button>
        </div>
        <h2 id="account-title" className="mt-5 text-2xl font-semibold tracking-tight text-bone">
          {user ? 'Your account' : 'Sign in to Epic Hertz'}
        </h2>
        <p className="mb-5 mt-2 break-words text-sm leading-relaxed text-mist">
          {user
            ? user.email || 'Signed in to your workspace.'
            : 'Save caption project backups to your account and keep your workspace separate on this device.'}
        </p>
        {user ? (
          <button type="button" className={actionClass} onClick={signOut} disabled={busy}>
            Sign out
          </button>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              className={actionClass}
              onClick={() => signIn('google')}
              disabled={busy}
            >
              Continue with Google
            </button>
            {accountProviders.github && (
              <button
                type="button"
                className={actionClass}
                onClick={() => signIn('github')}
                disabled={busy}
              >
                Continue with GitHub
              </button>
            )}
            {accountProviders.email && (
              <form onSubmit={emailLink} className="space-y-2 border-t border-steel pt-3">
                <label htmlFor="account-email" className="text-sm text-mist">
                  Email address
                </label>
                <input
                  id="account-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="min-h-11 w-full rounded-lg border border-steel bg-ink px-3 text-sm text-bone focus:border-amber-400 focus:outline-none"
                />
                <button className={actionClass} disabled={busy}>
                  Send sign-in link
                </button>
              </form>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="min-h-10 w-full text-sm text-mist hover:text-bone"
            >
              Continue as guest
            </button>
          </div>
        )}
        {busy && (
          <p role="status" className="mt-3 text-sm text-mist">
            Working…
          </p>
        )}
        {message && (
          <p role="status" className="mt-3 text-sm text-mist">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-crimson-2">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
