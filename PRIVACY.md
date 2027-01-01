# Privacy Policy

**Last updated:** January 2, 2027

SonicView is a free, open-source music streaming app developed and managed by **Agnish**. This policy explains what data SonicView stores, what services it contacts, and what stays strictly on your device.

## 1. Data Stored Locally on Your Device

SonicView is designed to work without requiring a SonicView account or central tracking server. The following data stays on your device:

- Listening history, play counts, daily streaks, peak listening hours, and on-device stats.
- Liked songs, custom playlists, equalizer/DSP presets, theme, and playback preferences.
- Local audio files you choose to play (MP3, FLAC, WAV, etc.) and offline cached tracks.
- Optional JSON backups you manually export or import.

Uninstalling the app or clearing its app storage removes this local data (unless you exported a backup yourself).

## 2. Optional Sign-In Data

If you choose to sign in with Google or YouTube Music:

- On Android, sign-in tokens and session data are encrypted on-device using hardware-backed `AndroidKeyStore` (`AES/GCM/NoPadding`, 256-bit) inside private app storage (`MODE_PRIVATE`).
- SonicView does **not** send your sign-in tokens or passwords to any SonicView-owned analytics or advertising server.
- You can sign out at any time from **Settings**, which clears stored session credentials.

## 3. Third-Party Services Contacted

To stream music, load artwork/lyrics, and check for app updates, SonicView connects directly to third-party services as needed:

- **YouTube / YouTube Music / Google media servers** (search, metadata, audio streaming, optional sign-in).
- **Lyrics providers** (e.g., LRCLIB, LyricsPlus, KuGou, NetEase Cloud Music) when fetching synced lyrics.
- **GitHub** (`github.com` / `raw.githubusercontent.com` / `api.github.com`) when checking for or downloading official app updates.
- **Google Fonts** (typography assets when loading the interface).

Each third-party service handles requests according to its own privacy policy.

## 4. What SonicView Does NOT Collect

- No third-party advertising SDKs.
- No Firebase or central crash/behavior tracking server.
- No selling or sharing of personal listening data.
- `android:allowBackup="false"` is enabled so Android does not automatically back up private app data.

## 5. Contact

If you have privacy questions or want to report a concern, open an issue or private security advisory at `https://github.com/agnish-dev/SonicView`.
