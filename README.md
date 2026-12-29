# SonicView

**SonicView is an open-source music player and discovery platform — and developers are warmly welcome to contribute, collaborate, report issues, and help shape its future.**

Built for both web (PWA) and Android, SonicView combines smooth native background playback, a studio-grade 10-band equalizer and DSP engine, dual recommendation engines, strict music-only filtering, synced lyrics, offline downloads, and full Dark/Light Mode theming with a strong local-first privacy model.

---

## Table of Contents

1. [Overview](#overview)
2. [Screens & Navigation](#screens--navigation)
3. [Core Features in Detail](#core-features-in-detail)
   - [Audio Playback & Background Service](#audio-playback--background-service)
   - [10-Band Studio Equalizer & DSP Engine](#10-band-studio-equalizer--dsp-engine)
   - [Dual Recommendation Architecture](#dual-recommendation-architecture)
   - [Strict Music-Only Filtering](#strict-music-only-filtering)
   - [Offline Library, Playlists & Local Files](#offline-library-playlists--local-files)
   - [Synced Lyrics & Visual Experience](#synced-lyrics--visual-experience)
   - [Appearance, Themes & UI Polish](#appearance-themes--ui-polish)
   - [On-Device Listening Stats](#on-device-listening-stats)
   - [Local Notifications](#local-notifications)
   - [Backup, Restore & Storage Management](#backup-restore--storage-management)
4. [Settings Reference](#settings-reference)
5. [Architecture & Tech Stack](#architecture--tech-stack)
6. [Project Structure](#project-structure)
7. [Getting Started for Developers](#getting-started-for-developers)
8. [Development Guidelines](#development-guidelines)
9. [Privacy & Local-First Principles](#privacy--local-first-principles)
10. [Contributing](#contributing)
11. [Author & Community](#author--community)

---

## Overview

SonicView was created with a simple goal: deliver a fast, clean, distraction-free listening experience with serious audio engineering and smart, on-device music discovery. Whether you are a listener who cares about audio shaping and offline reliability or a developer interested in modern React, Capacitor, Android Media3, Web Audio DSP, or client-side recommendation systems, SonicView is open for you to explore and build upon.

---

## Screens & Navigation

The app is organized around a floating bottom navigation bar, a persistent mini-player, and a full-screen Now Playing view:

| Screen | Purpose |
| :--- | :--- |
| **Home** | Contextual greeting, quick search pill, mood filters, **Quick Picks**, **Listen Again**, **Music with Videos**, **Curated for This Hour**, artist radios, personalized mixes, and discovery stations |
| **Search** | Real-time query suggestions, instant song search, swipe-to-queue (`Add to queue`), Like, Play, and Add to Playlist controls |
| **Library** | **Playlists**, **Downloaded** (`Music` folder + downloaded playlists), **Favorites**, **Device Files**, **History**, and **Stats** |
| **Settings** | Appearance (Dark/Light Mode & accent glow), Audio Engine & DSP, Content & Region, Advanced Recommendation Engine, Notifications, Lyrics & Display, Storage & Backup, and About |
| **Mini-Player** | Quick artwork preview, track title/artist, Favorite, Previous, Play/Pause, Next, and Close controls floating above navigation |
| **Full Player** | Fluid ambient artwork backdrop, rotating vinyl disc, wavy seek scrubber, transport controls, Sleep Timer, offline download button with progress ring, and tabbed **Lyrics / Up Next / Advanced** panel |

---

## Core Features in Detail

### Audio Playback & Background Service

- **Native Android Audio Engine:** Built on AndroidX Media3 (ExoPlayer) with an FFmpeg decoder extension for broad format support and smooth, responsive buffering.
- **Reliable Background Playback:** Continues playing seamlessly when switching apps or locking the screen, complete with foreground media notification controls and lock-screen artwork.
- **Playback Controls:** Play/Pause, Previous, Next, Shuffle, Repeat (`Off`, `All`, `One`), volume slider, and instant seek scrubber.
- **Crossfade & Normalization:** Configurable crossfade transitions (`Off`, `2s`, `4s`, `6s`, `8s`, `12s`) and optional loudness normalization to keep volume levels balanced between tracks.
- **Sleep Timer:** Built-in timer options (`15`, `30`, `45`, `60` minutes, or `End of Track`).
- **Offline-First Safety:** Automatically redirects to the Downloaded section when no network is available and sanitizes artwork payloads so offline playlists and downloads play smoothly without memory or Binder issues.

### 10-Band Studio Equalizer & DSP Engine

Open the equalizer directly from **Settings → Audio Engine & DSP** at any time (even when the full player is minimized).

- **10 Frequency Bands:** `32 Hz`, `64 Hz`, `125 Hz`, `250 Hz`, `500 Hz`, `1 kHz`, `2 kHz`, `4 kHz`, `8 kHz`, and `16 kHz` (`-12 dB` to `+12 dB` per band).
- **Built-In Presets:** `Flat`, `Bass Extreme`, `Rock`, `Pop`, `Hip-Hop`, `Electronic`, `Vocal Boost`, `Jazz`, `Classical`, and `Acoustic`, plus automatic `Custom` preset mode when adjusting sliders manually.
- **Bass Boost (`0–100%`):**
  - Low-shelf biquad filter centered at `85 Hz` (`Q = 0.72`), smoothly mapped from `0` to `+12 dB`.
  - Dynamic gain headroom and a soft-knee limiter keep bass punchy without clipping or distorting vocals.
- **3D Spatializer (`0–100%`):**
  - Bass-anchored Mid/Side stereo widening keeps low frequencies (below `160 Hz`) tight in the center while widening upper-mid and high-frequency instruments.
  - Early-reflection Haas cross-feed (`11 ms` / `15.5 ms`) with high-frequency damping creates natural spatial width on both headphones and speakers.
- **Cross-Platform Consistency:**
  - **Android:** Custom deterministic PCM `AudioProcessor` inside ExoPlayer's `DefaultAudioSink` handles Bass Boost and 3D Spatializer directly on audio samples, avoiding device-specific hardware `AudioEffect` limitations. Native equalizer and loudness enhancer effects are isolated independently and automatically re-attach whenever ExoPlayer changes audio sessions.
  - **Web / PWA:** Matching Web Audio API graph with 10 biquad filters, low-shelf bass boost, dynamics compressor, dynamic headroom preamp, and stereo cross-delay spatializer.
- **Persistent State:** All DSP settings persist across restarts and sync immediately on app launch — even before playback starts.

### Dual Recommendation Architecture

SonicView keeps its standard playback queue and its optional advanced engine completely separate:

1. **Standard Queue (`Up Next`):**
   - Drives instant queue curation and continuous autoplay based on the active track and listening profile.
   - Stays locked while browsing inside the recommendation lists so clicking a song from **Up Next** or **Advanced** never unexpectedly scrambles the other list.
2. **Optional Advanced Recommendation Engine (`src/advancedRec/`):**
   - Enabled or disabled via a dedicated toggle in **Settings → Advanced Recommendation Engine**.
   - Adds a separate **Advanced** tab right beside **Up Next** in the full player without changing the standard queue architecture.
   - Runs entirely on-device with local persistence, multi-seed ranking, category classification, an adaptation maturity indicator, skip-pivot detection, manual refresh, and track feedback controls (hide / suggest less).
   - Applies strict hygiene filtering to exclude DJ mixes, club mixes, remixes, mashups, slowed/reverb edits, 8D audio, karaoke, and non-song uploads.
   - Includes a one-tap **Reset Data** button in Settings to clear its local learning state anytime.

3. **Stable Home Feed:**
   - The **Home** feed stays consistent as you move between **Home**, **Search**, **Library**, and **Settings** (or like/play songs).
   - It refreshes **only** on a fresh app launch or when you manually pull down to refresh from the top of Home *(plus explicit region/language changes or taste resets in Settings)*.

### Strict Music-Only Filtering

SonicView is built strictly for music. A shared filter module (`src/utils/nonMusicFilter.js`) blocks non-music content across **Home**, **Listen Again**, **Search**, **Up Next**, **Advanced Recommendations**, **Music Videos**, and **playlist imports**, including:

- Podcasts, podcasters, and vodcasts
- Web-series episodes and episodic numbering patterns (while keeping legitimate song titles intact)
- Audiobooks, storytelling, horror/moral/bedtime stories, and audio dramas
- Talk shows, interviews, radio shows, lectures, sermons, speeches, and documentaries
- Stand-up comedy clips, sketch channels, news bulletins, trailers, teasers, and reaction videos
- Overly long non-music items exceeding the music shelf duration threshold

### Offline Library, Playlists & Local Files

- **Custom Playlists:** Create, rename/organize, delete, play all, or shuffle playlists right in the **Library**.
- **Playlist Import:** Import public playlists into your Library with automatic music-only filtering.
- **Offline Downloads:** Save individual songs from the full player (with a smooth clockwise progress ring) or download entire playlists song-by-song for offline playback.
- **Clear Downloads:** Easily clear downloaded tracks from any playlist while keeping the playlist entry intact.
- **Downloaded Overview:** Organizes offline single tracks inside a dedicated **Music** folder alongside offline playlist cards with status indicators.
- **Local Audio Files:** Import and play audio files directly from device storage (`MP3`, `FLAC`, `WAV`, `M4A`, `OGG`).
- **Favorites & History:** Track liked songs and recently played music in dedicated Library tabs.

### Synced Lyrics & Visual Experience

- **Real-Time Synced Lyrics:** Highlights active lines and word progression in sync with playback, with optional auto-scroll and romanization toggles.
- **Fluid Ambient Backdrop:** Dynamic blurred color canvas reacts subtly to the current track's artwork in both Dark Mode and Light Mode.
- **3D Acoustic Visuals:** Built with Three.js / React Three Fiber for immersive acoustic visualization.
- **Music Videos Shelf:** Browse and play music videos directly from Home with selectable playback quality (`480p`, `720p`, `1080p`).

### Appearance, Themes & UI Polish

- **Dark Mode & Light Mode:** Instant toggle at the top of **Settings → Appearance** that styles every screen cleanly — including Home, Search, Library (Playlists, Downloaded, Stats, Favorites, History), Settings, Equalizer modal, and Full Player (with readable frosted glass backdrops, lyrics, and controls).
- **Accent Glow Colors:** Choose between `Pure White`, `Sonic Red`, and `Emerald Green` using interactive toggle switches. The active accent flows across chips, active playback states, swipe actions (`Add to queue`), equalizer accents, and toast notifications — with automatic contrast safeguards in Light Mode.
- **Unified Notifications (Toasts):** Single-line bottom toast banners styled consistently with the active theme and accent color across the entire app.
- **Responsive Mobile Layout:** Clean compact list rows, proper active-row borders, comfortable card spacing, and safe-area insets for modern phones.

### On-Device Listening Stats

Available under **Library → Stats**, calculated locally with zero external analytics:

- **Listen Time** (total and today)
- **Total Plays** and **Completion Rate**
- **Daily Listening Streak** and **Peak Listening Hour**
- **Listener Vibe** summary
- **Last 7 Days Activity** bar chart
- **Top Artists** and **Most Played Songs**
- One-tap **Reset On-Device Stats** option

### Local Notifications

- Zero-dependency, on-device notification system configured in **Settings → Notifications** (does not affect background media playback controls).
- Independent toggles for:
  - **App Updates:** Periodic background update checks
  - **Offline Downloads:** Alerts when tracks finish saving offline
  - **Daily Reminder:** Optional gentle daily prompt to resume listening
- Built-in **Send Test** button to verify notification delivery and device permissions.

### Backup, Restore & Storage Management

- Configurable **Stream Cache Limit** in Settings.
- **Export JSON / Import JSON** backup and restore for playlists (every song), favorites, listening history, stats, and preferences directly to device storage.

---

## Settings Reference

- **Appearance:** Dark Mode / Light Mode toggle, Accent Glow Color palette (`Pure White`, `Sonic Red`, `Emerald Green`)
- **Audio Engine & DSP:** 10-Band Studio Equalizer modal, Streaming Audio Quality (`Data Saver`, `Good`, `High`), Video Playback Quality (`480p`, `720p`, `1080p`), Audio Crossfade (`0s`–`12s`), Loudness Normalization
- **Content & Region:** Language & regional discovery preferences
- **Advanced Recommendation Engine:** Enable/disable toggle, local graph status summary, Reset Data
- **Notifications:** Master toggle, App Updates, Offline Downloads, Daily Reminder, Send Test
- **Lyrics & Display:** Auto-Scroll Synced Lyrics, Romanized Lyrics
- **Storage, Cache & Library Backup:** Stream cache limit, Export JSON, Import JSON
- **About SonicView:** Version details, update checker, open-source community message, and author social links

---

## Architecture & Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **UI & State** | React 19, Vite, Modern CSS (custom properties & `[data-theme="light"]` theming), Lucide Icons |
| **3D & Graphics** | Three.js, React Three Fiber, Drei |
| **Local Storage** | IndexedDB (offline audio blobs, playlists, recommendation graph) & `localStorage` (settings, theme, EQ config, stats, cached feed) |
| **Web Audio DSP** | Web Audio API (`BiquadFilterNode`, `DynamicsCompressorNode`, `ChannelSplitterNode`, `ChannelMergerNode`, `DelayNode`, `GainNode`) |
| **Android Shell** | Capacitor 8, Java |
| **Native Audio & DSP** | AndroidX Media3 (ExoPlayer), FFmpeg decoder extension, custom PCM `BaseAudioProcessor`, `MediaSession`, Android `AudioEffect` (`Equalizer`, `LoudnessEnhancer`) |
| **Quality & Packaging** | ESLint, `vite-plugin-pwa`, Gradle |

---

## Project Structure

```text
SonicView/
├── android/                  # Capacitor Android project & native playback/DSP engine
│   └── app/src/main/java/    # Playback service, PCM DSP processor, notifications, bridge
├── public/                   # Static icons, artwork placeholders, web manifest
├── src/
│   ├── advancedRec/          # Optional on-device multi-seed recommendation engine
│   │   ├── AdvancedRecPanel.jsx
│   │   ├── categoryTaxonomy.js
│   │   ├── engine.js
│   │   ├── featureHygiene.js
│   │   ├── graphStore.js
│   │   └── tasteModel.js
│   ├── components/           # Shared UI components (3D canvas, video shelf, modals)
│   ├── utils/                # Equalizer, local DB, music-only filter, personalization, settings
│   ├── App.jsx               # Main shell: Home, Search, Mini-Player, Full Player & EQ modal
│   ├── Library.jsx           # Playlists, Downloads, Favorites, Local Files, History & Stats
│   ├── Settings.jsx          # All customization, DSP, recommendation, notification & backup settings
│   ├── index.css             # Core design system, Dark/Light themes, responsive rules
│   └── main.jsx              # Application entry point
├── capacitor.config.json     # Capacitor configuration
├── package.json              # Scripts & dependencies
└── vite.config.js            # Vite & PWA configuration
```

---

## Getting Started for Developers

### Prerequisites

- **Node.js** 18 or newer and **npm**
- **Git**
- **Android Studio** with Android SDK & **JDK 17+** *(required only for Android builds)*

### 1. Clone the Repository

```bash
git clone https://github.com/agnish-dev/SonicView.git
cd SonicView
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Run the Web Development Server

```bash
npm run dev
```

Vite serves the app locally with hot module replacement (and `--host` enabled for testing on devices on the same LAN).

### 4. Lint the Codebase

```bash
npm run lint
```

### 5. Build & Preview Production Web App (PWA)

```bash
npm run build
npm run preview
```

### 6. Build & Run on Android (Debug)

```bash
npm run build:android
```

Or run step by step and open in Android Studio:

```bash
npm run build
npx cap sync android
npx cap open android
```

---

## Development Guidelines

- **Keep changes modular:** Put new optional recommendation logic inside `src/advancedRec/` rather than coupling it with the standard queue.
- **Respect theme parity:** Test new UI elements in both **Dark Mode** and **Light Mode** across all accent glow presets (especially `Pure White` in Light Mode).
- **Avoid hardcoded inline white colors:** Prefer CSS classes and theme variables (`var(--accent-color)`, `var(--accent-contrast)`, `[data-theme="light"]` overrides) so contrast remains crisp in every theme.
- **Keep it music-only:** Route any new track list, search source, or importer through `src/utils/nonMusicFilter.js`.
- **Verify before opening a PR:** Run `npm run lint` and `npm run build` (and `npx cap sync android` + Android build for native changes).

---

## Privacy & Local-First Principles

- Playlists, favorites, listening history, listening stats, equalizer presets, theme choices, recommendation graph state, and offline downloads are stored **locally on your device**.
- The optional **Advanced Recommendation Engine** performs all ranking and graph caching on-device.
- Notifications are scheduled and delivered **locally on-device** without external push servers.
- This repository intentionally excludes sensitive credentials, private configuration files, and signing artifacts.

---

## Contributing

SonicView is open source and built with love for the community. Whether you want to fix a bug, improve Light/Dark Mode polish, optimize DSP audio processing, expand tests, refine documentation, or propose a new feature, your contributions are genuinely welcome!

1. **Fork** the repository
2. **Create a branch** (`git checkout -b feature/your-feature-name`)
3. **Make your changes** following the guidelines above
4. **Test & verify** both Dark and Light Mode (plus Android playback if touching native code)
5. **Commit** with a clear message (`git commit -m "Describe your change"`)
6. **Push** to your fork (`git push origin feature/your-feature-name`)
7. **Open a Pull Request** describing what changed and why

Found a bug or have an idea? Open an issue on [GitHub Issues](https://github.com/agnish-dev/SonicView/issues).

---

## Author & Community

Developed and maintained by **Agnish**, built with a passion for music, clean engineering, and open-source collaboration.

- **GitHub:** [@agnish-dev](https://github.com/agnish-dev)
- **X:** [@hey_agnish](https://x.com/hey_agnish)
- **Instagram:** [@hey_agnish](https://www.instagram.com/hey_agnish/)
- **LinkedIn:** [mondalagnish05](https://www.linkedin.com/in/mondalagnish05/)
