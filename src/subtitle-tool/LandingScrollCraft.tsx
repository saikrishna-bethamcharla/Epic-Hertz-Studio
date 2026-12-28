// ─── Homepage — Epic Hertz Studio ───────────────────────────────────────────
// Every example here is real: the hero plays the sample reel with its own captions,
// and the style gallery is drawn by the same engine the editor and exports use.

import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Upload, Play, Download } from 'lucide-react';
import HeroReel from './HeroReel';
import { desktopApp, WINDOWS_APP_URL } from './desktopApp';
import { onFontsChange } from './engine/fonts';
import { PRESETS } from './engine/presets';
import type { ScriptOutput, Segment } from './types';
import StyleThumbnail from './v2/StyleThumbnail';

interface LandingScrollCraftProps {
  onFileSelect: (file: File) => void;
  onTryDemo?: () => void;
  onSignIn?: () => void;
  /** Seconds a signed-out visitor may caption for free; 0 when unavailable. */
  guestTrialSeconds?: number;
}

const DEMO_SCRIPTS: Record<
  'te' | 'hi' | 'ta' | 'en',
  { romanized: string[]; native: string[]; label: string }
> = {
  te: {
    label: 'Telugu',
    romanized: ['Prathi', 'frame', 'lo', 'oka', 'katha', 'undali'],
    native: ['ప్రతి', 'ఫ్రేమ్', 'లో', 'ఒక', 'కథ', 'ఉండాలి'],
  },
  hi: {
    label: 'Hindi',
    romanized: ['Har', 'ek', 'kahani', 'mein', 'dum', 'hona', 'chahiye'],
    native: ['हर', 'एक', 'कहानी', 'में', 'दम', 'होना', 'चाहिए'],
  },
  ta: {
    label: 'Tamil',
    romanized: ['Ovvoru', 'frame-layum', 'oru', 'kadhai', 'irukku'],
    native: ['ஒவ்வொரு', 'ஃபிரேமிலும்', 'ஒரு', 'கதை', 'இருக்கு'],
  },
  en: {
    label: 'English',
    romanized: ['Every', 'single', 'frame', 'tells', 'a', 'story'],
    native: ['Every', 'single', 'frame', 'tells', 'a', 'story'],
  },
};

const DEMO_TIMESTAMPS: Record<'te' | 'hi' | 'ta' | 'en', Array<{ word: string; time: string }>> = {
  te: [
    { word: 'Prathi', time: '0.40s' },
    { word: 'frame', time: '0.72s' },
    { word: 'lo', time: '1.10s' },
    { word: 'oka', time: '1.40s' },
    { word: 'katha', time: '1.70s' },
    { word: 'undali', time: '2.10s' },
  ],
  hi: [
    { word: 'Har', time: '0.35s' },
    { word: 'ek', time: '0.57s' },
    { word: 'kahani', time: '0.90s' },
    { word: 'mein', time: '1.30s' },
    { word: 'dum', time: '1.61s' },
    { word: 'hona', time: '1.90s' },
    { word: 'chahiye', time: '2.26s' },
  ],
  ta: [
    { word: 'Ovvoru', time: '0.38s' },
    { word: 'frame-layum', time: '0.74s' },
    { word: 'oru', time: '1.12s' },
    { word: 'kadhai', time: '1.45s' },
    { word: 'irukku', time: '1.85s' },
  ],
  en: [
    { word: 'Every', time: '0.30s' },
    { word: 'single', time: '0.61s' },
    { word: 'frame', time: '0.95s' },
    { word: 'tells', time: '1.36s' },
    { word: 'a', time: '1.66s' },
    { word: 'story', time: '1.95s' },
  ],
};

const STYLE_SAMPLE: Segment = {
  id: 'homepage-style',
  index: 1,
  start: 0,
  end: 2.4,
  text: 'Prathi frame lo oka katha undali',
  words: ['Prathi', 'frame', 'lo', 'oka', 'katha', 'undali'].map((word, i) => ({
    word,
    start: i * 0.4,
    end: (i + 1) * 0.4,
  })),
};

const STYLE_IDS = ['pulse', 'block', 'slam', 'karaoke', 'neon', 'pill', 'cinema', 'minimal'];
const STYLES = PRESETS.filter(({ style }) => STYLE_IDS.includes(style.id));

const STEPS = [
  {
    title: 'Add your video',
    text: 'Choose the language you speak. If you have a script, paste it and the captions use your exact spelling.',
  },
  {
    title: 'Check and style',
    text: 'Correct any word, adjust its timing on the timeline, then pick a caption style.',
  },
  {
    title: 'Export',
    text: 'Save a finished video with the captions in it, or a file for the editing software you use.',
  },
];

const EXPORTS = [
  ['MP4', 'A finished video with the captions in the picture, at 24, 30 or 60 fps.'],
  ['SRT, VTT', 'Subtitle files for YouTube and most video players.'],
  ['XML, FCPXML, EDL', 'Timeline files for editing software.'],
  ['TXT', 'The plain transcript.'],
  ['ProRes 4444', 'Captions on a transparent background for Premiere Pro. Windows app only.'],
];

const LANG_CODES = ['te', 'hi', 'ta', 'en'] as const;
const headingClass = 'text-3xl font-semibold leading-tight tracking-tight text-balance sm:text-4xl';
const leadClass = 'mt-3 max-w-prose text-base leading-relaxed text-mist sm:text-lg';

function segmentClass(selected: boolean) {
  return `min-h-10 flex-1 cursor-pointer whitespace-nowrap rounded px-3.5 text-[15px] font-medium transition-colors ${
    selected ? 'bg-ink-3 text-bone' : 'text-mist hover:text-bone'
  }`;
}

/** Caption styles drawn by the real caption engine. One plays at a time. */
function StyleGallery({ still }: { still: boolean }) {
  const [playing, setPlaying] = useState(STYLES[0].style.id);
  const [fontsLoaded, setFontsLoaded] = useState(0);
  useEffect(() => onFontsChange(() => setFontsLoaded((count) => count + 1)), []);

  return (
    <ul className="mt-10 grid grid-cols-2 gap-x-4 gap-y-7 lg:grid-cols-4 lg:gap-x-5">
      {STYLES.map(({ style, blurb }) => {
        const selected = playing === style.id;
        return (
          <li key={style.id}>
            <button
              type="button"
              aria-pressed={selected}
              onClick={() => setPlaying(style.id)}
              onMouseEnter={() => setPlaying(style.id)}
              className="block w-full cursor-pointer rounded-lg text-left"
            >
              <span
                className={`block overflow-hidden rounded-lg border transition-colors ${
                  selected ? 'border-amber-400' : 'border-steel'
                }`}
              >
                <StyleThumbnail
                  key={fontsLoaded}
                  style={style}
                  sampleSegment={STYLE_SAMPLE}
                  isHovered={selected && !still}
                />
              </span>
              <span className="mt-3 block text-base font-semibold text-bone">{style.name}</span>
              <span className="mt-0.5 block text-sm leading-snug text-mist">{blurb}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function LandingScrollCraft({
  onFileSelect,
  onTryDemo,
  onSignIn: openSignIn,
  guestTrialSeconds = 0,
}: LandingScrollCraftProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Ask for an account only when the visitor has no free clip to use.
  const onSignIn = guestTrialSeconds > 0 ? undefined : openSignIn;
  const [isDragOver, setIsDragOver] = useState(false);
  const [sampleLang, setSampleLang] = useState<(typeof LANG_CODES)[number]>('te');
  const [scriptMode, setScriptMode] = useState<ScriptOutput>('native');
  const still = Boolean(useReducedMotion());
  const start = onSignIn ?? (() => fileInputRef.current?.click());

  // File drag & drop
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const files = e.dataTransfer.files;
    if (files?.[0]) {
      const file = files[0];
      if (
        file.type.startsWith('video/') ||
        file.type.startsWith('audio/') ||
        file.name.match(/\.(mp4|mov|webm|m4v|mkv)$/i)
      ) {
        onFileSelect(file);
      }
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files?.[0]) {
      onFileSelect(files[0]);
    }
    e.target.value = '';
  };

  const currentWords = DEMO_SCRIPTS[sampleLang][scriptMode];

  return (
    <div
      onDragOver={onSignIn ? undefined : handleDragOver}
      onDragLeave={onSignIn ? undefined : handleDragLeave}
      onDrop={onSignIn ? undefined : handleDrop}
      className="studio-surface-scroll relative h-full w-full overflow-y-auto overflow-x-hidden bg-ink text-bone"
      style={{ scrollBehavior: still ? 'auto' : 'smooth' }}
    >
      <AnimatePresence>
        {isDragOver && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center border-2 border-dashed border-amber-400 bg-ink/95 p-6"
          >
            <Upload className="size-8 text-amber-400" aria-hidden="true" />
            <p className="mt-3 text-xl font-semibold">Drop your video here</p>
            <p className="mt-1 text-[15px] text-mist">MP4, MOV, WebM or MKV</p>
          </motion.div>
        )}
      </AnimatePresence>

      <input
        ref={fileInputRef}
        type="file"
        aria-label="Video file"
        accept="video/*,audio/*,.mp4,.mov,.webm,.m4v"
        onChange={handleFileInputChange}
        className="hidden"
      />

      <section className="px-6 py-14 sm:py-20">
        <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1fr_auto] lg:gap-20">
          <div className="max-w-2xl">
            <h1 className="text-[clamp(2.5rem,5.6vw,4.5rem)] font-semibold leading-[1.02] tracking-[-0.03em] text-balance">
              Captions that match every word you say
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-mist sm:text-xl">
              Epic Hertz writes and times captions for Telugu, Hindi and Tamil videos, in native
              script or English letters. Style them, then export the finished video.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <button type="button" onClick={start} className="btn btn-primary min-h-12 px-6">
                <Upload className="size-4" aria-hidden="true" />
                {onSignIn ? 'Sign in to caption' : 'Caption my video'}
              </button>
              <button type="button" onClick={onTryDemo} className="btn min-h-12 px-6">
                <Play className="size-4" aria-hidden="true" />
                Sample Video
              </button>
            </div>
            {guestTrialSeconds > 0 && (
              <p className="mt-4 text-[15px] text-mist">
                First {guestTrialSeconds} seconds free. No sign-in needed.
              </p>
            )}
          </div>
          <div className="relative mx-auto aspect-[9/16] w-[270px] overflow-hidden rounded-xl border border-steel bg-ink-2 lg:w-[330px]">
            <HeroReel still={still} highlight="#FFE600" />
          </div>
        </div>
      </section>

      <section id="scripts" className="border-y border-steel bg-ink-2 px-6 py-16 sm:py-24">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <div>
            <h2 className={headingClass}>Your language, in the script your audience reads</h2>
            <p className={leadClass}>
              Write Telugu as తెలుగు or as Tanglish. Hindi and Tamil work the same way, and every
              word keeps its own start time.
            </p>
          </div>
          <div className="min-w-0">
            <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
              <div
                role="group"
                aria-label="Sample language"
                className="flex rounded-md border border-steel bg-ink p-1"
              >
                {LANG_CODES.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    aria-pressed={sampleLang === lang}
                    onClick={() => setSampleLang(lang)}
                    className={segmentClass(sampleLang === lang)}
                  >
                    {DEMO_SCRIPTS[lang].label}
                  </button>
                ))}
              </div>
              <div
                role="group"
                aria-label="Caption script"
                className="flex rounded-md border border-steel bg-ink p-1"
              >
                {(['native', 'romanized'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={scriptMode === mode}
                    onClick={() => setScriptMode(mode)}
                    className={segmentClass(scriptMode === mode)}
                  >
                    {mode === 'native' ? 'Native script' : 'English letters'}
                  </button>
                ))}
              </div>
            </div>
            <ol
              aria-live="polite"
              className="mt-4 flex min-h-52 flex-wrap content-center gap-x-6 gap-y-5 rounded-lg border border-steel bg-ink p-6 sm:p-9"
            >
              {currentWords.map((word, i) => (
                <li key={`${sampleLang}-${i}`}>
                  <span className="block text-2xl font-semibold leading-snug sm:text-4xl sm:leading-snug">
                    {word}
                  </span>
                  <span className="text-sm tabular-nums text-mist">
                    {DEMO_TIMESTAMPS[sampleLang][i]?.time}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section id="styles" className="px-6 py-16 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <h2 className={headingClass}>Caption styles made for vertical video</h2>
          <p className={leadClass}>
            These are drawn by the same engine as your export. Select one to play it.
          </p>
          <StyleGallery still={still} />
        </div>
      </section>

      <section className="border-y border-steel bg-ink-2 px-6 py-16 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <h2 className={headingClass}>From raw clip to captioned reel</h2>
          <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-10">
            {STEPS.map((step, i) => (
              <li key={step.title} className="border-t border-steel pt-5">
                <h3 className="text-xl font-semibold">
                  <span className="mr-2 tabular-nums text-amber-400">{i + 1}.</span>
                  {step.title}
                </h3>
                <p className="mt-2 text-base leading-relaxed text-mist">{step.text}</p>
              </li>
            ))}
          </ol>
          <p className="mt-10 max-w-prose text-[15px] leading-relaxed text-mist">
            Only the audio is sent for transcription. Editing and export run on your device, and
            your video stays there unless you choose to upload a private copy.
          </p>
        </div>
      </section>

      <section id="export" className="px-6 py-16 sm:py-24">
        <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <div>
            <h2 className={headingClass}>Export for the tools you already use</h2>
            {!desktopApp() && (
              <div className="panel mt-8 p-6">
                <h3 id="windows-app-title" className="text-xl font-semibold">
                  Epic Hertz for Windows
                </h3>
                <p className="mt-2 text-base leading-relaxed text-mist">
                  The same studio in its own window. It also exports transparent ProRes 4444, which
                  you can place straight over your footage in Premiere Pro.
                </p>
                <a href={WINDOWS_APP_URL} className="btn btn-primary mt-5">
                  <Download className="size-4" aria-hidden="true" />
                  Download for Windows
                </a>
                <p className="mt-3 text-sm text-mist">Windows 10 or 11. Needs internet to open.</p>
              </div>
            )}
          </div>
          <dl className="divide-y divide-steel border-y border-steel lg:self-start">
            {EXPORTS.map(([format, use]) => (
              <div key={format} className="grid gap-1 py-5 sm:grid-cols-[11rem_1fr] sm:gap-6">
                <dt className="text-lg font-semibold">{format}</dt>
                <dd className="text-base leading-relaxed text-mist">{use}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="border-t border-steel bg-ink-2 px-6 py-16 sm:py-20">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className={headingClass}>Caption your next video</h2>
            <p className={leadClass}>
              {onSignIn
                ? 'Sign in to start, or open the sample video to look around the editor.'
                : 'Drop a video anywhere on this page, or choose a file.'}
            </p>
          </div>
          <button
            type="button"
            onClick={start}
            className="btn btn-primary min-h-12 shrink-0 px-6 md:self-center"
          >
            {onSignIn ? 'Sign in' : 'Choose a video'}
          </button>
        </div>
      </section>

      <footer className="border-t border-steel bg-ink px-6 py-10">
        <div className="mx-auto grid max-w-6xl gap-6 sm:grid-cols-2 sm:gap-12">
          <details className="self-start text-[15px]">
            <summary className="cursor-pointer py-1 font-semibold text-bone">
              What happens to my media?
            </summary>
            <p className="mt-2 max-w-prose leading-relaxed text-mist">
              Epic Hertz extracts audio in your browser and sends it to Sarvam, Deepgram or Gemini
              for transcription. Editing and video export run on your device. Signed-in caption
              projects are backed up in Supabase. Video stays on your device unless you choose a
              cloud upload. Use Account to export project data or delete your account.
            </p>
          </details>
          <details className="self-start text-[15px]">
            <summary className="cursor-pointer py-1 font-semibold text-bone">
              Help and browser compatibility
            </summary>
            <p className="mt-2 max-w-prose leading-relaxed text-mist">
              For large videos and cloud proxies, use a recent desktop browser. If a cloud upload
              fails, you can keep editing the original locally. If a transcription stops, retry from
              the same tab to reuse completed audio parts.
            </p>
            <a
              href="https://github.com/saikrishna-bethamcharla/Epic-Hertz-Studio/issues"
              target="_blank"
              rel="noreferrer"
              className="text-link mt-3 inline-block"
            >
              Report an issue on GitHub
            </a>
            <p className="mt-1 text-sm text-mist">
              Avoid sharing private clips, captions, or account details in public reports.
            </p>
          </details>
        </div>
      </footer>
    </div>
  );
}
