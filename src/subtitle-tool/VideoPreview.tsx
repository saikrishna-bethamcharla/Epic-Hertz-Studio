// ─── VideoPreview ──────────────────────────────────────────────────────────────
// Video player with live custom subtitle overlay, word-level karaoke sync,
// aspect ratio switching (9:16 Reel with ambient blur background), and custom playback controls.

import {
  useRef,
  useEffect,
  useCallback,
  forwardRef,
  useImperativeHandle,
  useState,
  useMemo,
} from 'react';
import {
  Smartphone,
  Heart,
  MessageCircle,
  Share2,
  Disc3,
  Eye,
  EyeOff,
  Maximize2,
  Bookmark,
  ThumbsUp,
  ThumbsDown,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type {
  Segment,
  CaptionStyle,
  VideoAspectRatio,
  SegmentStyleOverride,
  LowerThirdSpec,
  VideoFrameRequestCallback,
} from './types';
import CaptionCanvas from './CaptionCanvas';
import { formatTimecode } from './utils/formatTime';
import type { VideoOverlaysConfig } from './engine/overlays';
import React from 'react';
import { timeStore } from './store/timeStore';
import { AstryxTooltip } from './astryx';

const PreviewTimeDisplay = React.memo(function PreviewTimeDisplay({
  duration,
}: {
  duration: number;
}) {
  const currentSpanRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    return timeStore.subscribeTime(() => {
      if (currentSpanRef.current) {
        currentSpanRef.current.textContent = formatTimecode(timeStore.getTime(), {
          decimals: true,
        });
      }
    });
  }, []);

  return (
    <div className="tabular-nums text-mist text-[12px] px-1">
      <span ref={currentSpanRef} className="text-bone font-semibold">
        {formatTimecode(timeStore.getTime(), { decimals: true })}
      </span>
      <span className="text-smoke mx-1">/</span>
      <span>{formatTimecode(duration, { decimals: true })}</span>
    </div>
  );
});

export type SafeZonePlatform = 'reels' | 'tiktok' | 'shorts';

interface VideoPreviewProps {
  videoFile: File;
  segments: Segment[];
  style: CaptionStyle;
  onStyleChange?: (style: CaptionStyle) => void;
  onSegmentOverrideChange?: (
    segmentId: string,
    override: Partial<SegmentStyleOverride> | null,
  ) => void;
  aspectRatio?: VideoAspectRatio;
  onAspectRatioChange?: (ratio: VideoAspectRatio) => void;
  onTimeUpdate: (time: number) => void;
  onSeek?: (time: number, isFinal?: boolean) => void;
  onDurationChange?: (duration: number) => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
  lowerThirds?: LowerThirdSpec[];
  selectedLowerThirdId?: string | null;
  onSelectLowerThird?: (id: string | null) => void;
  onUpdateLowerThird?: (updated: LowerThirdSpec) => void;
  selectedSegmentId?: string | null;
  onSelectSegment?: (id: string | null) => void;
  photoCache?: Map<string, HTMLImageElement>;
  hideCaptions?: boolean;
  onToggleHideCaptions?: () => void;
  isLeftCollapsed?: boolean;
  onToggleLeftCollapsed?: () => void;
  isRightCollapsed?: boolean;
  onToggleRightCollapsed?: () => void;
  overlaysConfig?: VideoOverlaysConfig;
}

export interface VideoPreviewHandle {
  seekTo: (time: number, isFinal?: boolean) => void;
  play: () => void;
  playRange: (start: number, end: number) => void;
  pause: () => void;
  togglePlay: () => void;
  getCurrentTime: () => number;
  toggleFullscreen: () => void;
}

const VideoPreview = forwardRef<VideoPreviewHandle, VideoPreviewProps>(
  (
    {
      videoFile,
      segments,
      style,
      onStyleChange,
      onSegmentOverrideChange,
      aspectRatio = '9:16',
      onAspectRatioChange,
      onTimeUpdate,
      onSeek,
      onDurationChange,
      onPlayStateChange,
      lowerThirds,
      selectedLowerThirdId,
      onSelectLowerThird,
      onUpdateLowerThird,
      selectedSegmentId,
      onSelectSegment,
      photoCache,
      overlaysConfig,
      hideCaptions = false,
      onToggleHideCaptions,
      isLeftCollapsed = false,
      onToggleLeftCollapsed,
      isRightCollapsed = false,
      onToggleRightCollapsed,
    },
    ref,
  ) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const reviewEnd = useRef<number | null>(null);
    const [duration, setDuration] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isBuffering, setIsBuffering] = useState(false);
    const [volume, setVolume] = useState(1);
    const [isMuted, setIsMuted] = useState(false);
    const [playbackRate, setPlaybackRate] = useState(1);
    const [showSafeZones, setShowSafeZones] = useState(false);
    const [safePlatform, setSafePlatform] = useState<SafeZonePlatform>('reels');
    const [localHideCaptions, setLocalHideCaptions] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const playPromiseRef = useRef<Promise<void> | null>(null);

    // Create and release the Blob URL together, so a remount never keeps a released one
    const [videoURL, setVideoURL] = useState<string>();
    useEffect(() => {
      const url = URL.createObjectURL(videoFile);
      setVideoURL(url);
      return () => URL.revokeObjectURL(url);
    }, [videoFile]);

    // Sync style.syncOffset into timeStore
    useEffect(() => {
      timeStore.setSyncOffset(style.syncOffset || 0);
    }, [style.syncOffset]);

    // Active segment for custom position pill follows selectedSegmentId (zero renders during playback)
    const activeSeg = useMemo(() => {
      if (!selectedSegmentId) return null;
      return segments.find((s) => s.id === selectedSegmentId) ?? null;
    }, [segments, selectedSegmentId]);

    const hasCustomPos =
      activeSeg?.styleOverride?.positionX !== undefined ||
      activeSeg?.styleOverride?.positionY !== undefined;

    // Robust play that handles user click interruption gracefully
    const safePlay = useCallback(async () => {
      if (!videoRef.current) return;
      try {
        playPromiseRef.current = videoRef.current.play();
        await playPromiseRef.current;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          // Play interrupted by pause or seek — normal browser behavior
          return;
        }
        console.warn('Video play error:', err);
      } finally {
        playPromiseRef.current = null;
      }
    }, []);

    // Robust pause that waits for pending play promise to settle
    const safePause = useCallback(async () => {
      if (!videoRef.current) return;
      if (playPromiseRef.current) {
        try {
          await playPromiseRef.current;
        } catch {
          // ignore
        }
      }
      videoRef.current.pause();
    }, []);

    const togglePlay = useCallback(() => {
      if (!videoRef.current) return;
      if (videoRef.current.paused) {
        safePlay();
      } else {
        safePause();
      }
    }, [safePlay, safePause]);

    const toggleFullscreen = useCallback(() => {
      if (!containerRef.current) return;
      if (!document.fullscreenElement) {
        containerRef.current.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen().catch(() => {});
      }
    }, []);

    // ── Throttled Video Seek Gate & Decoupled Playhead Seeking ───────────────
    const pendingSeekTimeRef = useRef<number | null>(null);
    const isSeekingRef = useRef<boolean>(false);
    const seekRafIdRef = useRef<number | null>(null);

    // Hardware-safe seek execution on the video element
    const executeVideoSeek = useCallback((targetTime: number, isFinal: boolean = false) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(targetTime)) return;

      if (Math.abs(video.currentTime - targetTime) < 0.001) {
        return;
      }

      // Gate: if video decoder is already in a seek operation, queue the latest timestamp
      if (video.seeking || isSeekingRef.current) {
        pendingSeekTimeRef.current = targetTime;
        return;
      }

      isSeekingRef.current = true;
      pendingSeekTimeRef.current = null;

      try {
        // Use fastSeek for high-speed keyframe scrubbing if available
        if (!isFinal && typeof (video as any).fastSeek === 'function') {
          (video as any).fastSeek(targetTime);
        } else {
          video.currentTime = targetTime;
        }
      } catch {
        video.currentTime = targetTime;
      }
    }, []);

    // Handles the browser 'seeked' event when the video decoder finishes rendering a frame
    const handleVideoSeeked = useCallback(() => {
      isSeekingRef.current = false;
      // If user scrubbed to a newer position while decoder was busy, execute it now!
      if (pendingSeekTimeRef.current !== null) {
        const nextTime = pendingSeekTimeRef.current;
        pendingSeekTimeRef.current = null;
        if (seekRafIdRef.current) cancelAnimationFrame(seekRafIdRef.current);
        seekRafIdRef.current = requestAnimationFrame(() => {
          executeVideoSeek(nextTime, false);
        });
      } else {
        // When seek completes, hook into rvfc so when the frame is painted on screen,
        // we capture the exact presentation timestamp with sub-millisecond accuracy
        const video = videoRef.current;
        if (video && typeof video.requestVideoFrameCallback === 'function') {
          video.requestVideoFrameCallback((now, metadata) => {
            timeStore.setTime(metadata.mediaTime, true, now);
            onTimeUpdate?.(metadata.mediaTime);
          });
        } else if (video) {
          timeStore.setTime(video.currentTime, true, performance.now());
          onTimeUpdate?.(video.currentTime);
        }
      }
    }, [executeVideoSeek, onTimeUpdate]);

    const seekTo = useCallback(
      (time: number, isFinal: boolean = true) => {
        reviewEnd.current = null;
        const vDur = videoRef.current?.duration;
        const validVideoDur =
          typeof vDur === 'number' && Number.isFinite(vDur) && vDur > 0 ? vDur : null;
        const validStateDur =
          typeof duration === 'number' && Number.isFinite(duration) && duration > 0
            ? duration
            : null;
        const maxDur = validVideoDur ?? validStateDur ?? time;
        const target = Math.max(0, Math.min(maxDur, time));

        // 1. Decouple UI: update external timeStore immediately for instant 60 FPS playhead & UI
        timeStore.seek(target);
        onSeek?.(target, isFinal);

        // 2. Throttled Video Seek Gate:
        if (isFinal) {
          // Final seek (e.g. mouseup / button / hotkey): exact frame precision
          if (seekRafIdRef.current) cancelAnimationFrame(seekRafIdRef.current);
          const video = videoRef.current;
          if (video && (video.seeking || isSeekingRef.current)) {
            pendingSeekTimeRef.current = target;
          } else if (video) {
            if (Math.abs(video.currentTime - target) < 0.001) {
              return;
            }
            isSeekingRef.current = true;
            pendingSeekTimeRef.current = null;
            try {
              video.currentTime = target;
            } catch {
              isSeekingRef.current = false;
            }
          }
        } else {
          // Scrubbing seek: queue on rAF and use fastSeek when available
          if (seekRafIdRef.current) cancelAnimationFrame(seekRafIdRef.current);
          seekRafIdRef.current = requestAnimationFrame(() => {
            executeVideoSeek(target, false);
          });
        }
      },
      [duration, onSeek, executeVideoSeek],
    );

    useEffect(() => {
      return () => {
        if (seekRafIdRef.current) cancelAnimationFrame(seekRafIdRef.current);
      };
    }, []);

    // Expose methods to parent (Timeline & Caption editor clicks)
    useImperativeHandle(
      ref,
      () => ({
        seekTo,
        playRange(start, end) {
          seekTo(start, true);
          reviewEnd.current = end;
          safePlay();
        },
        play() {
          safePlay();
        },
        pause() {
          safePause();
        },
        togglePlay() {
          togglePlay();
        },
        getCurrentTime() {
          return timeStore.getTime() || videoRef.current?.currentTime || 0;
        },
        toggleFullscreen() {
          toggleFullscreen();
        },
      }),
      [seekTo, safePlay, safePause, togglePlay, toggleFullscreen],
    );

    const handleTimeUpdate = useCallback(() => {
      if (videoRef.current) {
        const t = videoRef.current.currentTime;
        timeStore.setTime(t, true);
        onTimeUpdate(t);
        if (reviewEnd.current !== null && t >= reviewEnd.current && !videoRef.current.seeking) {
          reviewEnd.current = null;
          safePause();
        }
      }
    }, [onTimeUpdate, safePause]);

    // Synchronize playhead time store using modern standard requestVideoFrameCallback (rvfc).
    // It fires at the exact microsecond a new video frame is rendered to the screen,
    // providing metadata.mediaTime with sub-millisecond presentation accuracy.
    // Falls back gracefully to requestAnimationFrame for environments/browsers without rvfc.
    useEffect(() => {
      const video = videoRef.current;
      if (!video || !isPlaying) return;

      let rvfcId: number | null = null;
      let rafId: number | null = null;
      let isActive = true;

      if (typeof video.requestVideoFrameCallback === 'function') {
        const onFrame: VideoFrameRequestCallback = (now, metadata) => {
          if (!isActive) return;
          const v = videoRef.current;
          const cut = timeStore.getCutIntervalAt(metadata.mediaTime);
          if (cut && v && !v.paused) {
            v.currentTime = cut.end + 0.02;
            timeStore.setTime(cut.end + 0.02, true, now);
            onTimeUpdate?.(cut.end + 0.02);
            if (typeof v.requestVideoFrameCallback === 'function') {
              rvfcId = v.requestVideoFrameCallback(onFrame);
            }
            return;
          }

          // metadata.mediaTime provides sub-millisecond presentation accuracy
          timeStore.setTime(metadata.mediaTime, false, now);
          onTimeUpdate?.(metadata.mediaTime);

          if (v && !v.paused && typeof v.requestVideoFrameCallback === 'function') {
            rvfcId = v.requestVideoFrameCallback(onFrame);
          }
        };

        rvfcId = video.requestVideoFrameCallback(onFrame);
      } else {
        const tick = (now: number) => {
          if (!isActive) return;
          const v = videoRef.current;
          if (v && !v.paused) {
            const t = v.currentTime;
            const cut = timeStore.getCutIntervalAt(t);
            if (cut) {
              v.currentTime = cut.end + 0.02;
              timeStore.setTime(cut.end + 0.02, true, now);
              onTimeUpdate?.(cut.end + 0.02);
              rafId = requestAnimationFrame(tick);
              return;
            }
            timeStore.setTime(t, false, now);
            onTimeUpdate?.(t);
          }
          rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
      }

      return () => {
        isActive = false;
        if (rvfcId !== null && typeof video.cancelVideoFrameCallback === 'function') {
          video.cancelVideoFrameCallback(rvfcId);
        }
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
        }
      };
    }, [isPlaying, onTimeUpdate]);

    const handleLoadedMetadata = useCallback(() => {
      if (videoRef.current) {
        const d = videoRef.current.duration || 0;
        setDuration(d);
        onDurationChange?.(d);
      }
    }, [onDurationChange]);

    const toggleMute = () => {
      if (!videoRef.current) return;
      videoRef.current.muted = !isMuted;
      setIsMuted(!isMuted);
    };

    const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = parseFloat(e.target.value);
      setVolume(val);
      if (videoRef.current) {
        videoRef.current.volume = val;
        videoRef.current.muted = val === 0;
      }
      setIsMuted(val === 0);
    };

    const cyclePlaybackRate = () => {
      const rates = [1, 1.25, 1.5, 2, 0.75];
      const next = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
      setPlaybackRate(next);
      if (videoRef.current) videoRef.current.playbackRate = next;
    };

    // Aspect ratio container styles
    const aspectContainerClass = useMemo(() => {
      switch (aspectRatio) {
        case '9:16':
          return 'aspect-[9/16] max-h-[580px] w-auto';
        case '16:9':
          return 'aspect-[16/9] w-full max-h-[580px]';
        case '1:1':
          return 'aspect-square max-h-[540px] w-auto';
        default:
          return 'w-full max-h-[580px]';
      }
    }, [aspectRatio]);

    return (
      <div className="flex flex-col items-center justify-center w-full h-full p-2 select-none">
        {/* Player View Settings Bar (Title, Aspect Ratio, Safe Zones, Panel Toggles) */}
        <div className="w-full flex items-center justify-between gap-2 mb-2 px-1 z-10 flex-wrap">
          {/* Left: Left Panel Toggle & Title */}
          <div className="flex items-center gap-2">
            {onToggleLeftCollapsed && (
              <button
                type="button"
                onClick={onToggleLeftCollapsed}
                className="p-1.5 rounded-lg bg-ink-3 border border-white/10 text-smoke hover:text-bone hover:bg-white/10 transition-colors"
                title={isLeftCollapsed ? 'Expand Library panel ([)' : 'Collapse Library panel ([)'}
              >
                {isLeftCollapsed ? (
                  <PanelLeftOpen className="w-3.5 h-3.5" />
                ) : (
                  <PanelLeftClose className="w-3.5 h-3.5" />
                )}
              </button>
            )}
            <span className="text-xs font-bold text-bone tracking-tight hidden sm:inline">
              Preview
            </span>
          </div>

          {/* Center: Aspect Ratio & Safe Zones */}
          <div className="flex items-center gap-1.5 flex-wrap justify-center">
            <div className="flex items-center gap-1 bg-ink-3 p-0.5 rounded-xl border border-white/10 shadow-xs">
              {(['9:16', '16:9', '1:1', 'original'] as VideoAspectRatio[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => onAspectRatioChange?.(ratio)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all ${
                    aspectRatio === ratio
                      ? 'bg-ink-3 text-amber-300 border border-amber-300/30'
                      : 'text-smoke hover:text-bone'
                  }`}
                >
                  {ratio === '9:16'
                    ? '9:16 Reel'
                    : ratio === '16:9'
                      ? '16:9'
                      : ratio === '1:1'
                        ? '1:1'
                        : 'Fit'}
                </button>
              ))}
            </div>

            {/* Safe Zones Selector */}
            <div className="flex items-center gap-1 bg-ink-3 p-0.5 rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => setShowSafeZones(!showSafeZones)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg flex items-center gap-1 ${
                  showSafeZones ? 'bg-amber-400 text-black font-bold' : 'text-smoke hover:text-bone'
                }`}
                title="Toggle Platform Safe Zones"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Safe Zones</span>
              </button>
              {showSafeZones &&
                (['reels', 'tiktok', 'shorts'] as SafeZonePlatform[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setSafePlatform(p)}
                    className={`px-1.5 py-0.5 text-[11px] font-semibold rounded capitalize ${
                      safePlatform === p ? 'bg-amber-400 text-black' : 'text-smoke hover:text-bone'
                    }`}
                  >
                    {p === 'reels' ? 'Reels' : p === 'tiktok' ? 'TikTok' : 'Shorts'}
                  </button>
                ))}
            </div>
          </div>

          {/* Right: Compare, Fullscreen & Inspector Toggle */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                if (onToggleHideCaptions) onToggleHideCaptions();
                else setLocalHideCaptions((prev) => !prev);
              }}
              title="Compare Before/After (Hold \)"
              className={`p-1.5 rounded-lg border transition-colors ${
                hideCaptions || localHideCaptions
                  ? 'bg-amber-400 text-black border-amber-400 font-bold'
                  : 'bg-ink-3 border-white/10 text-smoke hover:text-bone'
              }`}
            >
              {hideCaptions || localHideCaptions ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title="Fullscreen Preview (F)"
              className="p-1.5 rounded-lg bg-ink-3 border border-white/10 text-smoke hover:text-bone hover:bg-white/10 transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            {onToggleRightCollapsed && (
              <button
                type="button"
                onClick={onToggleRightCollapsed}
                className="p-1.5 rounded-lg bg-ink-3 border border-white/10 text-smoke hover:text-bone hover:bg-white/10 transition-colors"
                title={isRightCollapsed ? 'Expand Inspector (])' : 'Collapse Inspector (])'}
              >
                {isRightCollapsed ? (
                  <PanelRightOpen className="w-3.5 h-3.5" />
                ) : (
                  <PanelRightClose className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Video Frame */}
        <div
          ref={containerRef}
          className={`relative rounded-2xl overflow-hidden bg-black flex items-center justify-center shadow-2xl border border-white/10 ${aspectContainerClass}`}
        >
          {/* Ambient Glow for 9:16 Reels */}
          {aspectRatio === '9:16' && (
            <div
              className="absolute inset-0 pointer-events-none opacity-40 blur-2xl scale-110"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(217, 167, 74, 0.22) 0%, rgba(20, 20, 19, 0.85) 75%, transparent 100%)',
              }}
              aria-hidden="true"
            />
          )}

          {/* Social Media Native UI Safe Zone Overlay */}
          {showSafeZones && (
            <div className="absolute inset-0 pointer-events-none z-25 flex flex-col justify-between p-4 overflow-hidden select-none">
              {/* Top Danger Guideline */}
              <div className="flex items-center justify-between text-[11px] text-red-400/90 px-2 py-1 border-b border-dashed border-red-500/50 bg-red-950/40 backdrop-blur-xs rounded">
                <span>
                  ✕{' '}
                  {safePlatform === 'tiktok'
                    ? 'LIVE · Following · For You'
                    : safePlatform === 'shorts'
                      ? 'Shorts Search & Camera'
                      : 'Header / Search Area'}
                </span>
                <span className="tabular-nums text-[10px]">
                  {safePlatform.toUpperCase()} SAFE ZONE
                </span>
              </div>

              {/* Right Side Social Action Bar */}
              {safePlatform === 'reels' && (
                <div className="absolute right-3.5 bottom-28 flex flex-col items-center gap-3.5 text-white/70">
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <Heart className="w-4 h-4 text-white/90" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">182K</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <MessageCircle className="w-4 h-4 text-white/90" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">6.2K</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <Share2 className="w-4 h-4 text-white/90" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">Share</span>
                  </div>
                  <div className="w-7 h-7 rounded-full bg-black/70 border border-white/30 flex items-center justify-center">
                    <Disc3 className="w-4 h-4 text-amber-300 animate-spin" />
                  </div>
                </div>
              )}

              {safePlatform === 'tiktok' && (
                <div className="absolute right-3 bottom-24 flex flex-col items-center gap-3 text-white/70">
                  <div className="w-8 h-8 rounded-full bg-rose-500/80 border border-white flex items-center justify-center font-bold text-[11px] text-white">
                    +
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <Heart className="w-4 h-4 text-white/90" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">340K</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <MessageCircle className="w-4 h-4 text-white/90" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">12.4K</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <Bookmark className="w-4 h-4 text-amber-300" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">48K</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <Share2 className="w-4 h-4 text-white/90" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">29K</span>
                  </div>
                  <div className="w-7 h-7 rounded-full bg-black/80 border border-white/40 flex items-center justify-center">
                    <Disc3 className="w-4 h-4 text-rose-400 animate-spin" />
                  </div>
                </div>
              )}

              {safePlatform === 'shorts' && (
                <div className="absolute right-3.5 bottom-24 flex flex-col items-center gap-3.5 text-white/70">
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <ThumbsUp className="w-4 h-4 text-white/90" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">95K</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <ThumbsDown className="w-4 h-4 text-white/90" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">Dislike</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <MessageCircle className="w-4 h-4 text-white/90" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">3.1K</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <Share2 className="w-4 h-4 text-white/90" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">Share</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full bg-black/40 border border-white/20 flex items-center justify-center">
                      <Disc3 className="w-4 h-4 text-white/90" />
                    </div>
                    <span className="text-[10px] tabular-nums mt-0.5">Remix</span>
                  </div>
                </div>
              )}

              {/* Bottom Danger Guideline */}
              <div className="w-3/4 space-y-1.5 pb-2 border-t border-dashed border-red-500/50 bg-red-950/40 p-2 rounded backdrop-blur-xs">
                <div className="flex items-center gap-1.5 text-[12px] font-bold text-white/90">
                  <span>@epic_creator</span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                      safePlatform === 'shorts'
                        ? 'bg-red-600 text-white'
                        : 'bg-amber-400 text-black'
                    }`}
                  >
                    {safePlatform === 'shorts' ? 'Subscribe' : 'Follow'}
                  </span>
                </div>
                <p className="text-[11px] text-white/70 line-clamp-1">
                  Social native title & hashtags live in this lower area...
                </p>
                <div className="flex items-center gap-1 text-[10px] text-white/50 tabular-nums">
                  <span>Original Audio · Viral Beat</span>
                </div>
              </div>
            </div>
          )}

          {/* Clean Preview Badge when comparing */}
          {(hideCaptions || localHideCaptions) && (
            <div className="absolute top-3 right-3 z-30 px-2 py-0.5 rounded bg-black/80 border border-amber-400/50 text-amber-300 text-[11px] tabular-nums tracking-wide flex items-center gap-1 shadow-lg pointer-events-none">
              <EyeOff className="w-3 h-3 text-amber-400" />
              <span>Clean Preview (Captions Hidden)</span>
            </div>
          )}

          {/* Crisp Primary Video */}
          <video
            ref={videoRef}
            src={videoURL}
            className="relative z-10 w-full h-full object-contain cursor-pointer"
            preload="auto"
            playsInline
            onClick={togglePlay}
            onTimeUpdate={handleTimeUpdate}
            onLoadedMetadata={handleLoadedMetadata}
            onSeeking={() => {
              isSeekingRef.current = true;
            }}
            onSeeked={handleVideoSeeked}
            onWaiting={() => {
              setIsBuffering(true);
            }}
            onStalled={() => {
              setIsBuffering(true);
            }}
            onPlaying={() => {
              setIsBuffering(false);
              setIsPlaying(true);
              onPlayStateChange?.(true);
            }}
            onCanPlay={() => {
              setIsBuffering(false);
            }}
            onPlay={() => {
              setIsPlaying(true);
              onPlayStateChange?.(true);
            }}
            onPause={() => {
              reviewEnd.current = null;
              setIsPlaying(false);
              setIsBuffering(false);
              onPlayStateChange?.(false);
            }}
            onEnded={() => {
              reviewEnd.current = null;
              setIsPlaying(false);
              setIsBuffering(false);
              onPlayStateChange?.(false);
            }}
            onError={(e) => {
              console.warn('Video element error:', e);
              setIsBuffering(false);
            }}
          />

          {/* Big Play Button Overlay when paused (hidden during editing to prevent click swallowing) */}
          {!isPlaying && !isBuffering && !selectedLowerThirdId && !selectedSegmentId && (
            <button
              onClick={togglePlay}
              className="absolute z-20 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-16 h-16 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center backdrop-blur-md border border-white/20 transition-all hover:scale-105 shadow-2xl cursor-pointer"
              aria-label="Play video"
            >
              <svg className="w-7 h-7 translate-x-0.5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            </button>
          )}

          {/* Buffering Indicator during decoder stalls or seeks */}
          {isBuffering && isPlaying && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/25 backdrop-blur-xs pointer-events-none animate-in fade-in duration-150">
              <div className="flex flex-col items-center gap-2 px-3.5 py-2 rounded-xl bg-ink-2/90 border border-amber-400/30 shadow-2xl">
                <div className="w-5 h-5 rounded-full border-2 border-amber-400/30 border-t-amber-400 animate-spin" />
                <span className="text-[11px] tabular-nums text-amber-300 font-medium tracking-wide">
                  Buffering...
                </span>
              </div>
            </div>
          )}

          {/* Captions & Graphic Overlays: drawn by the same engine that renders the export */}
          <CaptionCanvas
            segments={segments}
            style={style}
            lowerThirds={lowerThirds}
            overlaysConfig={overlaysConfig}
            duration={duration}
            selectedLowerThirdId={selectedLowerThirdId}
            onSelectLowerThird={onSelectLowerThird}
            onUpdateLowerThird={onUpdateLowerThird}
            selectedSegmentId={selectedSegmentId}
            onSelectSegment={onSelectSegment}
            photoCache={photoCache}
            videoRef={videoRef}
            hostRef={containerRef}
            onStyleChange={onStyleChange}
            onSegmentOverrideChange={onSegmentOverrideChange}
            visible={!hideCaptions && !localHideCaptions}
          />

          {/* Floating pill when active caption has a custom 2D position override */}
          {hasCustomPos && activeSeg && (
            <div className="absolute top-3 left-3 z-30 flex items-center gap-2 px-3 py-1.5 bg-ink-2/90 backdrop-blur-md rounded-xl border border-amber-400/40 text-[12px] text-bone shadow-2xl animate-in fade-in duration-150">
              <span className="flex items-center gap-1.5 text-amber-300 font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                <span>Custom Position</span>
                <span className="text-smoke text-[11px] tabular-nums">
                  ({Math.round((activeSeg.styleOverride?.positionX ?? style.layout.x) * 100)}%,{' '}
                  {Math.round((activeSeg.styleOverride?.positionY ?? style.layout.y) * 100)}%)
                </span>
              </span>
              <div className="h-3 w-px bg-white/20 mx-0.5" />
              <button
                type="button"
                onClick={() => {
                  if (onStyleChange) {
                    onStyleChange({
                      ...style,
                      layout: {
                        ...style.layout,
                        x: activeSeg.styleOverride?.positionX ?? style.layout.x,
                        y: activeSeg.styleOverride?.positionY ?? style.layout.y,
                      },
                    });
                  }
                  if (onSegmentOverrideChange) {
                    onSegmentOverrideChange(activeSeg.id, {
                      positionX: undefined,
                      positionY: undefined,
                    });
                  }
                }}
                className="px-2 py-0.5 rounded-md bg-amber-400/20 hover:bg-amber-400 text-amber-300 hover:text-black font-semibold text-[11px] transition-colors"
                title="Apply this exact position to all captions across the video"
              >
                Apply to All
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onSegmentOverrideChange) {
                    onSegmentOverrideChange(activeSeg.id, {
                      positionX: undefined,
                      positionY: undefined,
                    });
                  }
                }}
                className="px-1.5 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-smoke hover:text-bone text-[11px] transition-colors"
                title="Reset this caption back to default project position"
              >
                Reset
              </button>
            </div>
          )}
        </div>

        {/* Player Transport Bar (48px) */}
        <div className="flex items-center gap-2 mt-2 px-3 py-1.5 bg-ink-3/90 backdrop-blur-md rounded-2xl border border-white/10 shadow-lg text-bone text-xs">
          {/* Shuttle -1s (J) */}
          <AstryxTooltip content="Rewind 1s" shortcut="J">
            <button
              type="button"
              aria-label="Rewind 1s"
              onClick={() => {
                const cur = timeStore.getTime();
                seekTo(Math.max(0, cur - 1.0));
              }}
              className="p-1 rounded text-smoke hover:text-amber-300 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
          </AstryxTooltip>

          {/* Frame Step Backward */}
          <AstryxTooltip content="Step 1 frame back" shortcut="←">
            <button
              type="button"
              aria-label="Step 1 frame back"
              onClick={() => {
                const cur = timeStore.getTime();
                seekTo(Math.max(0, cur - 1 / 30));
              }}
              className="p-1 rounded text-smoke hover:text-amber-300 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <span className="tabular-nums text-[11px] font-bold">◄</span>
            </button>
          </AstryxTooltip>

          {/* Play / Pause */}
          <AstryxTooltip content={isPlaying ? 'Pause' : 'Play'} shortcut="Space">
            <button
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
              className="p-2 rounded-full bg-amber-400 hover:bg-amber-300 text-black shadow-xs transition-colors cursor-pointer"
            >
              {isPlaying ? (
                <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                </svg>
              ) : (
                <svg
                  className="w-3.5 h-3.5 translate-x-0.5"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path d="M8 5v14l11-7z" />
                </svg>
              )}
            </button>
          </AstryxTooltip>

          {/* Frame Step Forward */}
          <AstryxTooltip content="Step 1 frame forward" shortcut="→">
            <button
              type="button"
              aria-label="Step 1 frame forward"
              onClick={() => {
                const cur = timeStore.getTime();
                seekTo(Math.min(duration, cur + 1 / 30));
              }}
              className="p-1 rounded text-smoke hover:text-amber-300 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <span className="tabular-nums text-[11px] font-bold">►</span>
            </button>
          </AstryxTooltip>

          {/* Shuttle +1s (L) */}
          <AstryxTooltip content="Forward 1s" shortcut="L">
            <button
              type="button"
              aria-label="Forward 1s"
              onClick={() => {
                const cur = timeStore.getTime();
                seekTo(Math.min(duration, cur + 1.0));
              }}
              className="p-1 rounded text-smoke hover:text-amber-300 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </AstryxTooltip>

          <div className="h-4 w-px bg-white/10 mx-1" />

          {/* Time display: 0:01.20 / 0:08.50 */}
          <PreviewTimeDisplay duration={duration} />

          <div className="h-4 w-px bg-white/10 mx-1" />

          {/* Volume */}
          <div className="flex items-center gap-1.5">
            <AstryxTooltip content={isMuted || volume === 0 ? 'Unmute' : 'Mute'} shortcut="M">
              <button
                onClick={toggleMute}
                aria-label={isMuted || volume === 0 ? 'Unmute video audio' : 'Mute video audio'}
                className="p-1 hover:text-amber-300 transition-colors text-smoke cursor-pointer"
              >
                {isMuted || volume === 0 ? (
                  <svg
                    className="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2"
                    />
                  </svg>
                ) : (
                  <svg
                    className="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"
                    />
                  </svg>
                )}
              </button>
            </AstryxTooltip>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={handleVolumeChange}
              aria-label="Video volume"
              className="hidden sm:block w-12 h-1 accent-amber-400 bg-white/20 rounded-lg cursor-pointer"
            />
          </div>

          {/* Speed badge */}
          <AstryxTooltip content="Playback Speed (Click to cycle)">
            <button
              onClick={cyclePlaybackRate}
              aria-label={`Playback speed: ${playbackRate}x`}
              className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 tabular-nums text-[11px] font-bold text-amber-200 transition-colors cursor-pointer"
            >
              {playbackRate}x
            </button>
          </AstryxTooltip>
        </div>
      </div>
    );
  },
);

VideoPreview.displayName = 'VideoPreview';
export default React.memo(VideoPreview);
