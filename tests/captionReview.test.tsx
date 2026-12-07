/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CaptionReview } from '../src/subtitle-tool/editor/CaptionReview';
import type { Segment } from '../src/subtitle-tool/types';

it('plays the flagged region and corrects one occurrence without changing its timing', () => {
  const caption: Segment = {
    id: 'caption',
    index: 1,
    start: 1,
    end: 2,
    text: 'wrong wrong.',
    words: [
      { word: 'wrong', start: 1, end: 1.4 },
      {
        word: 'wrong.',
        start: 1.5,
        end: 2,
        review: { reason: 'model-disagreement', alternative: 'right.' },
      },
    ],
  };
  const onSegmentsChange = vi.fn();
  const onPlayRange = vi.fn();
  render(
    <CaptionReview
      segments={[caption]}
      onSegmentsChange={onSegmentsChange}
      onSeek={vi.fn()}
      onPlayRange={onPlayRange}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Review flagged words (1)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  expect(onPlayRange).toHaveBeenCalledWith(1.15, 2.35);
  fireEvent.change(screen.getByRole('textbox', { name: 'Correct flagged word' }), {
    target: { value: 'right.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
  expect(onSegmentsChange).toHaveBeenCalledWith([
    {
      ...caption,
      text: 'wrong right.',
      words: [caption.words![0], { word: 'right.', start: 1.5, end: 2, review: undefined }],
    },
  ]);
});
