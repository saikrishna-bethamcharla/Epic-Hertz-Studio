// ─── useTranscription Hook — Epic Hertz Studio ──────────────────────────────
// Encapsulates audio extraction and chunked Gemini transcription orchestration.

import { useState, useCallback, useEffect, useRef } from 'react';
import type { AppStage, Segment, SpokenLanguage, ScriptOutput } from '../types';
import { extractAudio } from '../utils/extractAudio';
import { transcribeAudio } from '../api/transcribe';
import { applyScript, scriptNotice } from '../utils/applyScript';
import { refineSegmentsFromAudioWithMetrics } from '../utils/alignWords';

export interface TranscriptionConfig {
  spokenLanguage: SpokenLanguage;
  scriptOutput: ScriptOutput;
  terms?: string[];
  /** The user's own words. When set, they replace the recognized wording. */
  script?: string;
  guestTrialSeconds?: number;
}

export interface UseTranscriptionOptions {
  setStage: (stage: AppStage) => void;
  setStatusText: (status: string) => void;
  setError: (error: string | null) => void;
  setSegments: (segments: Segment[]) => void;
  setHistory: (history: Segment[][]) => void;
  setRedoStack: (redo: Segment[][]) => void;
  onTranscribed?: (config: TranscriptionConfig) => void;
  onMeasuredSyncOffset?: (offset: number) => void;
}

export function useTranscription({
  setStage,
  setStatusText,
  setError,
  setSegments,
  setHistory,
  setRedoStack,
  onTranscribed,
  onMeasuredSyncOffset,
}: UseTranscriptionOptions) {
  const job = useRef<AbortController | null>(null);
  const audio = useRef<{ file: File; blob: Blob } | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  const [isProcessing, setIsProcessing] = useState(false);

  const processVideo = useCallback(
    async (file: File, config: TranscriptionConfig, previousSegments: Segment[] = []) => {
      if (job.current) return;
      const controller = new AbortController();
      job.current = controller;
      const { signal } = controller;
      setIsProcessing(true);
      setError(null);

      try {
        // Step A: Extract 16kHz mono audio track in-browser
        setStage('extracting');
        setStatusText('Extracting audio track…');
        const audioBlob =
          audio.current?.file === file ? audio.current.blob : await extractAudio(file);
        audio.current = { file, blob: audioBlob };
        signal.throwIfAborted();

        // Step B: Upload & Transcribe via Gemini serverless proxy
        setStage('uploading');
        setStatusText('Uploading to AI studio…');

        const segs = await transcribeAudio(audioBlob, {
          signal,
          projectTerms: config.terms,
          guestTrialSeconds: config.guestTrialSeconds,
          spokenLanguage: config.spokenLanguage,
          scriptOutput: config.scriptOutput,
          onStatus: (msg) => {
            setStatusText(msg);
            if (msg.toLowerCase().includes('transcrib')) {
              setStage('transcribing');
            }
          },
        });

        // Step C: Acoustic Onset Alignment
        // Snaps word boundaries to exact voice energy attacks in the 16kHz audio,
        // and measures per-video empirical lag to calibrate default sync offset.
        const hasSpeechTimings = segs.some(
          (segment) => segment.timingSource === 'speech-recognition',
        );
        let finalSegs = segs;
        try {
          setStatusText('Aligning word timings with speech onsets…');
          const res = await refineSegmentsFromAudioWithMetrics(audioBlob, segs);
          signal.throwIfAborted();
          finalSegs = res.segments;
          if (res.metrics.sampleCount > 0) {
            // refineSegmentsFromAudioWithMetrics already snapped word timestamps onto physical
            // acoustic onsets, so do NOT subtract medianLagSec a second time via syncOffset.
            // Apply only a gentle, consistent -50ms perceptual lead for crisp visual pop.
            console.info(
              `[useTranscription] Acoustic analysis: aligned ${res.metrics.sampleCount} words (median onset lag = ${(res.metrics.medianLagSec * 1000).toFixed(0)}ms). Setting perceptual lead syncOffset = -0.05s.`,
            );
            onMeasuredSyncOffset?.(-0.05);
          } else {
            onMeasuredSyncOffset?.(-0.05);
          }
        } catch (alignErr) {
          console.warn('[useTranscription] Acoustic alignment fallback:', alignErr);
          // Fallback to standard default speech calibration offset (-80ms)
          onMeasuredSyncOffset?.(-0.08);
        }

        signal.throwIfAborted();
        audio.current = null;
        if (hasSpeechTimings) onMeasuredSyncOffset?.(0);
        let notice: string | null = null;
        if (config.script?.trim()) {
          const result = applyScript(finalSegs, config.script);
          finalSegs = result.segments;
          notice = scriptNotice(result, Boolean(config.guestTrialSeconds));
        }
        setSegments(finalSegs);
        setHistory(previousSegments.length ? [previousSegments] : []);
        setRedoStack([]);
        setStage('editing');
        setError(notice);
        onTranscribed?.(config);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(
          signal.aborted ? 'Transcription paused. Continue to retry the remaining audio.' : msg,
        );
        setStage('configuring');
      } finally {
        job.current = null;
        setIsProcessing(false);
      }
    },
    [
      setStage,
      setStatusText,
      setError,
      setSegments,
      setHistory,
      setRedoStack,
      onTranscribed,
      onMeasuredSyncOffset,
    ],
  );

  const clearTranscriptionDraft = useCallback(() => {
    audio.current = null;
  }, []);

  return {
    isProcessing,
    processVideo,
    cancelTranscription: () => job.current?.abort(),
    clearTranscriptionDraft,
  };
}
