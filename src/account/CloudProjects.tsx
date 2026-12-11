import { useEffect, useRef, useState } from 'react';
import { deleteBackup, listBackups, restoreBackup, type BackupSummary } from './backups';

const buttonClass =
  'rounded-md border border-steel px-3 py-1.5 text-xs font-medium text-mist hover:text-bone disabled:opacity-50';

export default function CloudProjects({
  accountId,
  onOpen,
}: {
  accountId: string;
  onOpen: (id: string) => void;
}) {
  const [items, setItems] = useState<BackupSummary[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const selected = useRef<BackupSummary | null>(null);

  useEffect(() => {
    let active = true;
    listBackups(accountId).then(
      (list) => {
        if (active) setItems(list);
      },
      () => {
        if (active) setError('Could not load account backups. Reopen this tab to try again.');
      },
    );
    return () => {
      active = false;
    };
  }, [accountId]);

  async function restore(file: File) {
    const backup = selected.current;
    if (!backup) return;
    setBusy(true);
    setError('');
    try {
      const id = await restoreBackup(accountId, backup, file);
      onOpen(id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not restore this backup.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(backup: BackupSummary) {
    if (!window.confirm(`Delete the account backup for "${backup.name}"?`)) return;
    setBusy(true);
    setError('');
    try {
      await deleteBackup(accountId, backup.project_id);
      setItems((list) => list?.filter((item) => item.project_id !== backup.project_id));
    } catch {
      setError('Could not delete this backup. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="min-h-[240px] flex-1 space-y-3 overflow-y-auto p-5">
      <p className="text-xs leading-relaxed text-mist">
        Backups contain captions, timing and styling. Restore with the original video or audio file.
        Photos and custom fonts stay on this device.
      </p>
      {error && (
        <p role="alert" className="text-xs text-crimson-2">
          {error}
        </p>
      )}
      {!items && !error && (
        <p role="status" className="text-sm text-mist">
          Loading backups…
        </p>
      )}
      {items?.length === 0 && (
        <p className="py-8 text-center text-sm text-mist">
          No backups yet. Save one from This device.
        </p>
      )}
      {items?.map((backup) => (
        <div
          key={backup.project_id}
          className="flex flex-wrap items-center gap-2 rounded-lg border border-steel bg-ink-3 p-3"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-bone">{backup.name}</p>
            <p className="truncate text-xs text-mist">
              {backup.video_name} · {new Date(backup.backed_up_at).toLocaleDateString()}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            className={buttonClass}
            onClick={() => {
              void remove(backup);
            }}
            aria-label={`Delete backup for ${backup.name}`}
          >
            Delete
          </button>
          <button
            type="button"
            disabled={busy}
            className={`${buttonClass} border-amber-400/40 text-amber-400`}
            onClick={() => {
              selected.current = backup;
              fileInput.current?.click();
            }}
          >
            Restore with file
          </button>
        </div>
      ))}
      {busy && (
        <p role="status" className="text-xs text-mist">
          Updating backup…
        </p>
      )}
      <input
        type="file"
        className="hidden"
        ref={fileInput}
        accept="video/*,audio/*,.mp4,.mov,.m4v,.webm"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void restore(file);
        }}
      />
    </section>
  );
}
