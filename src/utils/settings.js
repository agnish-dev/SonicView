// ========================================================
// SONICVIEW / SONICVIEW COMPLETE SETTINGS ENGINE
// 100% Functional, Persisted & Live-Reactive Settings
// ========================================================

const SETTINGS_KEY = 'sonicview_app_settings';

export const THEME_OPTIONS = [
  { 
    id: 'dark-modern', 
    label: 'Dark Modern', 
    bg: '#0d0d14', 
    surface: '#181726', 
    cardBg: 'rgba(26, 25, 40, 0.78)',
    border: 'rgba(255, 255, 255, 0.08)',
    desc: 'Deep studio obsidian with vivid atmospheric lighting'
  },
  { 
    id: 'amoled', 
    label: 'AMOLED Pure Black', 
    bg: '#000000', 
    surface: '#080808', 
    cardBg: 'rgba(12, 12, 12, 0.92)',
    border: 'rgba(255, 255, 255, 0.12)',
    desc: 'Pitch true black with maximum OLED battery savings'
  },
  { 
    id: 'deep-slate', 
    label: 'Deep Slate', 
    bg: '#060f1e', 
    surface: '#0d1d36', 
    cardBg: 'rgba(14, 30, 58, 0.82)',
    border: 'rgba(56, 189, 248, 0.18)',
    desc: 'Oceanic deep navy with cool oceanic reflections'
  },
  { 
    id: 'midnight-purple', 
    label: 'Midnight Purple', 
    bg: '#120524', 
    surface: '#220a42', 
    cardBg: 'rgba(36, 12, 68, 0.82)',
    border: 'rgba(168, 85, 247, 0.22)',
    desc: 'Regal velvet violet with lush harmonic undertones'
  },
];

export const ACCENT_COLORS = [
  { id: 'purple', label: 'Neon Purple', hex: '#a855f7', glow: 'rgba(168, 85, 247, 0.45)', hue: 271 },
  { id: 'cyan', label: 'Electric Cyan', hex: '#00e5ff', glow: 'rgba(0, 229, 255, 0.45)', hue: 186 },
  { id: 'pink', label: 'Hot Pink', hex: '#ff4081', glow: 'rgba(255, 64, 129, 0.45)', hue: 339 },
  { id: 'green', label: 'Emerald Green', hex: '#10b981', glow: 'rgba(16, 185, 129, 0.45)', hue: 160 },
  { id: 'gold', label: 'Amber Gold', hex: '#f59e0b', glow: 'rgba(245, 158, 11, 0.45)', hue: 38 },
  { id: 'blue', label: 'Sky Blue', hex: '#38bdf8', glow: 'rgba(56, 189, 248, 0.45)', hue: 199 },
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

export const DEFAULT_SETTINGS = {
  theme: 'dark-modern',
  accentColor: '#a855f7',
  pureAmoledPlayer: false,
  visualizerStyle: 'dna', // 'dna' | 'bars' | 'wave'
  audioQuality: 'high', // 'low' | 'normal' | 'high' | 'lossless'
  gaplessPlayback: true,
  crossfade: 4,
  loudnessNormalization: true,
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
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    }
  } catch (e) {
    console.error('Error loading settings', e);
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveAppSettings(newSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(newSettings));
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

  const glow = hexToRgba(accent, 0.45);
  const glowSubtle = hexToRgba(accent, 0.18);
  const glowDim = hexToRgba(accent, 0.08);

  root.style.setProperty('--accent-color', accent);
  root.style.setProperty('--accent-glow', glow);
  root.style.setProperty('--accent-glow-subtle', glowSubtle);
  root.style.setProperty('--accent-glow-dim', glowDim);
  root.style.setProperty('--primary-hue', hue);

  // 2. Background Theme & Ambient Surface Lighting
  const themeObj = THEME_OPTIONS.find(t => t.id === settings.theme) || THEME_OPTIONS[0];
  root.style.setProperty('--bg-color', themeObj.bg);
  root.style.setProperty('--surface-color', themeObj.surface);
  root.style.setProperty('--surface-glass', themeObj.cardBg);
  root.style.setProperty('--border-color', themeObj.border);

  let bgGradient = 'none';

  if (settings.theme === 'amoled') {
    bgGradient = `radial-gradient(circle at 50% 0%, ${hexToRgba(accent, 0.16)} 0%, transparent 55%), #000000`;
  } else if (settings.theme === 'deep-slate') {
    bgGradient = `radial-gradient(circle at 15% 20%, ${hexToRgba(accent, 0.32)} 0%, transparent 48%), radial-gradient(circle at 85% 75%, rgba(56, 189, 248, 0.22) 0%, transparent 48%), linear-gradient(180deg, #060f1e 0%, #030810 100%)`;
  } else if (settings.theme === 'midnight-purple') {
    bgGradient = `radial-gradient(circle at 15% 20%, ${hexToRgba(accent, 0.36)} 0%, transparent 48%), radial-gradient(circle at 85% 75%, rgba(168, 85, 247, 0.25) 0%, transparent 48%), linear-gradient(180deg, #120524 0%, #07010e 100%)`;
  } else {
    // dark-modern (default)
    bgGradient = `radial-gradient(circle at 15% 20%, ${hexToRgba(accent, 0.3)} 0%, transparent 46%), radial-gradient(circle at 85% 75%, ${hexToRgba(accent, 0.16)} 0%, transparent 42%), linear-gradient(180deg, #0d0d14 0%, #06060a 100%)`;
  }

  root.style.setProperty('--bg-gradient', bgGradient);

  // Apply directly to body and documentElement
  document.body.style.backgroundColor = themeObj.bg;
  document.body.style.backgroundImage = bgGradient;
  document.body.style.backgroundAttachment = 'fixed';
}

export function exportLibraryBackup() {
  try {
    const backup = {
      app: 'SonicView',
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      favorites: JSON.parse(localStorage.getItem('sonicview_favorites') || '[]'),
      history: JSON.parse(localStorage.getItem('sonicview_recent_history') || '[]'),
      tasteProfile: JSON.parse(localStorage.getItem('sonicview_user_taste') || '{}'),
      settings: getAppSettings(),
      eqConfig: JSON.parse(localStorage.getItem('sonicview_eq_config') || '{}'),
    };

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
        if (data.favorites && Array.isArray(data.favorites)) {
          localStorage.setItem('sonicview_favorites', JSON.stringify(data.favorites));
        }
        if (data.history && Array.isArray(data.history)) {
          localStorage.setItem('sonicview_recent_history', JSON.stringify(data.history));
        }
        if (data.tasteProfile && typeof data.tasteProfile === 'object') {
          localStorage.setItem('sonicview_user_taste', JSON.stringify(data.tasteProfile));
        }
        if (data.settings && typeof data.settings === 'object') {
          saveAppSettings(data.settings);
          applyThemeToDOM(data.settings);
        }
        if (data.eqConfig && typeof data.eqConfig === 'object') {
          localStorage.setItem('sonicview_eq_config', JSON.stringify(data.eqConfig));
        }
        resolve(data);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
