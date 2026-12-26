// ─── Script Captions ────────────────────────────────────────────────────────
// Puts the user's own script on the clock measured by speech recognition. The
// script decides every word and spelling; the recognized words decide when.

import type { Segment, SpokenLanguage, ScriptOutput, WordTimestamp } from '../types';

export interface ScriptResult {
  segments: Segment[];
  /** False when the script is clearly for another video. The input segments are returned. */
  matched: boolean;
  /** Script words that were not heard in the video, in order. */
  missing: string[];
  /** Words heard in the video that are not in the script. They stay in the captions. */
  added: string[];
}

interface ScriptWord {
  text: string;
  key: string;
  endsLine: boolean;
  /** A comma or dash follows, so a caption may break here. */
  softBreak: boolean;
}

const MAX_WORDS_PER_CAPTION = 6;
const MAX_CAPTION_SEC = 3.5;
const PAUSE_SEC = 0.55;
// Fast speech still needs about this long per letter, so a shorter gap cannot hide a word.
const MIN_SEC_PER_LETTER = 0.05;

// Telugu, Romanized Telugu and English number words, as they start after soundKey().
const NUMBER_WORD =
  /^(ఒక|రెం|మూడు|నాలుగు|ఐదు|అయిదు|ఆరు|ఏడు|ఎనిమిది|తొమ్మిది|పది|పద|పన్నెం|పంతొ|పందొ|ఇరవ|ముప్ప|నలభ|నలబ|యాభ|యాబ|అరవ|డెబ్బ|ఎనభ|ఎనబ|తొంభ|తొంబ|వంద|నూట|నూరు|వెయ్యి|వేల|వేయి|లక్ష|లక్స|కోటి|ok[ae]|rend|mud|mod|nal|aid|ar[au]|ed|en[iu]mid|tom|pad|pan|pant|irav|mup|yab|arav|deb|enab|vand|nut|nur|ve[ly]|laks|kot|one|tvo|tre|four|five|six|seven|eig|nin|ten|eleven|tvel|tir|fif|tven|fort|sevent|hundred|tousand|and$|lo$|లో$)/u;

/** Reduce a word to its sound so spelling habits ("neellu" / "nillu") do not block a match. */
function soundKey(word: string): string {
  return word
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '')
    .replace(/ళ/gu, 'ల')
    .replace(/[శష]/gu, 'స')
    .replace(/థ/gu, 'త')
    .replace(/([tdkgbcjps])h/g, '$1')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/w/g, 'v')
    .replace(/([a-z])\1+/g, '$1');
}

export function parseScript(script: string): ScriptWord[] {
  const words: ScriptWord[] = [];
  for (const line of script.replace(/[*_#]/g, '').split(/\r?\n/)) {
    const first = words.length;
    for (const text of line.trim().split(/\s+/u)) {
      const key = soundKey(text);
      if (key) {
        words.push({ text, key, endsLine: false, softBreak: /[,;:–—]["'”’)]*$/u.test(text) });
      } else if (words.length > first) {
        // Keep a detached "!" or "…" with its word. A detached dash is only a pause.
        const previous = words[words.length - 1];
        if (/[.!?…।]/u.test(text)) previous.text += text;
        else previous.softBreak = true;
      }
    }
    if (words.length > first) words[words.length - 1].endsLine = true;
  }
  return words;
}

/** Ask speech recognition for the same alphabet the script is written in. */
export function scriptSettings(
  script: string,
  spokenLanguage: SpokenLanguage,
): { spokenLanguage: SpokenLanguage; scriptOutput: ScriptOutput } {
  const letters = script.match(/\p{L}/gu)?.length ?? 0;
  const latin = script.match(/\p{Script=Latin}/gu)?.length ?? 0;
  const telugu = script.match(/(?=\p{L})\p{Script=Telugu}/gu)?.length ?? 0;
  return {
    spokenLanguage: telugu > letters / 2 ? 'te' : spokenLanguage,
    scriptOutput: latin > letters / 2 ? 'romanized' : 'native',
  };
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

/** Steps as [script words, heard words]. Uneven steps cover joined words and "1954" read aloud. */
const STEPS = [
  [1, 1],
  [2, 1],
  [1, 2],
  [3, 1],
  [1, 3],
  [4, 1],
  [1, 4],
  [5, 1],
  [1, 5],
  [1, 0],
  [0, 1],
] as const;

interface Block {
  script: [number, number];
  heard: [number, number];
  distance: number;
  /** The speaker said something else here, so the heard words are kept. */
  replaced?: boolean;
}

function alignWords(script: string[], heard: string[]): Block[] {
  const n = script.length;
  const m = heard.length;
  // Stay near the diagonal so long videos remain quick.
  const band = Math.max(80, Math.ceil(Math.max(n, m) * 0.05), Math.abs(n - m) + 20);
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
  const step = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  cost[0][0] = 0;
  const isNumber = (word: string) => /^\d{2,}/.test(word);

  /** Cost of reading one group as the other, or Infinity when it cannot beat `limit`. */
  const difference = (left: string[], right: string[], limit: number) => {
    const a = left.join('');
    const b = right.join('');
    // "1954" and its spoken words share no letters, but are the same thing said.
    if (
      (left.length === 1 && isNumber(a) && right.every((word) => NUMBER_WORD.test(word))) ||
      (right.length === 1 && isNumber(b) && left.every((word) => NUMBER_WORD.test(word)))
    ) {
      return Math.max(a.length, b.length) * 0.3;
    }
    const words = left.length + right.length;
    if (words > 4) return Infinity; // only numbers need this many words
    const joining = (words - 2) * 0.1;
    if (Math.abs(a.length - b.length) + joining >= limit) return Infinity;
    return editDistance(a, b) + joining;
  };

  for (let i = 0; i <= n; i++) {
    const centre = Math.round((i * m) / n);
    for (let j = Math.max(0, centre - band); j <= Math.min(m, centre + band); j++) {
      STEPS.forEach(([a, b], index) => {
        if (i < a || j < b) return;
        const before = cost[i - a][j - b];
        if (before >= cost[i][j]) return;
        const change =
          a && b
            ? difference(script.slice(i - a, i), heard.slice(j - b, j), cost[i][j] - before)
            : (a ? script[i - 1] : heard[j - 1]).length;
        if (before + change < cost[i][j]) {
          cost[i][j] = before + change;
          step[i][j] = index;
        }
      });
    }
  }

  const blocks: Block[] = [];
  for (let i = n, j = m; i || j;) {
    const [a, b] = STEPS[step[i][j]];
    blocks.push({
      script: [i - a, i],
      heard: [j - b, j],
      distance: a && b ? cost[i][j] - cost[i - a][j - b] : Infinity,
    });
    i -= a;
    j -= b;
  }
  return blocks.reverse();
}

const alphabet = (word: string) => (/\p{Script=Latin}/u.test(word) ? 'latin' : 'other');

/**
 * One or two odd words are usually misheard names, so the script wins. Three or more in a
 * row mean a different sentence was spoken, and pasting the script over it would be wrong.
 */
function findReplacedLines(blocks: Block[], script: string[], heard: string[]): Block[] {
  const differs = ({ script: [a, b], heard: [c, d], distance }: Block) => {
    if (a === b || c === d) return true;
    const left = script.slice(a, b).join('');
    const right = heard.slice(c, d).join('');
    // "sandbox" and "శాండ్‌బాక్స్" cannot be compared by letters.
    if (alphabet(left) !== alphabet(right)) return false;
    // Loose on purpose: unrelated words can share an ending. The whole run is judged below.
    return distance > Math.max(left.length, right.length) * 0.3;
  };
  const result: Block[] = [];
  for (let i = 0; i < blocks.length; i++) {
    let end = i;
    while (end < blocks.length && differs(blocks[end])) end++;
    const run = blocks.slice(i, end);
    if (!run.length) {
      result.push(blocks[i]);
      continue;
    }
    const last = run[run.length - 1];
    const whole: Block = {
      script: [run[0].script[0], last.script[1]],
      heard: [run[0].heard[0], last.heard[1]],
      distance: Infinity,
      replaced: true,
    };
    const left = script.slice(...whole.script).join('');
    const right = heard.slice(...whole.heard).join('');
    const different =
      whole.script[1] - whole.script[0] >= 3 &&
      whole.heard[1] - whole.heard[0] >= 3 &&
      editDistance(left, right) > Math.max(left.length, right.length) * 0.5;
    result.push(...(different ? [whole] : run));
    i = end - 1;
  }
  return result;
}

type TimedWord = WordTimestamp & { endsLine?: boolean; softBreak?: boolean };

/** Share an interval between words by their length. */
function spread(words: ScriptWord[], start: number, end: number, estimated: boolean): TimedWord[] {
  const total = words.reduce((sum, { key }) => sum + key.length, 0);
  let cursor = start;
  return words.map(({ text, key, endsLine, softBreak }, i) => {
    const from = cursor;
    cursor = i === words.length - 1 ? end : cursor + ((end - start) * key.length) / total;
    return {
      word: text,
      start: from,
      end: cursor,
      endsLine,
      softBreak,
      ...(estimated && { review: { reason: 'estimated-timing' as const } }),
    };
  });
}

/** Halve a phrase until it fits, breaking at commas and pauses and never after a number. */
function fit(phrase: TimedWord[]): TimedWord[][] {
  const seconds = phrase[phrase.length - 1].end - phrase[0].start;
  if (phrase.length < 2 || (phrase.length <= MAX_WORDS_PER_CAPTION && seconds <= MAX_CAPTION_SEC)) {
    return [phrase];
  }
  let best = 1;
  let bestScore = Infinity;
  for (let i = 1; i < phrase.length; i++) {
    const last = phrase[i - 1];
    const score =
      Math.abs(i - phrase.length / 2) -
      (last.softBreak ? 2.5 : 0) -
      Math.min((phrase[i].start - last.end) * 6, 2) +
      (/\d$/.test(last.word) ? 2 : 0) +
      (i === 1 || i === phrase.length - 1 ? 1.5 : 0);
    if (score < bestScore) {
      best = i;
      bestScore = score;
    }
  }
  return [...fit(phrase.slice(0, best)), ...fit(phrase.slice(best))];
}

function toSegments(words: TimedWord[]): Segment[] {
  const segments: Segment[] = [];
  const flush = (phrase: TimedWord[]) => {
    for (const group of fit(phrase)) {
      const index = segments.length + 1;
      segments.push({
        id: `script-${index}-${Date.now()}`,
        index,
        start: group[0].start,
        end: group[group.length - 1].end,
        text: group.map(({ word }) => word).join(' '),
        words: group.map(({ endsLine: _line, softBreak: _soft, ...word }) => word),
        timingSource: 'speech-recognition',
      });
    }
  };

  let phrase: TimedWord[] = [];
  words.forEach((word, i) => {
    phrase.push(word);
    const next = words[i + 1];
    if (
      !next ||
      word.endsLine ||
      /[.!?…।]["'”’)]*$/u.test(word.word) ||
      next.start - word.end >= PAUSE_SEC
    ) {
      flush(phrase);
      phrase = [];
    }
  });
  return segments;
}

export function applyScript(segments: Segment[], script: string): ScriptResult {
  const heard = segments.flatMap((segment) => segment.words ?? []);
  const wanted = parseScript(script);
  const unchanged = { segments, matched: false, missing: [], added: [] };
  if (!heard.length || !wanted.length) return unchanged;

  const heardKeys = heard.map(({ word }) => soundKey(word));
  const wantedKeys = wanted.map(({ key }) => key);
  const blocks = findReplacedLines(alignWords(wantedKeys, heardKeys), wantedKeys, heardKeys);

  // How much of what was heard also appears in the script?
  let agreed = 0;
  for (const {
    heard: [from, to],
    distance,
  } of blocks) {
    const length = heardKeys.slice(from, to).join('').length;
    if (distance <= length * 0.4) agreed += length;
  }
  if (agreed < heardKeys.join('').length * 0.4) return unchanged;

  const words: TimedWord[] = [];
  const missing: string[] = [];
  const added: string[] = [];
  for (let b = 0; b < blocks.length; b++) {
    const [from, to] = blocks[b].script;
    const [heardFrom, heardTo] = blocks[b].heard;
    if (from === to || blocks[b].replaced) {
      const spoken = heard.slice(heardFrom, heardTo);
      if (blocks[b].replaced && words.length) words[words.length - 1].endsLine = true;
      words.push(
        ...spoken.map((word) => ({ ...word, review: { reason: 'model-disagreement' as const } })),
      );
      if (blocks[b].replaced) words[words.length - 1].endsLine = true;
      added.push(...spoken.map(({ word }) => word));
      missing.push(...wanted.slice(from, to).map(({ text }) => text));
    } else if (heardFrom === heardTo) {
      // Collect the whole run of unheard words, then see whether the silence could hold it.
      let last = to;
      while (blocks[b + 1]?.heard[0] === blocks[b + 1]?.heard[1] && blocks[b + 1]) {
        last = blocks[++b].script[1];
      }
      const run = wanted.slice(from, last);
      const start = words[words.length - 1]?.end ?? 0;
      const end = heard[heardFrom]?.start ?? start;
      const letters = run.reduce((sum, { key }) => sum + key.length, 0);
      if (end - start >= letters * MIN_SEC_PER_LETTER) {
        // Hug the next word: an unheard word is usually a soft lead-in to it.
        const width = Math.min(end - start, letters * 0.09);
        words.push(...spread(run, end - width, end, true));
      } else {
        missing.push(...run.map(({ text }) => text));
        if (run[run.length - 1].endsLine && words.length) words[words.length - 1].endsLine = true;
      }
    } else {
      words.push(
        ...spread(wanted.slice(from, to), heard[heardFrom].start, heard[heardTo - 1].end, false),
      );
    }
  }
  return { segments: toSegments(words), matched: true, missing, added };
}

/** What the user should check after their script was applied, or null when all of it fit. */
export function scriptNotice(result: ScriptResult, partialVideo = false): string | null {
  if (!result.matched) {
    return 'Your script does not match this video, so the captions show what was heard instead.';
  }
  const list = (words: string[]) =>
    words
      .slice(0, 8)
      .join(' ')
      .replace(/[.,;:!…]+$/u, '') + (words.length > 8 ? ` and ${words.length - 8} more` : '');
  const parts: string[] = [];
  // A trial covers only the opening, so the rest of the script is expected to be missing.
  if (result.missing.length && !partialVideo) {
    parts.push(`In your script but not heard, so left out: ${list(result.missing)}.`);
  }
  if (result.added.length) {
    parts.push(`Heard but not in your script, so kept: ${list(result.added)}.`);
  }
  return parts.length ? parts.join(' ') : null;
}
