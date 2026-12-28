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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 overflow-y-auto">
      <motion.div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="prepare-media-title"
        tabIndex={-1}
        className="w-full max-w-md md:max-w-4xl rounded-xl bg-ink-2 border border-steel shadow-2xl p-6 sm:p-7 flex flex-col my-auto"
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        transition={{ duration: 0.2 }}
      >
        {/* Title & subtitle */}
        <div className="grid md:grid-cols-[5fr_6fr] md:gap-x-10">
          <div>
            <div className="mb-5">
              <h2
                id="prepare-media-title"
                className="text-2xl font-semibold text-bone tracking-tight"
              >
                Prepare your media
              </h2>
              <p className="text-[15px] text-mist mt-1.5 leading-relaxed">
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
                Extracted audio is sent to the transcription service. Your video stays on this
                device unless you upload a cloud copy.
              </p>
            </div>

            {/* Thumbnail preview */}
            <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-ink border border-steel mb-6 flex items-center justify-center">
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
          </div>
          <div>
            {/* Language settings */}
            <div className="flex flex-col gap-4">
              <div>
                <label
                  htmlFor="spoken-language"
                  className="mb-1.5 block text-[15px] font-medium text-bone"
                >
                  What language is spoken?
                </label>
                <div className="relative">
                  <select
                    id="spoken-language"
                    value={spokenLanguage}
                    onChange={(e) => handleLanguageChange(e.target.value as SpokenLanguage)}
                    className="field cursor-pointer appearance-none pr-11"
                  >
                    {LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code} className="bg-ink-3 text-bone">
                        {lang.nativeName.includes(lang.label)
                          ? lang.nativeName
                          : `${lang.nativeName} (${lang.label})`}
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
                <p className="text-sm text-mist mt-1.5">
                  Choose the language if you know it. Captions come out more accurate.
                </p>
              </div>

              {/* Caption Output Toggle (Tanglish vs Native Script) */}
              <div>
                <label className="mb-1.5 block text-[15px] font-medium text-bone">
                  Caption output
                </label>
                <div className="grid grid-cols-2 p-1 rounded-md bg-ink border border-steel gap-1">
                  <button
                    type="button"
                    onClick={() => handleScriptChange('romanized')}
                    className={`py-2.5 px-3 rounded text-[15px] font-semibold transition-all duration-150 ${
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
                    className={`py-2.5 px-3 rounded text-[15px] font-semibold transition-all duration-150 ${
                      scriptOutput === 'native'
                        ? 'bg-ink-3 text-amber-200 border border-amber-300/30 shadow-sm'
                        : 'text-smoke hover:text-bone'
                    }`}
                  >
                    {nativeLabel}
                  </button>
                </div>
                <p className="text-sm text-mist mt-2 leading-relaxed">
                  {scriptOutput === 'romanized'
                    ? `${activeLangName} in English letters. Recommended for Reels and Shorts.`
                    : `Authentic native ${activeLangName} script typography.`}
                </p>
              </div>
            </div>

            <div className="mt-4">
              <label htmlFor="project-script" className="block text-[15px] font-medium text-bone">
                Your script (optional)
              </label>
              <textarea
                id="project-script"
                value={script}
                rows={3}
                onChange={(event) => setScript(event.target.value)}
                aria-describedby="project-script-help"
                className="field mt-1.5"
                placeholder="Paste the words you recorded"
              />
              <p id="project-script-help" className="mt-1.5 text-sm leading-relaxed text-mist">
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
                className="field mt-2"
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
                className="btn btn-primary w-full"
              >
                <span>Continue</span>
              </button>

              <button type="button" onClick={onCancel} className="btn w-full">
                Cancel
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
