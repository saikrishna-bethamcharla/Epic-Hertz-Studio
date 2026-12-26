import { buildDeepgramSegments, pcmWavDuration } from './deepgram.js';
import { romanizeTeluguWord } from './telugu.js';

export const SARVAM_MODEL = 'saaras:v4';

// Sarvam's synchronous endpoint rejects longer audio. The browser sends shorter pieces.
const MAX_SECONDS = 30;

// Romanized number words that Telugu-script output would write with several digits.
// Only used to decide whether the second request below is worth paying for.
const spokenNumber =
  /vandal|noota|nooru|\bvel[au]\b|veyyi|iravai|mupp?h?ai|nal[au]bh?ai|yabh?ai|aravai|debb?h?ai|enabh?ai|tombh?ai|\bpadi|padd?[ah]|pann?end|p[ao]n[dt]h?ommi|laksh|\bkoti/i;

const caseEndings = { లో: 'lo', లోనే: 'lone', కి: 'ki', కు: 'ku', తో: 'tho', వ: 'va', వరకు: ' varaku' };

export function supportsSarvam(language, buffer) {
  const duration = pcmWavDuration(buffer);
  return language === 'te' && (duration === undefined || duration <= MAX_SECONDS);
}

/** True when most of the recognized letters are Telugu, for clips with no language chosen. */
export function isMostlyTelugu(text) {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const telugu = text.match(/(?=\p{L})\p{Script=Telugu}/gu)?.length ?? 0;
  return letters > 0 && telugu / letters > 0.5;
}

/**
 * Romanized output spells numbers out ("Pannendu vandala padamoodulo"). Telugu-script
 * output of the same audio has the digits ("1213లో") on the same clock, so swap
 * them in wherever both agree on when the number was spoken.
 */
export function withDigits(romanWords, nativeWords) {
  const words = [...romanWords];
  for (const number of nativeWords) {
    const match = /^(\d[\d,.]*\d)(\p{Script=Telugu}*)([^\p{L}\p{M}\p{N}]*)$/u.exec(number.word);
    if (!match) continue; // single digits read better as words
    const inside = (word) => {
      const middle = (word.start + word.end) / 2;
      return middle >= number.start && middle <= number.end;
    };
    const first = words.findIndex(inside);
    if (first < 0) continue;
    let last = first;
    while (last + 1 < words.length && inside(words[last + 1])) last++;
    const { start } = words[first];
    const { end, word: lastWord } = words[last];
    const spoken = words.slice(first, last + 1).map(({ word }) => word).join(' ');
    if (
      Math.abs(start - number.start) > 0.15 ||
      Math.abs(end - number.end) > 0.15 ||
      !spokenNumber.test(spoken)
    )
      continue;
    const ending = match[2] && (caseEndings[match[2]] ?? romanizeTeluguWord(match[2]));
    const punctuation = /[^\p{L}\p{M}\p{N}]*$/u.exec(lastWord)[0];
    words.splice(first, last - first + 1, { word: match[1] + ending + punctuation, start, end });
  }
  return words;
}

async function requestWords({ apiKey, buffer, mimeType, mode, terms, signal }) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeType }), 'audio');
  form.append('model', SARVAM_MODEL);
  form.append('mode', mode);
  form.append('language_code', 'te-IN');
  form.append('timestamp_granularity', 'word');
  if (terms?.length) form.append('keyterms', JSON.stringify(terms));
  const response = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: { 'api-subscription-key': apiKey },
    body: form,
    signal,
  });
  if (!response.ok) throw new Error(`Telugu speech recognition returned HTTP ${response.status}.`);
  const data = await response.json();
  const words = (data?.words ?? []).map(({ text, start, end }) => ({ word: text, start, end }));
  return { transcript: data?.transcript, words };
}

export async function transcribeWithSarvam({ romanized, timeoutMs, ...request }) {
  const signal = AbortSignal.timeout(timeoutMs);
  const result = await requestWords({
    ...request,
    mode: romanized ? 'translit' : 'transcribe',
    signal,
  });
  if (romanized && spokenNumber.test(result.transcript ?? '')) {
    try {
      const native = await requestWords({ ...request, mode: 'transcribe', signal });
      result.words = withDigits(result.words, native.words);
    } catch (error) {
      console.warn('[transcribe] Keeping numbers as words:', error?.message);
    }
  }
  return buildDeepgramSegments(result, false, pcmWavDuration(request.buffer));
}
