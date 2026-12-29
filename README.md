# SonicView

SonicView is a modern, on-device-first music player and discovery platform designed for smooth playback, studio-grade audio processing, adaptive recommendations, and offline listening across web and Android.

---

## Highlights

- **Smooth Native & Web Playback**
  - Gapless-ready playback with configurable audio crossfade and loudness normalization
  - Reliable background playback with system media controls and lock-screen artwork
  - Adaptive audio streaming quality presets (`Data Saver`, `Good`, `High`)
- **10-Band Studio Equalizer & DSP**
  - Interactive 10-band graphic equalizer (`32 Hz` – `16 kHz`) with built-in acoustic presets (`Flat`, `Bass Extreme`, `Rock`, `Pop`, `Hip-Hop`, `Electronic`, `Vocal Boost`, `Jazz`, `Classical`, `Acoustic`) and custom profiles
  - **Bass Boost** powered by a dedicated low-shelf DSP filter with soft-knee limiting to prevent clipping
  - **3D Spatializer** using bass-anchored Mid/Side stereo widening and damped cross-delay imaging for headphones and speakers
  - Works consistently on both Android (custom PCM audio processor) and Web (Web Audio API DSP graph)
- **Intelligent Music Discovery**
  - Personalized **Home** feed with time-of-day curation, **Quick Picks**, **Listen Again**, mood filters, and artist radios
  - Feed stays stable while navigating between tabs and updates only on fresh app launch or manual pull-to-refresh
  - Dedicated **Advanced Recommendation Engine** (optional toggle in Settings) that runs entirely on-device alongside the standard queue, adapting to listening habits with multi-seed discovery, category awareness, and fresh picks
- **Strict Music-Only Filtering**
  - Filters out podcasts, web-series episodes, audiobooks, talk shows, interviews, lectures, comedy sketches, and news across Home, Search, Up Next, Advanced Recommendations, and playlist imports
- **Offline Library & Playlists**
  - Create and manage custom playlists, favorites, listening history, and local audio files (`MP3`, `FLAC`, `WAV`, `M4A`, `OGG`)
  - Download individual tracks or entire playlists for offline listening with per-track progress tracking
  - Export and restore library backups in JSON format
- **Synced Lyrics & Visual Experience**
  - Real-time synced lyrics with auto-scroll and optional romanization
  - Fluid ambient artwork backdrop and 3D acoustic particle visuals
  - Dedicated music video shelf with selectable playback quality (`480p`, `720p`, `1080p`)
- **Light Mode, Dark Mode & Themes**
  - Instant **Dark Mode / Light Mode** switch in Settings
  - Customizable **Accent Glow Colors** (`Pure White`, `Sonic Red`, `Emerald Green`) applied consistently across active states, controls, swipe actions, and bottom notifications
- **Listening Stats & Notifications**
  - On-device dashboard tracking listen time, total plays, completion rate, daily streaks, 7-day activity, top artists, and most played songs
  - Optional on-device notifications for app updates, completed offline downloads, and daily listening reminders

---

## Tech Stack

- **Frontend:** React 19, Vite, CSS3, Lucide Icons, IndexedDB, LocalStorage
- **3D & Audio (Web):** Three.js, React Three Fiber, Drei, Web Audio API
- **Mobile (Android):** Capacitor 8, AndroidX Media3 (ExoPlayer) with FFmpeg decoder, custom PCM DSP `AudioProcessor`, MediaSession background playback
- **Tooling:** ESLint, `vite-plugin-pwa`

---

## Project Structure

```text
SonicView/
├── android/                  # Capacitor Android project & native playback/DSP engine
│   └── app/src/main/java/    # Playback service, PCM DSP processor, notifications, bridge
├── public/                   # Static icons, placeholders, manifest & web assets
├── src/
│   ├── advancedRec/          # Optional on-device multi-seed recommendation engine
│   ├── components/           # Shared UI components (3D visuals, video shelf, modals)
│   ├── utils/                # Equalizer, local DB, music-only filter, personalization, settings
│   ├── App.jsx               # Main application shell, Home, Search, Full Player & EQ modal
│   ├── Library.jsx           # Playlists, Downloads, Favorites, Local Files, History & Stats
│   ├── Settings.jsx          # Appearance, Audio Engine, Recommendations, Notifications & Backup
│   └── index.css             # Design system, Dark/Light themes, responsive layouts
├── capacitor.config.json     # Capacitor app configuration
├── package.json              # Scripts & dependencies
└── vite.config.js            # Vite & PWA configuration
```

---

## Getting Started

### Prerequisites

- **Node.js** 18+ and **npm**
- **Android Studio** with Android SDK & JDK 17+ *(only required for building the Android app)*

### 1. Install Dependencies

```bash
npm install
```

### 2. Run the Development Server

```bash
npm run dev
```

### 3. Build for Production (Web / PWA)

```bash
npm run build
npm run preview
```

### 4. Lint

```bash
npm run lint
```

### 5. Build for Android (Debug)

```bash
npm run build:android
```

You can also open the generated Android project in Android Studio after running `npx cap sync android` to inspect, run, or deploy to a device or emulator.

---

## Privacy & Local-First Design

- Listening history, playlists, favorites, equalizer presets, theme preferences, listening stats, and offline downloads are stored locally on your device.
- The optional **Advanced Recommendation Engine** performs its graph storage and ranking entirely on-device.
- Notifications are scheduled and delivered locally on-device with zero external push servers required.
- No sensitive credentials, private configuration files, or signing artifacts are included in this repository.

---

## Contributing

Contributions, bug reports, and feature suggestions are welcome!

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/your-feature`)
3. Commit your changes (`git commit -m "Add your feature"`)
4. Push to your branch (`git push origin feature/your-feature`)
5. Open a Pull Request

---

## Author

Developed and maintained by **Agnish**.

- GitHub: [@agnish-dev](https://github.com/agnish-dev)
- X: [@hey_agnish](https://x.com/hey_agnish)
- Instagram: [@hey_agnish](https://www.instagram.com/hey_agnish/)
- LinkedIn: [mondalagnish05](https://www.linkedin.com/in/mondalagnish05/)
