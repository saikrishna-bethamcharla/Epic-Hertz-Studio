import { describe, expect, it } from 'vitest';
import { replaceWordingOnTimeline } from '../api/_lib/hybridTranscript.js';

const timing = (...tokens: string[]) => [
  {
    words: tokens.map((word, i) => ({ word, start: i * 0.3, end: (i + 1) * 0.3 })),
  },
];

describe('wording and timing alignment', () => {
  it('uses a corrected word in its measured slot and preserves surrounding onsets', () => {
    const output = replaceWordingOnTimeline(
      timing('nenu', 'skveer', 'daggara'),
      'Nenu square daggara.',
    );
    expect(output?.[0].words).toEqual([
      { word: 'Nenu', start: 0, end: 0.3 },
      {
        word: 'square',
        start: 0.3,
        end: 0.6,
        review: { reason: 'model-disagreement', alternative: 'skveer' },
      },
      { word: 'daggara.', start: 0.6, end: 0.8999999999999999 },
    ]);
  });

  it('keeps an inserted word without moving the neighboring onsets', () => {
    const output = replaceWordingOnTimeline(timing('nenu', 'intaanu'), 'Nenu kooda intaanu.');
    const words = output?.flatMap((segment) => segment.words);
    expect(words?.map((word) => word.word)).toEqual(['Nenu', 'kooda', 'intaanu.']);
    expect(words?.[0].start).toBe(0);
    expect(words?.[2].start).toBe(0.3);
  });

  it('rejects a transcript that lacks reliable matching words', () => {
    expect(
      replaceWordingOnTimeline(timing('nenu', 'ikkada', 'untaanu'), 'A different sentence.'),
    ).toBeNull();
  });
});
