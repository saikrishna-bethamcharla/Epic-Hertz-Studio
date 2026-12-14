import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'max-wer': { type: 'string' }, 'max-p95-onset-ms': { type: 'string' } },
});
if (positionals.length !== 2) {
  console.error('Usage: node scripts/measure-captions.mjs <reference.json> <candidate.json> [--max-wer 0.15] [--max-p95-onset-ms 180]');
  process.exit(2);
}

function words(input) {
  const items = Array.isArray(input.words) ? input.words : input.segments?.flatMap(segment => segment.words ?? []);
  if (!Array.isArray(items)) throw new Error('Expected timed words in words[] or segments[].words[].');
  return items.map(({ word, start, end }) => {
    if (typeof word !== 'string' || !Number.isFinite(start) || !Number.isFinite(end) ||
        start < 0 || end < start) throw new Error('Each word needs text and a valid time interval in seconds.');
    return { word: word.normalize('NFKC').toLowerCase().replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, ''), start, end };
  }).filter(item => item.word);
}

function score(reference, candidate) {
  if (!reference.length) throw new Error('The reference has no spoken words.');
  if (reference.length * candidate.length > 5_000_000) throw new Error('Compare individual clips instead of a whole corpus.');
  const distance = Array.from({ length: reference.length + 1 }, () => new Uint32Array(candidate.length + 1));
  for (let i = 1; i <= reference.length; i++) distance[i][0] = i;
  for (let j = 1; j <= candidate.length; j++) distance[0][j] = j;
  for (let i = 1; i <= reference.length; i++) {
    for (let j = 1; j <= candidate.length; j++) {
      const equal = reference[i - 1].word === candidate[j - 1].word;
      distance[i][j] = Math.min(distance[i - 1][j] + 1, distance[i][j - 1] + 1, distance[i - 1][j - 1] + Number(!equal));
    }
  }
  const onsets = [];
  const ends = [];
  let substitutions = 0, deletions = 0, insertions = 0;
  let i = reference.length, j = candidate.length;
  while (i || j) {
    const expected = reference[i - 1], actual = candidate[j - 1];
    const equal = expected?.word === actual?.word;
    if (i && j && distance[i][j] === distance[i - 1][j - 1] + Number(!equal)) {
      if (equal) {
        onsets.push(Math.abs(expected.start - actual.start) * 1000);
        ends.push(Math.abs(expected.end - actual.end) * 1000);
      } else {
        substitutions++;
      }
      i--;
      j--;
    } else if (i && distance[i][j] === distance[i - 1][j] + 1) {
      deletions++;
      i--;
    } else {
      insertions++;
      j--;
    }
  }
  function timing(samples) {
    if (!samples.length) return { mean: null, p95: null };
    samples.sort((a, b) => a - b);
    return { mean: Math.round(samples.reduce((total, value) => total + value, 0) / samples.length),
      p95: Math.round(samples[Math.ceil(samples.length * 0.95) - 1]) };
  }
  return {
    referenceWords: reference.length, matchedWords: onsets.length, substitutions, deletions, insertions,
    wer: (substitutions + deletions + insertions) / reference.length,
    onsetErrorMs: timing(onsets), endErrorMs: timing(ends),
  };
}

const files = await Promise.all(positionals.map(async path => words(JSON.parse(await readFile(path, 'utf8')))));
const result = score(...files);
console.log(JSON.stringify(result, null, 2));
for (const [option, observed] of [['max-wer', result.wer], ['max-p95-onset-ms', result.onsetErrorMs.p95]]) {
  if (values[option] === undefined) continue;
  const limit = Number(values[option]);
  if (!Number.isFinite(limit) || limit < 0) throw new Error(`Invalid --${option}`);
  if (observed === null || observed > limit) process.exitCode = 1;
}
