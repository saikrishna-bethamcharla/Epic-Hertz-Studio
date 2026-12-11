import { supabase } from './client';
import {
  migrateProjectRecord,
  saveProjectMedia,
  saveProjectRecord,
  deleteProject,
  type ProjectRecord,
} from '../subtitle-tool/utils/projectStorage';

export interface BackupSummary {
  project_id: string;
  backed_up_at: string;
  name: string;
  video_name: string;
}

function backups() {
  if (!supabase) throw new Error('Account storage is unavailable.');
  return supabase.from('project_backups');
}

export async function listBackups(ownerId: string): Promise<BackupSummary[]> {
  const { data, error } = await backups()
    .select('project_id, backed_up_at, name:project->>name, video_name:project->>videoName')
    .eq('owner_id', ownerId)
    .order('backed_up_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function saveBackup(ownerId: string, project: ProjectRecord) {
  const { error } = await backups().upsert({
    owner_id: ownerId,
    project_id: project.id,
    project: {
      ...project,
      thumbnail: undefined,
      lowerThirds: project.lowerThirds?.map((item) => ({
        ...item,
        photoBlobId: undefined,
        photoUrl: item.photoUrl?.startsWith('blob:') ? undefined : item.photoUrl,
      })),
    },
    backed_up_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function restoreBackup(ownerId: string, backup: BackupSummary, file: File) {
  const { data, error } = await backups()
    .select('project')
    .eq('owner_id', ownerId)
    .eq('project_id', backup.project_id)
    .single();
  if (error) throw error;
  const project = migrateProjectRecord(data.project);
  if (!project || project.videoName !== file.name) {
    throw new Error(`Select the original file, ${backup.video_name}.`);
  }
  const id = `proj-${crypto.randomUUID()}`;
  try {
    await saveProjectMedia(id, file, file.name);
    await saveProjectRecord({ ...project, id, updatedAt: Date.now() });
  } catch (cause) {
    await deleteProject(id);
    throw cause;
  }
  return id;
}

export async function deleteBackup(ownerId: string, id: string) {
  const { error } = await backups().delete().eq('owner_id', ownerId).eq('project_id', id);
  if (error) throw error;
}
