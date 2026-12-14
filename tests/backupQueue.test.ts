import { afterEach, describe, expect, it, vi } from 'vitest';
import { queueBackup, syncQueuedBackups } from '../src/account/backupQueue';
import { saveBackup } from '../src/account/backups';
import { getProject } from '../src/subtitle-tool/utils/projectStorage';

vi.mock('../src/account/backups', () => ({ saveBackup: vi.fn() }));
vi.mock('../src/subtitle-tool/utils/projectStorage', () => ({ getProject: vi.fn() }));

function setup() {
  const pending = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => pending.get(key) ?? null,
    setItem: (key: string, value: string) => pending.set(key, value),
  });
  const connection = { onLine: true };
  vi.stubGlobal('navigator', connection);
  vi.mocked(getProject).mockResolvedValue({ id: 'one' } as Awaited<ReturnType<typeof getProject>>);
  return connection;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('cloud backup recovery', () => {
  it('retains offline work, retries it online, and keeps other accounts separate', async () => {
    const connection = setup();
    queueBackup('owner', 'one');
    connection.onLine = false;
    expect(await syncQueuedBackups('owner')).toBe(false);
    expect(saveBackup).not.toHaveBeenCalled();
    connection.onLine = true;
    expect(await syncQueuedBackups('other-owner')).toBe(true);
    expect(saveBackup).not.toHaveBeenCalled();
    vi.mocked(saveBackup).mockRejectedValueOnce(new Error('network failure'));
    expect(await syncQueuedBackups('owner')).toBe(false);
    expect(await syncQueuedBackups('owner')).toBe(true);
    expect(saveBackup).toHaveBeenCalledTimes(2);
    expect(saveBackup).toHaveBeenLastCalledWith('owner', { id: 'one' });
    expect(await syncQueuedBackups('owner')).toBe(true);
    expect(saveBackup).toHaveBeenCalledTimes(2);
  });

  it('keeps a new edit pending when an older save is in flight', async () => {
    setup();
    queueBackup('owner', 'one');
    let release!: () => void;
    vi.mocked(saveBackup).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const first = syncQueuedBackups('owner');
    await Promise.resolve();
    queueBackup('owner', 'one');
    expect(syncQueuedBackups('owner')).toBe(first);
    release();
    expect(await first).toBe(false);
    expect(await syncQueuedBackups('owner')).toBe(true);
  });
});
