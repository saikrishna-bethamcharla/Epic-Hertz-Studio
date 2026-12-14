import { queueBackup, syncQueuedBackups } from '../../account/backupQueue';
// ─── useProjectAutosave Hook — Epic Hertz Studio ────────────────────────────
// Handles IndexedDB v2 debounced autosave, project restoration, and multi-project lifecycle.

import { useState, useEffect, useCallback, useRef } from 'react';
import type {
  AppStage,
  Segment,
  CaptionStyle,
  SpokenLanguage,
  ScriptOutput,
  VideoAspectRatio,
  LowerThirdSpec,
} from '../types';
import {
  saveProjectMeta,
  getSavedProjectMeta,
  restoreFullProject,
  clearSavedProject,
  loadProjectWithMedia,
  getActiveProjectId,
  setActiveProjectId,
  type SavedProjectMeta,
} from '../utils/projectStorage';

export interface UseProjectAutosaveParams {
  accountId?: string;
  stage: AppStage;
  videoFile: File | null;
  segments: Segment[];
  style: CaptionStyle;
  spokenLanguage: SpokenLanguage;
  scriptOutput: ScriptOutput;
  aspectRatio: VideoAspectRatio;
  projectName: string;
  lowerThirds?: LowerThirdSpec[];
  setLowerThirds?: (lowerThirds: LowerThirdSpec[]) => void;
  setVideoFile: (file: File | null) => void;
  setSegments: (segments: Segment[]) => void;
  setHistory: (history: Segment[][]) => void;
  setRedoStack: (redo: Segment[][]) => void;
  setStyle: (style: CaptionStyle) => void;
  setSpokenLanguage: (lang: SpokenLanguage) => void;
  setScriptOutput: (output: ScriptOutput) => void;
  setAspectRatio: (ratio: VideoAspectRatio) => void;
  setProjectName: (name: string) => void;
  setStage: (stage: AppStage) => void;
  setStatusText: (text: string) => void;
  setError: (err: string | null) => void;
}

export function useProjectAutosave({
  accountId,
  stage,
  videoFile,
  segments,
  style,
  spokenLanguage,
  scriptOutput,
  aspectRatio,
  projectName,
  lowerThirds = [],
  setLowerThirds,
  setVideoFile,
  setSegments,
  setHistory,
  setRedoStack,
  setStyle,
  setSpokenLanguage,
  setScriptOutput,
  setAspectRatio,
  setProjectName,
  setStage,
  setStatusText,
  setError,
}: UseProjectAutosaveParams) {
  const allowAuthNavigation = useRef(false);
  const [backupStatus, setBackupStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [savedDraft, setSavedDraft] = useState<SavedProjectMeta | null>(null);
  const [isProjectManagerOpen, setIsProjectManagerOpen] = useState(false);

  // Check for saved project draft in IndexedDB on initial mount
  useEffect(() => {
    let mounted = true;
    getSavedProjectMeta().then((meta) => {
      if (mounted && meta && meta.segmentCount > 0) {
        setSavedDraft(meta);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Browser-side debounced autosave to IndexedDB
  useEffect(() => {
    if (stage !== 'editing' || !videoFile || segments.length === 0) return;
    setSaveStatus('saving');
    const id = getActiveProjectId();
    const timer = setTimeout(async () => {
      try {
        await saveProjectMeta({
          id,
          name: projectName,
          videoName: videoFile.name,
          videoType: videoFile.type || 'video/mp4',
          segmentCount: segments.length,
          segments,
          style,
          spokenLanguage,
          scriptOutput,
          aspectRatio,
          lowerThirds,
          updatedAt: Date.now(),
        });
        if (accountId) queueBackup(accountId, id);
        setSaveStatus('saved');
        setLastSavedAt(Date.now());
      } catch (err) {
        console.warn('Autosave failed:', err);
        setSaveStatus('error');
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [
    accountId,
    stage,
    videoFile,
    segments,
    style,
    spokenLanguage,
    scriptOutput,
    aspectRatio,
    projectName,
    lowerThirds,
  ]);

  const syncBackup = useCallback(() => {
    if (!accountId) return;
    void syncQueuedBackups(accountId).then((saved) => setBackupStatus(saved ? 'saved' : 'error'));
  }, [accountId]);

  useEffect(() => {
    if (!accountId) return;
    syncBackup();
    window.addEventListener('online', syncBackup);
    const timer = window.setInterval(syncBackup, 30_000);
    return () => {
      window.removeEventListener('online', syncBackup);
      window.clearInterval(timer);
    };
  }, [accountId, syncBackup]);

  useEffect(() => {
    if (!accountId || !lastSavedAt) return;
    const timer = window.setTimeout(syncBackup, 5_000);
    return () => window.clearTimeout(timer);
  }, [accountId, lastSavedAt, syncBackup]);

  // Explicitly flush active project to IndexedDB immediately (e.g. before navigating to Home)
  const flushAutosaveNow = useCallback(
    async (requireSuccess = false) => {
      if (stage !== 'editing' || !videoFile || segments.length === 0) return;
      const id = getActiveProjectId();
      try {
        await saveProjectMeta({
          id,
          name: projectName,
          videoName: videoFile.name,
          videoType: videoFile.type || 'video/mp4',
          segmentCount: segments.length,
          segments,
          style,
          spokenLanguage,
          scriptOutput,
          aspectRatio,
          lowerThirds,
          updatedAt: Date.now(),
        });
        if (accountId) {
          queueBackup(accountId, id);
          syncBackup();
        }
        setSaveStatus('saved');
        setLastSavedAt(Date.now());
      } catch (err) {
        console.warn('Manual save before exit failed:', err);
        setSaveStatus('error');
        if (requireSuccess)
          throw new Error(
            'Could not save your open project. Try again before switching workspaces.',
            { cause: err },
          );
      }
    },
    [
      accountId,
      syncBackup,
      stage,
      videoFile,
      segments,
      style,
      spokenLanguage,
      scriptOutput,
      aspectRatio,
      projectName,
      lowerThirds,
    ],
  );

  // Edits live in this browser tab and IndexedDB. Warn before an accidental reload.
  useEffect(() => {
    if (stage !== 'editing' && stage !== 'burning') return;
    const warn = (e: BeforeUnloadEvent) => {
      if (allowAuthNavigation.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [stage]);

  // Resume Last Project from IndexedDB
  const handleResumeProject = useCallback(async () => {
    try {
      setStatusText('Restoring saved project draft…');
      const project = await restoreFullProject();
      if (!project) {
        setError('Could not restore saved project from browser storage.');
        setSavedDraft(null);
        return;
      }
      setVideoFile(project.videoFile);
      setSegments(project.segments);
      setHistory([]);
      setRedoStack([]);
      setStyle(project.style);
      setSpokenLanguage(project.spokenLanguage);
      setScriptOutput(project.scriptOutput);
      setAspectRatio(project.aspectRatio);
      setProjectName(project.name || project.videoFile.name.replace(/\.[^/.]+$/, ''));
      if (setLowerThirds) setLowerThirds(project.lowerThirds || []);
      setSavedDraft(null);
      setStage('editing');
      setSaveStatus('saved');
      setLastSavedAt(project.updatedAt);
    } catch (err) {
      console.warn('Restore failed:', err);
      setError('Failed to restore project draft.');
    }
  }, [
    setStatusText,
    setError,
    setVideoFile,
    setSegments,
    setHistory,
    setRedoStack,
    setStyle,
    setSpokenLanguage,
    setScriptOutput,
    setAspectRatio,
    setProjectName,
    setStage,
    setLowerThirds,
  ]);

  // Load Specific Project from ProjectManagerModal
  const handleSelectProject = useCallback(
    async (projectId: string) => {
      try {
        setStatusText('Loading project…');
        await flushAutosaveNow(true);
        const project = await loadProjectWithMedia(projectId);
        if (!project) {
          setError('Could not load project media from browser storage.');
          return;
        }
        setActiveProjectId(projectId);
        setVideoFile(project.videoFile);
        setSegments(project.segments);
        setHistory([]);
        setRedoStack([]);
        setStyle(project.style);
        setSpokenLanguage(project.spokenLanguage);
        setScriptOutput(project.scriptOutput);
        setAspectRatio(project.aspectRatio);
        setProjectName(project.name || project.videoFile.name.replace(/\.[^/.]+$/, ''));
        if (setLowerThirds) setLowerThirds(project.lowerThirds || []);
        setSavedDraft(null);
        setStage('editing');
        setSaveStatus('saved');
        setLastSavedAt(project.updatedAt);
        setIsProjectManagerOpen(false);
      } catch (err) {
        console.warn('Failed to load project:', err);
        setError('Failed to load project from storage.');
      }
    },
    [
      flushAutosaveNow,
      setStatusText,
      setError,
      setVideoFile,
      setSegments,
      setHistory,
      setRedoStack,
      setStyle,
      setSpokenLanguage,
      setScriptOutput,
      setAspectRatio,
      setProjectName,
      setStage,
      setLowerThirds,
    ],
  );

  // Discard Saved Project
  const handleDiscardDraft = useCallback(async () => {
    await clearSavedProject();
    setSavedDraft(null);
  }, []);

  const refreshDraft = useCallback(async () => {
    const draft = await getSavedProjectMeta();
    setSavedDraft(draft);
    setSaveStatus('idle');
  }, []);

  return {
    backupStatus,
    saveStatus,
    lastSavedAt,
    savedDraft,
    setSavedDraft,
    isProjectManagerOpen,
    setIsProjectManagerOpen,
    handleResumeProject,
    handleSelectProject,
    handleDiscardDraft,
    refreshDraft,
    flushAutosaveNow,
    navigateToSignIn(url: string) {
      allowAuthNavigation.current = true;
      window.location.assign(url);
    },
    activeProjectId: getActiveProjectId(),
  };
}
