import { useState, type FormEvent } from 'react';
import { supabase } from './client';
import { fieldClass, primaryAuthClass } from './PasswordSignIn';

export default function PasswordRecovery({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    if (password !== confirm) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update your password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-ink p-4 text-bone">
      <form
        onSubmit={submit}
        className="w-full max-w-md space-y-4 rounded-2xl border border-steel bg-ink-2 p-7 shadow-2xl"
      >
        <h1 className="font-serif text-3xl">Choose a new password</h1>
        <div className="space-y-1">
          <label htmlFor="recovery-password" className="text-sm">
            New password
          </label>
          <input
            id="recovery-password"
            autoComplete="new-password"
            type="password"
            minLength={8}
            required
            disabled={busy}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={fieldClass}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="recovery-confirm" className="text-sm">
            Confirm new password
          </label>
          <input
            id="recovery-confirm"
            autoComplete="new-password"
            type="password"
            minLength={8}
            required
            disabled={busy}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            className={fieldClass}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-crimson-2">
            {error}
          </p>
        )}
        <button className={primaryAuthClass} disabled={busy}>
          {busy ? 'Updating…' : 'Update password'}
        </button>
      </form>
    </main>
  );
}
