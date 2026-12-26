// ─── Fast captioned-video export (WebCodecs) ────────────────────────────────
// Decodes the source video frame by frame, draws the captions on each frame with the SAME
// engine the preview uses, hardware-encodes the result and carries the audio across.
// It is not tied to playback, so it runs faster than real time, is frame accurate, keeps the
// source frame rate and lets us pick quality and resolution.
//
// If anything about the browser can't do this (no WebCodecs, no encodable codec, audio that
// cannot be carried over) it throws, and the caller falls back to the canvas path.
// We never hand back a file that silently lost its sound.

import type { Segment, CaptionStyle, LowerThirdSpec } from '../types';
import { renderCaptions } from '../engine/render';
import { renderLowerThirds } from '../engine/lowerThirds';
import { renderOverlays, type VideoOverlaysConfig } from '../engine/overlays';
import { ensureFonts, ensureLowerThirdFonts } from '../engine/fonts';

export type ExportQuality = 'standard' | 'high' | 'max';
export type ExportFormat = 'mp4' | 'mov' | 'webm';

export interface ExportOptions {
  quality: ExportQuality;
  /** File type to write (default mp4). Transparent overlays are always WebM. */
  format?: ExportFormat;
  /** Output frames per second. Undefined keeps the source rate. */
  frameRate?: number;
  /** Cap the SHORT side of the output (e.g. 1080). 0 / undefined keeps the source size. */
  maxShortSide?: number;
  /** Optional file stream for direct-to-disk streaming in Chromium to eliminate RAM bloat. */
  fileStream?: WritableStream;
  lowerThirds?: LowerThirdSpec[];
  photoCache?: Map<string, HTMLImageElement>;
  /** When true, renders transparent overlay video (WebM VP9 alpha) for NLE track V2 */
  transparent?: boolean;
  overlaysConfig?: VideoOverlaysConfig;
  duration?: number;
}

export interface ExportProgress {
  /** 0–100 */
  pct: number;
  /** Seconds remaining, once enough has been processed to estimate. */
  etaSec?: number;
}

export class ExportUnsupportedError extends Error {}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Output size, optionally capped on the short side. Always even, as video codecs need. */
export function outputSize(srcW: number, srcH: number, maxShortSide = 0) {
  const scale = maxShortSide > 0 ? Math.min(1, maxShortSide / Math.min(srcW, srcH)) : 1;
  return { width: even(srcW * scale), height: even(srcH * scale) };
}

/** Everything drawn over the footage: captions, lower thirds and overlays. */
export function drawCaptionLayers(
  ctx: CanvasRenderingContext2D,
  time: number,
  segments: Segment[],
  style: CaptionStyle,
  layers: Pick<ExportOptions, 'lowerThirds' | 'photoCache' | 'overlaysConfig'> & {
    duration: number;
  },
) {
  const { width, height } = ctx.canvas;
  renderCaptions(ctx, width, height, time, segments, style);
  renderLowerThirds(ctx, width, height, time, layers.lowerThirds, layers.photoCache);
  if (layers.overlaysConfig) {
    renderOverlays(ctx, width, height, time, layers.duration, layers.overlaysConfig, segments);
  }
}

export function webCodecsSupported(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined';
}

/**
 * Pre-flight memory estimator based on video duration, dimensions, and target quality.
 * Flags scenarios above ~950MB that risk crashing browser tabs on mobile or low-RAM environments.
 * Also returns recommended quality/resolution to keep export safe.
 */
export function estimateExportMemory(
  durationSec: number,
  srcWidth: number,
  srcHeight: number,
  quality: ExportQuality,
  maxShortSide?: number,
): {
  estimatedBytes: number;
  isHighMemory: boolean;
  recommendedQuality: ExportQuality;
  recommendedResolution: 'original' | '1080';
} {
  const cap = maxShortSide ?? 0;
  const scale = cap > 0 ? Math.min(1, cap / Math.min(srcWidth, srcHeight)) : 1;
  const outW = srcWidth * scale;
  const outH = srcHeight * scale;
  const pixels = outW * outH;

  // Empirical target bitrates for H.264
  const pixelFactor = pixels / (1920 * 1080);
  const baseBitrate =
    quality === 'max' ? 16_000_000 : quality === 'standard' ? 3_500_000 : 8_000_000;
  const bitrate = baseBitrate * Math.max(0.2, pixelFactor);

  const estimatedBytes = Math.round((bitrate * durationSec) / 8);
  const isHighMemory = estimatedBytes > 950_000_000 || (pixels > 1920 * 1080 && durationSec > 180);

  // Recommend quality/resolution based on memory budget
  let recommendedQuality: ExportQuality;
  let recommendedResolution: 'original' | '1080';

  if (isHighMemory) {
    // If over 950MB or large pixels + long duration, downgrade
    recommendedQuality = 'standard';
    recommendedResolution = '1080';
  } else if (pixels > 1920 * 1080 && durationSec > 60) {
    // Large video but moderate duration - medium quality at 1080
    recommendedQuality = 'standard';
    recommendedResolution = '1080';
  } else {
    // Normal case - keep user's selection
    recommendedQuality = quality;
    recommendedResolution = maxShortSide ? '1080' : 'original';
  }

  return { estimatedBytes, isHighMemory, recommendedQuality, recommendedResolution };
}

/**
 * Hardware-accelerated frame-by-frame export via WebCodecs and mediabunny.
 * When `options.fileStream` is provided (e.g. from File System Access API), streams directly to disk.
 * Otherwise returns a standalone video Blob.
 */
export async function exportCaptionedVideo(
  file: File,
  segments: Segment[],
  style: CaptionStyle,
  options: ExportOptions,
  onProgress?: (p: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<Blob | null> {
  if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
  if (!webCodecsSupported())
    throw new ExportUnsupportedError('WebCodecs is not available in this browser.');

  await Promise.all([
    ensureFonts(style, segments.map((s) => s.text).join(' ')),
    ensureLowerThirdFonts(options.lowerThirds),
  ]);
  const mb = await import('mediabunny');

  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const vTrack = await input.getPrimaryVideoTrack();
    if (!vTrack) throw new ExportUnsupportedError('No video track found.');

    const srcW = await vTrack.getDisplayWidth();
    const srcH = await vTrack.getDisplayHeight();
    const { width: outW, height: outH } = outputSize(srcW, srcH, options.maxShortSide);

    const isTransparent = Boolean(options.transparent);

    // H.264 MP4 is what every social platform accepts. When transparent overlay is requested,
    // we use VP9 inside WebM to encode the 8-bit alpha channel.
    const canVp9 = await mb.canEncodeVideo('vp9', { width: outW, height: outH });
    const wantsWebm = isTransparent || options.format === 'webm';
    const useAvc = !wantsWebm && (await mb.canEncodeVideo('avc', { width: outW, height: outH }));

    if (isTransparent && !canVp9) {
      throw new ExportUnsupportedError(
        'Transparent WebM VP9 encoding is not available via WebCodecs. Falling back to canvas recorder.',
      );
    }
    if (!useAvc && !canVp9) throw new ExportUnsupportedError('No video encoder available.');
    // The name was already chosen in the save dialog, so the contents must match it.
    if (!useAvc && !wantsWebm && options.fileStream) {
      throw new ExportUnsupportedError('H.264 encoding is not available in this browser.');
    }

    // AAC is the safest audio codec inside an MP4; Opus is used for WebM transparent overlays
    const aacOk = !isTransparent && useAvc && (await mb.canEncodeAudio('aac'));
    const opusOk = !useAvc && (await mb.canEncodeAudio('opus'));

    const isStreaming = Boolean(options.fileStream);
    const target = isStreaming ? new mb.StreamTarget(options.fileStream!) : new mb.BufferTarget();

    const output = new mb.Output({
      format: !useAvc
        ? new mb.WebMOutputFormat()
        : options.format === 'mov'
          ? new mb.MovOutputFormat({ fastStart: isStreaming ? false : 'in-memory' })
          : new mb.Mp4OutputFormat({ fastStart: isStreaming ? false : 'in-memory' }),
      target,
    });

    const quality =
      options.quality === 'max'
        ? mb.QUALITY_VERY_HIGH
        : options.quality === 'standard'
          ? mb.QUALITY_MEDIUM
          : mb.QUALITY_HIGH;

    // Reusable canvas: alpha enabled for transparent overlays
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { alpha: isTransparent });
    if (!ctx) throw new ExportUnsupportedError('Canvas is not available.');

    const approxDuration =
      options.duration ?? (segments.length > 0 ? segments[segments.length - 1].end : 10);

    const conversion = await mb.Conversion.init({
      input,
      output,
      showWarnings: false,
      audio: aacOk ? { codec: 'aac' } : opusOk ? { codec: 'opus' } : undefined,
      video: {
        codec: isTransparent ? 'vp9' : useAvc ? 'avc' : 'vp9',
        quality,
        width: outW,
        height: outH,
        frameRate: options.frameRate,
        alpha: isTransparent ? 'keep' : 'discard',
        fit: 'contain',
        process: (sample) => {
          if (canvas.width !== sample.displayWidth || canvas.height !== sample.displayHeight) {
            canvas.width = sample.displayWidth;
            canvas.height = sample.displayHeight;
          }
          if (isTransparent) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
          } else {
            sample.draw(ctx, 0, 0);
          }
          drawCaptionLayers(ctx, sample.timestamp, segments, style, {
            ...options,
            duration: approxDuration,
          });
          return canvas;
        },
        processedWidth: outW,
        processedHeight: outH,
      },
    });

    if (!conversion.isValid)
      throw new ExportUnsupportedError('This video cannot be exported in this browser.');

    // The library drops tracks it cannot encode without failing. Losing the sound is not acceptable.
    const audioTracks = await input.getAudioTracks();
    const droppedAudio = conversion.discardedTracks.some(
      (d) => d.track.isAudioTrack() && d.reason !== 'discarded_by_user',
    );
    if (audioTracks.length > 0 && droppedAudio) {
      throw new ExportUnsupportedError('The audio could not be carried over in this browser.');
    }

    const started = performance.now();
    conversion.onProgress = (p) => {
      const elapsed = (performance.now() - started) / 1000;
      const etaSec = p > 0.04 ? Math.max(0, elapsed / p - elapsed) : undefined;
      onProgress?.({ pct: Math.min(99, p * 100), etaSec });
    };

    if (signal) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      signal.addEventListener(
        'abort',
        () => {
          void conversion.cancel();
          if (isStreaming && options.fileStream) {
            options.fileStream.abort().catch(() => {});
          }
        },
        { once: true },
      );
    }

    try {
      await conversion.execute();
    } catch (execErr: unknown) {
      if (signal?.aborted || (execErr instanceof DOMException && execErr.name === 'AbortError')) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      const msg = execErr instanceof Error ? execErr.message : String(execErr);
      if (/quota|memory|allocation|out of memory|ArrayBuffer/i.test(msg)) {
        throw new Error(
          'Out of memory during video encoding. Try selecting 1080p resolution or Standard quality.',
          { cause: execErr },
        );
      }
      if (/encode|encoder|codec/i.test(msg)) {
        throw new Error(
          `Video hardware encoding error: ${msg}. Try exporting with Standard quality or 1080p.`,
          { cause: execErr },
        );
      }
      throw execErr;
    }

    if (isStreaming && options.fileStream) {
      await options.fileStream.close().catch(() => {});
      onProgress?.({ pct: 100 });
      return null;
    }

    const buffer = (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
    if (!buffer) throw new Error('The encoder produced no data.');
    onProgress?.({ pct: 100 });
    const type = !useAvc
      ? 'video/webm'
      : options.format === 'mov'
        ? 'video/quicktime'
        : 'video/mp4';
    return new Blob([buffer], { type });
  } finally {
    input.dispose?.();
  }
}
