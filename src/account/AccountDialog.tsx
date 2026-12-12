import { readDictionary, writePreference } from './preferences';
import { exportAccountData } from './accountData';
import { removeAccountMedia } from './backups';
import { clearWorkspaceOnDevice } from '../subtitle-tool/utils/projectStorage';
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { User, UserIdentity } from '@supabase/supabase-js';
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
  const [dictionary, setDictionary] = useState(() => readDictionary().join('\n'));
  const [confirmDelete, setConfirmDelete] = useState('');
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

  function signOut(scope: 'local' | 'global' = 'local') {
    if (!supabase) return;
    const auth = supabase.auth;
    void run(async () => {
      await beforeAccountChange();
      const { error } = await auth.signOut({ scope });
      if (error) throw error;
    });
  }

  function unlinkMethod(identity: UserIdentity) {
    const client = supabase;
    if (!client || (user?.identities?.length ?? 0) < 2) return;
    if (!window.confirm(`Remove ${identity.provider} as a sign-in method?`)) return;
    void run(async () => {
      const { error } = await client.auth.unlinkIdentity(identity);
      if (error) throw error;
      await client.auth.refreshSession();
      setMessage('Sign-in method removed.');
    });
  }

  function saveDictionary(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const terms = [
        ...new Set(
          dictionary
            .split('\n')
            .map((term) => term.trim())
            .filter(Boolean),
        ),
      ];
      if (
        terms.length > 30 ||
        encodeURIComponent(JSON.stringify(terms)).length > 3500 ||
        terms.some((term) => !/^[\p{L}\p{M}\p{N} .&'’+-]{1,60}$/u.test(term))
      ) {
        throw new Error(
          'Use up to 30 short terms, one per line, using letters, numbers, spaces or basic punctuation.',
        );
      }
      await writePreference('dictionary', terms.join('\n'));
      setDictionary(terms.join('\n'));
      setMessage('Dictionary saved.');
    });
  }

  function deleteAccount(event: FormEvent) {
    event.preventDefault();
    const client = supabase;
    if (!client || !user || confirmDelete !== 'DELETE') return;
    void run(async () => {
      await beforeAccountChange();
      await removeAccountMedia(user.id);
      const { error } = await client.rpc('studio_delete_account');
      if (error) throw error;
      try {
        clearWorkspaceOnDevice();
      } finally {
        await client.auth.signOut({ scope: 'local' });
      }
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
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-steel bg-ink-2 p-6 shadow-2xl sm:p-8"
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
          <div className="space-y-5">
            <form onSubmit={saveDictionary} className="space-y-2">
              <label htmlFor="account-dictionary" className="block text-sm font-semibold text-bone">
                Transcription dictionary
              </label>
              <p id="dictionary-help" className="text-xs text-mist">
                Add names and preferred spellings, one per line. Terms help when they are spoken in
                the audio.
              </p>
              <textarea
                id="account-dictionary"
                aria-describedby="dictionary-help"
                rows={4}
                value={dictionary}
                onChange={(event) => setDictionary(event.target.value)}
                className="w-full resize-y rounded-lg border border-steel bg-ink p-3 text-sm text-bone"
                placeholder={'Epic Hertz\nAI thone'}
              />
              <button className={actionClass} disabled={busy}>
                Save dictionary
              </button>
            </form>
            <div className="space-y-2 border-t border-steel pt-4">
              <h3 className="text-sm font-semibold text-bone">Sign-in methods</h3>
              {user.identities?.map((identity) => (
                <div
                  key={identity.id}
                  className="flex items-center justify-between gap-2 text-sm text-mist"
                >
                  <span className="capitalize">{identity.provider}</span>
                  {(user.identities?.length ?? 0) > 1 && (
                    <button
                      type="button"
                      className="rounded px-2 py-1 text-xs hover:bg-white/10"
                      disabled={busy}
                      onClick={() => unlinkMethod(identity)}
                      aria-label={`Remove ${identity.provider} sign-in`}
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}

              <button
                type="button"
                className={actionClass}
                onClick={() => signOut()}
                disabled={busy}
              >
                Sign out
              </button>
              <button
                type="button"
                className={actionClass}
                onClick={() => signOut('global')}
                disabled={busy}
              >
                Sign out all devices
              </button>
              <button
                type="button"
                className={actionClass}
                disabled={busy}
                onClick={() => {
                  void run(async () => {
                    await beforeAccountChange();
                    await exportAccountData(user);
                    setMessage('Account data exported.');
                  });
                }}
              >
                Export account data
              </button>
              <p className="text-xs text-mist">
                The export includes preferences, captions, and history as JSON. Source video files
                are separate.
              </p>
            </div>
            <details className="border-t border-steel pt-4">
              <summary className="cursor-pointer text-sm text-crimson-2">Delete account</summary>
              <form className="mt-3 space-y-2" onSubmit={deleteAccount}>
                <label htmlFor="account-delete" className="block text-xs text-mist">
                  Type DELETE to permanently remove your account, backups, and cloud media.
                </label>
                <input
                  id="account-delete"
                  autoComplete="off"
                  value={confirmDelete}
                  onChange={(event) => setConfirmDelete(event.target.value)}
                  className="w-full rounded border border-steel bg-ink p-2 text-sm text-bone"
                />
                <button
                  className={`${actionClass} text-crimson-2`}
                  disabled={busy || confirmDelete !== 'DELETE'}
                >
                  Permanently delete account
                </button>
              </form>
            </details>
          </div>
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
