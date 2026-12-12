import type { User } from '@supabase/supabase-js';
import { listProjects } from '../subtitle-tool/utils/projectStorage';
import { supabase } from './client';

export async function exportAccountData(user: User) {
  if (!supabase) throw new Error('Account storage is unavailable.');
  const client = supabase;
  const collection = async (table: string, order: string) => {
    const all: unknown[] = [];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await client
        .from(table)
        .select('*')
        .eq('owner_id', user.id)
        .order(order)
        .range(offset, offset + 99);
      if (error) throw error;
      all.push(...data);
      if (data.length < 100) return all;
    }
  };
  const [deviceProjects, backups, preferences, versions] = await Promise.all([
    listProjects(),
    collection('project_backups', 'project_id'),
    collection('studio_preferences', 'key'),
    collection('project_versions', 'id'),
  ]);
  const payload = {
    exportedAt: new Date().toISOString(),
    account: {
      id: user.id,
      email: user.email,
      providers: user.identities?.map((identity) => identity.provider),
    },
    deviceProjects,
    backups,
    preferences,
    versions,
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'epic-hertz-account-data.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
