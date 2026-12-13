import { useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { accountProviders, supabase } from './client';

export const fieldClass =
  'min-h-11 w-full rounded-lg border border-steel bg-ink px-3 text-sm text-bone outline-none transition-colors placeholder:text-mist/60 hover:border-mist/70 focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20 motion-reduce:transition-none';
const linkClass =
  'rounded-sm text-sm font-medium text-amber-300 hover:text-amber-200 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-400 disabled:opacity-50';
export const primaryAuthClass =
  'min-h-11 w-full rounded-lg bg-amber-400 px-4 text-sm font-semibold text-ink transition-colors hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-400 disabled:opacity-50 motion-reduce:transition-none';
export const phoneRecoveryKey = 'ehs.phone-password-recovery';

export type AuthMode = 'sign-in' | 'create' | 'forgot' | 'verify-signup' | 'verify-reset';

export default function PasswordSignIn({
  mode,
  onModeChange,
  busy,
  run,
  onMessage,
  redirectTo,
  beforeSignIn,
}: {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onMessage: (message: string) => void;
  redirectTo: string;
  beforeSignIn: () => Promise<void>;
}) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [code, setCode] = useState('');
  const verifying = mode === 'verify-signup' || mode === 'verify-reset';
  const hasPassword = mode === 'sign-in' || mode === 'create';

  function switchMode(next: AuthMode) {
    onModeChange(next);
    setPassword('');
    setConfirmPassword('');
    setVisible(false);
    setCode('');
    onMessage('');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const auth = supabase?.auth;
    if (!auth) return;
    void run(async () => {
      const email = identifier.trim();
      const phone = email.replace(/[\s()-]/g, '');
      const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
      if (!isEmail && !/^\+[1-9]\d{6,14}$/.test(phone)) {
        throw new Error('Enter a valid email address or a mobile number with its country code.');
      }
      if (!isEmail && !accountProviders.phone) {
        throw new Error('Mobile sign-in is not available yet. Continue with email or Google.');
      }
      if (mode === 'forgot') {
        if (isEmail) {
          const { error } = await auth.resetPasswordForEmail(email, { redirectTo });
          if (error) throw error;
          onMessage('If the address has an account, open the reset link in this browser.');
        } else {
          const { error } = await auth.signInWithOtp({
            phone,
            options: { shouldCreateUser: false },
          });
          if (error) throw error;
          onModeChange('verify-reset');
          onMessage('Enter the code sent to your mobile number.');
        }
        return;
      }
      if (mode === 'create' && password !== confirmPassword) {
        throw new Error('The passwords do not match.');
      }
      await beforeSignIn();
      if (verifying) {
        if (mode === 'verify-reset') sessionStorage.setItem(phoneRecoveryKey, phone);
        const { error } = await auth.verifyOtp({ phone, token: code.trim(), type: 'sms' });
        if (error) {
          sessionStorage.removeItem(phoneRecoveryKey);
          throw error;
        }
        return;
      }
      if (mode === 'create') {
        const { data, error } = await auth.signUp(
          isEmail
            ? { email, password, options: { emailRedirectTo: redirectTo } }
            : { phone, password },
        );
        if (error) throw error;
        setPassword('');
        setConfirmPassword('');
        if (!data.session && isEmail) onMessage('Check your inbox to confirm your account.');
        if (!data.session && !isEmail) {
          onModeChange('verify-signup');
          onMessage('Enter the code sent to your mobile number.');
        }
      } else {
        const { error } = await auth.signInWithPassword(
          isEmail ? { email, password } : { phone, password },
        );
        if (error) throw error;
      }
    });
  }

  return (
    <form className="space-y-3" onSubmit={submit}>
      <div className="space-y-1">
        <label htmlFor="account-identifier" className="text-sm font-medium text-bone">
          Email or mobile number
        </label>
        <input
          id="account-identifier"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          disabled={busy || verifying}
          className={fieldClass}
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          placeholder="name@company.com or +91…"
        />
      </div>
      {hasPassword && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="account-password" className="text-sm font-medium text-bone">
              Password
            </label>
            {mode === 'sign-in' && (
              <button
                type="button"
                className={linkClass}
                disabled={busy}
                onClick={() => switchMode('forgot')}
              >
                Forgot password?
              </button>
            )}
          </div>
          <div className="relative">
            <input
              id="account-password"
              name="password"
              autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
              required
              minLength={mode === 'create' ? 8 : undefined}
              disabled={busy}
              type={visible ? 'text' : 'password'}
              className={fieldClass + ' pr-12'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={mode === 'create' ? 'At least 8 characters' : 'Enter your password'}
            />
            <button
              type="button"
              aria-label={visible ? 'Hide password' : 'Show password'}
              aria-controls="account-password"
              disabled={busy}
              onClick={() => setVisible((value) => !value)}
              className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-mist hover:text-bone focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              {visible ? (
                <EyeOff className="size-4" aria-hidden="true" />
              ) : (
                <Eye className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      )}
      {mode === 'create' && (
        <div className="space-y-1">
          <label htmlFor="account-confirm-password" className="text-sm font-medium text-bone">
            Confirm password
          </label>
          <input
            id="account-confirm-password"
            type={visible ? 'text' : 'password'}
            autoComplete="new-password"
            required
            minLength={8}
            disabled={busy}
            className={fieldClass}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
          />
        </div>
      )}
      {verifying && (
        <div className="space-y-1">
          <label htmlFor="account-sms-code" className="text-sm font-medium text-bone">
            Verification code
          </label>
          <input
            id="account-sms-code"
            className={fieldClass}
            required
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            disabled={busy}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </div>
      )}
      <button className={primaryAuthClass} disabled={busy}>
        {mode === 'forgot'
          ? 'Send reset instructions'
          : mode === 'create'
            ? 'Create account'
            : verifying
              ? 'Verify code'
              : 'Sign in'}
      </button>
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-lg border border-white/10 bg-white/5 p-2.5 text-sm text-mist">
        {mode === 'sign-in' ? (
          <>
            <span>New here?</span>
            <button
              type="button"
              className={linkClass}
              disabled={busy}
              onClick={() => switchMode('create')}
            >
              Create an account
            </button>
          </>
        ) : (
          <>
            {(mode === 'create' || mode === 'verify-signup') && (
              <span>Already have an account?</span>
            )}
            <button
              type="button"
              className={linkClass}
              disabled={busy}
              onClick={() => switchMode('sign-in')}
            >
              {mode === 'create' || mode === 'verify-signup' ? 'Sign in' : 'Back to sign in'}
            </button>
          </>
        )}
      </div>
    </form>
  );
}
