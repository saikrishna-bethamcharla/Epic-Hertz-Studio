import { useMemo, useState } from 'react';
import type { Segment } from '../types';

interface CaptionReviewProps {
  segments: Segment[];
  onSegmentsChange: (segments: Segment[]) => void;
  onSelectSegment?: (id: string) => void;
  onSeek: (time: number) => void;
  onPlayRange?: (start: number, end: number) => void;
}

export function CaptionReview({
  segments,
  onSegmentsChange,
  onSelectSegment,
  onSeek,
  onPlayRange,
}: CaptionReviewProps) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  const flagged = useMemo(
    () =>
      segments.flatMap((segment) => {
        const tokens = [...segment.text.matchAll(/\S+/gu)];
        if (segment.words?.length !== tokens.length) return [];
        return segment.words.flatMap((word, wordIndex) =>
          word.review && !word.isCut && tokens[wordIndex][0] === word.word
            ? [{ segment, word, wordIndex, textOffset: tokens[wordIndex].index }]
            : [],
        );
      }),
    [segments],
  );

  const currentIndex = Math.min(index, Math.max(0, flagged.length - 1));
  const current = flagged[currentIndex];

  const goTo = (nextIndex: number) => {
    const item = flagged[nextIndex];
    if (!item) return;
    setIndex(nextIndex);
    setDraft(null);
    onSelectSegment?.(item.segment.id);
    onSeek(item.word.start);
  };

  const resolve = (replacement?: string) => {
    if (!current) return;
    const word = (replacement ?? draft ?? current.word.word).trim();
    if (!word || /\s/u.test(word)) return;

    const { segment, wordIndex, textOffset } = current;
    onSegmentsChange(
      segments.map((item) => {
        if (item.id !== segment.id) return item;
        return {
          ...item,
          text:
            item.text.slice(0, textOffset) +
            word +
            item.text.slice(textOffset + current.word.word.length),
          words: item.words?.map((entry, i) =>
            i === wordIndex ? { ...entry, word, review: undefined } : entry,
          ),
        };
      }),
    );
    setDraft(null);
  };

  if (!open && !flagged.length) return null;

  const buttonClass = 'rounded border border-white/15 px-2 py-1 text-xs disabled:opacity-40';
  return (
    <div className="mt-2">
      <button
        type="button"
        aria-expanded={open}
        className="text-xs text-amber-300 hover:underline"
        onClick={() => {
          setOpen(!open);
          if (!open) goTo(currentIndex);
        }}
      >
        Review flagged words ({flagged.length})
      </button>
      {open && (
        <div className="mt-2 space-y-2 rounded-lg border border-amber-300/25 bg-ink-3 p-2">
          {current ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  className={buttonClass}
                  disabled={currentIndex === 0}
                  onClick={() => goTo(currentIndex - 1)}
                >
                  Previous flagged word
                </button>
                <button
                  type="button"
                  className={buttonClass}
                  disabled={currentIndex + 1 === flagged.length}
                  onClick={() => goTo(currentIndex + 1)}
                >
                  Next flagged word
                </button>
                <span aria-live="polite">
                  {currentIndex + 1} of {flagged.length}
                </span>
              </div>
              <p className="text-xs text-smoke">{current.segment.text}</p>
              <p className="text-xs text-smoke">
                {current.word.review?.alternative
                  ? `Other transcript: ${current.word.review.alternative}`
                  : 'Estimated timing. Listen to check this word.'}
              </p>
              <form
                className="space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  resolve();
                }}
                onKeyDown={(event) => {
                  if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight'))
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  goTo(currentIndex + (event.key === 'ArrowLeft' ? -1 : 1));
                }}
              >
                <input
                  aria-label="Correct flagged word"
                  value={draft ?? current.word.word}
                  onChange={(event) => setDraft(event.target.value)}
                  className="w-full rounded border border-white/15 bg-black/20 px-2 py-1 text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={buttonClass}
                    onClick={() => {
                      const start = Math.max(0, current.word.start - 0.35);
                      if (onPlayRange) onPlayRange(start, current.word.end + 0.35);
                      else onSeek(start);
                    }}
                  >
                    {onPlayRange ? 'Listen' : 'Jump to word'}
                  </button>
                  <button
                    type="button"
                    className={buttonClass}
                    onClick={() => resolve(current.word.word)}
                  >
                    Keep word
                  </button>
                  {current.word.review?.alternative &&
                    !/\s/u.test(current.word.review.alternative.trim()) && (
                      <button
                        type="button"
                        className={buttonClass}
                        onClick={() => resolve(current.word.review?.alternative)}
                      >
                        Use other transcript
                      </button>
                    )}
                  <button
                    type="submit"
                    disabled={!draft?.trim() || /\s/u.test(draft.trim())}
                    className="rounded bg-amber-300 px-2 py-1 text-xs font-medium text-black disabled:opacity-40"
                  >
                    Save correction
                  </button>
                </div>
              </form>
              <p className="text-[11px] text-mist">
                Alt + arrow keys moves between flagged words while editing.
              </p>
            </>
          ) : (
            <p role="status" className="text-xs text-smoke">
              All flagged words reviewed.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
