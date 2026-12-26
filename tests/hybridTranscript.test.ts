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

  it('corrects a code-switched spelling and keeps the measured word interval', () => {
    const output = replaceWordingOnTimeline(
      timing('cinema', 'lo', 'ekutors', 'unnaru'),
      'Cinema lo actors unnaru.',
    );
    expect(output?.flatMap((segment) => segment.words)[2]).toEqual({
      word: 'actors',
      start: 0.6,
      end: 0.8999999999999999,
      review: { reason: 'model-disagreement', alternative: 'ekutors' },
    });
  });

  it('aligns mixed Telugu, English plurals, and a short interjection', () => {
    const output = replaceWordingOnTimeline(
      timing(
        'ippudu',
        'aithone',
        'manam',
        'risorses',
        'inka',
        'lokashuns',
        'choosam',
        'seegeei',
        'kadha',
      ),
      'Ippudu AI thone manam resources inka locations choosam chi kadha.',
    );
    const words = output?.flatMap((segment) => segment.words);
    expect(words?.map(({ word }) => word)).toEqual([
      'Ippudu',
      'AI',
      'thone',
      'manam',
      'resources',
      'inka',
      'locations',
      'choosam',
      'chi',
      'kadha.',
    ]);
    expect(words?.find(({ word }) => word === 'resources')?.start).toBeCloseTo(0.9);
    expect(words?.find(({ word }) => word === 'locations')?.start).toBeCloseTo(1.5);
    expect(words?.find(({ word }) => word === 'chi')?.start).toBeCloseTo(2.1);
    expect(words?.find(({ word }) => word === 'chi')?.end).toBeCloseTo(2.4);
  });

  it('retains timed speech at the edges of a partial wording transcript', () => {
    const output = replaceWordingOnTimeline(
      timing('mundhu', 'cinema', 'lo', 'ekutors', 'unnaru', 'kadha'),
      'Cinema lo actors unnaru',
    );
    const words = output?.flatMap((segment) => segment.words);
    expect(words?.map(({ word }) => word)).toEqual([
      'mundhu',
      'Cinema',
      'lo',
      'actors',
      'unnaru',
      'kadha',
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
