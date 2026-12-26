// ─── constants.ts — Epic Hertz Studio ─────────────────────────────────────────
// Centralized constants, types, and default values used across all subtitle tool modules.
// Most are re-exported from their original definitions to avoid duplication.
// New constants specific to this toolkit are defined inline.

// Re-export commonly used types from './types' for convenience
export type {
  AppStage,
  Segment,
  SegmentStyleOverride,
  CaptionStyle,
  SpokenLanguage,
  ScriptOutput,
  VideoAspectRatio,
  LowerThirdSpec,
  WordTimestamp,
} from './types';

// Re-export commonly used types from './engine/spec' for convenience
export type {
  TextCase,
  LowerThirdVariant,
  LowerThirdColors,
  LowerThirdPosition,
  LowerThirdVariant as LowerThirdVariantExported,
} from './engine/spec';

// Re-export DEFAULT_LOWER_THIRD from engine/spec (it's defined there)
export { DEFAULT_LOWER_THIRD } from './engine/spec';

// Re-export FONT_FAMILIES and related from engine/spec
export { FONT_FAMILIES, fontById, SCRIPT_FONTS, COMPLEX_SCRIPT } from './engine/spec';

// Re-export getEffectiveCaptionStyle from engine/spec
export { getEffectiveCaptionStyle } from './engine/spec';

// Re-export DEFAULT_STYLE from engine/presets (it's defined there, not spec)
export { DEFAULT_STYLE } from './engine/presets';

// Re-export layout utilities from v2/userPresets
export { getStoredLayout, saveStoredLayout, type WorkspaceLayout } from './v2/userPresets';

// ---------------------------------------------------------------------------
// Keybinding constants
// ---------------------------------------------------------------------------
export const KEYBINDINGS = {
  undo: ['MetaKey', 'Control'], // Cmd+Z / Ctrl+Z
  redo: ['MetaKey', 'KeyY'], // Cmd+Y / Ctrl+Y
  shortcuts: '?', // Show shortcuts cheat sheet
  escape: 'Escape',
  toggle_captions: '\\', // Backslash to toggle hide captions
  fullscreen: 'f',
  play_pause: ['MetaKey', 'Space'], // Cmd+Space / Space
  seek_backward: 'j',
  seek_forward: 'l',
  split_at_playhead: 's',
  delete: ['Delete', 'Backspace'],
  jump_prev: 'ArrowUp',
  jump_next: 'ArrowDown',
  collapse_left: '[', // Collapse left library panel
  collapse_right: ']', // Collapse right inspector panel
};

// ---------------------------------------------------------------------------
// Memory / export constants
// ---------------------------------------------------------------------------
export const MEMORY = {
  SAFE_QUALITY: 'standard',
  SAFE_RESOLUTION: '1080p',
  HIGH_MEMORY_THRESHOLD_MB: 950,
  EXPORT_QUALITIES: ['low', 'medium', 'high', 'lossless'] as const,
  EXPORT_RESOLUTIONS: ['720p', '1080p', '4K'] as const,
};

// ---------------------------------------------------------------------------
// Export quality/resolution recommendations based on memory budget
// ---------------------------------------------------------------------------
export const EXPORT_RECOMMENDATIONS = {
  [MEMORY.SAFE_QUALITY]: {
    minResolution: '720p' as const,
    maxResolution: '1080p' as const,
  },
  medium: {
    minResolution: '720p' as const,
    maxResolution: '4K' as const,
  },
  high: {
    minResolution: '1080p' as const,
    maxResolution: '4K' as const,
  },
};

// ---------------------------------------------------------------------------
// Default layout values
// ---------------------------------------------------------------------------
export const DEFAULT_LAYOUT = {
  leftWidth: 320,
  rightWidth: 320,
  timelineHeight: 280,
  isLeftCollapsed: false,
  isRightCollapsed: false,
};

// ---------------------------------------------------------------------------
// API endpoint constants
// ---------------------------------------------------------------------------
export const API = {
  RATE_LIMIT: '/api/rate-limit',
  TRANSCRIBE: '/api/transcribe',
};

// ---------------------------------------------------------------------------
// Storage keys
// ---------------------------------------------------------------------------
export const STORAGE = {
  GEMINI_API_KEY: 'epic_gemini_api_key',
  STORED_LAYOUT: 'stored_layout',
};

// ---------------------------------------------------------------------------
// Default project name pattern
// ---------------------------------------------------------------------------
export const PROJECT_NAME_PATTERN = /\\.[^/.]+$/;

// ---------------------------------------------------------------------------
// Captions for public/assets/demo-reel.mp4, timed against its recorded voice
// ---------------------------------------------------------------------------
export const DEMO_SEGMENTS: import('./types').Segment[] = [
  {
    id: 'demo-1',
    index: 1,
    start: 0.02,
    end: 2.48,
    text: 'Ee deevi okappudu oka nagaram madhyalo undedi!',
    words: [
      { word: 'Ee', start: 0.02, end: 0.14 },
      { word: 'deevi', start: 0.14, end: 0.41 },
      { word: 'okappudu', start: 0.41, end: 0.96 },
      { word: 'oka', start: 0.96, end: 1.17 },
      { word: 'nagaram', start: 1.17, end: 1.64 },
      { word: 'madhyalo', start: 1.64, end: 2.05 },
      { word: 'undedi!', start: 2.05, end: 2.48 },
    ],
  },
  {
    id: 'demo-2',
    index: 2,
    start: 3.24,
    end: 4.05,
    text: 'Nagarjunakonda.',
    words: [{ word: 'Nagarjunakonda.', start: 3.24, end: 4.05 }],
  },
  {
    id: 'demo-3',
    index: 3,
    start: 4.66,
    end: 7.34,
    text: '1700 ella kritham Ikshvakula rajadhani',
    words: [
      { word: '1700', start: 4.66, end: 5.59 },
      { word: 'ella', start: 5.59, end: 5.88 },
      { word: 'kritham', start: 5.88, end: 6.2 },
      { word: 'Ikshvakula', start: 6.2, end: 6.86 },
      { word: 'rajadhani', start: 6.86, end: 7.34 },
    ],
  },
  {
    id: 'demo-4',
    index: 4,
    start: 7.34,
    end: 8.28,
    text: 'Vijayapuri ikkade.',
    words: [
      { word: 'Vijayapuri', start: 7.34, end: 7.9 },
      { word: 'ikkade.', start: 7.9, end: 8.28 },
    ],
  },
  {
    id: 'demo-5',
    index: 5,
    start: 8.89,
    end: 11.46,
    text: 'Krishna nadi meeda Nagarjunasagar dam kadite,',
    words: [
      { word: 'Krishna', start: 8.89, end: 9.2 },
      { word: 'nadi', start: 9.2, end: 9.5 },
      { word: 'meeda', start: 9.5, end: 9.8 },
      { word: 'Nagarjunasagar', start: 9.8, end: 10.74 },
      { word: 'dam', start: 10.74, end: 10.98 },
      { word: 'kadite,', start: 10.98, end: 11.46 },
    ],
  },
  {
    id: 'demo-6',
    index: 6,
    start: 11.85,
    end: 13.3,
    text: 'ee loya motham munigipotundi.',
    words: [
      { word: 'ee', start: 11.85, end: 11.98 },
      { word: 'loya', start: 11.98, end: 12.23 },
      { word: 'motham', start: 12.23, end: 12.52 },
      { word: 'munigipotundi.', start: 12.52, end: 13.3 },
    ],
  },
];
