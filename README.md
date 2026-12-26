# ⚡ EPIC HERTZ STUDIO

A high-performance, AI-powered auto-captioning and kinetic subtitle studio designed for Creators, Reels, TikTok, and YouTube Shorts.

<p align="center">
  <img src="public/assets/og-epic-hertz.jpg" alt="Epic Hertz Studio — AI auto-captions for Telugu, Hindi and Tamil" width="100%" />
</p>

<p align="center">
  <a href="https://epic-hertz-studio.vercel.app/" target="_blank">
    <img src="https://img.shields.io/badge/Production_Cloud-epic--hertz--studio.vercel.app-38BDF8?style=for-the-badge&logo=vercel&logoColor=black" alt="Vercel App" />
  </a>
  <a href="https://saikrishna-bethamcharla.github.io/Epic-Hertz-Studio/" target="_blank">
    <img src="https://img.shields.io/badge/GitHub_Pages-saikrishna--bethamcharla.github.io-8B5CF6?style=for-the-badge&logo=github&logoColor=white" alt="GitHub Pages" />
  </a>
  <img src="https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge" alt="MIT License" />
</p>

---

## ✨ Features

### 🌌 3D Scroll-Craft Landing Experience
- **Dimensional 3D Hero:** Multi-plane parallax responding dynamically to cursor position.
- **"Raw vs. Viral" Split-Scrub Curtain:** Interactive before-and-after slider comparing raw footage with kinetic captioned video in real time.
- **Horizontal Reel Runway:** 9:16 vertical smartphone previews showcasing trending creator typography and karaoke sync.
- **HTML5 Canvas Soundwave Sculptor:** Real-time multi-harmonic audio waveform canvas with reactive frequency spectrum bars.
- **1-Click Demo Launcher:** Instant test drive with browser-generated demo reels without requiring an immediate file upload.

### 🌐 Multilingual & Transliteration Engine
- **Languages:** Telugu, Hindi, English, Tamil, Kannada, Malayalam, Marathi, Bengali, Spanish, French, and Auto-Detect.
- **Dual Script Modes:**
  - **Romanized (Tanglish / Hinglish / Manglish):** Conversational regional speech transcribed in Latin letters for high retention.
  - **Native Indic Scripts:** Pure rendering for regional typography (తెలుగు లిపి, हिन्दी, தமிழ், etc.).

### 🎨 Caption Engine & Style Library
One Canvas 2D engine (`src/subtitle-tool/engine/`) renders the live preview, the gallery thumbnails **and** the exported video, so the export always matches what you see.

- **15 original presets** in four groups: *Viral* (Pulse, Block, Slam, Comic), *Kinetic* (Stack, Karaoke, Typed, Glitch), *Glow & colour* (Neon, Ember, Gilt) and *Film & clean* (Cinema, Broadcast, Pill, Minimal). Gallery thumbnails animate on hover and use **your own captions**.
- **Real typography:** self-hosted open-source fonts (Montserrat, Poppins, Inter, Anton, Bebas Neue, Oswald, Archivo Black, Playfair Display, Bangers) plus Noto Sans for Telugu, Devanagari, Tamil, Kannada, Malayalam and Bengali, loaded on demand. See `public/fonts/OFL-NOTICE.md`.
- **Motion:** spring and eased entrances (pop, slide, zoom slam, blur, mask reveal, drop, typewriter, glitch), exits, per-line / per-word / per-letter stagger, bounce and tilt.
- **Highlighting the spoken word:** colour, a box that glides between words, underline, or a karaoke colour sweep, with optional pop scale and dimmed upcoming words.
- **Treatments:** gradient fills, outline, soft shadow, glow, 3-D extrusion, and block or per-line background plates.
- **Indic-script aware:** conjuncts are shaped correctly; those scripts are never split into letters or tracked out, and get extra line height.
- **Direct manipulation:** drag the captions in the preview (snaps to centre lines), or use the position controls.

### 🎬 Pro 3-Column Studio Editor
- **Caption Editor:** Word-level timestamp precision, split/merge segments, inline search, and hotkeys.
- **Center Reel Player:** 60fps `requestAnimationFrame` sync loop, per-video acoustic onset calibrated timing lead (with presets and manual override slider) to eliminate vocal lag, and safe-zone overlays for Instagram Reels, TikTok, and YouTube Shorts.
- **Multi-Track Timeline:** Waveform visualizer, zoom, split, trim, and scrub playhead.
- **Style panel:** a live preset gallery plus a Customize tab (text, colour, highlight, effects, motion, position & timing).
- **Responsive:** on phones the editor switches to a preview-on-top layout with Captions / Styles / Timeline tabs.

### ⚡ Zero-Config Export
- **Lossless Subtitles:** Download industry-standard `.srt`, `.vtt`, or clean `.txt` transcripts.
- **Animated burn-in (default):** the caption engine draws every frame of your video, so animation, highlights and fonts are baked in exactly as previewed. It uses WebCodecs (via [Mediabunny](https://mediabunny.dev)): the source is decoded frame by frame, captions are drawn on top, and the result is hardware-encoded to H.264 MP4 with the original frame rate and audio kept. Choose Standard / High / Maximum quality and Original / up to 1080p size. Direct-to-disk streaming is supported in Chromium browsers via the File System Access API to avoid tab memory bloat.
  - **Automatic fallbacks:** if the browser can't do this (no WebCodecs encoder, or audio that can't be carried over), export falls back seamlessly to a real-time canvas capture stream. A file is never produced silently without its sound.

---

## 🛠️ Tech Stack

<div align="center">
  <img src="https://skillicons.dev/icons?i=react,ts,vite,tailwind&perline=4" alt="Tech Stack Icons" />
</div>

<br/>

- **Framework:** React 18, TypeScript, Vite 6
- **Styling:** Tailwind CSS 4
- **Motion & Interactions:** Framer Motion 11
- **Media Processing:** WebCodecs, Mediabunny, Web Audio API, Canvas 2D
- **AI Speech-to-Text:** Sarvam for Telugu, Deepgram and Google Gemini for other languages, via Vercel Serverless proxy (`/api/transcribe`)

---

## 🚀 Running Locally

### Prerequisites
- Node.js 20+ (Node.js 22+ recommended)
- npm 10+

### Setup

```bash
# Clone the repository
git clone https://github.com/saikrishna-bethamcharla/Epic-Hertz-Studio.git
cd Epic-Hertz-Studio

# Install dependencies
npm install

# Start development server
npm run dev
```

Open [http://localhost:5173/](http://localhost:5173/) in your browser.

### Transcription API (local)

`npm run dev` serves only the front end. To exercise `/api/transcribe` locally, run `npx vercel dev` with a `.env.local` copied from `.env.example`.

### Production Build & Tests

```bash
# Run unit test suite (Vitest)
npm run test

# Typecheck TypeScript definitions
npm run typecheck

# Format code with Prettier
npm run format

# Production build & preview
npm run build
npm run preview
```

---

## 🖥️ Windows app

`desktop/` holds an Electron app that opens the live site in its own window. Site updates reach it without a new installer. It adds one thing a browser cannot do: transparent **ProRes 4444** export (captions only, no sound) for Premiere Pro.

```bash
cd desktop
npm run setup   # installs Electron and FFmpeg
npm start       # opens the live site; set EPIC_URL=http://127.0.0.1:5173 for a dev server
npm run dist    # builds release/Epic-Hertz-Studio-Setup.exe for x64 and ARM
```

The site's download button points to the newest GitHub release. Attach the installer there with the exact name `Epic-Hertz-Studio-Setup.exe`. It is not code-signed, so Windows shows a warning on first install.

---

## 🌐 Browser Support Matrix

Epic Hertz Studio runs 100% in-browser without server-side video rendering.

| Browser / Platform | Video Export Engine | Direct-to-Disk Streaming | Audio Extraction |
| :--- | :--- | :--- | :--- |
| **Google Chrome (Desktop)** | WebCodecs Hardware Accel (`mediabunny`) | Supported (`showSaveFilePicker`) | Native Web Audio API |
| **Microsoft Edge (Desktop)** | WebCodecs Hardware Accel (`mediabunny`) | Supported (`showSaveFilePicker`) | Native Web Audio API |
| **Apple Safari (macOS & iOS)** | WebCodecs Hardware Accel (`mediabunny`) | In-Memory (`BufferTarget`) | Native Web Audio API |
| **Mozilla Firefox** | Real-Time Canvas Capture Fallback | In-Memory (`BufferTarget`) | Native Web Audio API |
| **Chrome / Android** | WebCodecs Hardware Accel (`mediabunny`) | In-Memory (`BufferTarget`) | Native Web Audio API |

### Browser audio extraction
- Files over 250 MB use audio-track extraction in the browser. The original video stays local. Large-file support depends on the browser being able to decode the audio codec.

---

## 📦 Third-party notices

- **Mediabunny** (export pipeline): MPL-2.0. Used unmodified as a dependency.
- **FFmpeg** (Windows app only): GPL-3.0-or-later, from `ffmpeg-static`. Runs as a separate program; its licence ships in the app's `resources/ffmpeg` folder.
- **Fonts** in `public/fonts/`: SIL Open Font License 1.1 (see `public/fonts/OFL-NOTICE.md`).

---

## 🔐 Deployment & Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | yes | Server-side Gemini key. **Never** prefix it with `VITE_` (Vite would publish it in the JS bundle). |
| `SARVAM_API_KEY` | for best Telugu | Server-side Sarvam key. First choice for Telugu script and Romanized Telugu; without it, Telugu uses Deepgram and Gemini. |
| `DEEPGRAM_API_KEY` | recommended | Server-side Deepgram key. Word timing for other languages, and the Telugu backup. |
| `ALLOWED_ORIGINS` | no | Comma-separated origins allowed to call the API (defaults: production, GitHub Pages, localhost). Add preview URLs here. |
| `UPSTASH_REDIS_REST_URL` / `_TOKEN` | for the free trial | Shared usage counter. Without it, signed-out visitors cannot use the 30-second free trial. |
| `GUEST_DAILY_LIMIT` | no | Free-trial clips per day across the site (default 100, 0 turns the trial off). |
| `GUEST_IP_DAILY_LIMIT` | no | Free-trial clips per day per visitor address (default 5). |
| `GLOBAL_DAILY_LIMIT` | no | Optional site-wide daily transcription request cap. Disabled by default. |
| `MAX_AUDIO_BYTES` | no | Per-request audio cap (default 4.4 MB, just under Vercel's body limit). |
| `GEMINI_MODELS` | no | Comma-separated Gemini fallback order (default `gemini-3.5-flash-lite`, `gemini-3.6-flash`, `gemini-3.8-flash`). |

**How long videos work:** the browser extracts 16 kHz mono audio, splits it at the quietest moment near every ~100 s, sends the pieces two at a time, then stitches the captions back onto one timeline. Rate-limit and overload responses are retried automatically.

---

## 🏗️ Project Architecture

```
Epic-Hertz-Studio/
├── api/
│   ├── transcribe.js             # Vercel serverless proxy: origin allowlist, optional studio capacity cap, transcription models
│   └── _lib/parse.js             # Caption JSON/SRT parsing & timestamp normalisation (not deployed as an endpoint)
├── public/                       # Static fonts, grain textures & web assets
├── src/
│   ├── App.tsx                   # Studio root application mount
│   ├── main.tsx                  # Application entry point & error boundary
│   ├── index.css                 # Tailwind 4 design system
│   ├── subtitle-tool/
│   │   ├── SubtitleTool.tsx      # Main Studio lifecycle controller
│   │   ├── LandingScrollCraft.tsx# 3D Scroll-Craft interactive landing showcase
│   │   ├── VideoPreview.tsx      # 60fps reel player with safe-zone overlays
│   │   ├── CaptionEditor.tsx     # Left-side transcript & segment editor
│   │   ├── Timeline.tsx          # Multi-track audio waveform timeline
│   │   ├── PrepareMediaModal.tsx # Pre-processing language & script selector
│   │   ├── ExportModal.tsx       # Export options (SRT, VTT, TXT, Hardsub MP4)
│   │   ├── editor/               # SegmentStyleDrawer & SegmentWordEditor sub-components
│   │   ├── hooks/                # Modular hooks (usePlayback, useTranscription, useProjectAutosave)
│   │   ├── v2/                   # v2 Studio UI (LibraryPanel, InspectorPanel, TopBar, ProjectManagerModal)
│   │   ├── api/
│   │   │   └── transcribe.ts     # Chunked upload, retries, acoustic onset alignment, timeline stitching
│   │   ├── engine/               # Caption engine: render.ts, presets.ts, spec.ts, fonts.ts, util.ts, compat.ts
│   │   ├── CaptionCanvas.tsx     # Preview overlay: follows the video rect, drag-to-position
│   │   └── utils/
│   │       ├── alignWords.ts     # Acoustic short-time energy onset alignment (±120ms) & anomaly detection
│   │       ├── burnCaptionsCanvas.ts # Real-time canvas fallback
│   │       ├── exportVideo.ts    # WebCodecs + Mediabunny hardware-accelerated MP4 encoder (direct-to-disk streaming)
│   │       ├── extractAudio.ts   # Client-side 16kHz mono WAV resampler (Web Audio API)
│   │       ├── projectStorage.ts # IndexedDB v2 multi-project database (projects + media stores)
│   │       ├── readability.ts    # CPS/WPM, length & reading pacing diagnostics
│   │       ├── speakers.ts       # Speaker tagging & badge styling
│   │       ├── splitAudio.ts     # Silence-aware chunking + timeline merge
│   │       └── srt.ts            # Subtitle format serializers
├── tests/                        # Vitest automated test suites (52 unit tests)
│   ├── alignWords.test.ts        # Synthetic audio onset alignment tests
│   ├── export.test.ts           # Pre-flight memory estimation tests
│   ├── parse.test.ts            # Gemini JSON & time parser tests
│   ├── projectStorage.test.ts   # Multi-project IndexedDB v2 & legacy migration tests
│   ├── readability.test.ts      # Subtitle reading speed & duration tests
│   ├── splitAudio.test.ts       # WAV silence detection & chunk splitting tests
│   └── srt.test.ts              # SRT/VTT formatting & round-trip tests
```

---

## 📄 License

MIT © [Sai Krishna Bethamcharla](https://github.com/saikrishna-bethamcharla)
