// ─── Transparent ProRes 4444 export (Windows app only) ──────────────────────
// Draws only the caption layers, one exact frame at a time, and hands the raw pixels to FFmpeg
// in the desktop app. Premiere, After Effects and Resolve open the result directly.
// The file has no sound on purpose: it sits above footage that already has it.

import type { Segment, CaptionStyle } from '../types';
import type { EpicDesktop } from '../desktopApp';
import { ensureFonts, ensureLowerThirdFonts } from '../engine/fonts';
import {
  drawCaptionLayers,
  outputSize,
  type ExportOptions,
  type ExportProgress,
} from './exportVideo';

const RATES: [num: number, den: number][] = [
  [24000, 1001],
  [24, 1],
  [25, 1],
  [30000, 1001],
  [30, 1],
  [50, 1],
  [60000, 1001],
  [60, 1],
];

/** Editing apps expect a standard rate, and phone videos are often slightly off one. */
export function nearestRate(fps: number): [num: number, den: number] {
  return RATES.reduce((best, rate) =>
    Math.abs(rate[0] / rate[1] - fps) < Math.abs(best[0] / best[1] - fps) ? rate : best,
  );
}

async function readSource(file: File) {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('No video track found.');
    return {
      width: await track.getDisplayWidth(),
      height: await track.getDisplayHeight(),
      duration: await track.computeDuration(),
      fps: (await track.computePacketStats(300)).averagePacketRate,
    };
  } finally {
    input.dispose?.();
  }
}

/** Returns the saved file's path, or null when the user closed the save dialog. */
export async function exportProresOverlay(
  desktop: EpicDesktop,
  file: File,
  segments: Segment[],
  style: CaptionStyle,
  options: Pick<
    ExportOptions,
    'frameRate' | 'maxShortSide' | 'lowerThirds' | 'photoCache' | 'overlaysConfig'
  > & { suggestedName: string },
  onProgress?: (p: ExportProgress) => void,
  signal?: AbortSignal,
  /** Called once the user has chosen where to save. */
  onStart?: () => AbortSignal | void,
): Promise<string | null> {
  const source = await readSource(file);
  const { width, height } = outputSize(source.width, source.height, options.maxShortSide);
  const [num, den] = nearestRate(options.frameRate ?? source.fps);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available.');

  const id = await desktop.startProres({
    suggestedName: options.suggestedName,
    width,
    height,
    fps: `${num}/${den}`,
  });
  if (!id) return null;
  const stop = onStart?.() || signal;

  try {
    await Promise.all([
      ensureFonts(style, segments.map((s) => s.text).join(' ')),
      ensureLowerThirdFonts(options.lowerThirds),
    ]);
    const total = Math.max(1, Math.round((source.duration * num) / den));
    const started = performance.now();
    for (let i = 0; i < total; i++) {
      stop?.throwIfAborted();
      ctx.clearRect(0, 0, width, height);
      drawCaptionLayers(ctx, (i * den) / num, segments, style, {
        ...options,
        duration: source.duration,
      });
      await desktop.writeProresFrame(id, ctx.getImageData(0, 0, width, height).data.buffer);
      const done = (i + 1) / total;
      const elapsed = (performance.now() - started) / 1000;
      onProgress?.({
        pct: Math.min(99, done * 100),
        etaSec: done > 0.04 ? elapsed / done - elapsed : undefined,
      });
    }
    stop?.throwIfAborted();
    const path = await desktop.finishProres(id);
    onProgress?.({ pct: 100 });
    return path;
  } catch (err) {
    await desktop.cancelProres(id).catch(() => {});
    throw err;
  }
}
