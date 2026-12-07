// ─── Audio extraction ────────────────────────────────────────────────────────
// Lightning-fast native Web Audio API (16kHz mono PCM/WAV).
// Decodes audio directly in-browser using AudioContext.decodeAudioData.
// Resamples to 16kHz mono and formats as a 16-bit PCM WAV Blob for speech-to-text.

/**
 * Gated test-only mock audio flag; strictly disabled in production builds.
 */
let __testAudioMockEnabled = false;

export function __setTestAudioMockEnabled(enabled: boolean): void {
  if (import.meta.env.PROD) return;
  __testAudioMockEnabled = enabled;
}

export function __isTestAudioMockEnabled(): boolean {
  return !import.meta.env.PROD && __testAudioMockEnabled;
}

if (typeof window !== 'undefined' && !import.meta.env.PROD) {
  (
    window as unknown as { __setTestAudioMockEnabled?: typeof __setTestAudioMockEnabled }
  ).__setTestAudioMockEnabled = __setTestAudioMockEnabled;
}

function createTestWavBlob(): Blob {
  const sampleRate = 16000;
  const numSamples = sampleRate; // 1 second
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, 'data');
  view.setUint32(40, numSamples * 2, true);
  for (let i = 0; i < numSamples; i++) {
    const s = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Ensures an AudioBuffer is resampled to exactly 16,000Hz mono.
 * Standards-compliant across all browsers (including Safari and Firefox which
 * frequently decode at 44.1kHz / 48kHz and ignore initial AudioContext sampleRate).
 */
async function resampleTo16kHzMono(audioBuffer: AudioBuffer): Promise<AudioBuffer> {
  const targetSampleRate = 16000;
  if (audioBuffer.sampleRate === targetSampleRate && audioBuffer.numberOfChannels === 1) {
    return audioBuffer;
  }

  const OfflineCtxClass =
    typeof window !== 'undefined'
      ? window.OfflineAudioContext ||
        (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
          .webkitOfflineAudioContext
      : undefined;

  if (!OfflineCtxClass) {
    return audioBuffer;
  }

  const targetLength = Math.max(
    1,
    Math.round((audioBuffer.length * targetSampleRate) / audioBuffer.sampleRate),
  );
  const offlineCtx = new OfflineCtxClass(1, targetLength, targetSampleRate);

  const source = offlineCtx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(offlineCtx.destination);
  source.start(0);

  return await offlineCtx.startRendering();
}

/**
 * Encodes an AudioBuffer into a 16-bit 16kHz mono WAV Blob suitable for speech-to-text.
 */
function audioBufferToWav(buffer: AudioBuffer): Blob {
  const sampleRate = buffer.sampleRate || 16000;
  const numChannels = 1;
  const bitDepth = 16;

  // Downmix to mono
  const length = buffer.length;
  const mono = new Float32Array(length);

  if (buffer.numberOfChannels === 1) {
    mono.set(buffer.getChannelData(0));
  } else {
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    for (let i = 0; i < length; i++) {
      mono[i] = (left[i] + right[i]) / 2;
    }
  }

  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = length * bytesPerSample;
  const bufferSize = 44 + dataSize;
  const arrayBuffer = new ArrayBuffer(bufferSize);
  const view = new DataView(arrayBuffer);

  // RIFF Chunk
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');

  // fmt sub-chunk
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // SubChunk1Size (16 for PCM)
  view.setUint16(20, 1, true); // AudioFormat (1 = PCM)
  view.setUint16(22, numChannels, true); // NumChannels
  view.setUint32(24, sampleRate, true); // SampleRate
  view.setUint32(28, byteRate, true); // ByteRate
  view.setUint16(32, blockAlign, true); // BlockAlign
  view.setUint16(34, bitDepth, true); // BitsPerSample

  // data sub-chunk
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  // Write PCM samples
  let offset = 44;
  for (let i = 0; i < length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, mono[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

function writeString(view: DataView, offset: number, string: string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

// Full-file Web Audio decoding is only used for smaller files.
const MAX_DIRECT_AUDIO_BYTES = 250 * 1024 * 1024;

async function extractLargeFileAudio(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<Blob> {
  const { Input, BlobSource, ALL_FORMATS, Output, BufferTarget, WavOutputFormat, Conversion } =
    await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const target = new BufferTarget();
    const output = new Output({ target, format: new WavOutputFormat() });
    const conversion = await Conversion.init({
      input,
      output,
      tracks: 'primary',
      video: { discard: true },
      audio: { codec: 'pcm-s16', numberOfChannels: 1, sampleRate: 16000 },
      trim: { start: 0 },
      showWarnings: false,
    });
    if (!conversion.isValid) {
      throw new Error('No compatible audio track was found.');
    }
    if (onProgress) conversion.onProgress = (progress) => onProgress(progress * 100);
    await conversion.execute();
    if (!target.buffer || target.buffer.byteLength <= 44) {
      throw new Error('The audio track was empty.');
    }
    onProgress?.(100);
    return new Blob([target.buffer], { type: 'audio/wav' });
  } finally {
    input.dispose();
  }
}

/**
 * Extracts audio track from video file directly in-browser using Web Audio API.
 * Resamples to 16kHz mono 16-bit PCM WAV for speech-to-text.
 *
 * Strict behavior:
 * - On decode failure, surfaces the user-facing error (never returns silent/empty/synthetic audio).
 * - No arbitrary decode timeouts (allows natural browser decode completion).
 * - Large inputs are read in slices, decoding only the audio track.
 * - Test mock stand-ins are strictly gated behind __testAudioMockEnabled (false in PROD).
 */
export async function extractAudio(
  videoFile: File,
  onProgress?: (pct: number) => void,
): Promise<Blob> {
  if (videoFile.size > MAX_DIRECT_AUDIO_BYTES) {
    try {
      return await extractLargeFileAudio(videoFile, onProgress);
    } catch (error) {
      throw new Error(
        'This browser could not read the audio track of this large file. Try an MP4 with AAC audio or import an audio-only file.',
        { cause: error },
      );
    }
  }

  const AudioCtxClass =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtxClass) {
    if (__isTestAudioMockEnabled()) {
      onProgress?.(100);
      return createTestWavBlob();
    }
    throw new Error('Web Audio API (AudioContext) is not supported in this environment.');
  }

  const audioCtx = new AudioCtxClass();

  try {
    onProgress?.(25);
    const arrayBuffer = await videoFile.arrayBuffer();
    onProgress?.(50);

    // Decode audio directly without arbitrary short timeout or silent-fallback
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    onProgress?.(75);

    const normalizedBuffer = await resampleTo16kHzMono(audioBuffer);
    const wavBlob = audioBufferToWav(normalizedBuffer);
    onProgress?.(100);
    return wavBlob;
  } catch (err) {
    if (__isTestAudioMockEnabled()) {
      onProgress?.(100);
      return createTestWavBlob();
    }
    console.error('Audio extraction failed:', err);
    throw new Error(
      'Could not decode audio from this video file. Ensure the video contains an uncorrupted audio track.',
      { cause: err },
    );
  } finally {
    audioCtx.close().catch(() => {});
  }
}
