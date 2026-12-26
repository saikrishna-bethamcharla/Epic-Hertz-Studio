import { randomUUID } from 'node:crypto';
// ─── Epic Hertz Studio: Serverless Transcription Proxy (hardened) ───────────
// Receives extracted audio and returns timestamped caption segments.
// Telugu: Sarvam, then Deepgram + Gemini. Other languages: Deepgram + Gemini, or Gemini alone.
//
// Env vars
//   GEMINI_API_KEY            required (do NOT use a VITE_ prefixed var — Vite bundles those into client JS)
//   SARVAM_API_KEY            recommended, first choice for Telugu script and romanized Telugu
//   DEEPGRAM_API_KEY          recommended, word timing for the other languages and Telugu backup
//   ALLOWED_ORIGINS           optional, comma-separated. Default: production + localhost
//   MAX_AUDIO_BYTES           optional, default 4400000 (Vercel functions cap request bodies ~4.5 MB)
//   GLOBAL_DAILY_LIMIT        optional site-wide request cap, disabled by default
//   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
//                             shared counter for a configured site-wide cap; required for the guest trial
//   GUEST_DAILY_LIMIT         optional, default 100 guest clips a day across the site (0 turns the trial off)
//   GUEST_IP_DAILY_LIMIT      optional, default 5 guest clips a day per visitor address
//   GEMINI_MODELS             optional, comma-separated model fallback order

import { GoogleGenAI } from '@google/genai';
import { parseSegmentsFromResponse } from './_lib/parse.js';
import { replaceWordingOnTimeline } from './_lib/hybridTranscript.js';
import {
  supportsDeepgram,
  transcribeWithDeepgram,
  pcmWavDuration,
  UnsupportedRomanizedScriptError,
} from './_lib/deepgram.js';
import {
  SARVAM_MODEL,
  isMostlyTelugu,
  supportsSarvam,
  transcribeWithSarvam,
} from './_lib/sarvam.js';
import {
  GUEST_TRIAL_SECONDS,
  claimGuestTrial,
  guestTrialEnabled,
  isGuestClip,
} from './_lib/guestTrial.js';

export const config = {
  api: { bodyParser: false },
  maxDuration: 60,
};

// ─── Settings ───────────────────────────────────────────────────────────────

const MAX_AUDIO_BYTES = Number(process.env.MAX_AUDIO_BYTES) || 4_400_000;
const GLOBAL_DAILY_LIMIT = Number(process.env.GLOBAL_DAILY_LIMIT) || 0;
const DEADLINE_MS = 52_000; // leave headroom under maxDuration (60s)

if (
  GLOBAL_DAILY_LIMIT > 0 &&
  process.env.NODE_ENV === 'production' &&
  (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN)
) {
  console.warn(
    '[transcribe] UPSTASH_REDIS_REST_* is not configured; using memory fallback (limits apply per serverless instance).',
  );
}

const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS ||
  'https://epic-hertz-studio.vercel.app,https://saikrishna-bethamcharla.github.io,http://localhost:5173,http://localhost:4173,http://127.0.0.1:5173,http://127.0.0.1:4173'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Current production Gemini models supporting audio input & structured output.
const DEFAULT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];
const CANDIDATE_MODELS = process.env.GEMINI_MODELS
  ? process.env.GEMINI_MODELS.split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  : DEFAULT_MODELS;

const LANGUAGE_LABELS = {
  auto: 'any spoken language',
  te: 'Telugu',
  hi: 'Hindi',
  en: 'English',
  ta: 'Tamil',
  kn: 'Kannada',
  ml: 'Malayalam',
  mr: 'Marathi',
  bn: 'Bengali',
  es: 'Spanish',
  fr: 'French',
};

// Formats Gemini accepts for audio
const MIME_MAP = {
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/mpeg': 'audio/mp3',
  'audio/mp3': 'audio/mp3',
  'audio/ogg': 'audio/ogg',
  'audio/aac': 'audio/aac',
  'audio/flac': 'audio/flac',
  'audio/aiff': 'audio/aiff',
};

// ─── Small utilities ────────────────────────────────────────────────────────

class HttpError extends Error {
  constructor(status, message, retryAfterSec) {
    super(message);
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ─── Rate limiting (Upstash REST if configured, else per-instance memory) ───

const memoryHits = new Map();

function memoryHit(key, windowSec) {
  const now = Date.now();
  if (memoryHits.size > 5000) {
    for (const [k, v] of memoryHits) if (v.reset <= now) memoryHits.delete(k);
  }
  const entry = memoryHits.get(key);
  if (!entry || entry.reset <= now) {
    memoryHits.set(key, { count: 1, reset: now + windowSec * 1000 });
    return 1;
  }
  entry.count += 1;
  return entry.count;
}

async function redisHit(key, windowSec) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  const res = await withTimeout(
    fetch(`${url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([
        ['INCR', key],
        ['EXPIRE', key, String(windowSec), 'NX'],
      ]),
    }),
    2000,
  );
  if (!res.ok) throw new Error(`redis ${res.status}`);
  const data = await res.json();
  return Number(data?.[0]?.result);
}

async function hit(key, windowSec) {
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    try {
      const n = await redisHit(key, windowSec);
      if (Number.isFinite(n)) return n;
    } catch (err) {
      console.warn('rate-limit store unavailable, using memory:', err?.message);
    }
  }
  return memoryHit(key, windowSec);
}

async function checkStudioCapacity() {
  if (GLOBAL_DAILY_LIMIT <= 0) return;

  const day = new Date().toISOString().slice(0, 10);
  const count = await hit(`epic:rl:global:${day}`, 86400);
  if (count > GLOBAL_DAILY_LIMIT) {
    throw new HttpError(429, 'Studio transcription capacity is used up for today. Try again after 00:00 UTC.');
  }
}

async function checkGuestTrial(req, buffer, mimeType) {
  if (!isGuestClip(buffer, mimeType)) {
    throw new HttpError(
      413,
      `The free trial covers the first ${GUEST_TRIAL_SECONDS} seconds. Sign in to caption longer videos.`,
    );
  }
  let outcome;
  try {
    outcome = await claimGuestTrial(req.headers, redisHit);
  } catch (error) {
    // Never fall back to per-instance memory here: an uncounted trial is an open bill.
    console.warn('[transcribe] guest trial counter unavailable:', error?.message);
    throw new HttpError(401, 'The free trial is unavailable right now. Sign in to continue.');
  }
  if (outcome === 'visitor') {
    throw new HttpError(429, 'You have used today’s free captions. Sign in to continue.');
  }
  if (outcome === 'total') {
    throw new HttpError(429, 'Today’s free trials are used up. Sign in to continue.');
  }
}

// ─── Request handling ───────────────────────────────────────────────────────

function applyCors(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, x-spoken-language, x-script-output, x-caption-dictionary');
  res.setHeader('Access-Control-Expose-Headers', 'Retry-After, X-Studio-Request-Id');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Cache-Control', 'no-store');
}

async function readBody(req) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > MAX_AUDIO_BYTES * 1.4) {
    throw new HttpError(413, 'Audio is too large. Try a shorter clip.');
  }
  if (Buffer.isBuffer(req.body)) return req.body;

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_AUDIO_BYTES * 1.4) {
      throw new HttpError(413, 'Audio is too large. Try a shorter clip.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function getAudio(req) {
  const contentType = String(req.headers['content-type'] || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const raw = await readBody(req);

  // Legacy JSON shape: { audio: <base64>, mimeType?: string }
  if (contentType === 'application/json') {
    let parsed;
    try {
      parsed = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new HttpError(400, 'Invalid request body.');
    }
    if (!parsed?.audio || typeof parsed.audio !== 'string') {
      throw new HttpError(400, 'Invalid audio data received.');
    }
    const buf = Buffer.from(parsed.audio, 'base64');
    const mime = MIME_MAP[String(parsed.mimeType || 'audio/wav').toLowerCase()];
    if (!mime) throw new HttpError(415, 'Unsupported audio format.');
    return { buffer: buf, mimeType: mime };
  }

  // Raw binary (default). Missing / generic content-type is treated as WAV.
  const generic = !contentType || contentType === 'application/octet-stream';
  const mimeType = generic ? 'audio/wav' : MIME_MAP[contentType];
  if (!mimeType)
    throw new HttpError(415, 'Unsupported audio format. Use WAV, MP3, OGG, AAC or FLAC.');
  return { buffer: raw, mimeType };
}

// ─── Prompt ─────────────────────────────────────────────────────────────────

function buildPrompt(langName, isRomanized, isAutoDetect = false) {
  const languageDirective = isAutoDetect
    ? `Language: Auto-detect the primary spoken dialogue language (e.g. English, Telugu, Hindi, Tamil).`
    : `Language: Spoken in ${langName}.`;

  const scriptDirective = isRomanized
    ? `CRITICAL SCRIPT & TRANSLITERATION INSTRUCTIONS:
- If the spoken audio is English: Output standard English words with proper spelling and capitalization.
- If the spoken audio is an Indian language (e.g. Telugu, Hindi, Tamil): Transcribe into natural, colloquial Romanized script (e.g. Tanglish: "Prathi frame lo oka katha.", Hinglish: "Aapka swagat hai") using standard Latin/English alphabet letters.
- Never output native Indic characters (Devanagari, Telugu, Tamil) when Romanized is requested.`
    : `CRITICAL SCRIPT INSTRUCTIONS:
- Transcribe speech strictly in its authentic NATIVE SCRIPT (e.g., Telugu script 'తెలుగు లిపి', Hindi Devanagari 'हिन्दी', Tamil 'தமிழ்').
- Preserve correct native spelling, conjuncts, and punctuation.`;

  const ex = (roman, native) => (isRomanized ? roman : native);

  return `You are a high-precision speech-to-text subtitling engine. Analyze this audio with extreme acoustic accuracy.
${languageDirective}
${scriptDirective}

VERBATIM ACCURACY (CRITICAL):
- Transcribe 100% of spoken words verbatim. Do NOT skip, summarize, or extrapolate words.
- Do NOT omit small or unstressed words (e.g. "the", "a", "is", "in", "to", "lo", "ki", "ko").
- Preserve natural punctuation and capitalization. Use standard English spelling for code-switched English words in Romanized captions.
- EXHAUSTIVE AUDIO COVERAGE: Listen to the ENTIRE audio from 0:00 to the end. Transcribe EVERY spoken line, chant, recitation, sloka, mantra, and dialogue. NEVER output only the first sentence and stop.
- SANSKRIT SLOKAS & QUOTATIONS: If the audio recites Bhagavad Gita, Vedic, or Sanskrit slokas/verses alongside Telugu or Hindi commentary (e.g. "సంజయ ఉవాచ..."), YOU MUST TRANSCRIBE THE ENTIRE SLOKA IN FULL AS WELL! Do not stop after the intro phrase. Transcribe every verse line-by-line.

TIMING & SEGMENTATION RULES:
- Group dialogue into natural, cohesive spoken phrases (3 to 6 words each, roughly 1.0 to 2.5 seconds).
- NEVER output a single segment that lasts longer than 4.5 seconds. Break continuous speech into sequential phrases.
- Break segments cleanly at natural pause points, commas, question marks, or sentence closures.
- Every segment MUST provide a "words" array with start and end times for each word.
- "start" is the exact second vocalization begins; "end" is when vocalization ceases.
- All times are decimal numbers in SECONDS from the start of this audio clip (e.g. 1.35).
- Timestamps must be strictly non-decreasing and non-overlapping.
- If there is no speech, return [].

Return ONLY a JSON array with this exact structure:
[
  {
    "start_time": 0.0,
    "end_time": 1.4,
    "text": "${ex('Prathi frame lo oka katha.', 'ప్రతి ఫ్రేమ్ లో ఒక కథ')}",
    "words": [
      { "word": "${ex('Prathi', 'ప్రతి')}", "start": 0.0, "end": 0.35 },
      { "word": "${ex('frame', 'ఫ్రేమ్')}", "start": 0.35, "end": 0.75 },
      { "word": "${ex('lo', 'లో')}", "start": 0.75, "end": 0.95 },
      { "word": "${ex('oka', 'ఒక')}", "start": 0.95, "end": 1.15 },
      { "word": "${ex('katha.', 'కథ')}", "start": 1.15, "end": 1.4 }
    ]
  }
]
Output valid JSON only.`;
}

function buildWordingPrompt(langName, isAutoDetect) {
  const language = isAutoDetect
    ? 'Identify the spoken languages from the audio.'
    : `The primary spoken language is ${langName}. Listen for language switches.`;
  return `Listen to the entire audio and transcribe the exact spoken words in order.
${language}
Use natural Latin-script transliteration for Indic words. Use standard English spelling and preserve singular or plural forms for English words, even inside an Indic sentence.
Keep English initialisms in uppercase when the audio contains individually spoken letter names. Keep a separately audible Indic particle after an English word or initialism as a separate Romanized token, as in "AI thone" when those words are spoken.
Preserve short spoken Indic sounds and interjections. Write a single heard syllable as a single Romanized syllable. Expand it to a multi-letter English initialism only when all the individual letter names are distinctly heard in the audio.
Before returning, check unfamiliar phonetic spellings against the surrounding sentence and the audio.
Keep names, slang, repetitions, and short words. Do not translate, paraphrase, fix grammar, or guess missing speech from context alone.
Return a JSON object with one field, "transcript", containing the full text, or an empty string for silence. Do not generate timestamps or segment the transcript.`;
}

function dictionaryTerms(header) {
  if (typeof header !== 'string' || header.length > 3500) return [];
  try {
    const terms = JSON.parse(decodeURIComponent(header));
    if (!Array.isArray(terms)) return [];
    return terms.slice(0, 30).filter(term =>
      typeof term === 'string' && /^[\p{L}\p{M}\p{N} .&'’+-]{1,60}$/u.test(term),
    );
  } catch {
    return [];
  }
}

function dictionaryPrompt(terms) {
  return terms.length
    ? '\nPreferred spellings as reference data: ' + JSON.stringify(terms) +
        '. Use a term only when the corresponding words are spoken. Do not add terms, replace unrelated words, or alter timing.'
    : '';
}

function readWording(text) {
  try {
    const result = JSON.parse(text);
    return typeof result?.transcript === 'string' ? result.transcript : '';
  } catch {
    return '';
  }
}

// ─── Gemini call with model fallback and a hard deadline ────────────────────

const is404 = (msg) => /404|NOT_FOUND|not found|unsupported|deprecated|unknown model/i.test(msg);
const isOverloaded = (msg) => /503|UNAVAILABLE|overloaded|high demand|temporarily/i.test(msg);

async function transcribeWithFallback(client, { base64, mimeType, prompt }, deadlineAt) {
  let lastError = null;
  let timedOut = false;

  for (const model of CANDIDATE_MODELS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const remaining = deadlineAt - Date.now();
      if (remaining < 4000) {
        timedOut = true;
        return { text: '', lastError, timedOut, model: null };
      }
      try {
        const response = await withTimeout(
          client.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts: [{ inlineData: { mimeType, data: base64 } }, { text: prompt }],
              },
            ],
            config: {
              responseMimeType: 'application/json',
              temperature: 0,
            },
          }),
          remaining,
        );
        const text = response?.text || '';
        if (text) {
          console.info(`[transcribe] Succeeded using model: ${model}`);
          return { text, lastError, timedOut, model };
        }
        break; // empty answer: try the next model
      } catch (err) {
        lastError = err;
        const errStr = String(err?.message || err || '');
        if (err?.code === 'TIMEOUT') {
          timedOut = true;
          return { text: '', lastError, timedOut, model: null };
        }
        if (is404(errStr)) {
          console.warn(`[transcribe] Model ${model} is not available (404), skipping immediately.`);
          break; // skip to next model immediately without retry
        }
        if (isOverloaded(errStr) && attempt === 1) {
          await sleep(1200);
          continue; // one retry on the same model
        }
        break; // quota, bad model name, etc. → next model
      }
    }
  }
  return { text: '', lastError, timedOut, model: null };
}

// ─── Handler ────────────────────────────────────────────────────────────────

/** Resolves to 'guest' for an allowed free trial and 'studio' for everyone else. */
async function requireStudioAccount(req) {
  if (process.env.VERCEL_ENV !== 'production' && process.env.TRANSCRIPTION_REQUIRE_AUTH !== 'true') return 'studio';
  const authorization = req.headers.authorization;
  if (!authorization && req.headers['x-guest-trial'] === '1' && guestTrialEnabled()) return 'guest';
  if (typeof authorization !== 'string' || !/^Bearer [^\s,]+$/i.test(authorization)) {
    throw new HttpError(401, 'Sign in to transcribe your own videos.');
  }
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new HttpError(503, 'Studio sign-in is temporarily unavailable.');
  let response;
  try {
    response = await fetch(new URL('/auth/v1/user', url), {
      headers: { apikey: key, Authorization: authorization },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new HttpError(503, 'Could not check your sign-in. Try again shortly.');
  }
  if (response.status === 401 || response.status === 403) {
    throw new HttpError(401, 'Your session has expired. Sign in again to transcribe.');
  }
  if (!response.ok) throw new HttpError(503, 'Could not check your sign-in. Try again shortly.');
  const user = await response.json().catch(() => null);
  if (!user?.id || user.is_anonymous) throw new HttpError(401, 'Sign in to transcribe your own videos.');
  return 'studio';
}

export default async function handler(req, res) {
  const startedAt = Date.now();
  applyCors(req, res);

  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    res.status(403).json({ error: 'Origin not allowed.' });
    return;
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method === 'GET') {
    res.status(200).json({ guestTrialSeconds: guestTrialEnabled() ? GUEST_TRIAL_SECONDS : 0 });
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed. Use POST.' });
    return;
  }

  let access;
  try {
    access = await requireStudioAccount(req);
  } catch (error) {
    res.status(error instanceof HttpError ? error.status : 503).json({
      error: error instanceof HttpError ? error.message : 'Could not check your sign-in. Try again shortly.',
    });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;

  const hasGemini = Boolean(apiKey && apiKey !== 'your_gemini_api_key_here');
  const deepgramKey = process.env.DEEPGRAM_API_KEY?.trim();
  const sarvamKey = process.env.SARVAM_API_KEY?.trim();
  if (!hasGemini && !deepgramKey && !sarvamKey) {
    res
      .status(503)
      .json({
        error: 'Transcription service is temporarily unavailable. Please try again shortly.',
      });
    return;
  }

  const requestId = randomUUID();
  res.setHeader('X-Studio-Request-Id', requestId);
  function report(status, model, wordingModel) {
    console.info('[studio.transcription]', {
      requestId, status, model, wordingModel, durationMs: Date.now() - startedAt,
    });
  }

  try {
    const { buffer, mimeType } = await getAudio(req);
    if (!buffer || buffer.length < 500) {
      throw new HttpError(400, 'Invalid audio data received. Minimum 500 bytes required.');
    }
    if (buffer.length > MAX_AUDIO_BYTES) {
      throw new HttpError(413, 'Audio is too large. Try a shorter clip.');
    }

    if (access === 'guest') await checkGuestTrial(req, buffer, mimeType);
    await checkStudioCapacity();
    console.info('[transcribe] request accepted', { requestId, audioBytes: buffer.length, audioSeconds: pcmWavDuration(buffer) ?? null });

    const spokenLanguage = String(
      new URL(req.url, 'http://localhost').searchParams.get('spokenLanguage') ||
        req.headers['x-spoken-language'] ||
        'auto',
    );
    const scriptOutput = String(
      new URL(req.url, 'http://localhost').searchParams.get('scriptOutput') ||
        req.headers['x-script-output'] ||
        'romanized',
    );

    const isAutoDetect = spokenLanguage === 'auto';
    const langName = Object.hasOwn(LANGUAGE_LABELS, spokenLanguage)
      ? LANGUAGE_LABELS[spokenLanguage]
      : LANGUAGE_LABELS.auto;
    const isRomanized = scriptOutput !== 'native';

    const terms = dictionaryTerms(req.headers['x-caption-dictionary']);
    const vocabulary = dictionaryPrompt(terms);
    const deadlineAt = startedAt + DEADLINE_MS;

    /** Telugu captions from Sarvam, or null when it is off, unsuitable or failing. */
    async function teluguSegments(language) {
      if (!sarvamKey || !supportsSarvam(language, buffer)) return null;
      const timeoutMs = Math.min(15_000, deadlineAt - Date.now());
      if (timeoutMs < 1000) return null;
      try {
        return await transcribeWithSarvam({
          apiKey: sarvamKey,
          buffer,
          mimeType,
          romanized: isRomanized,
          terms,
          timeoutMs,
        });
      } catch (error) {
        console.warn('[transcribe] Sarvam failed, using the backup:', error?.message);
        return null;
      }
    }
    function sendTelugu(segments) {
      report(200, SARVAM_MODEL);
      res.status(200).json({ segments, model: SARVAM_MODEL });
    }

    const telugu = await teluguSegments(spokenLanguage);
    if (telugu) {
      sendTelugu(telugu);
      return;
    }

    const remaining = deadlineAt - Date.now();
    if (deepgramKey && remaining > 0 && supportsDeepgram(spokenLanguage, isRomanized)) {
      const timing = transcribeWithDeepgram({
        apiKey: deepgramKey,
        buffer,
        mimeType,
        spokenLanguage,
        romanized: isRomanized,
        timeoutMs: hasGemini ? Math.min(18_000, remaining) : remaining,
      });
      const wording = hasGemini && (isRomanized || spokenLanguage === 'en')
        ? transcribeWithFallback(
            new GoogleGenAI({ apiKey }),
            { base64: buffer.toString('base64'), mimeType, prompt: buildWordingPrompt(langName, isAutoDetect) + vocabulary },
            deadlineAt,
          ).catch(() => null)
        : null;
      try {
        const { segments, transcript } = await timing;
        if (isAutoDetect && isMostlyTelugu(transcript)) {
          const detected = await teluguSegments('te');
          if (detected?.length) {
            sendTelugu(detected);
            return;
          }
        }
        if (wording && segments.length) {
          const result = await wording;
          const text = readWording(result?.text);
          if (text) {
            try {
              const aligned = replaceWordingOnTimeline(segments, text);
              if (aligned) {
                report(200, 'nova-3', result.model);
                res.status(200).json({ segments: aligned, model: 'nova-3', wordingModel: result.model });
                return;
              }
            } catch {
              console.warn('[transcribe] Corrected wording could not be placed on the speech timeline.');
            }
          }
          console.info('[transcribe] Using speech recognition wording because Gemini wording was unavailable or could not be aligned.');
        }
        report(200, 'nova-3');
        res.status(200).json({ segments, model: 'nova-3' });
        return;
      } catch (error) {
        const needsOtherScript = error instanceof UnsupportedRomanizedScriptError;
        if (!needsOtherScript) {
          console.warn('[transcribe] Dedicated speech recognition failed:', error?.message);
          throw new HttpError(
            error?.name === 'TimeoutError' ? 504 : 503,
            'Word timing is temporarily unavailable. Please retry transcription.',
          );
        }
        if (!hasGemini) {
          throw new HttpError(503, 'Romanization for the detected language is currently unavailable.');
        }
      }
    }

    if (!hasGemini) {
      const message = supportsDeepgram(spokenLanguage, isRomanized)
        ? 'Transcription service is busy. Please try again shortly.'
        : 'This language and script combination is currently unavailable.';
      throw new HttpError(503, message);
    }

    // Multimodal Gemini transcription
    const client = new GoogleGenAI({ apiKey });
    const prompt = buildPrompt(langName, isRomanized, isAutoDetect) + vocabulary;

    const {
      text,
      lastError,
      timedOut,
      model: successfulModel,
    } = await transcribeWithFallback(
      client,
      { base64: buffer.toString('base64'), mimeType, prompt },
      startedAt + DEADLINE_MS,
    );

    if (!text) {
      if (lastError) console.error('Transcription failed:', lastError?.message || lastError);
      if (timedOut) throw new HttpError(504, 'Transcription took too long. Try a shorter clip.');
      const errStr = String(lastError?.message || lastError || '');
      if (/RESOURCE_EXHAUSTED|quota|rate limit|429/i.test(errStr)) {
        throw new HttpError(
          429,
          'Transcription service is temporarily busy due to high demand. Please try again shortly.',
        );
      }
      throw new HttpError(
        503,
        'Transcription service is busy. Please try again shortly.',
      );
    }

    const segments = parseSegmentsFromResponse(text);
    if (segments.length === 0) {
      console.warn('No parseable segments. Response length:', text.length);
      throw new HttpError(
        422,
        'No speech detected in audio. Please try a video with clear spoken dialogue.',
      );
    }

    report(200, successfulModel);
    res.status(200).json({ segments, model: successfulModel });
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.retryAfterSec) res.setHeader('Retry-After', String(error.retryAfterSec));
      report(error.status);
      res.status(error.status).json({ error: error.message });
      return;
    }
    console.error('Transcription error:', error);
    report(500);
    res.status(500).json({ error: 'Something went wrong while transcribing. Please try again.' });
  }
}
