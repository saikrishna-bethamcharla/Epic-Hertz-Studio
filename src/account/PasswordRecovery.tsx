import { useState, type FormEvent } from 'react';
import { supabase } from './client';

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
      <form onSubmit={submit} className="panel w-full max-w-md space-y-5 p-7 sm:p-9">
        <h1 className="text-3xl font-semibold tracking-tight">Choose a new password</h1>
        <div className="space-y-1.5">
          <label htmlFor="recovery-password" className="text-[15px] font-medium">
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
            className="field"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="recovery-confirm" className="text-[15px] font-medium">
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
            className="field"
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-crimson-2">
            {error}
          </p>
        )}
        <button className="btn btn-primary w-full" disabled={busy}>
          {busy ? 'Updating…' : 'Update password'}
        </button>
      </form>
    </main>
  );
}
