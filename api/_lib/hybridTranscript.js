import { buildDeepgramSegments } from './deepgram.js';

function normalize(word) {
  return word
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]/g, '')
    .replace(/(.)\1+/g, '$1')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd');
}

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + Number(a[i - 1] !== b[j - 1]),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function matchWeight(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 2;
  const length = Math.max(a.length, b.length);
  return length >= 4 && editDistance(a, b) <= (length >= 8 ? 2 : 1) ? 1 : 0;
}

function findAnchors(reference, corrected) {
  const a = reference.map(({ word }) => normalize(word));
  const b = corrected.map(normalize);
  const scores = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      scores[i][j] = Math.max(
        scores[i - 1][j],
        scores[i][j - 1],
        scores[i - 1][j - 1] + matchWeight(a[i - 1], b[j - 1]),
      );
    }
  }
  const matches = [];
  let i = a.length;
  let j = b.length;
  while (i && j) {
    const weight = matchWeight(a[i - 1], b[j - 1]);
    if (weight && scores[i][j] === scores[i - 1][j - 1] + weight) {
      matches.push([--i, --j]);
    } else if (scores[i - 1][j] >= scores[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }
  return matches.reverse();
}

// Gemini contributes spelling and words. Only Nova-3 supplies clock anchors.
function correctedWord(slot, word) {
  return normalize(slot.word) === normalize(word)
    ? { ...slot, word }
    : { ...slot, word, review: { reason: 'model-disagreement', alternative: slot.word } };
}

export function replaceWordingOnTimeline(segments, correctedText) {
  const reference = segments.flatMap((segment) => segment.words);
  const corrected = correctedText.trim().split(/\s+/u).filter(Boolean);
  if (!reference.length || !corrected.length || corrected.length > 500 || reference.length > 500) {
    return null;
  }

  const anchors = findAnchors(reference, corrected);
  if (anchors.length < Math.max(1, Math.ceil(Math.max(reference.length, corrected.length) * 0.3))) {
    return null;
  }

  const words = [];
  let previousSource = -1;
  let previousTarget = -1;
  for (const [source, target] of [...anchors, [reference.length, corrected.length]]) {
    const unmatched = corrected.slice(previousTarget + 1, target);
    const slots = reference.slice(previousSource + 1, source);
    const next = reference[source];
    let nextStart = next?.start;
    // A partial transcript must not erase a timed opening or ending.
    if (!unmatched.length && (previousSource === -1 || !next)) {
      words.push(...slots);
    }
    if (unmatched.length) {
      if (unmatched.length === slots.length) {
        words.push(...unmatched.map((word, i) => correctedWord(slots[i], word)));
      } else {
        const previous = words.at(-1);
        let start = slots[0]?.start ?? previous?.end ?? nextStart;
        let end = slots.at(-1)?.end ?? nextStart ?? previous?.end;
        if (end === start) {
          // A spoken token was absent from Nova's word list. Subdivide the edge
          // of a measured interval without shifting the surrounding sequence.
          if (previous) {
            start = end - Math.min((end - previous.start) / 2, 0.08 * unmatched.length);
            previous.end = start;
          } else if (next) {
            end = start + Math.min((next.end - start) / 2, 0.08 * unmatched.length);
            nextStart = end;
          }
        }
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
        const step = (end - start) / unmatched.length;
        unmatched.forEach((word, i) =>
          words.push({
            word,
            start: start + step * i,
            end: i === unmatched.length - 1 ? end : start + step * (i + 1),
            review: { reason: 'estimated-timing' },
          }),
        );
      }
    }
    if (next) words.push({ ...correctedWord(next, corrected[target]), start: nextStart });
    previousSource = source;
    previousTarget = target;
  }

  return buildDeepgramSegments({ transcript: correctedText, words });
}
