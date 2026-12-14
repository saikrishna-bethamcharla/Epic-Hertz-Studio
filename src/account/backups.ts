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
  const { error } = await backups()
    .upsert({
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
    })
    .abortSignal(AbortSignal.timeout(8_000));
  if (error) throw error;
}

export async function restoreBackup(
  ownerId: string,
  backup: BackupSummary,
  file?: File,
  versionId?: number,
) {
  if (!supabase) throw new Error('Account storage is unavailable.');
  const query = supabase
    .from(versionId ? 'project_versions' : 'project_backups')
    .select('project')
    .eq('owner_id', ownerId)
    .eq('project_id', backup.project_id);
  if (versionId) query.eq('id', versionId);
  const { data, error } = await query.single();
  if (error) throw error;
  const project = migrateProjectRecord(data.project);
  if (!project) throw new Error('Could not load this project.');
  if (!file) {
    const bucket = supabase.storage.from('studio-media');
    const { data: media } = await bucket.download(mediaPath(ownerId, backup.project_id));
    if (media) {
      file = new File([media], project.videoName, { type: project.videoType });
    } else {
      const { data: proxy, error: proxyError } = await bucket.download(
        mediaPath(ownerId, backup.project_id, true),
      );
      if (proxyError)
        throw new Error('Cloud video is unavailable. Restore with the original file.');
      const webm = proxy.type.startsWith('video/webm');
      const name =
        project.videoName.replace(/\.[^.]+$/, '') +
        (webm ? ' (cloud proxy).webm' : ' (cloud proxy).mp4');
      file = new File([proxy], name, { type: webm ? 'video/webm' : 'video/mp4' });
      project.videoName = name;
      project.videoType = file.type;
      project.name += ' (Cloud proxy)';
    }
  }
  if (project.videoName !== file.name)
    throw new Error(`Select the original file, ${backup.video_name}.`);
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
  if (!supabase) throw new Error('Account storage is unavailable.');
  const { error: mediaError } = await supabase.storage
    .from('studio-media')
    .remove([mediaPath(ownerId, id), mediaPath(ownerId, id, true)]);
  if (mediaError) throw mediaError;
  const { error } = await backups().delete().eq('owner_id', ownerId).eq('project_id', id);
  if (error) throw error;
}

export const CLOUD_FILE_LIMIT = 50_000_000;

function mediaPath(ownerId: string, id: string, proxy = false) {
  return `${ownerId}/${id}/${proxy ? 'proxy' : 'source'}`;
}

export async function listCloudMedia(ownerId: string) {
  if (!supabase) throw new Error('Account storage is unavailable.');
  const ids: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase.storage.from('studio-media').list(ownerId, {
      limit: 100,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw error;
    ids.push(...data.map((item) => item.name));
    if (data.length < 100) return ids;
  }
}

export async function uploadCloudMedia(
  ownerId: string,
  projectId: string,
  file: File,
  progress: (percent: number) => void,
  proxy = false,
) {
  if (!supabase) throw new Error('Account storage is unavailable.');
  if (file.size > CLOUD_FILE_LIMIT)
    throw new Error('Cloud video storage supports files up to 50 MB.');
  const path = mediaPath(ownerId, projectId, proxy);
  const bucket = supabase.storage.from('studio-media');
  const { data: exists } = await bucket.exists(path);
  if (exists) return;
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session || session.user.id !== ownerId)
    throw new Error('Sign in again to upload your file.');
  const endpoint = new URL('/storage/v1/upload/resumable', import.meta.env.VITE_SUPABASE_URL);
  if (endpoint.hostname.endsWith('.supabase.co')) {
    endpoint.hostname = endpoint.hostname.replace(/\.supabase\.co$/, '.storage.supabase.co');
  }
  const { Upload } = await import('tus-js-client');
  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: endpoint.href,
      headers: { authorization: `Bearer ${session.access_token}` },
      chunkSize: 6 * 1024 * 1024,
      retryDelays: [0, 1000, 3000, 5000],
      removeFingerprintOnSuccess: true,
      fingerprint: async () =>
        JSON.stringify([endpoint.href, path, file.name, file.size, file.lastModified]),
      metadata: {
        bucketName: 'studio-media',
        objectName: path,
        contentType: file.type || 'application/octet-stream',
      },
      onProgress: (sent, total) => progress(Math.floor((100 * sent) / total)),
      onSuccess: () => resolve(),
      onError: reject,
    });
    void upload.findPreviousUploads().then((items) => {
      if (items[0]) upload.resumeFromPreviousUpload(items[0]);
      upload.start();
    }, reject);
  });
}

export async function listProjectVersions(ownerId: string, projectId: string) {
  if (!supabase) throw new Error('Account storage is unavailable.');
  const { data, error } = await supabase
    .from('project_versions')
    .select('id,saved_at')
    .eq('owner_id', ownerId)
    .eq('project_id', projectId)
    .order('id', { ascending: false });
  if (error) throw error;
  return data as { id: number; saved_at: string }[];
}

export async function removeAccountMedia(ownerId: string) {
  if (!supabase) throw new Error('Account storage is unavailable.');
  const paths = (await listCloudMedia(ownerId)).flatMap((id) => [
    mediaPath(ownerId, id),
    mediaPath(ownerId, id, true),
  ]);
  while (paths.length) {
    const { error } = await supabase.storage.from('studio-media').remove(paths.splice(0, 100));
    if (error) throw error;
  }
}
