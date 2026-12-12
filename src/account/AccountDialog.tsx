import PasswordSignIn from './PasswordSignIn';
import { readDictionary, writePreference } from './preferences';
import { exportAccountData } from './accountData';
import { removeAccountMedia } from './backups';
import { clearWorkspaceOnDevice } from '../subtitle-tool/utils/projectStorage';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { User, UserIdentity } from '@supabase/supabase-js';
import { ArrowRight, LockKeyhole, X } from 'lucide-react';
import googleLogo from './google-g.png';
import { accountProviders, supabase } from './client';
import { useModalA11y } from '../subtitle-tool/hooks/useModalA11y';

const actionClass =
  'flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-steel bg-ink-3 px-4 text-sm font-medium text-bone hover:border-amber-400/60 disabled:opacity-50';

const waveform = [
  12, 20, 11, 32, 22, 42, 61, 39, 19, 27, 46, 63, 45, 25, 33, 52, 27, 16, 28, 48, 54, 35, 21, 32,
  53, 29, 15, 25, 13, 19, 11, 7,
];

function StudioPreview() {
  return (
    <aside
      className="relative hidden min-h-[540px] flex-col justify-between overflow-hidden border-r border-white/10 bg-[#17191d] p-8 sm:flex lg:p-10"
      onPointerMove={(event) => {
        if (
          event.pointerType !== 'mouse' ||
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
        )
          return;
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.style.setProperty('--signin-x', `${event.clientX - rect.left}px`);
        event.currentTarget.style.setProperty('--signin-y', `${event.clientY - rect.top}px`);
      }}
      onPointerLeave={(event) => {
        event.currentTarget.style.removeProperty('--signin-x');
        event.currentTarget.style.removeProperty('--signin-y');
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_var(--signin-x,20%)_var(--signin-y,0%),#e9c77d26,transparent_65%),linear-gradient(#ffffff08_1px,transparent_1px),linear-gradient(90deg,#ffffff08_1px,transparent_1px)] bg-size-[auto,32px_32px,32px_32px]"
      />
      <div className="relative flex items-center gap-3">
        <span
          aria-hidden="true"
          className="grid size-10 place-items-center rounded-xl border border-amber-400/40 bg-ink text-xs font-bold tracking-wider text-amber-400"
        >
          EH
        </span>
        <span className="text-sm font-semibold tracking-wide text-bone">Epic Hertz Studio</span>
      </div>
      <div
        aria-hidden="true"
        className="relative rounded-2xl border border-white/12 bg-ink/90 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 font-mono text-[10px] text-mist">
          <span>Caption preview</span>
          <span>00:02.16</span>
        </div>
        <div className="px-4 pt-6 text-lg font-semibold tracking-tight text-bone lg:text-xl">
          Every word, <span className="rounded bg-amber-400 px-1.5 py-0.5 text-ink">in sync.</span>
        </div>
        <div className="relative mt-3 flex h-20 items-center gap-[3px] overflow-hidden px-4">
          {waveform.map((height, index) => (
            <span
              key={index}
              className={`min-w-0 flex-1 rounded-full ${index < 17 ? 'bg-amber-400/70' : 'bg-mist/25'}`}
              style={{ height }}
            />
          ))}
          <span className="absolute inset-y-1 left-[53%] w-px bg-amber-300 shadow-[0_0_10px_#e9c77d]" />
        </div>
      </div>
      <p className="relative text-sm leading-relaxed text-mist">
        Pick up your caption edits and saved looks in My Studio.
      </p>
    </aside>
  );
}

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
  const initialFocusRef = useRef<HTMLHeadingElement>(null);
  const ref = useModalA11y<HTMLDivElement>({
    isOpen: true,
    onClose,
    initialFocusRef,
    closeOnEscape: !busy,
  });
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
    <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-black/75 p-3 backdrop-blur-md sm:p-6">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-title"
        tabIndex={-1}
        aria-describedby="account-description"
        className={
          user
            ? 'relative max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-steel bg-ink-2 shadow-2xl'
            : 'relative grid max-h-[calc(100dvh-1.5rem)] w-full max-w-[850px] overflow-y-auto rounded-[24px] border border-white/15 bg-ink-2 shadow-[0_24px_100px_#000a] sm:max-h-[calc(100dvh-3rem)] sm:grid-cols-[44%_56%]'
        }
      >
        {!user && <StudioPreview />}
        <div
          className={
            user
              ? 'p-6 sm:p-8'
              : 'flex min-w-0 flex-col justify-center px-6 pb-8 pt-16 sm:px-9 sm:py-10 lg:px-12'
          }
        >
          <button
            type="button"
            aria-label="Close account"
            onClick={onClose}
            disabled={busy}
            className="absolute right-3 top-3 grid size-11 place-items-center rounded-full text-mist transition-colors hover:bg-white/10 hover:text-bone focus-visible:outline-2 focus-visible:outline-amber-400 sm:right-4 sm:top-4"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
          <div className={`mb-5 items-center gap-2.5 ${user ? 'flex' : 'flex sm:hidden'}`}>
            <span
              aria-hidden="true"
              className="grid size-9 place-items-center rounded-lg border border-amber-400/40 bg-ink text-[11px] font-bold tracking-wider text-amber-400"
            >
              EH
            </span>
            <span className="text-sm font-semibold text-bone">Epic Hertz Studio</span>
          </div>
          <h2
            ref={initialFocusRef}
            tabIndex={-1}
            id="account-title"
            className={`outline-none text-bone ${user ? 'text-2xl font-semibold tracking-tight' : 'font-serif text-[clamp(2rem,5vw,3rem)] leading-[1.06] tracking-tight'}`}
          >
            {user ? 'Your account' : 'Sign in to Epic Hertz'}
          </h2>
          <p
            id="account-description"
            className="mb-6 mt-3 break-words text-sm leading-relaxed text-mist"
          >
            {user
              ? user.email || 'Signed in to your workspace.'
              : 'Open My Studio to access your saved projects and caption settings.'}
          </p>
          {user ? (
            <div className="space-y-5">
              <form onSubmit={saveDictionary} className="space-y-2">
                <label
                  htmlFor="account-dictionary"
                  className="block text-sm font-semibold text-bone"
                >
                  Transcription dictionary
                </label>
                <p id="dictionary-help" className="text-xs text-mist">
                  Add names and preferred spellings, one per line. Terms help when they are spoken
                  in the audio.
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
                className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-[#747775] bg-white px-3 text-sm font-medium leading-5 text-[#1f1f1f] transition-colors hover:bg-[#f2f2f2] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-400 disabled:opacity-60"
                onClick={() => signIn('google')}
                disabled={busy}
              >
                <img
                  src={googleLogo}
                  width={18}
                  height={18}
                  alt=""
                  className="shrink-0 object-contain"
                />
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
              <div className="flex items-center gap-3 py-1 text-xs text-mist">
                <span className="h-px flex-1 bg-white/10" />
                or
                <span className="h-px flex-1 bg-white/10" />
              </div>
              <PasswordSignIn
                busy={busy}
                run={run}
                onMessage={(text) => {
                  setMessage(text);
                  if (!text) setError('');
                }}
                redirectTo={redirectTo}
                beforeSignIn={beforeAccountChange}
              />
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
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg text-sm text-mist hover:bg-white/5 hover:text-bone focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                Continue as guest <ArrowRight className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
          {!user && (
            <p className="mt-4 flex items-center gap-2 border-t border-white/10 pt-4 text-xs text-mist">
              <LockKeyhole className="size-3.5 shrink-0 text-amber-400" aria-hidden="true" />
              Projects are saved to your own workspace.
            </p>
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
    </div>
  );
}
