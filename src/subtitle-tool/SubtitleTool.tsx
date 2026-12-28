import type { User } from '@supabase/supabase-js';
import { UserRound } from 'lucide-react';
// ─── SubtitleTool — Epic Hertz Studio ─────────────────────────────────────────
// Full professional realtime auto-captioning studio matching ReplixCaptions reference:
// - "Prepare your media" pre-processing modal with thumbnail, language selector & Tanglish toggle
// - Pro 3-column editor layout (Captions list, Center Reel player, Right Template drawer)
// - Bottom multi-track audio waveform timeline with split/merge/delete/undo/redo/dictionary
// - Export modal with lossless stream-copy MP4, hardsubbed burn MP4, SRT, VTT & TXT

import { useState, useCallback, useMemo, useRef, useEffect, lazy, Suspense } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Play,
  CheckCircle2,
  Upload,
  RotateCcw,
  Trash2,
  FolderOpen,
  ArrowRight,
  Home,
} from 'lucide-react';
import { desktopApp } from './desktopApp';
import { useDesktop } from './utils/useMedia';
import { DEFAULT_STYLE, DEMO_SEGMENTS } from './constants';
import { useGuestTrial } from './guestTrial';
import { rememberStartPage, startPage, type StartPage } from '../account/startPage';

const KeyboardShortcutsModal = lazy(() => import('./KeyboardShortcutsModal'));
const ProjectManagerModal = lazy(() => import('./v2/ProjectManagerModal'));
const MyStudio = lazy(() => import('../account/MyStudio'));
const AccountDialog = lazy(() => import('../account/AccountDialog'));
const LandingScrollCraft = lazy(() => import('./LandingScrollCraft'));
const ExportModal = lazy(() => import('./ExportModal'));

import VideoPreview, { type VideoPreviewHandle } from './VideoPreview';
import CaptionEditor from './CaptionEditor';
import Timeline from './Timeline';
import PrepareMediaModal from './PrepareMediaModal';
import ProgressOverlay from './ProgressOverlay';

import TopBar from './v2/TopBar';
import ResizeHandle from './v2/ResizeHandle';
import LibraryPanel, { type LibraryTab } from './v2/LibraryPanel';
import InspectorPanel from './v2/InspectorPanel';
import { DEFAULT_OVERLAYS_CONFIG, type VideoOverlaysConfig } from './engine/overlays';
import {
  getStoredLayout,
  saveStoredLayout,
  DEFAULT_LAYOUT,
  type WorkspaceLayout,
} from './constants';

import { createDemoVideo } from './utils/createDemoVideo';
import {
  saveMediaAsset,
  setActiveProjectId,
  formatRelativeTime,
  listCustomFonts,
} from './utils/projectStorage';
import { extractAudio } from './utils/extractAudio';
import { refineSegmentsFromAudioWithMetrics } from './utils/alignWords';
import { usePlayback } from './hooks/usePlayback';
import { timeStore } from './store/timeStore';
import { useTranscription } from './hooks/useTranscription';
import { useProjectAutosave } from './hooks/useProjectAutosave';

import type {
  AppStage,
  Segment,
  SegmentStyleOverride,
  CaptionStyle,
  SpokenLanguage,
  ScriptOutput,
  VideoAspectRatio,
  LowerThirdSpec,
} from './types';
import { DEFAULT_LOWER_THIRD } from './constants';
import { getPhotoBlob, deletePhotoBlob } from './utils/projectStorage';

export interface SubtitleToolProps {
  accountUser?: User | null;
  accountSignInFailed?: boolean;
  initialStage?: AppStage;
  initialVideoFile?: File | null;
  initialSegments?: Segment[];
}

export default function SubtitleTool({
  accountUser,
  accountSignInFailed = false,
  initialStage = 'idle',
  initialVideoFile = null,
  initialSegments = [],
}: SubtitleToolProps = {}) {
  const [cloudProjectsFirst, setCloudProjectsFirst] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(accountSignInFailed);
  const [stage, setStage] = useState<AppStage>(initialStage);
  const [statusText, setStatusText] = useState('');
  const [burnProgress, setBurnProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [videoFile, setVideoFile] = useState<File | null>(initialVideoFile);
  const [spokenLanguage, setSpokenLanguage] = useState<SpokenLanguage>('te');
  const [scriptOutput, setScriptOutput] = useState<ScriptOutput>('romanized');
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('9:16');

  const [segments, setSegments] = useState<Segment[]>(initialSegments);
  const [history, setHistory] = useState<Segment[][]>([]);
  const [redoStack, setRedoStack] = useState<Segment[][]>([]);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [hideCaptions, setHideCaptions] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const isDesktop = useDesktop();
  const [mobileTab, setMobileTab] = useState<'captions' | 'styles' | 'inspector' | 'timeline'>(
    'captions',
  );
  const [style, setStyle] = useState<CaptionStyle>(() => structuredClone(DEFAULT_STYLE));
  const [layout, setLayout] = useState<WorkspaceLayout>(() => getStoredLayout());
  const [scope, setScope] = useState<'all' | 'caption' | 'words'>('all');
  const [leftTab, setLeftTab] = useState<LibraryTab>('captions');
  const [selectedWordIndices, setSelectedWordIndices] = useState<number[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [projectName, setProjectName] = useState<string>('Untitled Video');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [lowerThirds, setLowerThirds] = useState<LowerThirdSpec[]>([]);
  const [activeLowerThirdId, setActiveLowerThirdId] = useState<string | null>(null);
  const [photoCache, setPhotoCache] = useState<Map<string, HTMLImageElement>>(() => new Map());
  const [overlaysConfig, setOverlaysConfig] =
    useState<VideoOverlaysConfig>(DEFAULT_OVERLAYS_CONFIG);

  // Modular custom hooks (Phase 6.2)
  const {
    duration,
    setDuration,
    isPlaying,
    setIsPlaying,
    activeId,
    setActiveId,
    handleSeek,
    resetPlayback,
  } = usePlayback(segments, { reactiveActiveId: false });

  const guestTrial = useGuestTrial(accountUser === null);
  const [page, setPage] = useState<StartPage>(startPage);
  const goToPage = useCallback((next: StartPage) => {
    rememberStartPage(next);
    setPage(next);
  }, []);
  const showStudio = Boolean(accountUser) && page === 'studio';
  const [trialNotice, setTrialNotice] = useState(0);
  const { markUsed: markTrialUsed } = guestTrial;
  const handleTranscribed = useCallback(
    ({ guestTrialSeconds = 0 }: { guestTrialSeconds?: number }) => {
      setTrialNotice(guestTrialSeconds);
      if (guestTrialSeconds) markTrialUsed();
    },
    [markTrialUsed],
  );

  const { processVideo, cancelTranscription, clearTranscriptionDraft } = useTranscription({
    setStage,
    setStatusText,
    setError,
    setSegments,
    setHistory,
    setRedoStack,
    onTranscribed: handleTranscribed,
    onMeasuredSyncOffset: (offset) => setStyle((s) => ({ ...s, syncOffset: offset })),
  });

  const {
    backupStatus,
    saveStatus,
    lastSavedAt,
    savedDraft,
    isProjectManagerOpen,
    setIsProjectManagerOpen,
    handleResumeProject,
    handleSelectProject,
    handleDiscardDraft,
    refreshDraft,
    flushAutosaveNow,
    navigateToSignIn,
    activeProjectId,
  } = useProjectAutosave({
    accountId: accountUser?.id,
    stage,
    videoFile,
    segments,
    style,
    spokenLanguage,
    scriptOutput,
    aspectRatio,
    projectName,
    lowerThirds,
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
  });

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
      toastTimeoutRef.current = null;
    }, 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    };
  }, []);

  const videoRef = useRef<VideoPreviewHandle>(null);
  const playCaptionRange = useCallback((start: number, end: number) => {
    videoRef.current?.playRange(start, end);
  }, []);
  const exportAbortRef = useRef<AbortController | null>(null);

  const onTimeUpdate = useCallback((time: number) => {
    currentTimeRef.current = time;
  }, []);

  const onDurationUpdate = useCallback(
    (dur: number) => {
      durationRef.current = dur;
      setDuration(dur);
    },
    [setDuration],
  );

  const updateSegments = useCallback(
    (newSegments: Segment[] | ((prev: Segment[]) => Segment[]), recordUndo: boolean = true) => {
      setSegments((prev) => {
        const next = typeof newSegments === 'function' ? newSegments(prev) : newSegments;
        if (recordUndo) {
          setHistory((h) => [...h.slice(-30), prev]);
          setRedoStack([]);
        }
        return next;
      });
    },
    [],
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    const newHistory = history.slice(0, -1);
    setRedoStack((r) => [segments, ...r]);
    setHistory(newHistory);
    setSegments(prev);
  }, [history, segments]);

  // Load photo blobs for lower thirds into photoCache
  useEffect(() => {
    if (lowerThirds.length === 0) return;
    lowerThirds.forEach((lt) => {
      if (lt.photoBlobId && !photoCache.has(lt.photoBlobId)) {
        getPhotoBlob(lt.photoBlobId)
          .then((blob) => {
            if (!blob) return;
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload = () => {
              setPhotoCache((prev) => new Map(prev).set(lt.photoBlobId!, img));
              URL.revokeObjectURL(url);
            };
            img.src = url;
          })
          .catch((e) => console.warn('Failed to load photo blob:', e));
      }
    });
  }, [lowerThirds, photoCache]);

  const selectedLowerThirdSpec = useMemo(
    () => lowerThirds.find((lt) => lt.id === activeLowerThirdId) || null,
    [lowerThirds, activeLowerThirdId],
  );

  const handleAddLowerThird = useCallback(
    (customSpec?: Partial<LowerThirdSpec> | LowerThirdSpec) => {
      const curTime = timeStore.getTime();
      const newLt: LowerThirdSpec = {
        ...DEFAULT_LOWER_THIRD,
        id: 'lt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        start: Math.max(0, curTime),
        end: Math.min(duration || curTime + 3.5, curTime + 3.5),
        ...customSpec,
      };
      setLowerThirds((prev) => [...prev, newLt]);
      setActiveLowerThirdId(newLt.id);
    },
    [duration],
  );

  const handleUpdateLowerThird = useCallback((updated: LowerThirdSpec) => {
    setLowerThirds((prev) => prev.map((lt) => (lt.id === updated.id ? updated : lt)));
  }, []);

  const handleDeleteLowerThird = useCallback(
    (id: string) => {
      setLowerThirds((prev) => prev.filter((lt) => lt.id !== id));
      setActiveLowerThirdId((cur) => (cur === id ? null : cur));
      showToast('Lower third deleted');
    },
    [showToast],
  );

  const handlePhotoUploaded = useCallback((photoBlobId: string, img: HTMLImageElement) => {
    setPhotoCache((prev) => {
      const next = new Map(prev);
      next.set(photoBlobId, img);
      return next;
    });
  }, []);

  const handlePhotoRemoved = useCallback((photoBlobId: string) => {
    setPhotoCache((prev) => {
      const next = new Map(prev);
      next.delete(photoBlobId);
      return next;
    });
    deletePhotoBlob(photoBlobId).catch(() => {});
  }, []);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[0];
    const newRedo = redoStack.slice(1);
    setHistory((h) => [...h.slice(-30), segments]);
    setRedoStack(newRedo);
    setSegments(next);
  }, [redoStack, segments]);

  const handleClearAllOverrides = useCallback(() => {
    updateSegments((prev) =>
      prev.map((s) => {
        if (!s.styleOverride) return s;
        const { styleOverride: _, ...rest } = s;
        return rest;
      }),
    );
    showToast('Reset all captions back to global style');
  }, [updateSegments, showToast]);

  const handleSegmentOverride = useCallback(
    (segId: string, override: Partial<SegmentStyleOverride> | null) => {
      updateSegments((prev) =>
        prev.map((s) => {
          if (s.id !== segId) return s;
          if (!override) {
            const { styleOverride: _, ...rest } = s;
            return rest;
          }
          return {
            ...s,
            styleOverride: {
              ...(s.styleOverride || {}),
              ...override,
            },
          };
        }),
      );
    },
    [updateSegments],
  );

  const handleSplitAtPlayhead = useCallback(() => {
    const curTime = currentTimeRef.current;
    const target = segments.find((s) => curTime >= s.start && curTime <= s.end);
    if (!target) return;
    if (curTime <= target.start + 0.15 || curTime >= target.end - 0.15) return;

    const idx = segments.findIndex((s) => s.id === target.id);
    const words = target.text.split(' ');
    const ratio = (curTime - target.start) / (target.end - target.start);
    const wordSplitIdx = Math.max(1, Math.min(words.length - 1, Math.round(words.length * ratio)));
    const text1 = words.slice(0, wordSplitIdx).join(' ');
    const text2 = words.slice(wordSplitIdx).join(' ');

    const newSeg1: Segment = {
      ...target,
      end: curTime,
      text: text1,
      words: target.words ? target.words.filter((w) => w.start < curTime) : undefined,
    };
    const newId = 'seg-' + Date.now();
    const newSeg2: Segment = {
      ...target,
      id: newId,
      index: target.index + 1,
      start: curTime,
      end: target.end,
      text: text2,
      words: target.words ? target.words.filter((w) => w.start >= curTime) : undefined,
      styleOverride: target.styleOverride ? { ...target.styleOverride } : undefined,
      speaker: target.speaker,
    };

    const updated = [...segments.slice(0, idx), newSeg1, newSeg2, ...segments.slice(idx + 1)].map(
      (s, i) => ({ ...s, index: i + 1 }),
    );

    updateSegments(updated);
    setSelectedId(newId);
    setActiveId(newId);
  }, [segments, updateSegments, setActiveId]);

  const handleDeleteActive = useCallback(() => {
    if (activeLowerThirdId) {
      handleDeleteLowerThird(activeLowerThirdId);
      return;
    }
    const targetId = selectedId ?? activeId ?? timeStore.getPlayheadId();
    if (!targetId) return;
    const next = segments.filter((s) => s.id !== targetId).map((s, i) => ({ ...s, index: i + 1 }));
    updateSegments(next);
    setSelectedId(null);
    setActiveId(null);
  }, [
    activeLowerThirdId,
    handleDeleteLowerThird,
    selectedId,
    activeId,
    segments,
    updateSegments,
    setActiveId,
  ]);

  const handleJumpPrevCaption = useCallback(() => {
    const curTime = currentTimeRef.current;
    const prev = [...segments].reverse().find((s) => s.start < curTime - 0.25);
    if (prev) {
      videoRef.current?.seekTo(prev.start);
      setSelectedId(prev.id);
      setActiveId(prev.id);
    }
  }, [segments, setActiveId]);

  const handleJumpNextCaption = useCallback(() => {
    const curTime = currentTimeRef.current;
    const next = segments.find((s) => s.start > curTime + 0.25);
    if (next) {
      videoRef.current?.seekTo(next.start);
      setSelectedId(next.id);
      setActiveId(next.id);
    }
  }, [segments, setActiveId]);

  const handleAutoAlignTimings = useCallback(async () => {
    if (!videoFile || segments.length === 0) return;
    try {
      showToast('Extracting audio to align word timings…');
      const audioBlob = await extractAudio(videoFile);
      const res = await refineSegmentsFromAudioWithMetrics(audioBlob, segments);
      updateSegments(res.segments);
      if (res.metrics.sampleCount > 0) {
        const lead = res.metrics.measuredSyncOffset || -0.08;
        setStyle((s) => ({ ...s, syncOffset: lead }));
        showToast(
          `Aligned ${res.metrics.sampleCount} words to audio onsets! (Lead: ${(Math.abs(lead) * 1000).toFixed(0)}ms)`,
        );
      } else {
        showToast('Word timings aligned with audio onsets!');
      }
    } catch (err) {
      console.warn('Auto align failed:', err);
      showToast('Could not align timings: ' + (err instanceof Error ? err.message : String(err)));
    }
  }, [videoFile, segments, updateSegments, showToast]);

  // Restore persisted brand fonts from IndexedDB on startup
  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document)) return;
    listCustomFonts()
      .then((fonts) => {
        for (const f of fonts) {
          try {
            const face = new FontFace(f.name, f.buffer);
            face.load().then(() => document.fonts.add(face));
          } catch (e) {
            console.warn('Failed restoring font:', f.name, e);
          }
        }
      })
      .catch(() => {});
  }, []);

  // Global Keyboard Shortcuts
  useEffect(() => {
    if (stage !== 'editing') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target && (['INPUT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable);

      // Global Undo: Ctrl+Z / Cmd+Z
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault();
          handleRedo();
          return;
        } else {
          e.preventDefault();
          handleUndo();
          return;
        }
      }

      // Global Redo: Ctrl+Y / Cmd+Y
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Cheat sheet: ?
      if (e.key === '?' && !isTyping) {
        e.preventDefault();
        setIsShortcutsOpen((prev) => !prev);
        return;
      }

      // Escape key: close dialogs or return scope to 'all'
      if (e.key === 'Escape') {
        if (isShortcutsOpen) {
          setIsShortcutsOpen(false);
          return;
        }
        if (target && typeof target.blur === 'function') {
          target.blur();
        }
        if (!isTyping) {
          setScope('all');
          setSelectedWordIndices([]);
        }
        return;
      }

      // Toggle Left Library Panel: [
      if (e.key === '[' && !isTyping) {
        e.preventDefault();
        setLayout((prev) => {
          const next = { ...prev, isLeftCollapsed: !prev.isLeftCollapsed };
          saveStoredLayout(next);
          return next;
        });
        return;
      }

      // Toggle Right Inspector Panel: ]
      if (e.key === ']' && !isTyping) {
        e.preventDefault();
        setLayout((prev) => {
          const next = { ...prev, isRightCollapsed: !prev.isRightCollapsed };
          saveStoredLayout(next);
          return next;
        });
        return;
      }

      // Shortcuts below only fire when outside input fields
      if (isTyping) return;

      // Hold \ to compare clean video (hide captions)
      if (e.code === 'Backslash' || e.key === '\\') {
        e.preventDefault();
        setHideCaptions(true);
        return;
      }

      // F for Fullscreen preview
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        videoRef.current?.toggleFullscreen();
        return;
      }

      if (e.code === 'Space' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        videoRef.current?.togglePlay();
        return;
      }

      if (e.key.toLowerCase() === 'j') {
        e.preventDefault();
        videoRef.current?.seekTo(Math.max(0, currentTimeRef.current - 1));
        return;
      }

      if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        videoRef.current?.seekTo(Math.min(durationRef.current || 0, currentTimeRef.current + 1));
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const step = e.shiftKey ? 1.0 : 1 / 30;
        videoRef.current?.seekTo(Math.max(0, currentTimeRef.current - step));
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 1.0 : 1 / 30;
        videoRef.current?.seekTo(Math.min(durationRef.current || 0, currentTimeRef.current + step));
        return;
      }

      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSplitAtPlayhead();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteActive();
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleJumpPrevCaption();
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleJumpNextCaption();
        return;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Backslash' || e.key === '\\') {
        setHideCaptions(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [
    stage,
    isShortcutsOpen,
    handleUndo,
    handleRedo,
    handleSplitAtPlayhead,
    handleDeleteActive,
    handleJumpPrevCaption,
    handleJumpNextCaption,
  ]);

  useEffect(() => {
    document.title = 'Epic Hertz | Auto-Subtitle Studio';
    try {
      localStorage.removeItem('epic_gemini_api_key');
      sessionStorage.removeItem('epic_gemini_api_key');
    } catch {}
  }, []);

  // ── 1. File Selected → Go to 'configuring' modal ─────────────────────────
  const handleFileDrop = useCallback((file: File) => {
    setActiveProjectId(`proj-${crypto.randomUUID()}`);
    setTrialNotice(0);
    setSegments([]);
    setHistory([]);
    setRedoStack([]);
    setLowerThirds([]);
    setVideoFile(file);
    setProjectName(file.name.replace(/\.[^/.]+$/, ''));
    setError(null);
    setStage('configuring');
    saveMediaAsset(file, file.name);
  }, []);

  // ── 2. Modal Confirmed → Extract Audio & Transcribe ──────────────────────
  const handleContinueProcessing = useCallback(
    async (config: {
      spokenLanguage: SpokenLanguage;
      scriptOutput: ScriptOutput;
      terms?: string[];
      script?: string;
    }) => {
      if (!videoFile) return;
      setSpokenLanguage(config.spokenLanguage);
      setScriptOutput(config.scriptOutput);
      await processVideo(
        videoFile,
        { ...config, guestTrialSeconds: guestTrial.seconds || undefined },
        segments,
      );
    },
    [videoFile, processVideo, segments, guestTrial.seconds],
  );

  const handleTryDemo = useCallback(async () => {
    try {
      setError(null);
      const file = await createDemoVideo();
      setActiveProjectId(`proj-${crypto.randomUUID()}`);
      setProjectName('Sample Video');
      setTrialNotice(0);
      setLowerThirds([]);
      setVideoFile(file);
      saveMediaAsset(file, file.name);
      setSpokenLanguage('te');
      setScriptOutput('romanized');
      setHistory([]);
      setRedoStack([]);
      setSegments(structuredClone(DEMO_SEGMENTS));
      setStage('editing');
    } catch (err) {
      console.warn('Demo video generation failed:', err);
    }
  }, []);

  const handleGoHome = useCallback(async () => {
    // Flush active project to IndexedDB so all recent changes are immediately persisted
    await flushAutosaveNow();
    resetPlayback();
    await refreshDraft();
    goToPage('studio');
    setStage('idle');
  }, [flushAutosaveNow, resetPlayback, refreshDraft, goToPage]);

  const handleReset = useCallback(async () => {
    clearTranscriptionDraft();
    setStage('idle');
    setVideoFile(null);
    setSegments([]);
    setHistory([]);
    setRedoStack([]);
    setLowerThirds([]);
    setActiveLowerThirdId(null);
    setError(null);
    setBurnProgress(0);
    resetPlayback();
    await refreshDraft();
  }, [clearTranscriptionDraft, resetPlayback, refreshDraft]);

  const showOverlay =
    stage === 'extracting' ||
    stage === 'uploading' ||
    stage === 'transcribing' ||
    stage === 'burning';

  const openProjects = async (cloudFirst = false) => {
    setCloudProjectsFirst(cloudFirst);
    await flushAutosaveNow();
    setIsProjectManagerOpen(true);
  };

  const accountControl = accountUser !== undefined && (
    <button
      type="button"
      onClick={() => setIsAccountOpen(true)}
      aria-label={accountUser ? 'Your account' : 'Sign in'}
      title={accountUser ? 'Your account' : 'Sign in'}
      className={
        stage === 'editing'
          ? 'flex shrink-0 items-center gap-1.5 rounded-md border border-steel px-2 py-1.5 text-xs text-mist hover:text-amber-400'
          : 'btn btn-sm shrink-0'
      }
    >
      <UserRound className="size-4" aria-hidden="true" />
      <span className={stage === 'editing' ? 'hidden lg:inline' : ''}>
        {accountUser ? 'Account' : 'Sign in'}
      </span>
    </button>
  );

  return (
    <div className="h-screen h-[100dvh] w-screen bg-ink text-bone flex flex-col overflow-hidden relative font-sans">
      {/* Background grain */}
      <div className="grain" aria-hidden />

      {/* ── Progress Overlay ────────────────────────────────────────────── */}
      <AnimatePresence>
        {showOverlay && (
          <ProgressOverlay
            key="overlay"
            stage={stage}
            statusText={statusText}
            progress={burnProgress}
            onCancel={() => {
              if (stage !== 'burning') {
                cancelTranscription();
                return;
              }
              exportAbortRef.current?.abort();
              setStage('editing');
              setStatusText('');
              setBurnProgress(0);
            }}
          />
        )}
      </AnimatePresence>

      {/* ── Prepare Media Modal (Replix-style) ─────────────────────────── */}
      <AnimatePresence>
        {stage === 'configuring' && videoFile && (
          <PrepareMediaModal
            videoFile={videoFile}
            error={error}
            projectId={activeProjectId}
            guestTrialSeconds={guestTrial.seconds}
            onSignIn={accountUser === null ? () => setIsAccountOpen(true) : undefined}
            onContinue={handleContinueProcessing}
            onCancel={() => {
              if (segments.length) {
                clearTranscriptionDraft();
                setError(null);
                setStage('editing');
              } else {
                void handleReset();
              }
            }}
          />
        )}
      </AnimatePresence>

      {/* ── Export Dialog Modal ─────────────────────────────────────────── */}
      {videoFile && isExportModalOpen && (
        <Suspense fallback={null}>
          <ExportModal
            isOpen={isExportModalOpen}
            onClose={() => setIsExportModalOpen(false)}
            videoFile={videoFile}
            segments={segments}
            style={style}
            lowerThirds={lowerThirds}
            photoCache={photoCache}
            overlaysConfig={overlaysConfig}
            onBurnStart={() => {
              exportAbortRef.current = new AbortController();
              setStage('burning');
              setBurnProgress(0);
              setStatusText('Exporting subtitled video…');
              return exportAbortRef.current.signal;
            }}
            onBurnProgress={setBurnProgress}
            onBurnStatus={setStatusText}
            onBurnDone={() => setStage('done')}
            onBurnError={(msg) => {
              setError(msg);
              setStage('editing');
            }}
          />
        </Suspense>
      )}

      {/* ── Keyboard Shortcuts Modal ───────────────────────────────────── */}
      {isShortcutsOpen && (
        <Suspense fallback={null}>
          <KeyboardShortcutsModal
            isOpen={isShortcutsOpen}
            onClose={() => setIsShortcutsOpen(false)}
          />
        </Suspense>
      )}

      {isAccountOpen && accountUser !== undefined && (
        <Suspense fallback={null}>
          <AccountDialog
            user={accountUser}
            onClose={() => setIsAccountOpen(false)}
            beforeAccountChange={() => flushAutosaveNow(true)}
            onOAuthRedirect={navigateToSignIn}
            initialError={
              accountSignInFailed
                ? 'Sign-in did not complete. Choose a provider to try again.'
                : undefined
            }
          />
        </Suspense>
      )}

      {/* ── Project Manager Modal ───────────────────────────────────────── */}
      {isProjectManagerOpen && (
        <Suspense fallback={null}>
          <ProjectManagerModal
            isOpen={isProjectManagerOpen}
            onClose={() => setIsProjectManagerOpen(false)}
            onSelectProject={handleSelectProject}
            onNewProject={() => {
              setIsProjectManagerOpen(false);
              handleReset();
            }}
            currentProjectId={activeProjectId}
            accountId={accountUser?.id}
            cloudFirst={cloudProjectsFirst}
            onPrepareBackup={() => flushAutosaveNow(true)}
          />
        </Suspense>
      )}

      {/* ── Top Header Navigation Bar (Shown on Landing / Idle / Config Stages) ── */}
      {stage !== 'editing' && (
        <header className="z-30 shrink-0 border-b border-steel bg-ink-2 px-4 sm:px-6">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3">
            {showStudio && stage === 'idle' ? (
              <button
                type="button"
                onClick={() => goToPage('home')}
                aria-label="Epic Hertz homepage"
                className="cursor-pointer whitespace-nowrap rounded text-xl font-bold tracking-tight text-amber-400 hover:text-amber-300"
              >
                Epic Hertz
              </button>
            ) : (
              <span className="whitespace-nowrap text-xl font-bold tracking-tight text-amber-400">
                Epic Hertz
              </span>
            )}
            {!showStudio && stage === 'idle' && (
              <nav aria-label="Homepage sections" className="mr-auto hidden gap-1 pl-6 lg:flex">
                {[
                  ['#scripts', 'Languages'],
                  ['#styles', 'Styles'],
                  ['#export', desktopApp() ? 'Export' : 'Export and Windows app'],
                ].map(([href, label]) => (
                  <a
                    key={href}
                    href={href}
                    className="rounded-md px-3 py-2 text-[15px] font-medium text-mist hover:bg-ink-3 hover:text-bone"
                  >
                    {label}
                  </a>
                ))}
              </nav>
            )}

            {/* Action Controls */}
            <div className="flex items-center gap-2 sm:gap-2.5">
              {accountUser && stage === 'idle' && (
                <button
                  type="button"
                  onClick={() => goToPage(showStudio ? 'home' : 'studio')}
                  className="btn btn-sm whitespace-nowrap"
                >
                  {showStudio ? <Home className="size-4" /> : <FolderOpen className="size-4" />}
                  {showStudio ? 'Home' : 'My Studio'}
                </button>
              )}
              {accountControl}
              {stage === 'idle' && accountUser === undefined && (
                <>
                  {videoFile && segments.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setStage('editing')}
                      className="btn btn-sm"
                      title="Return to your open project in editor"
                    >
                      <ArrowRight className="size-4" />
                      <span>Back to Editor</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void openProjects();
                    }}
                    className="btn btn-sm"
                    title="Manage all saved projects"
                  >
                    <FolderOpen className="size-4" />
                    <span className="hidden sm:inline">Projects</span>
                  </button>
                  {savedDraft && (
                    <button
                      type="button"
                      onClick={handleResumeProject}
                      className="btn btn-sm"
                      title={`Resume draft: ${savedDraft.videoName}`}
                    >
                      <RotateCcw className="size-4" />
                      <span className="hidden sm:inline">Resume Draft</span>
                      <span className="sm:hidden">Resume</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleTryDemo}
                    className={`btn btn-sm ${accountUser === undefined ? '' : 'max-sm:hidden'}`}
                  >
                    <Play className="size-4" />
                    <span>Try Demo</span>
                  </button>
                  <label className="btn btn-sm btn-primary focus-within:ring-2 focus-within:ring-amber-200">
                    <Upload className="size-4" />
                    <span>Upload Video</span>
                    <input
                      type="file"
                      accept="video/*,audio/*,.mp4,.mov,.webm,.m4v"
                      className="sr-only"
                      aria-label="Upload Video"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleFileDrop(f);
                      }}
                    />
                  </label>
                </>
              )}
            </div>
          </div>
        </header>
      )}

      {/* ── Main Viewport ──────────────────────────────────────────────── */}
      <main className="flex-1 flex flex-col min-h-0 relative">
        <AnimatePresence mode="wait">
          {/* Error Banner */}
          {error && stage === 'idle' && (
            <motion.div
              className="m-6 rounded-xl border border-crimson/40 bg-crimson/10 px-5 py-3 text-crimson-2 text-xs flex flex-wrap items-center justify-between gap-3"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <div className="flex-1 min-w-[200px]">
                <strong>Error:</strong> {error}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTryDemo}
                  className="px-2.5 py-1 rounded bg-amber-400 hover:bg-amber-300 text-black font-semibold text-[12px] transition-colors cursor-pointer"
                >
                  Try Demo Video
                </button>
                <button
                  type="button"
                  className="text-mist hover:text-bone underline text-[12px] ml-1 cursor-pointer"
                  onClick={() => setError(null)}
                >
                  Dismiss
                </button>
              </div>
            </motion.div>
          )}

          {error && stage === 'editing' && (
            <div
              role="alert"
              className="absolute inset-x-3 top-16 z-45 mx-auto flex max-w-xl items-start gap-3 rounded-lg border border-crimson/50 bg-ink-2 p-3 text-xs text-crimson-2 shadow-xl"
            >
              <p className="flex-1">{error}</p>
              <button
                type="button"
                className="shrink-0 text-bone underline"
                onClick={() => setError(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Idle Stage: 3D ScrollCraft Detailed Motion Landing Page */}
          {stage === 'idle' && (
            <motion.div
              key="landing-scrollcraft"
              className="flex-1 min-h-0 w-full h-full overflow-hidden flex flex-col"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
            >
              {/* Saved Project Draft Recovery Banner */}
              {savedDraft && !accountUser && (
                <div
                  role="region"
                  aria-label="Saved project draft banner"
                  className="bg-gradient-to-r from-amber-500/15 via-ink-2 to-ink-2 border-b border-amber-400/25 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 z-20 shrink-0"
                >
                  <div className="flex items-center gap-2.5 text-xs">
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
                    <span className="text-bone font-medium">Saved project draft found:</span>
                    <span className="text-amber-300 tabular-nums font-semibold truncate max-w-[180px] sm:max-w-xs">
                      {savedDraft.videoName}
                    </span>
                    <span className="text-mist hidden sm:inline">
                      ({savedDraft.segmentCount} captions · saved{' '}
                      {formatRelativeTime(savedDraft.updatedAt)})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleResumeProject}
                      className="px-3.5 py-1 bg-amber-400 hover:bg-amber-300 text-black font-semibold text-xs rounded-md shadow-sm transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                    >
                      <RotateCcw className="w-3 h-3 text-black" />
                      <span>Resume Project</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDiscardDraft}
                      className="px-2.5 py-1 text-mist hover:text-bone hover:bg-white/5 text-xs rounded-md transition-colors flex items-center gap-1 cursor-pointer"
                      title="Discard saved draft"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Discard</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex-1 min-h-0 w-full h-full overflow-hidden">
                <Suspense
                  fallback={
                    <div className="h-full w-full flex items-center justify-center bg-ink">
                      <div className="w-8 h-8 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
                    </div>
                  }
                >
                  {showStudio ? (
                    <MyStudio
                      onNewVideo={handleFileDrop}
                      onOpenProject={handleSelectProject}
                      onOpenCloud={() => {
                        void openProjects(true);
                      }}
                      onManageProjects={() => {
                        void openProjects();
                      }}
                      onTryDemo={handleTryDemo}
                      onResume={
                        videoFile && segments.length
                          ? () => setStage('editing')
                          : savedDraft
                            ? handleResumeProject
                            : undefined
                      }
                    />
                  ) : (
                    <LandingScrollCraft
                      onFileSelect={handleFileDrop}
                      onTryDemo={handleTryDemo}
                      onSignIn={accountUser === null ? () => setIsAccountOpen(true) : undefined}
                      guestTrialSeconds={guestTrial.seconds}
                    />
                  )}
                </Suspense>
              </div>
            </motion.div>
          )}

          {/* Editing Studio: 3 Columns + Bottom Waveform Timeline */}
          {(stage === 'editing' || stage === 'burning' || stage === 'done') && videoFile && (
            <motion.div
              key="studio-layout"
              className="flex-1 flex flex-col min-h-0 overflow-hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
            >
              {/* TopBar (48px Unified Single Header Strip) */}
              <TopBar
                projectName={projectName}
                onProjectNameChange={setProjectName}
                canUndo={history.length > 0}
                canRedo={redoStack.length > 0}
                onUndo={handleUndo}
                onRedo={handleRedo}
                saveStatus={saveStatus}
                backupStatus={accountUser ? backupStatus : undefined}
                lastSavedAt={lastSavedAt}
                onGoHome={handleGoHome}
                homeLabel={accountUser ? 'My Studio' : 'Home'}
                onNewVideo={handleReset}
                onOpenProjects={() => {
                  void openProjects();
                }}
                onOpenShortcuts={() => setIsShortcutsOpen(true)}
                onOpenExport={() => setIsExportModalOpen(true)}
                accountControl={accountControl}
              />

              {trialNotice > 0 && (
                <div
                  role="status"
                  className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-400/25 bg-ink-2 px-4 py-2 text-xs text-bone"
                >
                  <span>
                    Your free clip is ready. It covers up to the first {trialNotice} seconds.
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsAccountOpen(true)}
                    className="font-semibold text-amber-300 underline underline-offset-2"
                  >
                    Sign in for full videos
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrialNotice(0)}
                    className="text-mist hover:text-bone"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {isDesktop ? (
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                  {/* Middle Work Area: Left Library | Player | Right Inspector */}
                  <div className="flex-1 flex min-h-0 overflow-hidden relative">
                    {/* Zone 1: Left Library Panel */}
                    {!layout.isLeftCollapsed && (
                      <>
                        <div
                          style={{ width: `${layout.leftWidth}px` }}
                          className="shrink-0 h-full overflow-hidden"
                        >
                          <LibraryPanel
                            onPlayRange={playCaptionRange}
                            leftTab={leftTab}
                            onTabChange={setLeftTab}
                            activeTopSection={
                              leftTab === 'captions'
                                ? 'captions'
                                : leftTab === 'templates' ||
                                    leftTab === 'movieStyles' ||
                                    leftTab === 'titleCards' ||
                                    leftTab === 'lowerThirds'
                                  ? 'templates'
                                  : 'text'
                            }
                            segments={segments}
                            activeId={activeId}
                            selectedId={selectedId}
                            onSelectSegment={(id) => {
                              setSelectedId(id);
                              setActiveId(id);
                              setScope('caption');
                            }}
                            onSegmentsChange={updateSegments}
                            onSeek={(t) => videoRef.current?.seekTo(t)}
                            style={style}
                            onStyleChange={setStyle}
                            onSegmentOverrideChange={handleSegmentOverride}
                            spokenLanguage={spokenLanguage}
                            scriptOutput={scriptOutput}
                            onRetranscribe={async () => {
                              if (accountUser === null) {
                                setIsAccountOpen(true);
                                return;
                              }
                              await flushAutosaveNow();
                              setStage('configuring');
                            }}
                            scope={scope}
                            onScopeChange={setScope}
                            onClearAllOverrides={handleClearAllOverrides}
                            onNotification={(msg) => showToast(msg)}
                            currentTime={timeStore.getTime()}
                            selectedLowerThirdId={activeLowerThirdId}
                            selectedLowerThirdSpec={selectedLowerThirdSpec}
                            onAddLowerThird={(spec) => {
                              setLowerThirds((prev) => [...prev, spec]);
                              setActiveLowerThirdId(spec.id);
                            }}
                            onUpdateLowerThird={handleUpdateLowerThird}
                            onAddMultipleLowerThirds={(specs) => {
                              setLowerThirds((prev) => [...prev, ...specs]);
                              if (specs[0]) setActiveLowerThirdId(specs[0].id);
                            }}
                            onToggleCollapse={() => {
                              setLayout((p) => {
                                const next = { ...p, isLeftCollapsed: true };
                                saveStoredLayout(next);
                                return next;
                              });
                            }}
                          />
                        </div>

                        {/* Resize handle between Left Panel and Player */}
                        <ResizeHandle
                          direction="horizontal"
                          onResize={(delta) => {
                            setLayout((p) => {
                              const newW = Math.max(320, Math.min(480, p.leftWidth + delta));
                              const next = { ...p, leftWidth: newW };
                              saveStoredLayout(next);
                              return next;
                            });
                          }}
                          onReset={() => {
                            setLayout((p) => {
                              const next = { ...p, leftWidth: DEFAULT_LAYOUT.leftWidth };
                              saveStoredLayout(next);
                              return next;
                            });
                          }}
                        />
                      </>
                    )}

                    {/* Zone 2: Center Player */}
                    <div className="flex-1 h-full overflow-hidden bg-ink flex flex-col items-center justify-center relative p-2 min-w-0">
                      <VideoPreview
                        ref={videoRef}
                        videoFile={videoFile}
                        segments={segments}
                        style={style}
                        onStyleChange={setStyle}
                        onSegmentOverrideChange={handleSegmentOverride}
                        lowerThirds={lowerThirds}
                        overlaysConfig={overlaysConfig}
                        selectedLowerThirdId={activeLowerThirdId}
                        onSelectLowerThird={setActiveLowerThirdId}
                        onUpdateLowerThird={handleUpdateLowerThird}
                        selectedSegmentId={selectedId ?? activeId}
                        onSelectSegment={(id) => {
                          setSelectedId(id);
                          setActiveId(id);
                          if (id) setActiveLowerThirdId(null);
                        }}
                        photoCache={photoCache}
                        aspectRatio={aspectRatio}
                        onAspectRatioChange={setAspectRatio}
                        onTimeUpdate={onTimeUpdate}
                        onSeek={handleSeek}
                        onDurationChange={onDurationUpdate}
                        onPlayStateChange={setIsPlaying}
                        hideCaptions={hideCaptions}
                        onToggleHideCaptions={() => setHideCaptions((prev) => !prev)}
                        isLeftCollapsed={layout.isLeftCollapsed}
                        onToggleLeftCollapsed={() => {
                          setLayout((p) => {
                            const next = { ...p, isLeftCollapsed: !p.isLeftCollapsed };
                            saveStoredLayout(next);
                            return next;
                          });
                        }}
                        isRightCollapsed={layout.isRightCollapsed}
                        onToggleRightCollapsed={() => {
                          setLayout((p) => {
                            const next = { ...p, isRightCollapsed: !p.isRightCollapsed };
                            saveStoredLayout(next);
                            return next;
                          });
                        }}
                      />
                    </div>

                    {/* Zone 3: Right Contextual Inspector */}
                    {!layout.isRightCollapsed && (
                      <>
                        {/* Resize handle between Player and Right Inspector */}
                        <ResizeHandle
                          direction="horizontal"
                          onResize={(delta) => {
                            setLayout((p) => {
                              const newW = Math.max(300, Math.min(440, p.rightWidth - delta));
                              const next = { ...p, rightWidth: newW };
                              saveStoredLayout(next);
                              return next;
                            });
                          }}
                          onReset={() => {
                            setLayout((p) => {
                              const next = { ...p, rightWidth: DEFAULT_LAYOUT.rightWidth };
                              saveStoredLayout(next);
                              return next;
                            });
                          }}
                        />

                        <div
                          style={{ width: `${layout.rightWidth}px` }}
                          className="shrink-0 h-full overflow-hidden"
                        >
                          <InspectorPanel
                            scope={scope}
                            onScopeChange={setScope}
                            style={style}
                            onStyleChange={setStyle}
                            overlaysConfig={overlaysConfig}
                            onOverlaysConfigChange={setOverlaysConfig}
                            activeSegment={
                              segments.find((s) => s.id === (selectedId ?? activeId)) || null
                            }
                            onUpdateActiveSegment={(override) => {
                              const targetId = selectedId ?? activeId;
                              if (!targetId) return;
                              const updated = segments.map((s) =>
                                s.id === targetId ? { ...s, ...override } : s,
                              );
                              updateSegments(updated);
                            }}
                            onSegmentOverrideChange={handleSegmentOverride}
                            onClearAllOverrides={handleClearAllOverrides}
                            selectedWordIndices={selectedWordIndices}
                            onSelectWordIndex={(idx) => {
                              setSelectedWordIndices([idx]);
                              setScope('words');
                            }}
                            totalSegmentsCount={segments.length}
                            onPlayPreview={() => {
                              const active = segments.find(
                                (s) => s.id === (selectedId ?? activeId),
                              );
                              if (active) {
                                videoRef.current?.seekTo(active.start);
                                videoRef.current?.play();
                              }
                            }}
                            onGoToBrand={() => setLeftTab('brand')}
                            onAutoAlignTimings={videoFile ? handleAutoAlignTimings : undefined}
                            lowerThirds={lowerThirds}
                            activeLowerThirdId={activeLowerThirdId}
                            onSelectLowerThird={setActiveLowerThirdId}
                            onUpdateLowerThird={handleUpdateLowerThird}
                            onDeleteLowerThird={handleDeleteLowerThird}
                            onAddLowerThird={handleAddLowerThird}
                            photoCache={photoCache}
                            onPhotoUploaded={handlePhotoUploaded}
                            onPhotoRemoved={handlePhotoRemoved}
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {/* Horizontal Resize Handle above Timeline */}
                  <ResizeHandle
                    direction="vertical"
                    onResize={(delta) => {
                      setLayout((p) => {
                        const newH = Math.max(200, Math.min(520, p.timelineHeight - delta));
                        const next = { ...p, timelineHeight: newH };
                        saveStoredLayout(next);
                        return next;
                      });
                    }}
                    onReset={() => {
                      setLayout((p) => {
                        const next = { ...p, timelineHeight: DEFAULT_LAYOUT.timelineHeight };
                        saveStoredLayout(next);
                        return next;
                      });
                    }}
                  />

                  {/* Zone 4: Bottom Multi-track Audio Timeline */}
                  <div
                    style={{ height: `${layout.timelineHeight}px` }}
                    className="shrink-0 w-full overflow-hidden bg-ink-2"
                  >
                    <Timeline
                      duration={duration}
                      isPlaying={isPlaying}
                      segments={segments}
                      activeId={activeId}
                      selectedId={selectedId}
                      lowerThirds={lowerThirds}
                      activeLowerThirdId={activeLowerThirdId}
                      onLowerThirdsChange={setLowerThirds}
                      onSelectLowerThird={setActiveLowerThirdId}
                      onDeleteLowerThird={handleDeleteLowerThird}
                      onAddLowerThird={handleAddLowerThird}
                      onSeek={(t, isFinal) => videoRef.current?.seekTo(t, isFinal)}
                      onTogglePlay={() => videoRef.current?.togglePlay()}
                      onSegmentsChange={updateSegments}
                      onSelectSegment={(id) => {
                        setSelectedId(id);
                        setActiveId(id);
                        setScope('caption');
                      }}
                      canUndo={history.length > 0}
                      canRedo={redoStack.length > 0}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
                      onAutoAlignTimings={videoFile ? handleAutoAlignTimings : undefined}
                    />
                  </div>
                </div>
              ) : (
                /* Phones & small tablets: preview on top, one panel at a time below */
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                  <div className="shrink-0 h-[52%] min-h-[280px] max-h-[500px] bg-ink flex items-center justify-center relative p-2 overflow-hidden">
                    <VideoPreview
                      ref={videoRef}
                      videoFile={videoFile}
                      segments={segments}
                      style={style}
                      onStyleChange={setStyle}
                      onSegmentOverrideChange={handleSegmentOverride}
                      lowerThirds={lowerThirds}
                      overlaysConfig={overlaysConfig}
                      selectedLowerThirdId={activeLowerThirdId}
                      onSelectLowerThird={setActiveLowerThirdId}
                      onUpdateLowerThird={handleUpdateLowerThird}
                      selectedSegmentId={selectedId ?? activeId}
                      onSelectSegment={(id) => {
                        setSelectedId(id);
                        setActiveId(id);
                        if (id) setActiveLowerThirdId(null);
                      }}
                      photoCache={photoCache}
                      aspectRatio={aspectRatio}
                      onAspectRatioChange={setAspectRatio}
                      onTimeUpdate={onTimeUpdate}
                      onSeek={handleSeek}
                      onDurationChange={onDurationUpdate}
                      onPlayStateChange={setIsPlaying}
                      hideCaptions={hideCaptions}
                      onToggleHideCaptions={() => setHideCaptions((prev) => !prev)}
                    />
                  </div>

                  <div
                    role="tablist"
                    aria-label="Editor panels"
                    className="shrink-0 grid grid-cols-4 border-y border-white/10 bg-ink-2"
                  >
                    {(['captions', 'styles', 'inspector', 'timeline'] as const).map((tab) => (
                      <button
                        key={tab}
                        role="tab"
                        aria-selected={mobileTab === tab}
                        onClick={() => {
                          setMobileTab(tab);
                          if (tab === 'styles') setLeftTab('styles');
                        }}
                        className={`py-2 text-[12px] font-semibold tracking-wide capitalize border-b-2 transition-colors ${
                          mobileTab === tab
                            ? 'text-amber-300 border-amber-400 bg-white/5'
                            : 'text-mist border-transparent hover:text-bone'
                        }`}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>

                  <div role="tabpanel" className="flex-1 min-h-0 overflow-hidden">
                    {mobileTab === 'captions' && (
                      <CaptionEditor
                        onPlayRange={playCaptionRange}
                        segments={segments}
                        activeId={activeId}
                        selectedId={selectedId}
                        onSelectSegment={(id) => {
                          setSelectedId(id);
                          setActiveId(id);
                          setScope('caption');
                        }}
                        scriptOutput={scriptOutput}
                        spokenLanguage={spokenLanguage}
                        onSegmentsChange={updateSegments}
                        onSeek={(t) => videoRef.current?.seekTo(t)}
                      />
                    )}
                    {mobileTab === 'styles' && (
                      <LibraryPanel
                        leftTab={leftTab === 'captions' ? 'styles' : leftTab}
                        onTabChange={setLeftTab}
                        segments={segments}
                        activeId={activeId}
                        selectedId={selectedId}
                        onSelectSegment={(id) => {
                          setSelectedId(id);
                          setActiveId(id);
                          setScope('caption');
                        }}
                        onSegmentsChange={updateSegments}
                        onSeek={(t) => videoRef.current?.seekTo(t)}
                        style={style}
                        onStyleChange={setStyle}
                        onSegmentOverrideChange={handleSegmentOverride}
                        spokenLanguage={spokenLanguage}
                        scriptOutput={scriptOutput}
                        scope={scope}
                        onScopeChange={setScope}
                        onClearAllOverrides={handleClearAllOverrides}
                        onNotification={(msg) => showToast(msg)}
                        currentTime={timeStore.getTime()}
                        selectedLowerThirdId={activeLowerThirdId}
                        selectedLowerThirdSpec={selectedLowerThirdSpec}
                        onAddLowerThird={(spec) => {
                          setLowerThirds((prev) => [...prev, spec]);
                          setActiveLowerThirdId(spec.id);
                        }}
                        onUpdateLowerThird={handleUpdateLowerThird}
                        onAddMultipleLowerThirds={(specs) => {
                          setLowerThirds((prev) => [...prev, ...specs]);
                          if (specs[0]) setActiveLowerThirdId(specs[0].id);
                        }}
                      />
                    )}
                    {mobileTab === 'inspector' && (
                      <div className="h-full overflow-y-auto">
                        <InspectorPanel
                          scope={scope}
                          onScopeChange={setScope}
                          style={style}
                          onStyleChange={setStyle}
                          overlaysConfig={overlaysConfig}
                          onOverlaysConfigChange={setOverlaysConfig}
                          activeSegment={
                            segments.find((s) => s.id === (selectedId ?? activeId)) || null
                          }
                          onUpdateActiveSegment={(override) => {
                            const targetId = selectedId ?? activeId;
                            if (!targetId) return;
                            const updated = segments.map((s) =>
                              s.id === targetId ? { ...s, ...override } : s,
                            );
                            updateSegments(updated);
                          }}
                          onSegmentOverrideChange={handleSegmentOverride}
                          onClearAllOverrides={handleClearAllOverrides}
                          selectedWordIndices={selectedWordIndices}
                          onSelectWordIndex={(idx) => {
                            setSelectedWordIndices([idx]);
                            setScope('words');
                          }}
                          totalSegmentsCount={segments.length}
                          onPlayPreview={() => {
                            const active = segments.find((s) => s.id === (selectedId ?? activeId));
                            if (active) {
                              videoRef.current?.seekTo(active.start);
                              videoRef.current?.play();
                            }
                          }}
                          onGoToBrand={() => setMobileTab('styles')}
                          onAutoAlignTimings={videoFile ? handleAutoAlignTimings : undefined}
                          lowerThirds={lowerThirds}
                          activeLowerThirdId={activeLowerThirdId}
                          onSelectLowerThird={setActiveLowerThirdId}
                          onUpdateLowerThird={handleUpdateLowerThird}
                          onDeleteLowerThird={handleDeleteLowerThird}
                          onAddLowerThird={handleAddLowerThird}
                          photoCache={photoCache}
                          onPhotoUploaded={handlePhotoUploaded}
                          onPhotoRemoved={handlePhotoRemoved}
                        />
                      </div>
                    )}
                    {mobileTab === 'timeline' && (
                      <Timeline
                        duration={duration}
                        isPlaying={isPlaying}
                        segments={segments}
                        activeId={activeId}
                        selectedId={selectedId}
                        lowerThirds={lowerThirds}
                        activeLowerThirdId={activeLowerThirdId}
                        onLowerThirdsChange={setLowerThirds}
                        onSelectLowerThird={setActiveLowerThirdId}
                        onDeleteLowerThird={handleDeleteLowerThird}
                        onAddLowerThird={handleAddLowerThird}
                        onSeek={(t) => videoRef.current?.seekTo(t)}
                        onTogglePlay={() => videoRef.current?.togglePlay()}
                        onSegmentsChange={updateSegments}
                        onSelectSegment={(id) => {
                          setSelectedId(id);
                          setActiveId(id);
                          setScope('caption');
                        }}
                        canUndo={history.length > 0}
                        canRedo={redoStack.length > 0}
                        onUndo={handleUndo}
                        onRedo={handleRedo}
                        onAutoAlignTimings={videoFile ? handleAutoAlignTimings : undefined}
                      />
                    )}
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Floating Action Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            role="status"
            className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-4 py-2 rounded-xl bg-ink-3 border border-amber-400/40 text-bone text-xs shadow-2xl backdrop-blur-md"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 15 }}
          >
            <span>{toastMessage}</span>
            <button
              type="button"
              onClick={() => {
                handleUndo();
                setToastMessage(null);
              }}
              className="text-amber-300 hover:text-white font-bold ml-2 underline underline-offset-2"
            >
              Undo
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Done notification toast */}
      <AnimatePresence>
        {stage === 'done' && (
          <motion.div
            role="status"
            className="fixed bottom-48 left-1/2 -translate-x-1/2 bg-ink-3 border border-amber-400/40 text-bone text-xs px-5 py-3 rounded-full shadow-2xl flex items-center gap-3 z-50"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Video export complete and downloaded!</span>
            </div>
            <button
              onClick={() => setStage('editing')}
              className="text-amber-300 hover:text-amber-200 underline font-medium"
            >
              Continue editing
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
