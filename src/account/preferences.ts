import { supabase } from './client';
import { workspaceKey } from './workspace';

const keys = new Set([
  'dictionary',
  'ehs.pref.spokenLanguage',
  'ehs.pref.scriptOutput',
  'ehs.user_presets.v2',
  'ehs.lower_third_presets.v2',
  'ehs.favorite_presets.v2',
  'ehs.brand_colors.v2',
]);
let owner: string | null = null;
let writes = Promise.resolve();

function pendingKey(key: string) {
  return workspaceKey(`studio.pending.${key}`);
}

export async function loadPreferences(id: string) {
  owner = id;
  if (!supabase) return;
  const { data, error } = await supabase
    .from('studio_preferences')
    .select('key,value')
    .eq('owner_id', id)
    .abortSignal(AbortSignal.timeout(5_000));
  if (error) throw error;
  for (const row of data) {
    if (keys.has(row.key) && localStorage.getItem(pendingKey(row.key)) === null) {
      localStorage.setItem(workspaceKey(row.key), row.value);
    }
  }
  retryPendingPreferences();
}

export function retryPendingPreferences() {
  if (!owner) return;
  for (const key of keys) {
    try {
      const pending = localStorage.getItem(pendingKey(key));
      if (pending !== null) void writePreference(key, pending).catch(() => {});
    } catch {
      // The browser may have blocked access to local storage.
    }
  }
}

export function readPreference(key: string) {
  return localStorage.getItem(workspaceKey(key));
}

export function writePreference(key: string, value: string): Promise<void> {
  localStorage.setItem(workspaceKey(key), value);
  const client = supabase;
  const id = owner;
  if (!client || !id || !keys.has(key)) return Promise.resolve();
  const pending = pendingKey(key);
  localStorage.setItem(pending, value);
  const task = writes.then(async () => {
    const { error } = await client
      .from('studio_preferences')
      .upsert({ owner_id: id, key, value })
      .abortSignal(AbortSignal.timeout(8_000));
    if (error) throw error;
    if (localStorage.getItem(pending) === value) localStorage.removeItem(pending);
  });
  writes = task.catch(() => {});
  return task;
}

export function setPreference(key: string, value: string) {
  void writePreference(key, value).catch(() => {});
}

export function readDictionary() {
  try {
    return (readPreference('dictionary') ?? '').split('\n').filter(Boolean);
  } catch {
    return [];
  }
}
