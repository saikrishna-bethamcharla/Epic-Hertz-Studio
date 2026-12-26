import { workspaceKey } from '../../account/workspace';
// ─── IndexedDB Project Storage (v2) — Epic Hertz Studio ─────────────────────
// Multi-project persistent storage for video media + captions + styling.
// Separates media blob (written once on load) from project metadata (debounced autosave)
// to guarantee 60fps typing performance, multiple project switching, and zero data loss.

import type {
  Segment,
  CaptionStyle,
  SpokenLanguage,
  ScriptOutput,
  VideoAspectRatio,
  LowerThirdSpec,
} from '../types';
import { ensureCaptionStyle } from '../engine/compat';
import { normalizeLowerThirdSpec } from '../engine/lowerThirdSchema';

export const DB_NAME = 'epic_hertz_studio_db';
export const DB_VERSION = 4;
export const PROJECTS_STORE = 'projects';
export const MEDIA_STORE = 'media';
export const LEGACY_STORE = 'project_store';
export const CUSTOM_FONTS_STORE = 'custom_fonts';
export const PHOTOS_STORE = 'photos';

export interface ProjectRecord {
  id: string;
  name: string;
  videoName: string;
  videoType: string;
  thumbnail?: string;
  segmentCount: number;
  segments: Segment[];
  lowerThirds?: LowerThirdSpec[];
  style: CaptionStyle;
  spokenLanguage: SpokenLanguage;
  scriptOutput: ScriptOutput;
  aspectRatio: VideoAspectRatio;
  schemaVersion: number;
  createdAt: number;
  updatedAt: number;
}

export interface MediaRecord {
  id: string; // matches ProjectRecord.id
  blob: Blob;
  name: string;
  type: string;
  size: number;
  updatedAt: number;
}

export interface FullProject {
  id: string;
  name: string;
  videoFile: File;
  segments: Segment[];
  lowerThirds?: LowerThirdSpec[];
  style: CaptionStyle;
  spokenLanguage: SpokenLanguage;
  scriptOutput: ScriptOutput;
  aspectRatio: VideoAspectRatio;
  updatedAt: number;
}

// Backwards-compatible interface alias
export type SavedProjectMeta = ProjectRecord;

const activeDbs = new Map<string, IDBDatabase>();

export function closeDB(): void {
  for (const db of activeDbs.values()) db.close();
  activeDbs.clear();
}

async function migrateLegacyIfPresent(db: IDBDatabase): Promise<void> {
  if (!db.objectStoreNames.contains(LEGACY_STORE)) return;

  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([LEGACY_STORE, PROJECTS_STORE, MEDIA_STORE], 'readwrite');
      const oldStore = tx.objectStore(LEGACY_STORE);
      const projStore = tx.objectStore(PROJECTS_STORE);
      const mediaStore = tx.objectStore(MEDIA_STORE);

      const countReq = projStore.count();
      countReq.onsuccess = () => {
        // Only migrate if projects store is empty
        if (countReq.result > 0) {
          resolve();
          return;
        }

        const getOldMeta = oldStore.get('project_meta');
        const getOldMedia = oldStore.get('media_asset');

        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();

        getOldMeta.onsuccess = () => {
          const oldMeta = getOldMeta.result;
          if (oldMeta) {
            const migratedId = 'project-default';
            const newProj: ProjectRecord = {
              id: migratedId,
              name: oldMeta.videoName ? oldMeta.videoName.replace(/\.[^.]+$/, '') : 'My Project',
              videoName: oldMeta.videoName || 'video.mp4',
              videoType: oldMeta.videoType || 'video/mp4',
              segmentCount: oldMeta.segmentCount || oldMeta.segments?.length || 0,
              segments: oldMeta.segments || [],
              style: ensureCaptionStyle(oldMeta.style),
              spokenLanguage: oldMeta.spokenLanguage || 'te',
              scriptOutput: oldMeta.scriptOutput || 'romanized',
              aspectRatio: oldMeta.aspectRatio || '9:16',
              schemaVersion: 3,
              createdAt: oldMeta.updatedAt || Date.now(),
              updatedAt: oldMeta.updatedAt || Date.now(),
            };
            projStore.put(newProj);

            getOldMedia.onsuccess = () => {
              const oldMedia = getOldMedia.result;
              if (oldMedia && oldMedia.blob) {
                mediaStore.put({
                  id: migratedId,
                  blob: oldMedia.blob,
                  name: oldMedia.name || oldMeta.videoName || 'video.mp4',
                  type: oldMedia.type || oldMeta.videoType || 'video/mp4',
                  size: oldMedia.blob.size || 0,
                  updatedAt: Date.now(),
                });
              }
            };
          }
        };
      };
      countReq.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function openDB(databaseName = workspaceKey(DB_NAME)): Promise<IDBDatabase> {
  const existing = activeDbs.get(databaseName);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB not supported in this environment'));
    }

    const req = indexedDB.open(databaseName, DB_VERSION);

    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;

      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        const projStore = db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
        projStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      }

      if (!db.objectStoreNames.contains(MEDIA_STORE)) {
        db.createObjectStore(MEDIA_STORE, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(CUSTOM_FONTS_STORE)) {
        db.createObjectStore(CUSTOM_FONTS_STORE, { keyPath: 'name' });
      }

      if (!db.objectStoreNames.contains(PHOTOS_STORE)) {
        db.createObjectStore(PHOTOS_STORE, { keyPath: 'id' });
      }
    };

    req.onsuccess = async () => {
      const db = req.result;
      const current = activeDbs.get(databaseName);
      if (current) {
        db.close();
        resolve(current);
        return;
      }
      db.onversionchange = () => {
        db.close();
        activeDbs.delete(databaseName);
      };
      await migrateLegacyIfPresent(db);
      const ready = activeDbs.get(databaseName);
      if (ready) {
        db.close();
        resolve(ready);
      } else {
        activeDbs.set(databaseName, db);
        resolve(db);
      }
    };

    req.onerror = () => reject(req.error);
  });
}

/**
 * Requests browser persistent storage to prevent eviction under disk pressure.
 */
export async function importGuestProjects(): Promise<number> {
  const destinationName = workspaceKey(DB_NAME);
  if (destinationName === DB_NAME) throw new Error('Sign in before importing guest projects.');
  const guest = await openDB(DB_NAME);
  const stores = [PROJECTS_STORE, MEDIA_STORE, CUSTOM_FONTS_STORE, PHOTOS_STORE];
  try {
    const source = guest.transaction(stores, 'readonly');
    const records = await Promise.all(
      stores.map(
        (name) =>
          new Promise<any[]>((resolve, reject) => {
            const req = source.objectStore(name).getAll();
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          }),
      ),
    );
    const db = await openDB(destinationName);
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      let imported = 0;
      const check = tx.objectStore(PROJECTS_STORE).getAllKeys();
      check.onsuccess = () => {
        const existing = new Set(check.result);
        const media = new Map(records[1].map((item) => [item.id, item]));
        for (const project of records[0]) {
          const id = `guest-${project.id}`;
          if (existing.has(id) || !media.has(project.id)) continue;
          tx.objectStore(PROJECTS_STORE).add({ ...project, id });
          tx.objectStore(MEDIA_STORE).add({ ...media.get(project.id), id });
          imported++;
        }
        if (!imported) return;
        for (const [index, key] of [
          [2, 'name'],
          [3, 'id'],
        ] as const) {
          const store = tx.objectStore(stores[index]);
          for (const asset of records[index]) {
            const req = store.getKey(asset[key]);
            req.onsuccess = () => {
              if (req.result === undefined) store.add(asset);
            };
          }
        }
      };
      tx.oncomplete = () => resolve(imported);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    guest.close();
    activeDbs.delete(DB_NAME);
  }
}

export function clearWorkspaceOnDevice() {
  const name = workspaceKey(DB_NAME);
  if (name === DB_NAME) return;
  closeDB();
  indexedDB.deleteDatabase(name);
  for (const key of Object.keys(localStorage)) {
    if (key.endsWith(name.slice(DB_NAME.length))) localStorage.removeItem(key);
  }
}

export async function requestPersistentStorage(): Promise<{
  persisted: boolean;
  usageBytes?: number;
  quotaBytes?: number;
}> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { persisted: false };
  }

  let persisted = false;
  if (navigator.storage.persist) {
    try {
      persisted = await navigator.storage.persist();
    } catch {
      persisted = false;
    }
  }

  let usageBytes: number | undefined;
  let quotaBytes: number | undefined;
  if (navigator.storage.estimate) {
    try {
      const estimate = await navigator.storage.estimate();
      usageBytes = estimate.usage;
      quotaBytes = estimate.quota;
    } catch {}
  }

  return { persisted, usageBytes, quotaBytes };
}

/**
 * Lists all projects stored in IndexedDB, sorted by most recently updated.
 */
/**
 * Migrates older project records to schemaVersion 3, ensuring lowerThirds exists.
 */
export function migrateProjectRecord(raw: any): ProjectRecord {
  if (!raw) return raw;
  return {
    ...raw,
    segments: Array.isArray(raw.segments) ? raw.segments : [],
    lowerThirds: (Array.isArray(raw.lowerThirds) ? raw.lowerThirds : []).map(
      normalizeLowerThirdSpec,
    ),
    style: ensureCaptionStyle(raw.style),
    schemaVersion: 4,
    createdAt: raw.createdAt || Date.now(),
    updatedAt: raw.updatedAt || Date.now(),
  };
}

export async function listProjects(): Promise<ProjectRecord[]> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readonly');
      const store = tx.objectStore(PROJECTS_STORE);
      const req = store.getAll();

      req.onsuccess = () => {
        const list = ((req.result as any[]) || []).map(migrateProjectRecord);
        list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('Failed to list projects from IndexedDB:', err);
    return [];
  }
}

/**
 * Retrieves a single project record by id.
 */
export async function getProject(
  id: string,
  { strict = false } = {},
): Promise<ProjectRecord | null> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readonly');
      const store = tx.objectStore(PROJECTS_STORE);
      const req = store.get(id);

      req.onsuccess = () => resolve(req.result ? migrateProjectRecord(req.result) : null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    if (strict) throw err;
    console.warn(`Failed to get project ${id}:`, err);
    return null;
  }
}

/**
 * Saves a project record (debounced metadata autosave).
 */
export async function saveProjectRecord(project: ProjectRecord): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readwrite');
      const store = tx.objectStore(PROJECTS_STORE);
      const updated: ProjectRecord = {
        ...project,
        segmentCount: project.segments.length,
        lowerThirds: project.lowerThirds || [],
        schemaVersion: 3,
        updatedAt: project.updatedAt ?? Date.now(),
      };
      const req = store.put(updated);

      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      req.onerror = () => {
        if (req.error?.name === 'QuotaExceededError') {
          reject(
            new Error('Browser storage is full. Please delete old projects to free up space.'),
          );
        } else {
          reject(req.error);
        }
      };
    });
  } catch (err) {
    console.warn('Failed to save project record to IndexedDB:', err);
    throw err;
  }
}

/**
 * Saves media asset file blob for a project (written once on import).
 */
export async function saveProjectMedia(id: string, file: File | Blob, name: string): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite');
      const store = tx.objectStore(MEDIA_STORE);
      const record: MediaRecord = {
        id,
        blob: file,
        name,
        type: file.type || 'video/mp4',
        size: file.size || 0,
        updatedAt: Date.now(),
      };
      const req = store.put(record);

      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      req.onerror = () => {
        if (req.error?.name === 'QuotaExceededError') {
          reject(
            new Error(
              'Browser storage quota exceeded while saving video. Consider using a shorter or lower resolution video.',
            ),
          );
        } else {
          reject(req.error);
        }
      };
    });
  } catch (err) {
    console.warn('Failed to save project media to IndexedDB:', err);
    throw err;
  }
}

/**
 * Loads a project and its video file.
 */
export async function loadProjectWithMedia(id: string): Promise<FullProject | null> {
  try {
    const db = await openDB();
    const [project, media] = await Promise.all([
      new Promise<ProjectRecord | null>((resolve, reject) => {
        const tx = db.transaction(PROJECTS_STORE, 'readonly');
        const req = tx.objectStore(PROJECTS_STORE).get(id);
        req.onsuccess = () => resolve(req.result ? migrateProjectRecord(req.result) : null);
        req.onerror = () => reject(req.error);
      }),
      new Promise<MediaRecord | null>((resolve, reject) => {
        const tx = db.transaction(MEDIA_STORE, 'readonly');
        const req = tx.objectStore(MEDIA_STORE).get(id);
        req.onsuccess = () => resolve((req.result as MediaRecord) || null);
        req.onerror = () => reject(req.error);
      }),
    ]);

    if (!project || !media || !media.blob) return null;

    const file = new File([media.blob], media.name || project.videoName || 'video.mp4', {
      type: media.type || project.videoType || 'video/mp4',
    });

    return {
      id: project.id,
      name: project.name,
      videoFile: file,
      segments: project.segments || [],
      lowerThirds: project.lowerThirds || [],
      style: ensureCaptionStyle(project.style),
      spokenLanguage: project.spokenLanguage || 'te',
      scriptOutput: project.scriptOutput || 'romanized',
      aspectRatio: project.aspectRatio || '9:16',
      updatedAt: project.updatedAt || Date.now(),
    };
  } catch (err) {
    console.warn(`Failed to load project with media ${id}:`, err);
    return null;
  }
}

/**
 * Deletes a project and its media asset.
 */
export async function deleteProject(id: string): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([PROJECTS_STORE, MEDIA_STORE], 'readwrite');
      tx.objectStore(PROJECTS_STORE).delete(id);
      tx.objectStore(MEDIA_STORE).delete(id);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn(`Failed to delete project ${id}:`, err);
  }
}

/**
 * Duplicates an existing project under a new ID and '(Copy)' name.
 */
export async function duplicateProject(id: string): Promise<ProjectRecord> {
  const source = await getProject(id);
  if (!source) throw new Error('Source project not found');

  const newId = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const cloned: ProjectRecord = {
    ...structuredClone(source),
    id: newId,
    name: `${source.name} (Copy)`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  await saveProjectRecord(cloned);

  // Copy media asset if exists
  try {
    const db = await openDB();
    const tx = db.transaction(MEDIA_STORE, 'readonly');
    const req = tx.objectStore(MEDIA_STORE).get(id);
    req.onsuccess = async () => {
      const media = req.result as MediaRecord;
      if (media && media.blob) {
        await saveProjectMedia(newId, media.blob, media.name);
      }
    };
  } catch (err) {
    console.warn('Failed to copy media during project duplication:', err);
  }

  return cloned;
}

/**
 * Renames a project record.
 */
export async function renameProject(id: string, newName: string): Promise<void> {
  const project = await getProject(id);
  if (!project) return;
  project.name = newName.trim() || 'Untitled Video';
  await saveProjectRecord(project);
}

// ── Backwards-Compatibility Layer ───────────────────────────────────────────
// Allows existing SubtitleTool autosave and restore calls to operate seamlessly.

let activeProjectId: string = 'project-default';

export function setActiveProjectId(id: string): void {
  activeProjectId = id;
}

export function getActiveProjectId(): string {
  return activeProjectId;
}

export async function saveMediaAsset(file: File | Blob, name: string): Promise<void> {
  await saveProjectMedia(activeProjectId, file, name);
  void requestPersistentStorage();
}

export async function saveProjectMeta(
  meta: Omit<ProjectRecord, 'id' | 'schemaVersion' | 'createdAt' | 'name'> & {
    id?: string;
    name?: string;
  },
): Promise<void> {
  const id = meta.id || activeProjectId;
  const existing = await getProject(id);
  const now = Date.now();

  const record: ProjectRecord = {
    id,
    name:
      meta.name ||
      existing?.name ||
      (meta.videoName ? meta.videoName.replace(/\.[^.]+$/, '') : 'Untitled Video'),
    videoName: meta.videoName,
    videoType: meta.videoType,
    thumbnail: meta.thumbnail || existing?.thumbnail,
    segmentCount: meta.segments.length,
    segments: meta.segments,
    lowerThirds: meta.lowerThirds || existing?.lowerThirds || [],
    style: meta.style,
    spokenLanguage: meta.spokenLanguage,
    scriptOutput: meta.scriptOutput,
    aspectRatio: meta.aspectRatio,
    schemaVersion: 3,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  await saveProjectRecord(record);
}

export async function getSavedProjectMeta(): Promise<ProjectRecord | null> {
  const list = await listProjects();
  return list.length > 0 ? list[0] : null;
}

export async function restoreFullProject(): Promise<FullProject | null> {
  const list = await listProjects();
  if (list.length === 0) return null;
  const mostRecent = list[0];
  activeProjectId = mostRecent.id;
  return await loadProjectWithMedia(mostRecent.id);
}

export async function clearSavedProject(): Promise<void> {
  await deleteProject(activeProjectId);
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

// ─── Custom Font Storage ────────────────────────────────────────────────────

export interface CustomFontRecord {
  name: string;
  buffer: ArrayBuffer;
  addedAt: number;
}

export async function saveCustomFont(name: string, buffer: ArrayBuffer): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CUSTOM_FONTS_STORE, 'readwrite');
    const store = tx.objectStore(CUSTOM_FONTS_STORE);
    const req = store.put({ name, buffer, addedAt: Date.now() });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function listCustomFonts(): Promise<CustomFontRecord[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CUSTOM_FONTS_STORE, 'readonly');
    const store = tx.objectStore(CUSTOM_FONTS_STORE);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

// ─── Photo Storage (Lower Thirds) ───────────────────────────────────────────

export interface PhotoRecord {
  id: string;
  blob: Blob;
  name?: string;
  updatedAt: number;
}

export async function savePhotoBlob(id: string, blob: Blob, name?: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readwrite');
    const store = tx.objectStore(PHOTOS_STORE);
    const req = store.put({ id, blob, name, updatedAt: Date.now() });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getPhotoBlob(id: string): Promise<Blob | null> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTOS_STORE, 'readonly');
      const store = tx.objectStore(PHOTOS_STORE);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as PhotoRecord)?.blob || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deletePhotoBlob(id: string): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTOS_STORE, 'readwrite');
      const store = tx.objectStore(PHOTOS_STORE);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {}
}

export async function deleteCustomFont(name: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CUSTOM_FONTS_STORE, 'readwrite');
    const store = tx.objectStore(CUSTOM_FONTS_STORE);
    const req = store.delete(name);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
