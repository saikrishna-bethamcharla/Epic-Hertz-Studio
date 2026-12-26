import { useEffect, useRef, useState } from 'react';
import { DEMO_SEGMENTS } from './constants';
import { getAssetUrl } from './utils/assetUrl';

const WORDS_PER_LINE = 3;

// Short lines, never crossing a sentence, each shown until the next one starts.
const LINES = DEMO_SEGMENTS.flatMap((segment) => {
  const words = segment.words ?? [];
  const lines = [];
  for (let i = 0; i < words.length; i += WORDS_PER_LINE) {
    lines.push(words.slice(i, i + WORDS_PER_LINE));
  }
  return lines;
});

/** The real sample video with live captions, muted and looping. */
export default function HeroReel({ still, highlight }: { still: boolean; highlight: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [active, setActive] = useState({ line: 0, word: 0 });

  useEffect(() => {
    const video = videoRef.current;
    if (!video || still) return;
    let frame = 0;
    const tick = () => {
      const time = video.currentTime;
      let line = 0;
      for (let i = 0; i < LINES.length; i++) if (LINES[i][0].start <= time) line = i;
      let word = 0;
      LINES[line].forEach((entry, i) => {
        if (entry.start <= time) word = i;
      });
      setActive((current) =>
        current.line === line && current.word === word ? current : { line, word },
      );
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    // Browsers may refuse autoplay (for example in low-power mode); the poster stays up.
    video.play()?.catch(() => {});
    return () => cancelAnimationFrame(frame);
  }, [still]);

  return (
    <>
      <video
        ref={videoRef}
        className="absolute inset-0 size-full object-cover"
        src={still ? undefined : getAssetUrl('assets/demo-reel.mp4')}
        poster={getAssetUrl('assets/demo-reel-poster.jpg')}
        muted
        loop
        playsInline
        preload={still ? 'none' : 'auto'}
        aria-label="Telugu video captioned in Tanglish"
      />
      <p
        aria-hidden="true"
        className="absolute inset-x-3 bottom-[17%] z-10 text-center text-xl font-black uppercase leading-tight text-white [text-shadow:0_2px_0_#000,0_0_8px_rgba(0,0,0,0.9)] sm:text-2xl"
      >
        {LINES[active.line].map((entry, i) => (
          <span
            key={entry.start}
            className="mx-1 inline-block"
            style={i === active.word ? { color: highlight } : undefined}
          >
            {entry.word}
          </span>
        ))}
      </p>
    </>
  );
}
