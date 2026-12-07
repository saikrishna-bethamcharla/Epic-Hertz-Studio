/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import CaptionEditor from '../src/subtitle-tool/CaptionEditor';
import { segmentWords } from '../src/subtitle-tool/engine/render';
import type { Segment } from '../src/subtitle-tool/types';

const caption: Segment = {
  id: 'one',
  index: 1,
  start: 1,
  end: 2,
  text: 'squair, squairs',
  words: [
    { word: 'squair,', start: 1, end: 1.3 },
    { word: 'squairs', start: 1.4, end: 2 },
  ],
};

describe('caption wording corrections', () => {
  it('replaces whole words in one edit while preserving punctuation and timings', () => {
    const onSegmentsChange = vi.fn();
    render(
      <CaptionEditor segments={[caption]} onSegmentsChange={onSegmentsChange} onSeek={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Find & replace' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search caption dialogue' }), {
      target: { value: 'SQUAIR' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Replacement word' }), {
      target: { value: 'square' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Replace all' }));

    expect(onSegmentsChange).toHaveBeenCalledTimes(1);
    expect(onSegmentsChange.mock.calls[0][0]).toEqual([
      {
        ...caption,
        text: 'square, squairs',
        words: [{ ...caption.words![0], word: 'square,' }, caption.words![1]],
      },
    ]);
  });

  it('uses revised text in the renderer when stored wording is stale', () => {
    const words = segmentWords({ ...caption, text: 'correct big square' });
    expect(words.map(({ text }) => text)).toEqual(['correct', 'big', 'square']);
  });
});
