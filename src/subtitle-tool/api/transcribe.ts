import { supabase } from '../../account/client';
import { readDictionary } from '../../account/preferences';
// ─── Epic Hertz Studio Cloud AI Client ──────────────────────────────────────
// Routes audio through the serverless proxy (/api/transcribe).
// Long audio is split at natural pauses into upload-sized chunks, transcribed
// two at a time, then stitched back onto one timeline.
// Zero configuration and no API key UI for visitors.

import type { Segment, SpokenLanguage, ScriptOutput } from '../types';
import {
  splitWavForUpload,
  trimWavStart,
  shiftSegments,
  mergeSegments,
  type AudioChunk,
} from '../utils/splitAudio';

const CONCURRENCY = 2;
const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 70_000;
const MAX_WAIT_MS = 65_000; // never sit on a Retry-After longer than a minute

const NO_SPEECH_MESSAGE =
  'No speech detected in audio. Please try a video with clear spoken dialogue.';

/** Seconds a signed-out visitor may caption for free, or 0 when the trial is off. */
export async function fetchGuestTrialSeconds(signal?: AbortSignal): Promise<number> {
  try {
    const response = await fetch(getProxyEndpoint(), { signal });
    if (!response.ok) return 0;
    const { guestTrialSeconds } = (await response.json()) as { guestTrialSeconds?: number };
    return Number.isFinite(guestTrialSeconds) ? Math.max(0, guestTrialSeconds!) : 0;
  } catch {
    return 0;
  }
}

function getProxyEndpoint(): string {
  if (typeof window === 'undefined') return '/api/transcribe';
  const hostname = window.location.hostname;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.includes('vercel.app')) {
    return '/api/transcribe';
  }
  // External or GitHub Pages domain fallback to Vercel serverless proxy
  return 'https://epic-hertz-studio.vercel.app/api/transcribe';
}

export interface TranscribeOptions {
  spokenLanguage?: SpokenLanguage;
  scriptOutput?: ScriptOutput;
  languageCode?: string;
  signal?: AbortSignal;
  projectTerms?: string[];
  /** Signed-out free trial: caption only this many opening seconds. */
  guestTrialSeconds?: number;
  onStatus?: (msg: string) => void;
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

const checkpoints = new WeakMap<
  Blob,
  { key: string; chunks: AudioChunk[]; results: (Segment[] | null)[] }
>();

class NoSpeechError extends Error {}

interface ChunkResponse {
  segments?: Segment[];
  error?: string;
}

/** POST one chunk, retrying transient failures (rate limit, overload, network). */
async function postChunk(
  url: string,
  headers: Record<string, string>,
  blob: Blob,
  signal?: AbortSignal,
): Promise<Segment[]> {
  let lastMessage = 'Transcription failed.';

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers,
        body: blob,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (netErr) {
      signal?.throwIfAborted();
      lastMessage = `Network connection error: ${netErr instanceof Error ? netErr.message : String(netErr)}. Please check your internet connection and try again.`;
      if (attempt < MAX_ATTEMPTS) {
        await sleep(1500 * attempt, signal);
        continue;
      }
      throw new Error(lastMessage, { cause: netErr });
    }

    let data: ChunkResponse = {};
    try {
      data = (await res.json()) as ChunkResponse;
    } catch {
      /* non-JSON body (e.g. platform error page) — handled by status below */
    }

    if (res.ok) {
      if (!Array.isArray(data.segments))
        throw new Error(`Server returned unexpected response format (HTTP ${res.status}).`);
      return data.segments;
    }

    lastMessage =
      data.error ||
      `Transcription service is currently busy (HTTP ${res.status}). Please try again in a moment.`;

    if (
      res.status === 401 &&
      !supabase &&
      typeof window !== 'undefined' &&
      window.location.hostname === 'saikrishna-bethamcharla.github.io'
    ) {
      throw new Error('Open Epic Hertz at epic-hertz-studio.vercel.app and sign in to transcribe.');
    }

    // A silent stretch is not a failure — the other chunks may still have speech.
    if (res.status === 422) throw new NoSpeechError(lastMessage);

    const retryAfter = Number(res.headers.get('Retry-After'));
    const retryable =
      (res.status === 429 && retryAfter > 0) ||
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504;
    if (retryable && attempt < MAX_ATTEMPTS) {
      const waitMs =
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * attempt;
      // Daily-quota 429s carry no short Retry-After; don't make the user wait for those.
      if (waitMs <= MAX_WAIT_MS) {
        await sleep(waitMs + 250, signal);
        continue;
      }
    }
    const requestId = res.headers.get('X-Studio-Request-Id');
    throw new Error(requestId ? `${lastMessage} Reference: ${requestId}` : lastMessage);
  }

  throw new Error(lastMessage);
}

/**
 * Main transcription entrypoint.
 * Sends audio to Epic Hertz Cloud AI.
 */
export async function transcribeAudio(
  audioBlob: Blob,
  options: TranscribeOptions = {},
): Promise<Segment[]> {
  const { spokenLanguage = 'auto', scriptOutput = 'romanized', onStatus, signal } = options;

  onStatus?.('Connecting to Studio Cloud AI…');

  const endpoint = getProxyEndpoint();
  const url = `${endpoint}?spokenLanguage=${encodeURIComponent(spokenLanguage)}&scriptOutput=${encodeURIComponent(scriptOutput)}`;

  const headers: Record<string, string> = {
    'Content-Type': audioBlob.type || 'audio/wav',
    'x-spoken-language': spokenLanguage,
    'x-script-output': scriptOutput,
  };

  let accountId: string | undefined;
  if (supabase) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session) {
      accountId = session.user.id;
      headers.Authorization = `Bearer ${session.access_token}`;
    } else if (options.guestTrialSeconds) {
      headers['x-guest-trial'] = '1';
    } else {
      throw new Error('Sign in to transcribe your own videos.');
    }
  }

  const terms: string[] = [];
  for (const term of new Set([...(options.projectTerms ?? []), ...readDictionary()])) {
    if (!/^[\p{L}\p{M}\p{N} .&'’+-]{1,60}$/u.test(term)) continue;
    if (terms.length === 30 || encodeURIComponent(JSON.stringify([...terms, term])).length > 3500)
      break;
    terms.push(term);
  }
  if (terms.length) headers['x-caption-dictionary'] = encodeURIComponent(JSON.stringify(terms));

  const key = JSON.stringify([url, accountId, terms]);
  let checkpoint = checkpoints.get(audioBlob);
  if (checkpoint?.key !== key) {
    const chunks = headers['x-guest-trial']
      ? [await trimWavStart(audioBlob, options.guestTrialSeconds!)]
      : await splitWavForUpload(audioBlob);
    signal?.throwIfAborted();
    checkpoint = { key, chunks, results: new Array<Segment[] | null>(chunks.length).fill(null) };
    checkpoints.set(audioBlob, checkpoint);
  }
  const { chunks, results } = checkpoint;
  const total = chunks.length;
  const totalSeconds = chunks.reduce((sum, chunk) => sum + chunk.durationSec, 0);
  let processedSeconds = chunks.reduce(
    (sum, chunk, i) => sum + (results[i] ? chunk.durationSec : 0),
    0,
  );
  let next = 0;
  let finished = results.filter(Boolean).length;
  let failure: Error | null = null;

  const worker = async () => {
    while (!failure && !signal?.aborted) {
      const i = next++;
      if (i >= total) return;
      if (results[i] !== null) continue;
      try {
        onStatus?.(
          total > 1
            ? `Transcribing audio… ${finished} of ${total} parts complete${totalSeconds ? ` · ${Math.round((processedSeconds / totalSeconds) * 100)}%` : ''}`
            : 'Generating synced subtitles…',
        );
        const segs = await postChunk(url, headers, chunks[i].blob, signal);
        results[i] = shiftSegments(segs, chunks[i].offsetSec);
      } catch (err) {
        if (err instanceof NoSpeechError) {
          results[i] = []; // silent part
        } else {
          failure = err instanceof Error ? err : new Error(String(err));
          return;
        }
      }
      finished++;
      processedSeconds += chunks[i].durationSec;
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, worker));
  signal?.throwIfAborted();
  if (failure) throw failure;
  checkpoints.delete(audioBlob);

  onStatus?.('Finalizing caption timeline…');
  const merged = mergeSegments(results.map((r) => r ?? []));
  if (merged.length === 0) throw new Error(NO_SPEECH_MESSAGE);

  return merged;
}
