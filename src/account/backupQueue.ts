import { getProject } from '../subtitle-tool/utils/projectStorage';
import { saveBackup } from './backups';

type Queue = Record<string, number>;
const active = new Map<string, Promise<boolean>>();
const memory = new Map<string, Queue>();

function key(owner: string) {
  return `ehs.backup.pending:account:${owner}`;
}

function readQueue(owner: string): Queue {
  if (memory.has(owner)) return memory.get(owner)!;
  try {
    return JSON.parse(localStorage.getItem(key(owner)) || '{}');
  } catch {
    return memory.get(owner) ?? {};
  }
}

function writeQueue(owner: string, queue: Queue) {
  try {
    localStorage.setItem(key(owner), JSON.stringify(queue));
    memory.delete(owner);
  } catch {
    memory.set(owner, queue);
  }
}

export function queueBackup(owner: string, id: string) {
  const queue = readQueue(owner);
  queue[id] = Math.max(Date.now(), (queue[id] ?? 0) + 1);
  writeQueue(owner, queue);
}

export function syncQueuedBackups(owner: string): Promise<boolean> {
  const current = active.get(owner);
  if (current) return current;
  const pending = readQueue(owner);
  if (!Object.keys(pending).length) return Promise.resolve(true);
  if (!navigator.onLine) return Promise.resolve(false);

  const sync = (async () => {
    for (const [id, mark] of Object.entries(pending)) {
      try {
        const project = await getProject(id, { strict: true });
        if (project) await saveBackup(owner, project);
        const queue = readQueue(owner);
        if (queue[id] === mark) {
          delete queue[id];
          writeQueue(owner, queue);
        }
      } catch {
        // Leave this project queued and continue with the other pending projects.
      }
    }
    return Object.keys(readQueue(owner)).length === 0;
  })().finally(() => active.delete(owner));
  active.set(owner, sync);
  return sync;
}
