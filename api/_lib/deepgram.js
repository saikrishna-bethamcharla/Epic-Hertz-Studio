import { romanizeTeluguWord } from './telugu.js';

const supportedLanguages = new Set(['auto', 'en', 'te', 'hi', 'ta', 'kn', 'mr', 'bn', 'es', 'fr']);

export function supportsDeepgram(language, romanized) {
  return supportedLanguages.has(language) && (!romanized || language === 'en' || language === 'te');
}

export function buildDeepgramSegments(alternative, romanizeTelugu = false) {
  const words = alternative?.words;
  if (!Array.isArray(words) || typeof alternative.transcript !== 'string') {
    throw new Error('Speech recognition returned an invalid transcript.');
  }
  if (!words.length && alternative.transcript.trim()) {
    throw new Error('Speech recognition returned a transcript without word timings.');
  }

  const segments = [];
  let phrase = [];
  function finishPhrase() {
    if (!phrase.length) return;
    const index = segments.length + 1;
    segments.push({
      id: `speech-${index}`,
      index,
      start: phrase[0].start,
      end: phrase.at(-1).end,
      text: phrase.map(({ word }) => word).join(' '),
      words: phrase,
      timingSource: 'speech-recognition',
    });
    phrase = [];
  }

  let previousEnd = 0;
  for (const entry of words) {
    const word = (entry?.punctuated_word || entry?.word)?.trim();
    const start = Math.max(previousEnd, entry?.start);
    const end = entry?.end;
    if (
      !word ||
      !Number.isFinite(entry?.start) ||
      entry.start < 0 ||
      !Number.isFinite(end) ||
      end <= start
    ) {
      throw new Error('Speech recognition returned an invalid word interval.');
    }

    if (
      phrase.length &&
      (phrase.length >= 6 || start - previousEnd >= 0.55 || end - phrase[0].start > 3.5)
    ) {
      finishPhrase();
    }
    phrase.push({ word: romanizeTelugu ? romanizeTeluguWord(word) : word, start, end });
    previousEnd = end;
    if (/[.!?।…]["'”’)]*$/u.test(word)) finishPhrase();
  }
  finishPhrase();
  return segments;
}

export async function transcribeWithDeepgram({
  apiKey,
  buffer,
  mimeType,
  spokenLanguage,
  romanized,
  timeoutMs,
}) {
  const url = new URL('https://api.deepgram.com/v1/listen');
  url.searchParams.set('model', 'nova-3');
  url.searchParams.set('punctuate', 'true');
  // Preserve the one-to-one mapping between spoken words and rendered words.
  const englishOnly = romanized && spokenLanguage === 'en';
  url.searchParams.set('language', englishOnly ? 'en' : 'multi');
  if (!englishOnly && spokenLanguage !== 'auto') {
    url.searchParams.set('language_hint', spokenLanguage);
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Token ${apiKey}`, 'Content-Type': mimeType },
    body: buffer,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Speech recognition returned HTTP ${response.status}.`);
  const data = await response.json();
  return buildDeepgramSegments(
    data?.results?.channels?.[0]?.alternatives?.[0],
    romanized && spokenLanguage === 'te',
  );
}
