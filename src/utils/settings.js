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
};

export const ACCENT_COLORS = [
  { id: 'white', label: 'Pure White', hex: '#ffffff', glow: 'rgba(255, 255, 255, 0.40)', hue: 0, contrast: '#000000' },
  { id: 'purple', label: 'Neon Purple', hex: '#a855f7', glow: 'rgba(168, 85, 247, 0.45)', hue: 271, contrast: '#ffffff' },
  { id: 'cyan', label: 'Electric Cyan', hex: '#00e5ff', glow: 'rgba(0, 229, 255, 0.45)', hue: 186, contrast: '#ffffff' },
  { id: 'pink', label: 'Hot Pink', hex: '#ff4081', glow: 'rgba(255, 64, 129, 0.45)', hue: 339, contrast: '#ffffff' },
  { id: 'green', label: 'Emerald Green', hex: '#10b981', glow: 'rgba(16, 185, 129, 0.45)', hue: 160, contrast: '#ffffff' },
  { id: 'gold', label: 'Amber Gold', hex: '#f59e0b', glow: 'rgba(245, 158, 11, 0.45)', hue: 38, contrast: '#ffffff' },
  { id: 'blue', label: 'Sky Blue', hex: '#38bdf8', glow: 'rgba(56, 189, 248, 0.45)', hue: 199, contrast: '#ffffff' },
];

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

export const DEFAULT_SETTINGS = {
  theme: 'amoled',
  accentColor: '#a855f7',
  pureAmoledPlayer: true,
  visualizerStyle: 'dna', // 'dna' | 'bars' | 'wave'
  audioQuality: 'high', // 'low' | 'normal' | 'high' | 'lossless'
  gaplessPlayback: true,
  crossfade: 4,
  loudnessNormalization: true,
  streamCacheLimitMb: DEFAULT_STREAM_CACHE_MB,
  region: 'English',
  continuousAutoplay: true,
  searchSuggestions: true,
  autoScrollLyrics: true,
  romanizeLyrics: false,
};

export function getAppSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      return {
        ...DEFAULT_SETTINGS,
        ...JSON.parse(raw),
        theme: 'amoled',
        pureAmoledPlayer: true,
        streamCacheLimitMb: clampStreamCacheLimitMb(JSON.parse(raw)?.streamCacheLimitMb ?? DEFAULT_STREAM_CACHE_MB),
      };
    }
  } catch (e) {
    console.error('Error loading settings', e);
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveAppSettings(newSettings) {
  try {
    const enforced = {
      ...newSettings,
      theme: 'amoled',
      pureAmoledPlayer: true,
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(enforced));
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

  // 1. Dynamic Accent Glow Calculation & Hue Synchronization
  const accent = settings.accentColor || '#a855f7';
  const accentObj = ACCENT_COLORS.find(a => a.hex.toLowerCase() === accent.toLowerCase());
  const hue = accentObj?.hue ?? 270;
  const isWhiteAccent = accent.toLowerCase() === '#ffffff' || accent.toLowerCase() === '#fff';
  const contrast = accentObj?.contrast ?? (isWhiteAccent ? '#000000' : '#ffffff');

  const glow = hexToRgba(accent, isWhiteAccent ? 0.36 : 0.45);
  const glowSubtle = hexToRgba(accent, isWhiteAccent ? 0.14 : 0.18);
  const glowDim = hexToRgba(accent, isWhiteAccent ? 0.06 : 0.08);

  root.style.setProperty('--accent-color', accent);
  root.style.setProperty('--accent-contrast', contrast);
  root.style.setProperty('--accent-glow', glow);
  root.style.setProperty('--accent-glow-subtle', glowSubtle);
  root.style.setProperty('--accent-glow-dim', glowDim);
  root.style.setProperty('--primary-hue', hue);

  // 2. Fixed AMOLED Pure Black Theme & Surface Lighting
  root.style.setProperty('--bg-color', AMOLED_THEME.bg);
  root.style.setProperty('--surface-color', AMOLED_THEME.surface);
  root.style.setProperty('--surface-glass', AMOLED_THEME.cardBg);
  root.style.setProperty('--border-color', AMOLED_THEME.border);

  const bgGradient = `radial-gradient(circle at 50% 0%, ${hexToRgba(accent, isWhiteAccent ? 0.10 : 0.16)} 0%, transparent 55%), #000000`;

  root.style.setProperty('--bg-gradient', bgGradient);

  // Apply directly to body and documentElement (use scroll attachment for 120Hz mobile compositing)
  document.body.style.backgroundColor = AMOLED_THEME.bg;
  document.body.style.backgroundImage = bgGradient;
  document.body.style.backgroundAttachment = 'scroll';
}

import {
  getDurableJson,
  setDurableJson,
  getFavorites,
  getRecentHistory,
  getArtistStats,
  getTrackFeedback,
  getListeningStatsRaw,
  getUserPlaylists,
  getRecentSearches
} from './db.js';

export function buildBackupPayload() {
  return {
    app: 'SonicView',
    version: '2.0.0',
    exportedAt: new Date().toISOString(),
    favorites: getFavorites(),
    recentTracks: getRecentHistory(),
    tasteProfile: getDurableJson('sonicview_taste_profile', {}),
    artistStats: getArtistStats(),
    trackFeedback: getTrackFeedback(),
    listeningStats: getListeningStatsRaw(),
    userPlaylists: getUserPlaylists(),
    recentSearches: getRecentSearches(),
    settings: getAppSettings(),
    eqConfig: JSON.parse(localStorage.getItem('sonicview_eq_config') || '{}'),
  };
}

export function restoreBackupPayload(data) {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid backup payload');
  }
  if (Array.isArray(data.favorites)) {
    setDurableJson('sonicview_favorites', data.favorites);
  }
  const recents = Array.isArray(data.recentTracks) ? data.recentTracks : (Array.isArray(data.history) ? data.history : null);
  if (recents) {
    setDurableJson('sonicview_recent_tracks', recents);
  }
  if (data.tasteProfile && typeof data.tasteProfile === 'object') {
    setDurableJson('sonicview_taste_profile', data.tasteProfile);
  }
  if (data.artistStats && typeof data.artistStats === 'object') {
    setDurableJson('sonicview_artist_stats', data.artistStats);
  }
  if (data.trackFeedback && typeof data.trackFeedback === 'object') {
    setDurableJson('sonicview_track_feedback', data.trackFeedback);
  }
  if (data.listeningStats && typeof data.listeningStats === 'object') {
    setDurableJson('sonicview_listening_stats', data.listeningStats);
  }
  if (Array.isArray(data.userPlaylists)) {
    setDurableJson('sonicview_user_playlists', data.userPlaylists);
  }
  if (Array.isArray(data.recentSearches)) {
    setDurableJson('sonicview_recent_searches', data.recentSearches);
  }
  if (data.settings && typeof data.settings === 'object') {
    saveAppSettings(data.settings);
    applyThemeToDOM(data.settings);
  }
  if (data.eqConfig && typeof data.eqConfig === 'object') {
    localStorage.setItem('sonicview_eq_config', JSON.stringify(data.eqConfig));
  }
  try {
    localStorage.removeItem('sonicview_cached_feed_v5');
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sonicview_playlists_updated'));
    window.dispatchEvent(new CustomEvent('sonicview_stats_updated'));
  }
  return data;
}

export function exportLibraryBackup() {
  try {
    const backup = buildBackupPayload();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SonicView_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return true;
  } catch (e) {
    console.error('Failed to export backup', e);
    return false;
  }
}

export async function importLibraryBackup(file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('No file selected'));
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target.result);
        resolve(restoreBackupPayload(data));
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
