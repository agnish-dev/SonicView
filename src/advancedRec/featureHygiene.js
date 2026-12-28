// Strict metadata hygiene & version filtering for the Advanced Recommendation Engine.
// Uses only observable metadata (no synthetic hash jitter).

import {
  inferLanguageFromTrack,
} from '../utils/dnaAnalyzer.js';
import {
  classifyTrackCategory,
} from './categoryTaxonomy.js';
import {
  isPodcastOrNonMusic,
} from '../utils/nonMusicFilter.js';

const HARD_JUNK_TERMS = [
  'mashup', 'mixtape', 'megamix', 'non stop', 'non-stop', 'nonstop', 'jukebox',
  'slowed', 'reverb', '8d audio', '8d song', 'sped up', 'speed up',
  'nightcore', 'karaoke', 'without music', 'only vocal', 'acapella',
  'whatsapp status', 'full screen status', 'ringtone', 'chipmunk',
  'reaction', 'parody', 'remake', 'jhankar', 'bass boosted',
  'dj mix', 'club mix', 'dance mix', 'party mix', 'extended mix', 'dholki',
  'acoustic cover', 'piano cover', 'cover band', 'string quartet', 'quartet',
  'tribute', 'lullaby', '8-bit', 'music box', 'originally performed', 'made famous',
  'all stars', 'satsang', 'full album', 'audio jukebox', 'back to back',
  'best of ', 'top 10', 'top 20', 'top 50',
];

const SHORT_WORD_JUNK_TERMS = ['dj', 'mix', 'remix', 'remixes', 'remixed', '8d', 'dholki', 'jhankar', 'mashup', 'mixtape', 'megamix'];
const MASHUP_TITLE_RE = /\S+\s+x\s+\S+/i;

const CONDITIONAL_VARIANT_RE = /\b(cover|remix|remixes|remixed|mix|dj|lofi|lo-fi|unplugged|live|instrumental|reprise|acoustic|version|edit)\b/i;

const GENERIC_UPLOADER_RE = /^(t-series|sony music|zee music|saregama|yrf|tips official|speed records|vevo|various artists|unknown artist|topic)$/i;

const REGIONAL_SPHERES = new Set([
  'Tamil', 'South Indian', 'Hindi', 'Punjabi', 'Bengali',
  'Marathi', 'Bhojpuri', 'Gujarati', 'Odia', 'Urdu / Sufi',
  'K-Pop', 'Japanese', 'Mandarin / CJK', 'Thai',
  'Russian / Cyrillic', 'Turkish', 'Arabic', 'French', 'Spanish / Latin',
]);

export function parseDurationSeconds(durationStr) {
  if (typeof durationStr === 'number' && Number.isFinite(durationStr) && durationStr > 0) {
    return durationStr;
  }
  const s = String(durationStr || '').trim();
  if (!s) return 0;
  const parts = s.split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function extractPrimaryArtistKey(artistStr) {
  if (!artistStr) return '';
  const cleaned = String(artistStr)
    .replace(/\s*-\s*topic$/i, '')
    .split(/[,&/|×]|\bfeat\.?|\bft\.?/i)[0]
    .trim()
    .toLowerCase();
  if (!cleaned || GENERIC_UPLOADER_RE.test(cleaned)) return '';
  return cleaned;
}

export function extractAllArtistKeys(artistStr) {
  if (!artistStr) return [];
  return String(artistStr)
    .replace(/\s*-\s*topic$/i, '')
    .split(/[,&/|×]|\bfeat\.?|\bft\.?/i)
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a.length >= 2 && !GENERIC_UPLOADER_RE.test(a));
}

export function normalizeCanonicalTitle(titleStr) {
  if (!titleStr) return '';
  const head = String(titleStr).split(/ - | \| |: /)[0];
  return head
    .toLowerCase()
    .replace(/[[({][^\]})]*[\]})]/g, ' ')
    .replace(/\b(feat|ft)\..*$/g, ' ')
    .replace(/\b(official|music|video|audio|lyric|lyrical|full song|full video|hd|4k|hq|visualizer|from movie|movie)\b/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

export function areTitlesDuplicates(normA, normB) {
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  if (normA.length >= 5 && normB.length >= 5) {
    if (normA.includes(normB) || normB.includes(normA)) {
      const ratio = Math.min(normA.length, normB.length) / Math.max(normA.length, normB.length);
      if (ratio >= 0.72) return true;
    }
    const lenDiff = Math.abs(normA.length - normB.length);
    if (lenDiff <= 2 && Math.min(normA.length, normB.length) >= 6) {
      let mismatches = lenDiff;
      const minLen = Math.min(normA.length, normB.length);
      for (let i = 0; i < minLen; i++) {
        if (normA[i] !== normB[i]) {
          mismatches++;
          if (mismatches > 2) return false;
        }
      }
      return true;
    }
  }
  return false;
}

export function parseReleaseYear(track) {
  if (!track) return 0;
  const sources = [track.year, track.rawSubtitle, track.title];
  for (const src of sources) {
    if (!src) continue;
    const match = String(src).match(/\b(19[5-9]\d|20[0-2]\d)\b/);
    if (match) {
      const yr = parseInt(match[1], 10);
      const maxYear = new Date().getFullYear() + 1;
      if (yr >= 1950 && yr <= maxYear) return yr;
    }
  }
  return 0;
}

export function getEraBucket(year) {
  if (!year || year < 1950) return 'unknown';
  if (year < 1990) return 'classic';
  if (year < 2000) return '90s';
  if (year < 2010) return '2000s';
  if (year < 2018) return '2010s';
  if (year < 2023) return 'early20s';
  return 'current';
}

export function parseViewCount(viewsStr) {
  if (typeof viewsStr === 'number' && Number.isFinite(viewsStr)) return viewsStr;
  const raw = String(viewsStr || '').toLowerCase().replace(/,/g, '').trim();
  if (!raw) return 0;
  const m = raw.match(/([\d.]+)\s*([kmb])?/);
  if (!m) return 0;
  const base = parseFloat(m[1]);
  if (!Number.isFinite(base)) return 0;
  const suffix = m[2] || '';
  if (suffix === 'b') return base * 1_000_000_000;
  if (suffix === 'm') return base * 1_000_000;
  if (suffix === 'k') return base * 1_000;
  return base;
}

export function getLanguageSphere(language) {
  if (!language || language === 'Universal') return 'unknown';
  if (language === 'Tamil' || language === 'South Indian') return 'south_indian';
  if (
    language === 'Hindi' ||
    language === 'Punjabi' ||
    language === 'Bengali' ||
    language === 'Marathi' ||
    language === 'Bhojpuri' ||
    language === 'Gujarati' ||
    language === 'Odia' ||
    language === 'Urdu / Sufi'
  ) {
    return 'indic';
  }
  if (REGIONAL_SPHERES.has(language)) return language.toLowerCase().replace(/[^a-z]/g, '_');
  if (language === 'English') return 'english';
  return 'unknown';
}

/**
 * Extracts strictly observable metadata for a track.
 * Never fabricates BPM, energy, valence, or release year from hashes.
 */
export function extractTrackFeatures(track) {
  if (!track) {
    return {
      id: '',
      normTitle: '',
      primaryArtist: '',
      artistKeys: [],
      language: 'Universal',
      languageSphere: 'unknown',
      category: 'unknown',
      categoryLabel: 'Mixed',
      categoryConfidence: 0,
      energy: 3,
      allowVariants: [],
      isInstrumental: false,
      year: 0,
      eraBucket: 'unknown',
      durationSec: 0,
      viewsNum: 0,
      clusterKey: 'unknown|unknown',
    };
  }

  const language = inferLanguageFromTrack(track) || 'Universal';
  const languageSphere = getLanguageSphere(language);
  const catInfo = classifyTrackCategory(track);
  const category = catInfo.category;
  const allowVariants = catInfo.allowVariants;
  const isInstrumental = catInfo.isInstrumental;
  const year = parseReleaseYear(track);
  const eraBucket = getEraBucket(year);
  const primaryArtist = extractPrimaryArtistKey(track.artist);
  const artistKeys = extractAllArtistKeys(track.artist);
  const durationSec = parseDurationSeconds(track.duration);
  const viewsNum = parseViewCount(track.views);

  return {
    id: String(track.id || ''),
    normTitle: normalizeCanonicalTitle(track.title),
    primaryArtist,
    artistKeys,
    language,
    languageSphere,
    category,
    categoryLabel: catInfo.label,
    categoryConfidence: catInfo.confidence,
    energy: catInfo.energy,
    allowVariants,
    isInstrumental,
    year,
    eraBucket,
    durationSec,
    viewsNum,
    clusterKey: `${languageSphere}|${category}`,
  };
}

/**
 * Rejects non-song uploads, mashups, slowed/reverb edits, long compilations, and unwanted variants.
 */
export function isRejectedVariant(candTrack, seedTrack, seedFeatures) {
  if (!candTrack || !candTrack.id) return true;

  const titleLower = String(candTrack.title || '').toLowerCase();
  const artistLower = String(candTrack.artist || '').toLowerCase();
  const docLower = `${titleLower} ${artistLower}`;
  const seedLower = `${seedTrack?.title || ''} ${seedTrack?.artist || ''}`.toLowerCase();

  // Reject podcasts, episodes, web series, talk shows, interviews & audiobooks
  if (isPodcastOrNonMusic(candTrack, '', { checkDuration: false })) {
    return true;
  }

  // Reject compilation / podcast / loop lengths unless seed itself is long
  const candDur = parseDurationSeconds(candTrack.duration);
  const seedDur = seedFeatures?.durationSec || 0;
  if (candDur > 0 && candDur < 55) return true;
  if (candDur > 780 && (seedDur === 0 || seedDur < 600)) return true;

  // Reject "Song A x Song B" mashups unless seed itself is a mashup
  if (MASHUP_TITLE_RE.test(titleLower) && !seedLower.includes(' x ') && !seedLower.includes('mashup')) {
    return true;
  }

  for (const term of HARD_JUNK_TERMS) {
    if (docLower.includes(term) && !seedLower.includes(term)) {
      return true;
    }
  }

  // Strict word-boundary filter on title + artist (blocks "DJ Rink", "Party Mix", "Remix", etc.)
  for (const term of SHORT_WORD_JUNK_TERMS) {
    const re = new RegExp(`\\b${term}\\b`, 'i');
    if (re.test(docLower) && !re.test(seedLower)) {
      return true;
    }
  }

  const allowedSet = new Set(seedFeatures?.allowVariants || []);
  const cond = titleLower.match(CONDITIONAL_VARIANT_RE);
  if (cond) {
    const token = cond[1].toLowerCase();
    // Allow "version" / "edit" when official movie/film soundtrack phrasing matches seed
    if ((token === 'version' || token === 'edit') && !seedLower.includes('lofi')) {
      if (/\b(slowed|reverb|dj|mix|remix|status|sad version|8d)\b/i.test(docLower) && !seedLower.includes(token)) {
        return true;
      }
      return false;
    }
    if (!seedLower.includes(token) && !allowedSet.has(token)) {
      return true;
    }
  }

  return false;
}
