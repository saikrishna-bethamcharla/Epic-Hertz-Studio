import { romanizeTeluguWord } from './telugu.js';

const supportedLanguages = new Set(['auto', 'en', 'te', 'hi', 'ta', 'kn', 'mr', 'bn', 'es', 'fr']);

export function supportsDeepgram(language, romanized) {
  return (
    supportedLanguages.has(language) &&
    (!romanized || language === 'en' || language === 'te' || language === 'auto')
  );
}

// Read the actual PCM duration instead of trusting the provider's padded clock.
export function pcmWavDuration(buffer) {
  if (
    buffer.length < 44 ||
    buffer.toString('ascii', 0, 4) !== 'RIFF' ||
    buffer.toString('ascii', 8, 12) !== 'WAVE'
  )
    return undefined;
  let bytesPerSecond = 0;
  let frameSize = 0;
  for (let offset = 12; offset + 8 <= buffer.length;) {
    const name = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (name === 'fmt ' && size >= 16 && start + 16 <= buffer.length) {
      if (buffer.readUInt16LE(start) !== 1) return undefined;
      bytesPerSecond = buffer.readUInt32LE(start + 8);
      frameSize = buffer.readUInt16LE(start + 12);
    } else if (name === 'data' && bytesPerSecond && frameSize) {
      const available = buffer.length - start;
      const audioBytes = size === 0 ? available : Math.min(size, available);
      return (Math.floor(audioBytes / frameSize) * frameSize) / bytesPerSecond;
    }
    offset = start + size + (size % 2);
  }
  return undefined;
}

export class UnsupportedRomanizedScriptError extends Error {}

const nonLatinLetter = /(?=\p{L})\P{Script=Latin}/u;

export function buildDeepgramSegments(alternative, romanizeTelugu = false, duration = Infinity) {
  const words = alternative?.words;
  if (!Array.isArray(words) || typeof alternative.transcript !== 'string') {
    throw new Error('Speech recognition returned an invalid transcript.');
  }
  if (!words.length && alternative.transcript.trim()) {
    throw new Error('Speech recognition returned a transcript without word timings.');
  }

  // Recognizers can return several tokens at one onset, or pad the final word
  // past the file. Keep the words in order and repair only the affected intervals.
  let previousStart = 0;
  const timed = words.map((entry) => {
    const word = (entry?.punctuated_word || entry?.word)?.trim();
    if (!word || !Number.isFinite(entry?.start) || !Number.isFinite(entry?.end)) {
      throw new Error('Speech recognition returned an invalid word interval.');
    }
    const reportedStart = entry.start < duration ? entry.start : duration - 0.08;
    const start = Math.max(previousStart, reportedStart);
    previousStart = start;
    const displayWord = romanizeTelugu ? romanizeTeluguWord(word) : word;
    if (romanizeTelugu && nonLatinLetter.test(displayWord)) {
      throw new UnsupportedRomanizedScriptError(
        'The detected script needs a different Romanization path.',
      );
    }
    return {
      word: displayWord,
      start,
      end: entry.end,
      ...(entry.review && { review: entry.review }),
    };
  });

  for (let first = 0; first < timed.length;) {
    const start = timed[first].start;
    let next = first + 1;
    let reportedEnd = timed[first].end;
    while (next < timed.length && timed[next].start === start) {
      reportedEnd = Math.max(reportedEnd, timed[next].end);
      next++;
    }
    const count = next - first;
    const desiredEnd = reportedEnd > start ? reportedEnd : start + 0.08 * count;
    const end = Math.min(duration, timed[next]?.start ?? Infinity, desiredEnd);
    if (end <= start) throw new Error('Speech recognition returned an invalid word interval.');
    const width = end - start;
    for (let i = first; i < next; i++) {
      timed[i].start = start + (width * (i - first)) / count;
      timed[i].end = i + 1 === next ? end : start + (width * (i + 1 - first)) / count;
    }
    first = next;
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
  for (const entry of timed) {
    const { word, start, end } = entry;
    if (
      phrase.length &&
      (phrase.length >= 6 || start - previousEnd >= 0.55 || end - phrase[0].start > 3.5)
    ) {
      finishPhrase();
    }
    phrase.push(entry);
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
  // The Telugu-only model made about a third fewer word errors than `multi` on our clips.
  const singleLanguage = englishOnly || spokenLanguage === 'te';
  url.searchParams.set('language', singleLanguage ? spokenLanguage : 'multi');
  if (!singleLanguage && spokenLanguage !== 'auto') {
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
  const alternative = data?.results?.channels?.[0]?.alternatives?.[0];
  return {
    transcript: alternative?.transcript ?? '',
    segments: buildDeepgramSegments(
      alternative,
      romanized && !englishOnly,
      pcmWavDuration(buffer),
    ),
  };
}
