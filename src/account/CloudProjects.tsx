import { useEffect, useRef, useState } from 'react';
import {
  deleteBackup,
  listBackups,
  listCloudMedia,
  listProjectVersions,
  restoreBackup,
  type BackupSummary,
} from './backups';

const control =
  'rounded-md border border-steel px-2.5 py-1.5 text-xs text-mist hover:text-bone disabled:opacity-50';

export default function CloudProjects({
  accountId,
  onOpen,
}: {
  accountId: string;
  onOpen: (id: string) => void;
}) {
  const [items, setItems] = useState<BackupSummary[]>();
  const [media, setMedia] = useState<string[]>([]);
  const [history, setHistory] = useState<{
    projectId: string;
    versions: Awaited<ReturnType<typeof listProjectVersions>>;
  }>();
  const [version, setVersion] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const selected = useRef<{ backup: BackupSummary; version?: number } | null>(null);

  useEffect(() => {
    let active = true;
    listBackups(accountId).then(
      (data) => {
        if (active) setItems(data);
      },
      () => {
        if (active) setError('Could not load your backups. Reopen this tab to retry.');
      },
    );
    listCloudMedia(accountId).then(
      (data) => {
        if (active) setMedia(data);
      },
      () => {
        if (active) setError('Could not check cloud media. You can still restore with a file.');
      },
    );
    return () => {
      active = false;
    };
  }, [accountId]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the backup. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function restore(backup: BackupSummary, file?: File, versionId?: number) {
    return run(async () => onOpen(await restoreBackup(accountId, backup, file, versionId)));
  }

  function remove(backup: BackupSummary) {
    if (!window.confirm(`Delete the backup, history and any cloud video for "${backup.name}"?`))
      return;
    void run(async () => {
      await deleteBackup(accountId, backup.project_id);
      setItems((list) => list?.filter((item) => item.project_id !== backup.project_id));
    });
  }

  function showHistory(backup: BackupSummary) {
    if (history?.projectId === backup.project_id) {
      setHistory(undefined);
      return;
    }
    void run(async () => {
      const versions = await listProjectVersions(accountId, backup.project_id);
      setVersion(undefined);
      setHistory({ projectId: backup.project_id, versions });
    });
  }

  return (
    <section className="min-h-[240px] flex-1 space-y-3 overflow-y-auto p-5">
      <p className="text-xs leading-relaxed text-mist">
        Backups include captions, timing and styling. Restore a copy with a stored video or the
        original file.
      </p>
      {busy && (
        <p role="status" className="text-xs text-mist">
          Working…
        </p>
      )}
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
          Edit a project to start its account backup.
        </p>
      )}
      {items?.map((backup) => {
        const showVersions = history?.projectId === backup.project_id;
        const versionId = showVersions ? version : undefined;
        return (
          <div
            key={backup.project_id}
            className="space-y-2 rounded-lg border border-steel bg-ink-3 p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-32">
                <p className="truncate text-sm font-medium text-bone">{backup.name}</p>
                <p className="truncate text-xs text-mist">
                  {backup.video_name} · {new Date(backup.backed_up_at).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                className={control}
                onClick={() => showHistory(backup)}
                aria-expanded={showVersions}
              >
                History
              </button>
              {media.includes(backup.project_id) && (
                <button
                  type="button"
                  disabled={busy}
                  className={control}
                  onClick={() => {
                    void restore(backup, undefined, versionId);
                  }}
                >
                  Open cloud copy
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                className={control}
                onClick={() => {
                  selected.current = { backup, version: versionId };
                  fileInput.current?.click();
                }}
              >
                Restore with file
              </button>
              <button
                type="button"
                disabled={busy}
                className={control}
                onClick={() => remove(backup)}
                aria-label={`Delete backup for ${backup.name}`}
              >
                Delete
              </button>
            </div>
            {showVersions && (
              <label className="flex flex-wrap items-center gap-2 text-xs text-mist">
                Version to restore
                <select
                  value={version ?? ''}
                  onChange={(event) => setVersion(Number(event.target.value) || undefined)}
                  className="rounded-md border border-steel bg-ink p-2 text-bone"
                >
                  <option value="">Current backup</option>
                  {history.versions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {new Date(item.saved_at).toLocaleString()}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        );
      })}
      <input
        type="file"
        className="hidden"
        ref={fileInput}
        accept="video/*,audio/*,.mp4,.mov,.m4v,.webm"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file && selected.current)
            void restore(selected.current.backup, file, selected.current.version);
        }}
      />
    </section>
  );
}
