import { workspaceKey } from '../account/workspace';
import { readPreference, setPreference } from '../account/preferences';
// ─── PrepareMediaModal ────────────────────────────────────────────────────────
// ReplixCaptions-style pre-processing modal: video thumbnail preview, spoken language
// selector, and Romanized (Tanglish/Hinglish) vs Native Script output toggle.

import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useModalA11y } from './hooks/useModalA11y';
import { scriptSettings } from './utils/applyScript';
import type { SpokenLanguage, ScriptOutput } from './types';

interface PrepareMediaModalProps {
  videoFile: File;
  error?: string | null;
  projectId?: string;
  guestTrialSeconds?: number;
  onSignIn?: () => void;
  onContinue: (config: {
    spokenLanguage: SpokenLanguage;
    scriptOutput: ScriptOutput;
    terms?: string[];
    script?: string;
  }) => void;
  onCancel: () => void;
}

const PREF_LANG_KEY = 'ehs.pref.spokenLanguage';
const PREF_SCRIPT_KEY = 'ehs.pref.scriptOutput';

const LANGUAGES: Array<{ code: SpokenLanguage; label: string; nativeName: string }> = [
  { code: 'auto', label: 'Auto Detect', nativeName: 'Auto Detect (Recommended)' },
  { code: 'en', label: 'English', nativeName: 'English' },
  { code: 'te', label: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'hi', label: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'ta', label: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'kn', label: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { code: 'ml', label: 'Malayalam', nativeName: 'മലയാളം' },
  { code: 'mr', label: 'Marathi', nativeName: 'मराठी' },
  { code: 'bn', label: 'Bengali', nativeName: 'বাংলা' },
];

function getInitialLanguage(): SpokenLanguage {
  try {
    const saved = readPreference(PREF_LANG_KEY) as SpokenLanguage | null;
    if (saved && ['auto', 'en', 'te', 'hi', 'ta', 'kn', 'ml', 'mr', 'bn'].includes(saved)) {
      return saved;
    }
  } catch {}
  return 'auto';
}

function getInitialScript(): ScriptOutput {
  try {
    const saved = readPreference(PREF_SCRIPT_KEY) as ScriptOutput | null;
    if (saved === 'romanized' || saved === 'native') return saved;
  } catch {}
  return 'romanized';
}

export default function PrepareMediaModal({
  videoFile,
  error,
  projectId,
  guestTrialSeconds = 0,
  onSignIn,
  onContinue,
  onCancel,
}: PrepareMediaModalProps) {
  const vocabularyKey = projectId ? workspaceKey(`ehs.project-vocabulary.${projectId}`) : null;
  const [vocabulary, setVocabulary] = useState(() => {
    try {
      return vocabularyKey ? (localStorage.getItem(vocabularyKey) ?? '') : '';
    } catch {
      return '';
    }
  });
  const scriptKey = projectId ? workspaceKey(`ehs.project-script.${projectId}`) : null;
  const [script, setScript] = useState(() => {
    try {
      return scriptKey ? (localStorage.getItem(scriptKey) ?? '') : '';
    } catch {
      return '';
    }
  });
  const [spokenLanguage, setSpokenLanguage] = useState<SpokenLanguage>(getInitialLanguage);
  const [scriptOutput, setScriptOutput] = useState<ScriptOutput>(getInitialScript);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);

  const modalRef = useModalA11y<HTMLDivElement>({
    isOpen: true,
    onClose: onCancel,
  });

  const handleLanguageChange = (lang: SpokenLanguage) => {
    setSpokenLanguage(lang);
    try {
      setPreference(PREF_LANG_KEY, lang);
    } catch {}
  };

  const handleScriptChange = (script: ScriptOutput) => {
    setScriptOutput(script);
    try {
      setPreference(PREF_SCRIPT_KEY, script);
    } catch {}
  };

  // Generate thumbnail from video file
  useEffect(() => {
    let isCancelled = false;
    const url = URL.createObjectURL(videoFile);
    const video = document.createElement('video');
    video.src = url;
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;

    const handleLoadedData = () => {
      // Seek slightly into the video for a good thumbnail frame
      video.currentTime = Math.min(1.0, video.duration > 0.5 ? 0.5 : 0);
    };

    const handleSeeked = () => {
      if (isCancelled) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 360;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          setThumbnailUrl(dataUrl);
        }
      } catch (err) {
        console.warn('Could not extract thumbnail:', err);
      } finally {
        cleanup();
      }
    };

    const cleanup = () => {
      video.removeEventListener('loadeddata', handleLoadedData);
      video.removeEventListener('seeked', handleSeeked);
      URL.revokeObjectURL(url);
    };

    video.addEventListener('loadeddata', handleLoadedData);
    video.addEventListener('seeked', handleSeeked);
    video.load();

    return () => {
      isCancelled = true;
      cleanup();
    };
  }, [videoFile]);

  // Dynamic labels for Romanized script based on selected language
  const romanizedLabel = useMemo(() => {
    switch (spokenLanguage) {
      case 'te':
        return 'Tanglish';
      case 'hi':
        return 'Hinglish';
      case 'ta':
        return 'Tanglish / Tamil';
      case 'en':
        return 'English';
      default:
        return 'Romanized';
    }
  }, [spokenLanguage]);

  const nativeLabel = useMemo(() => {
    const found = LANGUAGES.find((l) => l.code === spokenLanguage);
    if (!found || spokenLanguage === 'auto' || spokenLanguage === 'en') {
      return 'Native Script';
    }
    return `${found.nativeName} లిపి`;
  }, [spokenLanguage]);

  const activeLangName = useMemo(() => {
    return LANGUAGES.find((l) => l.code === spokenLanguage)?.label || 'Audio';
  }, [spokenLanguage]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto">
      <motion.div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="prepare-media-title"
        tabIndex={-1}
        className="w-full max-w-md rounded-2xl bg-ink-2 border border-white/[0.12] shadow-2xl p-6 sm:p-7 flex flex-col my-auto"
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        transition={{ duration: 0.2 }}
      >
        {/* Title & subtitle */}
        <div className="text-center mb-5">
          <h2
            id="prepare-media-title"
            className="text-xl sm:text-2xl font-bold text-bone tracking-tight"
          >
            Prepare your media
          </h2>
          <p className="text-sm text-smoke mt-1.5 leading-relaxed">
            Choose how captions should appear before processing starts.
          </p>
          {error && (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-crimson/35 bg-crimson/10 p-2 text-xs text-crimson-2"
            >
              {error}
              {onSignIn && (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="ml-2 font-semibold text-bone underline underline-offset-2"
                >
                  Sign in
                </button>
              )}
            </p>
          )}
          {guestTrialSeconds > 0 && (
            <p className="mt-2 text-xs font-medium text-amber-300">
              Free trial: we caption the first {guestTrialSeconds} seconds. No account needed.
            </p>
          )}
          <p className="mt-2 text-xs text-mist">
            Extracted audio is sent to the transcription service. Your video stays on this device
            unless you upload a cloud copy.
          </p>
        </div>

        {/* Thumbnail preview */}
        <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black/60 border border-white/10 mb-3 shadow-inner flex items-center justify-center">
          {thumbnailUrl ? (
            <img
              src={thumbnailUrl}
              alt="Video preview thumbnail"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-smoke text-xs gap-1.5">
              <div className="w-6 h-6 border-2 border-white/20 border-t-white/70 rounded-full animate-spin" />
              <span>Loading preview…</span>
            </div>
          )}
        </div>

        {/* Status indicator */}
        <div className="flex items-center gap-2 mb-6">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
          </span>
          <span className="text-xs font-medium text-emerald-400/90 tracking-wide">
            Ready for processing
          </span>
        </div>

        {/* Language settings */}
        <div className="flex flex-col gap-4">
          <div>
            <div className="text-[11px] font-semibold text-smoke tracking-wider uppercase mb-2">
              Language Settings
            </div>
            <label className="text-xs text-mist block mb-1.5 font-medium">
              What language is spoken?
            </label>
            <div className="relative">
              <select
                value={spokenLanguage}
                onChange={(e) => handleLanguageChange(e.target.value as SpokenLanguage)}
                className="w-full appearance-none bg-[#212120] hover:bg-[#282826] border border-white/15 focus:border-amber-400/70 rounded-xl px-4 py-3 text-sm text-bone font-medium focus:outline-none transition-colors cursor-pointer"
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code} className="bg-[#212120] text-bone">
                    {lang.nativeName} ({lang.label})
                  </option>
                ))}
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-4 text-smoke">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 9l-7 7-7-7"
                  />
                </svg>
              </div>
            </div>
            <p className="text-[11px] text-smoke mt-1.5">
              Speech recognition automatically detects speech cadence and dialogue boundaries.
            </p>
          </div>

          {/* Caption Output Toggle (Tanglish vs Native Script) */}
          <div>
            <label className="text-xs text-mist block mb-2 font-medium">Caption output</label>
            <div className="grid grid-cols-2 p-1 rounded-xl bg-ink-2 border border-white/10 gap-1">
              <button
                type="button"
                onClick={() => handleScriptChange('romanized')}
                className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-all duration-150 ${
                  scriptOutput === 'romanized'
                    ? 'bg-ink-3 text-amber-200 border border-amber-300/30 shadow-sm'
                    : 'text-smoke hover:text-bone'
                }`}
              >
                {romanizedLabel}
              </button>
              <button
                type="button"
                onClick={() => handleScriptChange('native')}
                className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-all duration-150 ${
                  scriptOutput === 'native'
                    ? 'bg-ink-3 text-amber-200 border border-amber-300/30 shadow-sm'
                    : 'text-smoke hover:text-bone'
                }`}
              >
                {nativeLabel}
              </button>
            </div>
            <p className="text-[11px] text-smoke mt-2 leading-relaxed">
              {scriptOutput === 'romanized'
                ? `${activeLangName} in English letters. Recommended for Reels and Shorts.`
                : `Authentic native ${activeLangName} script typography.`}
            </p>
          </div>
        </div>

        <div className="mt-4">
          <label htmlFor="project-script" className="block text-xs font-medium text-mist">
            Your script (optional)
          </label>
          <textarea
            id="project-script"
            value={script}
            rows={3}
            onChange={(event) => setScript(event.target.value)}
            aria-describedby="project-script-help"
            className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#212120] p-3 text-sm text-bone"
            placeholder="Paste the words you recorded"
          />
          <p id="project-script-help" className="mt-1.5 text-[11px] leading-relaxed text-smoke">
            {script.trim()
              ? 'Captions will use this spelling and alphabet, timed to your voice. This replaces the caption output choice above.'
              : 'Captions use your exact words, timed to your voice. Paste only what is spoken.'}
          </p>
        </div>

        <details className="mt-4 rounded-lg border border-white/10 px-3 py-2">
          <summary className="cursor-pointer text-sm text-bone">Project vocabulary</summary>
          <label htmlFor="project-terms" className="mt-2 block text-xs text-mist">
            Add names or phrases, one per line. Saved for this project on this browser.
          </label>
          <textarea
            id="project-terms"
            value={vocabulary}
            rows={2}
            maxLength={700}
            onChange={(event) => setVocabulary(event.target.value)}
            className="mt-2 w-full rounded-md border border-steel bg-ink p-2 text-sm text-bone"
            placeholder={'AI thone\nEpic Hertz'}
          />
        </details>

        {/* Action buttons */}
        <div className="flex flex-col gap-2 mt-7">
          <button
            type="button"
            onClick={() => {
              try {
                if (vocabularyKey) localStorage.setItem(vocabularyKey, vocabulary);
                if (scriptKey) localStorage.setItem(scriptKey, script);
              } catch {}
              onContinue({
                spokenLanguage,
                scriptOutput,
                ...(script.trim() && { script, ...scriptSettings(script, spokenLanguage) }),
                terms: vocabulary
                  .split('\n')
                  .map((term) => term.trim())
                  .filter(Boolean),
              });
            }}
            className="w-full py-3.5 px-6 rounded-full bg-[#FAF6EE] text-[#141413] font-semibold text-sm hover:bg-white hover:shadow-lg active:scale-[0.99] transition-all duration-150 flex items-center justify-center gap-2"
          >
            <span>Continue</span>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.2}
                d="M14 5l7 7m0 0l-7 7m7-7H3"
              />
            </svg>
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="w-full py-2 text-xs text-smoke hover:text-bone transition-colors font-medium text-center"
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </div>
  );
}
