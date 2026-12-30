// ========================================================
// SONICVIEW / SONICVIEW COMPLETE SETTINGS ENGINE
// 100% Functional, Persisted & Live-Reactive Settings
// ========================================================

const SETTINGS_KEY = 'sonicview_app_settings';

const AMOLED_THEME = {
  id: 'amoled',
  label: 'AMOLED Pure Black',
  bg: '#000000',
  surface: '#080808',
  cardBg: 'rgba(12, 12, 12, 0.92)',
  border: 'rgba(255, 255, 255, 0.12)',
  textMain: '#ffffff',
  textMuted: 'rgba(255, 255, 255, 0.6)',
};

const LIGHT_THEME = {
  id: 'light',
  label: 'Clean Light',
  bg: '#f4f5f7',
  surface: '#ffffff',
  cardBg: 'rgba(255, 255, 255, 0.96)',
  border: 'rgba(15, 23, 42, 0.12)',
  textMain: '#0f172a',
  textMuted: 'rgba(15, 23, 42, 0.62)',
};

export const ACCENT_COLORS = [
  { id: 'white', label: 'Pure White', desc: 'Crisp monochrome glow for pure AMOLED contrast', hex: '#ffffff', glow: 'rgba(255, 255, 255, 0.40)', hue: 0, contrast: '#000000' },
  { id: 'red', label: 'Sonic Red', desc: 'Bold crimson halo for dramatic late-night sessions', hex: '#da2e43', glow: 'rgba(218, 46, 67, 0.45)', hue: 353, contrast: '#ffffff' },
  { id: 'spotify', label: 'Spotify Green', desc: 'Vibrant emerald pulse with clean studio energy', hex: '#1DB954', glow: 'rgba(29, 185, 84, 0.45)', hue: 141, contrast: '#000000' },
];

export const VIDEO_QUALITY_OPTIONS = [
  { id: '480', label: '480p', desc: 'Standard • Data Saver' },
  { id: '720', label: '720p', desc: 'HD • Balanced (Default)' },
  { id: '1080', label: '1080p', desc: 'Full HD • Best Quality' },
];

export const DOWNLOAD_NETWORK_OPTIONS = [
  { id: 'wifi', label: 'Wi-Fi Only', desc: 'Saves mobile data by downloading only on Wi-Fi' },
  { id: 'any', label: 'Wi-Fi + Mobile', desc: 'Allow offline downloads on Wi-Fi and mobile data' },
];

export function normalizeDownloadNetwork(value) {
  return String(value || 'wifi').trim().toLowerCase() === 'any' ? 'any' : 'wifi';
}

/**
 * Checks whether offline downloads are allowed on the current connection.
 * Applies strictly inside the native Android mobile app — browsers always return allowed.
 */
export function canDownloadOnCurrentNetwork(settingsOverride = null) {
  if (typeof window === 'undefined' || !window.AndroidAudio) {
    return { allowed: true };
  }
  const activeSettings = settingsOverride || getAppSettings();
  const mode = normalizeDownloadNetwork(activeSettings?.downloadNetwork);
  if (mode === 'any') {
    return { allowed: true };
  }
  try {
    if (typeof window.AndroidAudio.isWifiConnected === 'function') {
      const onWifi = Boolean(window.AndroidAudio.isWifiConnected());
      if (!onWifi) {
        return {
          allowed: false,
          reason: 'Connect to Wi-Fi to download, or allow Mobile Data in Settings'
        };
      }
    }
  } catch {
    return { allowed: true };
  }
  return { allowed: true };
}

export function normalizeVideoQuality(value) {
  const s = String(value || '720').trim();
  if (s === '480' || s === '720' || s === '1080') return s;
  return '720';
}

export const REGION_OPTIONS = [
  { id: 'English', label: 'Global / English Hits' },
  { id: 'Hindi', label: 'Hindi / Bollywood' },
  { id: 'Punjabi', label: 'Punjabi' },
  { id: 'Spanish', label: 'Spanish / Latin' },
  { id: 'K-Pop', label: 'Korean / K-Pop' },
  { id: 'J-Pop', label: 'Japanese / J-Pop' },
  { id: 'Tamil', label: 'Tamil' },
  { id: 'Telugu', label: 'Telugu' },
];

export const MIN_STREAM_CACHE_MB = 100;
export const DEFAULT_STREAM_CACHE_MB = 250;
export const MAX_STREAM_CACHE_MB = 10240; // 10 GB

export function clampStreamCacheLimitMb(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_STREAM_CACHE_MB;
  return Math.max(MIN_STREAM_CACHE_MB, Math.min(MAX_STREAM_CACHE_MB, Math.round(num)));
}

export function formatCacheMb(mb) {
  const safe = clampStreamCacheLimitMb(mb);
  if (safe >= 1024) {
    const gb = safe / 1024;
    return Number.isInteger(gb) || Math.abs(gb - Math.round(gb)) < 0.02
      ? `${Math.round(gb)} GB`
      : `${gb.toFixed(1)} GB`;
  }
  return `${safe} MB`;
}

export function formatBytesCompact(bytes) {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${Math.round(safe)} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(gb >= 10 ? 1 : 2)} GB`;
}

export function normalizeAudioQuality(value) {
  const s = String(value || 'high').trim().toLowerCase();
  if (s === 'low' || s === 'standard') return 'low';
  if (s === 'normal' || s === 'good') return 'normal';
  return 'high'; // maps 'high', 'lossless', or unknown -> 'high'
}

export const DEFAULT_SETTINGS = {
  theme: 'amoled',
  accentColor: '#da2e43',
  pureAmoledPlayer: true,
  visualizerStyle: 'dna', // 'dna' | 'bars' | 'wave'
  audioQuality: 'high', // 'low' (Data Saver) | 'normal' (Good) | 'high' (High)
  downloadNetwork: 'wifi', // 'wifi' (Wi-Fi Only) | 'any' (Wi-Fi + Mobile) — native Android app only
  videoQuality: '720', // '480' | '720' | '1080'
  gaplessPlayback: true,
  crossfade: 4,
  loudnessNormalization: true,
  streamCacheLimitMb: DEFAULT_STREAM_CACHE_MB,
  region: 'English',
  continuousAutoplay: true,
  searchSuggestions: true,
  autoScrollLyrics: true,
  romanizeLyrics: false,
  advancedRecommendationEngine: false,
  notificationsEnabled: false,
  notifUpdates: true,
  notifDownloads: true,
  notifDailyReminder: false,
};

export function getAppSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const safeTheme = parsed?.theme === 'light' ? 'light' : 'amoled';
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        theme: safeTheme,
        pureAmoledPlayer: safeTheme !== 'light',
        audioQuality: normalizeAudioQuality(parsed?.audioQuality),
        videoQuality: normalizeVideoQuality(parsed?.videoQuality),
        streamCacheLimitMb: clampStreamCacheLimitMb(parsed?.streamCacheLimitMb ?? DEFAULT_STREAM_CACHE_MB),
      };
    }
  } catch (e) {
    console.error('Error loading settings', e);
  }
  return { ...DEFAULT_SETTINGS };
}

export function syncNotificationPrefsToNative(settings) {
  try {
    if (typeof window !== 'undefined' && typeof window.AndroidAudio?.setNotificationPreferences === 'function') {
      window.AndroidAudio.setNotificationPreferences(JSON.stringify({
        notificationsEnabled: Boolean(settings?.notificationsEnabled),
        notifUpdates: settings?.notifUpdates !== false,
        notifDownloads: settings?.notifDownloads !== false,
        notifDailyReminder: Boolean(settings?.notifDailyReminder),
      }));
    }
  } catch {
    // Ignore native bridge sync errors in non-Android environments
  }
}

export function saveAppSettings(newSettings) {
  try {
    const safeTheme = newSettings?.theme === 'light' ? 'light' : 'amoled';
    const enforced = {
      ...newSettings,
      theme: safeTheme,
      pureAmoledPlayer: safeTheme !== 'light',
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(enforced));
    syncNotificationPrefsToNative(enforced);
  } catch (e) {
    console.error('Error saving settings', e);
  }
}

export function hexToRgba(hex, alpha = 1) {
  if (!hex) return `rgba(168, 85, 247, ${alpha})`;
  let c = hex.replace('#', '').trim();
  if (c.length === 3) {
    c = c.split('').map(x => x + x).join('');
  }
  const r = parseInt(c.substring(0, 2), 16) || 0;
  const g = parseInt(c.substring(2, 4), 16) || 0;
  const b = parseInt(c.substring(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function applyThemeToDOM(settings) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const isLight = settings?.theme === 'light';
  const activeTheme = isLight ? LIGHT_THEME : AMOLED_THEME;

  // 1. Dynamic Accent Glow Calculation & Hue Synchronization
  const accent = settings?.accentColor || '#a855f7';
  const accentObj = ACCENT_COLORS.find(a => a.hex.toLowerCase() === accent.toLowerCase());
  const hue = accentObj?.hue ?? 270;
  const isWhiteAccent = accent.toLowerCase() === '#ffffff' || accent.toLowerCase() === '#fff';
  const effectiveAccent = isLight && isWhiteAccent ? '#111827' : accent;
  const contrast = isLight && isWhiteAccent
    ? '#ffffff'
    : (accentObj?.contrast ?? (isWhiteAccent ? '#000000' : '#ffffff'));

  const glow = hexToRgba(effectiveAccent, isLight ? 0.24 : (isWhiteAccent ? 0.36 : 0.45));
  const glowSubtle = hexToRgba(effectiveAccent, isLight ? 0.10 : (isWhiteAccent ? 0.14 : 0.18));
  const glowDim = hexToRgba(effectiveAccent, isLight ? 0.05 : (isWhiteAccent ? 0.06 : 0.08));

  root.setAttribute('data-theme', isLight ? 'light' : 'dark');
  root.style.colorScheme = isLight ? 'light' : 'dark';
  document.body.classList.toggle('light-mode', isLight);

  root.style.setProperty('--accent-color', effectiveAccent);
  root.style.setProperty('--accent-contrast', contrast);
  root.style.setProperty('--accent-glow', glow);
  root.style.setProperty('--accent-glow-subtle', glowSubtle);
  root.style.setProperty('--accent-glow-dim', glowDim);
  root.style.setProperty('--primary-hue', hue);

  // 2. Dark (AMOLED) / Light Theme & Surface Lighting
  root.style.setProperty('--bg-color', activeTheme.bg);
  root.style.setProperty('--surface-color', activeTheme.surface);
  root.style.setProperty('--surface-glass', activeTheme.cardBg);
  root.style.setProperty('--border-color', activeTheme.border);
  root.style.setProperty('--text-main', activeTheme.textMain);
  root.style.setProperty('--text-muted', activeTheme.textMuted);

  const bgGradient = isLight
    ? `radial-gradient(circle at 50% 0%, ${hexToRgba(effectiveAccent, isWhiteAccent ? 0.06 : 0.10)} 0%, transparent 55%), ${LIGHT_THEME.bg}`
    : `radial-gradient(circle at 50% 0%, ${hexToRgba(effectiveAccent, isWhiteAccent ? 0.10 : 0.16)} 0%, transparent 55%), #000000`;

  root.style.setProperty('--bg-gradient', bgGradient);

  // Apply directly to body and documentElement (use scroll attachment for 120Hz mobile compositing)
  document.body.style.backgroundColor = activeTheme.bg;
  document.body.style.backgroundImage = bgGradient;
  document.body.style.backgroundAttachment = 'scroll';
  document.body.style.color = activeTheme.textMain;
}

import {
  hydrateStorageFromIDB,
  getDurableJson,
  setDurableJson,
  getDurableJsonAsync,
  setDurableJsonAsync,
  getFavorites,
  getRecentHistory,
  getArtistStats,
  getTrackFeedback,
  getListeningStatsRaw,
  getUserPlaylists,
  getRecentSearches
} from './db.js';
import { callNativeAsync } from './nativeBridge.js';

function sanitizeBackupTrack(track) {
  if (!track || typeof track !== 'object') return null;
  if (!track.id && !track.title) return null;
  const clean = {};
  for (const [k, v] of Object.entries(track)) {
    if (k === 'audioBlob' || k === 'imageBlob' || k === 'fileBlob' || k === 'nativeAudioUri') continue;
    if (v === undefined || typeof v === 'function') continue;
    if (typeof Blob !== 'undefined' && v instanceof Blob) continue;
    clean[k] = v;
  }
  return clean;
}

function sanitizeBackupPlaylist(pl, index = 0) {
  if (!pl || typeof pl !== 'object') return null;
  const title = typeof pl.title === 'string' && pl.title.trim() ? pl.title.trim() : `Playlist ${index + 1}`;
  const rawTracks = Array.isArray(pl.tracks) ? pl.tracks : [];
  const tracks = rawTracks.map(sanitizeBackupTrack).filter(Boolean);
  return {
    id: pl.id || `pl_${Date.now()}_${index}`,
    title,
    description: typeof pl.description === 'string' ? pl.description : '',
    art: typeof pl.art === 'string' && pl.art ? pl.art : (tracks[0]?.art || ''),
    author: typeof pl.author === 'string' && pl.author ? pl.author : 'User',
    tracks,
    trackCount: tracks.length,
    createdAt: Number(pl.createdAt) || Date.now(),
    updatedAt: Number(pl.updatedAt) || Date.now()
  };
}

function summarizeBackupData(playlists, favorites, recentTracks) {
  const safePlaylists = Array.isArray(playlists) ? playlists : [];
  const safeFavorites = Array.isArray(favorites) ? favorites : [];
  const safeRecents = Array.isArray(recentTracks) ? recentTracks : [];
  const playlistTracks = safePlaylists.reduce((sum, p) => sum + (Array.isArray(p?.tracks) ? p.tracks.length : 0), 0);
  return {
    playlists: safePlaylists.length,
    playlistTracks,
    favorites: safeFavorites.length,
    recentTracks: safeRecents.length
  };
}

export function buildBackupPayload() {
  const userPlaylists = (getUserPlaylists() || []).map(sanitizeBackupPlaylist).filter(Boolean);
  const favorites = (getFavorites() || []).map(sanitizeBackupTrack).filter(Boolean);
  const recentTracks = (getRecentHistory() || []).map(sanitizeBackupTrack).filter(Boolean);
  let eqConfig = {};
  try {
    eqConfig = JSON.parse(localStorage.getItem('sonicview_eq_config') || '{}') || {};
  } catch {
    // Ignore malformed stored EQ config
  }

  return {
    app: 'SonicView',
    version: '2.1.0',
    exportedAt: new Date().toISOString(),
    counts: summarizeBackupData(userPlaylists, favorites, recentTracks),
    userPlaylists,
    favorites,
    recentTracks,
    tasteProfile: getDurableJson('sonicview_taste_profile', {}),
    artistStats: getArtistStats(),
    trackFeedback: getTrackFeedback(),
    listeningStats: getListeningStatsRaw(),
    recentSearches: getRecentSearches(),
    settings: getAppSettings(),
    eqConfig,
  };
}

export async function buildBackupPayloadAsync() {
  try {
    await hydrateStorageFromIDB();
  } catch {
    // Continue with available localStorage state
  }

  const [
    rawPlaylists,
    rawFavorites,
    rawRecents,
    tasteProfile,
    artistStats,
    trackFeedback,
    listeningStats,
    recentSearches
  ] = await Promise.all([
    getDurableJsonAsync('sonicview_user_playlists', getUserPlaylists()),
    getDurableJsonAsync('sonicview_favorites', getFavorites()),
    getDurableJsonAsync('sonicview_recent_tracks', getRecentHistory()),
    getDurableJsonAsync('sonicview_taste_profile', {}),
    getDurableJsonAsync('sonicview_artist_stats', getArtistStats()),
    getDurableJsonAsync('sonicview_track_feedback', getTrackFeedback()),
    getDurableJsonAsync('sonicview_listening_stats', getListeningStatsRaw()),
    getDurableJsonAsync('sonicview_recent_searches', getRecentSearches())
  ]);

  const userPlaylists = (Array.isArray(rawPlaylists) ? rawPlaylists : []).map(sanitizeBackupPlaylist).filter(Boolean);
  const favorites = (Array.isArray(rawFavorites) ? rawFavorites : []).map(sanitizeBackupTrack).filter(Boolean);
  const recentTracks = (Array.isArray(rawRecents) ? rawRecents : []).map(sanitizeBackupTrack).filter(Boolean);
  let eqConfig = {};
  try {
    eqConfig = JSON.parse(localStorage.getItem('sonicview_eq_config') || '{}') || {};
  } catch {
    // Ignore malformed stored EQ config
  }

  return {
    app: 'SonicView',
    version: '2.1.0',
    exportedAt: new Date().toISOString(),
    counts: summarizeBackupData(userPlaylists, favorites, recentTracks),
    userPlaylists,
    favorites,
    recentTracks,
    tasteProfile: tasteProfile && typeof tasteProfile === 'object' ? tasteProfile : {},
    artistStats: artistStats && typeof artistStats === 'object' ? artistStats : {},
    trackFeedback: trackFeedback && typeof trackFeedback === 'object' ? trackFeedback : {},
    listeningStats: listeningStats && typeof listeningStats === 'object' ? listeningStats : getListeningStatsRaw(),
    recentSearches: Array.isArray(recentSearches) ? recentSearches : [],
    settings: getAppSettings(),
    eqConfig,
  };
}

function validateAndNormalizeBackupPayload(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('This file is not a valid SonicView backup JSON.');
  }
  const hasKnownKey =
    data.app === 'SonicView' ||
    Array.isArray(data.userPlaylists) ||
    Array.isArray(data.favorites) ||
    Array.isArray(data.recentTracks) ||
    Array.isArray(data.history) ||
    (data.settings && typeof data.settings === 'object');
  if (!hasKnownKey) {
    throw new Error('This JSON file does not contain SonicView playlists or favorites.');
  }

  const normalizedPlaylists = Array.isArray(data.userPlaylists)
    ? data.userPlaylists.map(sanitizeBackupPlaylist).filter(Boolean)
    : null;
  const normalizedFavorites = Array.isArray(data.favorites)
    ? data.favorites.map(sanitizeBackupTrack).filter(Boolean)
    : null;
  const rawRecents = Array.isArray(data.recentTracks)
    ? data.recentTracks
    : (Array.isArray(data.history) ? data.history : null);
  const normalizedRecents = rawRecents
    ? rawRecents.map(sanitizeBackupTrack).filter(Boolean)
    : null;

  return {
    normalizedPlaylists,
    normalizedFavorites,
    normalizedRecents,
    tasteProfile: data.tasteProfile && typeof data.tasteProfile === 'object' ? data.tasteProfile : null,
    artistStats: data.artistStats && typeof data.artistStats === 'object' ? data.artistStats : null,
    trackFeedback: data.trackFeedback && typeof data.trackFeedback === 'object' ? data.trackFeedback : null,
    listeningStats: data.listeningStats && typeof data.listeningStats === 'object' ? data.listeningStats : null,
    recentSearches: Array.isArray(data.recentSearches) ? data.recentSearches : null,
    settings: data.settings && typeof data.settings === 'object' ? data.settings : null,
    eqConfig: data.eqConfig && typeof data.eqConfig === 'object' ? data.eqConfig : null
  };
}

function dispatchBackupRestoredEvents() {
  try {
    localStorage.removeItem('sonicview_cached_feed_v5');
  } catch {
    // Ignore storage removal errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sonicview_playlists_updated'));
    window.dispatchEvent(new CustomEvent('sonicview_favorites_updated'));
    window.dispatchEvent(new CustomEvent('sonicview_stats_updated'));
    window.dispatchEvent(new CustomEvent('sonicview_backup_restored'));
  }
}

export function restoreBackupPayload(data) {
  const n = validateAndNormalizeBackupPayload(data);
  if (n.normalizedFavorites) {
    setDurableJson('sonicview_favorites', n.normalizedFavorites);
  }
  if (n.normalizedRecents) {
    setDurableJson('sonicview_recent_tracks', n.normalizedRecents);
  }
  if (n.tasteProfile) {
    setDurableJson('sonicview_taste_profile', n.tasteProfile);
  }
  if (n.artistStats) {
    setDurableJson('sonicview_artist_stats', n.artistStats);
  }
  if (n.trackFeedback) {
    setDurableJson('sonicview_track_feedback', n.trackFeedback);
  }
  if (n.listeningStats) {
    setDurableJson('sonicview_listening_stats', n.listeningStats);
  }
  if (n.normalizedPlaylists) {
    setDurableJson('sonicview_user_playlists', n.normalizedPlaylists);
  }
  if (n.recentSearches) {
    setDurableJson('sonicview_recent_searches', n.recentSearches);
  }
  if (n.settings) {
    saveAppSettings(n.settings);
    applyThemeToDOM(n.settings);
  }
  if (n.eqConfig) {
    try {
      localStorage.setItem('sonicview_eq_config', JSON.stringify(n.eqConfig));
    } catch {
      // Ignore storage quota errors
    }
  }
  dispatchBackupRestoredEvents();
  return {
    ...data,
    summary: summarizeBackupData(n.normalizedPlaylists || [], n.normalizedFavorites || [], n.normalizedRecents || [])
  };
}

export async function restoreBackupPayloadAsync(data) {
  const n = validateAndNormalizeBackupPayload(data);
  const writes = [];
  if (n.normalizedFavorites) writes.push(setDurableJsonAsync('sonicview_favorites', n.normalizedFavorites));
  if (n.normalizedRecents) writes.push(setDurableJsonAsync('sonicview_recent_tracks', n.normalizedRecents));
  if (n.tasteProfile) writes.push(setDurableJsonAsync('sonicview_taste_profile', n.tasteProfile));
  if (n.artistStats) writes.push(setDurableJsonAsync('sonicview_artist_stats', n.artistStats));
  if (n.trackFeedback) writes.push(setDurableJsonAsync('sonicview_track_feedback', n.trackFeedback));
  if (n.listeningStats) writes.push(setDurableJsonAsync('sonicview_listening_stats', n.listeningStats));
  if (n.normalizedPlaylists) writes.push(setDurableJsonAsync('sonicview_user_playlists', n.normalizedPlaylists));
  if (n.recentSearches) writes.push(setDurableJsonAsync('sonicview_recent_searches', n.recentSearches));
  await Promise.all(writes);

  if (n.settings) {
    saveAppSettings(n.settings);
    applyThemeToDOM(n.settings);
  }
  if (n.eqConfig) {
    try {
      localStorage.setItem('sonicview_eq_config', JSON.stringify(n.eqConfig));
    } catch {
      // Ignore storage quota errors
    }
  }
  dispatchBackupRestoredEvents();
  return {
    ...data,
    summary: summarizeBackupData(n.normalizedPlaylists || [], n.normalizedFavorites || [], n.normalizedRecents || [])
  };
}

export function isNativeBackupSaveAvailable() {
  return typeof window !== 'undefined' && typeof window.AndroidAudio?.saveBackupJsonAsync === 'function';
}

export function isNativeBackupOpenAvailable() {
  return typeof window !== 'undefined' && typeof window.AndroidAudio?.openBackupJsonAsync === 'function';
}

export function isNativeBackupShareAvailable() {
  return typeof window !== 'undefined' && typeof window.AndroidAudio?.shareBackupJson === 'function';
}

export function shareLibraryBackup(fileName, jsonString) {
  if (!isNativeBackupShareAvailable()) return false;
  try {
    return Boolean(window.AndroidAudio.shareBackupJson(fileName, jsonString));
  } catch {
    return false;
  }
}

export async function exportLibraryBackup() {
  const backup = await buildBackupPayloadAsync();
  const jsonString = JSON.stringify(backup, null, 2);
  const fileName = `SonicView_Backup_${new Date().toISOString().slice(0, 10)}.json`;

  if (isNativeBackupSaveAvailable()) {
    const res = await callNativeAsync('saveBackupJsonAsync', [fileName, jsonString], 120000);
    if (!res?.ok) {
      return {
        ok: false,
        cancelled: Boolean(res?.cancelled),
        error: res?.error || 'Could not save backup file.',
        counts: backup.counts
      };
    }
    return {
      ok: true,
      fileName: res.fileName || fileName,
      location: res.location || `Downloads/${res.fileName || fileName}`,
      savedVia: res.savedVia || 'mediastore',
      counts: backup.counts,
      jsonString
    };
  }

  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return {
    ok: true,
    fileName,
    location: `Downloads/${fileName}`,
    savedVia: 'browser',
    counts: backup.counts,
    jsonString
  };
}

export async function importBackupJsonText(jsonText) {
  if (!jsonText || typeof jsonText !== 'string') {
    throw new Error('Selected backup file is empty.');
  }
  const cleanText = jsonText.replace(/^\uFEFF/, '').trim();
  let data;
  try {
    data = JSON.parse(cleanText);
  } catch {
    throw new Error('Invalid JSON format. Please select a valid SonicView backup file.');
  }
  return await restoreBackupPayloadAsync(data);
}

export async function pickAndImportNativeBackup() {
  if (!isNativeBackupOpenAvailable()) {
    return { ok: false, unavailable: true };
  }
  const res = await callNativeAsync('openBackupJsonAsync', [], 300000);
  if (!res?.ok) {
    return {
      ok: false,
      cancelled: Boolean(res?.cancelled),
      error: res?.error || 'Could not open backup file.'
    };
  }
  const restored = await importBackupJsonText(res.content);
  return {
    ok: true,
    fileName: res.fileName || 'SonicView_Backup.json',
    summary: restored.summary
  };
}

export async function importLibraryBackup(file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('No file selected'));
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const result = await importBackupJsonText(String(e.target?.result || ''));
        resolve(result);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file.'));
    reader.readAsText(file);
  });
}

export function formatBackupSummary(summary) {
  if (!summary) return 'library restored';
  const plCount = Number(summary.playlists ?? summary.playlistsCount) || 0;
  const trackCount = Number(summary.playlistTracks ?? summary.playlistTracksCount) || 0;
  const favCount = Number(summary.favorites ?? summary.favoritesCount) || 0;
  const parts = [];
  parts.push(`${plCount} ${plCount === 1 ? 'playlist' : 'playlists'} (${trackCount} ${trackCount === 1 ? 'song' : 'songs'})`);
  parts.push(`${favCount} ${favCount === 1 ? 'favorite' : 'favorites'}`);
  return parts.join(' & ');
}
