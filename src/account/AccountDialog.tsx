import PasswordSignIn, { type AuthMode } from './PasswordSignIn';
import './accountCard.css';
import { readDictionary, writePreference } from './preferences';
import { exportAccountData } from './accountData';
import { removeAccountMedia } from './backups';
import { clearWorkspaceOnDevice } from '../subtitle-tool/utils/projectStorage';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import type { User, UserIdentity } from '@supabase/supabase-js';
import { BookA, Database, KeyRound, X } from 'lucide-react';
import googleLogo from './google-g.png';
import BrandLogo from '../BrandLogo';
import { accountProviders, supabase } from './client';
import { getAssetUrl } from '../subtitle-tool/utils/assetUrl';
import { useModalA11y } from '../subtitle-tool/hooks/useModalA11y';

const sections = [
  { id: 'dictionary', label: 'Dictionary', icon: BookA },
  { id: 'security', label: 'Sign-in', icon: KeyRound },
  { id: 'data', label: 'Your data', icon: Database },
] as const;

const authViews = {
  'sign-in': ['Sign in to Epic Hertz', 'Open your projects and caption settings.'],
  create: ['Create your account', 'Keep your projects, presets and caption backups in one place.'],
  forgot: ['Reset your password', 'Enter the email or mobile number associated with your account.'],
  'verify-signup': [
    'Verify your mobile number',
    'Enter the verification code to finish creating your account.',
  ],
  'verify-reset': [
    'Verify your mobile number',
    'Enter the verification code to reset your password.',
  ],
} satisfies Record<AuthMode, [string, string]>;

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
  const [mode, setMode] = useState<AuthMode>('sign-in');
  const [linkOnly, setLinkOnly] = useState(false);
  const [section, setSection] = useState<(typeof sections)[number]['id']>('dictionary');
  const showProviders = mode === 'sign-in' || mode === 'create';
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

  useEffect(() => {
    if (!user) initialFocusRef.current?.focus();
  }, [mode, linkOnly, user]);

  function showLinkForm(show: boolean) {
    setLinkOnly(show);
    setMessage('');
    setError('');
  }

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

  const name: string =
    user?.user_metadata?.full_name || user?.email || user?.phone || 'Your workspace';
  const contact = [user?.email, user?.phone].find((value) => value && value !== name);
  const title = user ? 'Your account' : linkOnly ? 'Get a sign-in link' : authViews[mode][0];
  const description = user
    ? 'Manage your dictionary, sign-in methods and data.'
    : linkOnly
      ? 'We will email you a link that signs you in without a password.'
      : authViews[mode][1];

  const feedback = (
    <>
      {busy && (
        <p role="status" className="mt-4 text-sm text-mist">
          Working…
        </p>
      )}
      {message && (
        <p
          role="status"
          className="mt-4 rounded-md border border-emerald-400/35 bg-emerald-400/10 px-3 py-2.5 text-sm text-emerald-200"
        >
          {message}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-crimson/40 bg-crimson/10 px-3 py-2.5 text-sm text-crimson-2"
        >
          {error}
        </p>
      )}
    </>
  );

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-black/80 sm:p-6">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-title"
        aria-describedby="account-description"
        tabIndex={-1}
        className={`relative flex min-h-dvh w-full flex-col overflow-hidden bg-ink-2 outline-none sm:min-h-0 sm:rounded-xl sm:border sm:border-steel sm:shadow-[0_24px_64px_rgb(0_0_0/0.5)] ${
          user
            ? 'sm:max-w-[880px]'
            : 'sm:max-w-[480px] lg:min-h-[640px] lg:max-w-[960px] lg:flex-row'
        }`}
      >
        <button
          type="button"
          aria-label="Close account"
          onClick={onClose}
          disabled={busy}
          className="absolute right-3 top-3 z-10 grid size-11 place-items-center rounded-md text-mist transition-colors hover:bg-ink-3 hover:text-bone"
        >
          <X className="size-5" aria-hidden="true" />
        </button>

        {user ? (
          <>
            <header className="flex items-center gap-4 border-b border-steel px-6 py-6 pr-16 sm:px-8">
              <span
                aria-hidden="true"
                className="grid size-12 shrink-0 place-items-center rounded-full bg-amber-400 text-xl font-bold uppercase text-ink"
              >
                {[...name][0]}
              </span>
              <div className="min-w-0">
                <h2
                  ref={initialFocusRef}
                  tabIndex={-1}
                  id="account-title"
                  className="text-2xl font-semibold leading-tight tracking-tight text-bone outline-none"
                >
                  {title}
                </h2>
                <p className="truncate text-[15px] text-mist">
                  {contact ? `${name}, ${contact}` : name}
                </p>
                <p id="account-description" className="sr-only">
                  {description}
                </p>
              </div>
            </header>
            <div className="flex flex-1 flex-col sm:min-h-[430px] sm:flex-row">
              <nav
                aria-label="Account sections"
                className="flex shrink-0 gap-1 border-b border-steel p-3 sm:w-52 sm:flex-col sm:border-b-0 sm:border-r sm:p-4"
              >
                {sections.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-current={section === id ? 'page' : undefined}
                    onClick={() => {
                      setSection(id);
                      setMessage('');
                      setError('');
                    }}
                    className={`flex min-h-11 flex-1 items-center justify-center gap-2.5 whitespace-nowrap rounded-md px-3 text-[15px] font-medium sm:flex-none sm:justify-start ${
                      section === id
                        ? 'bg-ink-3 text-bone'
                        : 'text-mist hover:bg-ink-3/60 hover:text-bone'
                    }`}
                  >
                    <Icon
                      className={`hidden size-4 min-[420px]:block ${section === id ? 'text-amber-400' : ''}`}
                      aria-hidden="true"
                    />
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => signOut()}
                  disabled={busy}
                  className="btn btn-sm mt-auto hidden sm:inline-flex"
                >
                  Sign out
                </button>
              </nav>

              <div className="min-w-0 flex-1 px-6 py-6 sm:px-8 sm:py-7">
                {section === 'dictionary' && (
                  <form onSubmit={saveDictionary}>
                    <h3 className="text-lg font-semibold text-bone">
                      <label htmlFor="account-dictionary">Transcription dictionary</label>
                    </h3>
                    <p id="dictionary-help" className="mt-1 max-w-prose text-[15px] text-mist">
                      Add names and preferred spellings, one per line. They are used when the words
                      are spoken in your audio.
                    </p>
                    <textarea
                      id="account-dictionary"
                      aria-describedby="dictionary-help"
                      rows={7}
                      value={dictionary}
                      onChange={(event) => setDictionary(event.target.value)}
                      className="field mt-4 resize-y leading-relaxed"
                      placeholder={'Epic Hertz\nAI thone'}
                    />
                    <button className="btn btn-primary mt-4" disabled={busy}>
                      Save dictionary
                    </button>
                  </form>
                )}

                {section === 'security' && (
                  <>
                    <h3 className="text-lg font-semibold text-bone">Sign-in methods</h3>
                    <p className="mt-1 text-[15px] text-mist">
                      Keep at least one method so you can get back in.
                    </p>
                    <ul className="mt-4 divide-y divide-steel border-y border-steel">
                      {user.identities?.map((identity) => (
                        <li
                          key={identity.id}
                          className="flex min-h-14 items-center justify-between gap-3"
                        >
                          <span className="text-[15px] font-medium capitalize text-bone">
                            {identity.provider}
                          </span>
                          {(user.identities?.length ?? 0) > 1 && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busy}
                              onClick={() => unlinkMethod(identity)}
                              aria-label={`Remove ${identity.provider} sign-in`}
                            >
                              Remove
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                    <h3 className="mt-8 text-lg font-semibold text-bone">Signed-in devices</h3>
                    <p className="mt-1 text-[15px] text-mist">
                      Signing out of all devices also signs you out here.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-3">
                      <button
                        type="button"
                        className="btn sm:hidden"
                        onClick={() => signOut()}
                        disabled={busy}
                      >
                        Sign out
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => signOut('global')}
                        disabled={busy}
                      >
                        Sign out all devices
                      </button>
                    </div>
                  </>
                )}

                {section === 'data' && (
                  <>
                    <h3 className="text-lg font-semibold text-bone">Export your data</h3>
                    <p className="mt-1 max-w-prose text-[15px] text-mist">
                      Download your preferences, captions and history as a JSON file. Source videos
                      are not included.
                    </p>
                    <button
                      type="button"
                      className="btn mt-4"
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
                    <form className="mt-8 border-t border-steel pt-6" onSubmit={deleteAccount}>
                      <h3 className="text-lg font-semibold text-crimson-2">Delete account</h3>
                      <label
                        htmlFor="account-delete"
                        className="mt-1 block max-w-prose text-[15px] text-mist"
                      >
                        This permanently removes your account, backups and cloud media. Type DELETE
                        to confirm.
                      </label>
                      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                        <input
                          id="account-delete"
                          autoComplete="off"
                          value={confirmDelete}
                          onChange={(event) => setConfirmDelete(event.target.value)}
                          className="field sm:max-w-48"
                        />
                        <button
                          className="btn btn-danger"
                          disabled={busy || confirmDelete !== 'DELETE'}
                        >
                          Permanently delete account
                        </button>
                      </div>
                    </form>
                  </>
                )}
                {feedback}
              </div>
            </div>
          </>
        ) : (
          <>
            <aside
              className="account-brand hidden w-[400px] shrink-0 flex-col justify-end border-r border-steel p-10 lg:flex"
              style={
                {
                  '--account-still': `url(${getAssetUrl('assets/demo-reel-poster.jpg')})`,
                } as CSSProperties
              }
            >
              <p className="text-3xl font-semibold leading-tight tracking-tight text-bone">
                Captions in the words you actually said
              </p>
              <ul className="mt-6 divide-y divide-steel border-t border-steel text-[15px] text-mist">
                <li className="py-3">Telugu script or Tanglish, timed word by word</li>
                <li className="py-3">Caption projects backed up to your account</li>
                <li className="pt-3">Videos stay on your device unless you upload them</li>
              </ul>
            </aside>
            <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col justify-center px-6 py-10 sm:px-10 lg:max-w-none lg:px-14">
              <BrandLogo className="mb-7 h-8 self-start" />
              <h2
                ref={initialFocusRef}
                tabIndex={-1}
                id="account-title"
                className="text-[1.75rem] font-semibold leading-tight tracking-tight text-bone outline-none"
              >
                {title}
              </h2>
              <p id="account-description" className="mb-6 mt-1.5 text-base text-mist">
                {description}
              </p>
              {linkOnly ? (
                <form onSubmit={emailLink} className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="account-email"
                      className="block text-[15px] font-medium text-bone"
                    >
                      Email address
                    </label>
                    <input
                      id="account-email"
                      type="email"
                      autoComplete="email"
                      required
                      disabled={busy}
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="name@company.com"
                      className="field"
                    />
                  </div>
                  <button className="btn btn-primary w-full" disabled={busy}>
                    Send sign-in link
                  </button>
                  <button
                    type="button"
                    className="text-link text-sm"
                    disabled={busy}
                    onClick={() => showLinkForm(false)}
                  >
                    Use a password instead
                  </button>
                </form>
              ) : (
                <>
                  {showProviders && (
                    <>
                      <div
                        className={`grid gap-3 ${accountProviders.github ? 'min-[420px]:grid-cols-2' : ''}`}
                      >
                        <button
                          type="button"
                          aria-label={
                            mode === 'create' ? 'Sign up with Google' : 'Continue with Google'
                          }
                          className="btn border-white bg-white text-[#1f1f1f] hover:bg-[#ececec]!"
                          onClick={() => signIn('google')}
                          disabled={busy}
                        >
                          <img src={googleLogo} width={18} height={18} alt="" />
                          {accountProviders.github
                            ? 'Google'
                            : mode === 'create'
                              ? 'Sign up with Google'
                              : 'Continue with Google'}
                        </button>
                        {accountProviders.github && (
                          <button
                            type="button"
                            aria-label="Continue with GitHub"
                            className="btn"
                            onClick={() => signIn('github')}
                            disabled={busy}
                          >
                            GitHub
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-3 py-5 text-sm text-mist">
                        <span className="h-px flex-1 bg-steel" />
                        or
                        <span className="h-px flex-1 bg-steel" />
                      </div>
                    </>
                  )}
                  <PasswordSignIn
                    mode={mode}
                    onModeChange={setMode}
                    busy={busy}
                    run={run}
                    onMessage={(text) => {
                      setMessage(text);
                      if (!text) setError('');
                    }}
                    redirectTo={redirectTo}
                    beforeSignIn={beforeAccountChange}
                  />
                  {mode === 'sign-in' && (
                    <div className="mt-5 flex flex-wrap justify-between gap-x-6 gap-y-2 border-t border-steel pt-5 text-sm">
                      {accountProviders.email && (
                        <button
                          type="button"
                          className="text-link"
                          disabled={busy}
                          onClick={() => showLinkForm(true)}
                        >
                          Email me a sign-in link
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onClose}
                        disabled={busy}
                        className="font-medium text-mist hover:text-bone hover:underline"
                      >
                        Continue as guest
                      </button>
                    </div>
                  )}
                </>
              )}
              {feedback}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
