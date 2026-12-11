// ========================================================
// SONICVIEW ACOUSTIC DNA DISCOVERY ENGINE
// High-Concurrency, 100% Client-Side Discovery & Harmonic Flow
// Zero Server Overhead • Instant (<3ms) • Strict Novelty Filtering
// ========================================================

import { getUserTasteProfile, getRecentHistory, getFavorites, getArtistStats, getTrackFeedback } from './db.js';
import { GENRE_SOUNDBANKS } from './personalization.js';
import { fetchRadioRecommendationsClient, searchYouTubeMusic } from './ytClient.js';
import { inferTrackAudioProfile, inferLanguageFromTrack, inferGenreCategory, INSTRUMENTAL_CATEGORIES } from './dnaAnalyzer.js';

// ----------------------------------------------------
// 1. GLOBAL SOUND RADARS (City Sonic Landscapes)
// ----------------------------------------------------
export const GLOBAL_SOUND_RADARS = [
  {
    id: 'radar-tokyo',
    city: 'Tokyo',
    title: 'Tokyo Neo-Pulse',
    subtitle: 'Shibuya night-drive, future funk & J-indie groove',
    gradient: 'linear-gradient(135deg, #ff2a6d 0%, #05d9e8 100%)',
    badge: 'SHIBUYA RADAR',
    tracks: [
      { id: '3zh9Wb1KuW8', title: 'Shinunoga E-Wa', artist: 'Fujii Kaze', art: 'https://yt3.googleusercontent.com/R4k8Fj3T1Y-LvlSrMIY6ekpKg5OviQqzaNTq4WoL2QHwBjc6C0CHOMl7R8Kbdyj8atWWkpsYi1HPCbnU=w400-h400-l90-rj', duration: '3:06', genre: 'J-Pop', bpm: 82, energy: 58, valence: 52 },
      { id: 'ReemTCcmw-Y', title: 'Fushigi Na Peach Pie', artist: 'Mariya Takeuchi', art: 'https://yt3.googleusercontent.com/Gbn1AVTuIuVvwl_f8uL64-RKrGdncplksRnFrgr8JEyroUdhLiTh1YjOTZodLvjaEc1SCwdA-ofUJAEFhg=w400-h400-l90-rj', duration: '4:23', genre: 'City Pop', bpm: 112, energy: 72, valence: 84 },
      { id: 'HMqhXxH5-RQ', title: 'Matsuri', artist: 'Fujii Kaze', art: 'https://yt3.googleusercontent.com/CWX4YCTA0LaPNQstef6Z84h47u6BhwWy2EwpVJCUDAUegvGYIlOffZxMLFP-xarjDqRlJXtumCRbbwo=w400-h400-l90-rj', duration: '3:46', genre: 'J-Pop', bpm: 105, energy: 74, valence: 82 },
      { id: 'DFvvfK9WfJM', title: 'PLAYERS', artist: 'YOASOBI', art: 'https://yt3.googleusercontent.com/UOdMwlmLJEdwpLUNxvocShjVuCdctbLch7NdgPZ-4nI42endmZKzU67rVmuHFWH7qubk5T4_INecLdT47w=w400-h400-l90-rj', duration: '3:22', genre: 'J-Pop', bpm: 126, energy: 86, valence: 88 },
      { id: 'SeZc-COmioY', title: 'Kirari', artist: 'Fujii Kaze', art: 'https://yt3.googleusercontent.com/OIyFHswuuSLf9PGTGamPqp-c_yU3JEk25S1sA873VL41cFAYzzis5CeXgahT9u0Hq3EaiDvoRebg2b8=w400-h400-l90-rj', duration: '3:52', genre: 'J-Pop', bpm: 118, energy: 78, valence: 85 }
    ]
  },
  {
    id: 'radar-london',
    city: 'London',
    title: 'London Underground',
    subtitle: 'UK garage, atmospheric breaks & nocturnal indie',
    gradient: 'linear-gradient(135deg, #4361ee 0%, #3a0ca3 100%)',
    badge: 'SOHO RADAR',
    tracks: [
      { id: 'A7ZxRs45tTg', title: 'Glue', artist: 'Bicep', art: 'https://i.ytimg.com/vi/A7ZxRs45tTg/hqdefault.jpg', duration: '4:29', genre: 'Electronic', bpm: 130, energy: 75, valence: 45 },
      { id: 'bpOSxM0rNPM', title: 'Do I Wanna Know?', artist: 'Arctic Monkeys', art: 'https://i.ytimg.com/vi/bpOSxM0rNPM/hqdefault.jpg', duration: '4:32', genre: 'Indie Rock', bpm: 85, energy: 68, valence: 40 },
      { id: '2Vv-BfVoq4g', title: 'Perfect', artist: 'Ed Sheeran', art: 'https://i.ytimg.com/vi/2Vv-BfVoq4g/hqdefault.jpg', duration: '4:23', genre: 'Acoustic', bpm: 95, energy: 45, valence: 60 },
      { id: 'yKNxeF4KMsY', title: 'Yellow', artist: 'Coldplay', art: 'https://i.ytimg.com/vi/yKNxeF4KMsY/hqdefault.jpg', duration: '4:29', genre: 'Alt Rock', bpm: 87, energy: 52, valence: 48 },
      { id: 'URma_gu1aNE', title: 'Sunset', artist: 'The Midnight', art: 'https://i.ytimg.com/vi/URma_gu1aNE/hqdefault.jpg', duration: '5:26', genre: 'Synthwave', bpm: 112, energy: 78, valence: 65 }
    ]
  },
  {
    id: 'radar-newyork',
    city: 'New York',
    title: 'New York Bodega Groove',
    subtitle: 'Warm boom-bap, jazzy Rhodes & Brooklyn soul',
    gradient: 'linear-gradient(135deg, #f72585 0%, #7209b7 100%)',
    badge: 'BROOKLYN RADAR',
    tracks: [
      { id: 'uzS3WG6__G4', title: 'Pink + White', artist: 'Frank Ocean', art: 'https://i.ytimg.com/vi/uzS3WG6__G4/hqdefault.jpg', duration: '3:04', genre: 'R&B / Soul', bpm: 80, energy: 55, valence: 62 },
      { id: 'vBy7FaapGRo', title: 'Best Part', artist: 'Daniel Caesar ft. H.E.R.', art: 'https://i.ytimg.com/vi/vBy7FaapGRo/hqdefault.jpg', duration: '3:29', genre: 'Neo-Soul', bpm: 75, energy: 38, valence: 68 },
      { id: 'aeKoOhmv6u8', title: 'No Role Modelz', artist: 'J. Cole', art: 'https://i.ytimg.com/vi/aeKoOhmv6u8/hqdefault.jpg', duration: '4:52', genre: 'Hip-Hop', bpm: 100, energy: 72, valence: 50 },
      { id: 'COz9lDCFHjw', title: 'Passionfruit', artist: 'Drake', art: 'https://i.ytimg.com/vi/COz9lDCFHjw/hqdefault.jpg', duration: '4:58', genre: 'Dancehall / Soul', bpm: 112, energy: 64, valence: 60 },
      { id: 'cK3NMZAUKGw', title: 'controlla', artist: 'idealism', art: 'https://i.ytimg.com/vi/cK3NMZAUKGw/hqdefault.jpg', duration: '2:25', genre: 'Lo-Fi', bpm: 82, energy: 30, valence: 55 }
    ]
  },
  {
    id: 'radar-seoul',
    city: 'Seoul',
    title: 'Seoul Midnight Wave',
    subtitle: 'Silky K-R&B, dream pop & nocturnal city reflections',
    gradient: 'linear-gradient(135deg, #06d6a0 0%, #118ab2 100%)',
    badge: 'GANGNAM RADAR',
    tracks: [
      { id: 'Lzi7ljJiLJQ', title: 'Everytime', artist: 'boy pablo', art: 'https://i.ytimg.com/vi/Lzi7ljJiLJQ/hqdefault.jpg', duration: '3:05', genre: 'Indie Pop', bpm: 120, energy: 62, valence: 70 },
      { id: 'OZRYzH0Q0pU', title: 'Show Me How', artist: 'Men I Trust', art: 'https://i.ytimg.com/vi/OZRYzH0Q0pU/hqdefault.jpg', duration: '3:35', genre: 'Dream Pop', bpm: 82, energy: 40, valence: 58 },
      { id: 'vx2u5uUu3DE', title: 'My Love Mine All Mine', artist: 'Mitski', art: 'https://i.ytimg.com/vi/vx2u5uUu3DE/hqdefault.jpg', duration: '2:18', genre: 'Melancholy', bpm: 114, energy: 42, valence: 45 },
      { id: 'V0X-SWiDr1g', title: 'Sunflower', artist: 'Rex Orange County', art: 'https://i.ytimg.com/vi/V0X-SWiDr1g/hqdefault.jpg', duration: '4:11', genre: 'Indie', bpm: 144, energy: 70, valence: 76 },
      { id: 'ckWPBR7-EFQ', title: "i'm closing my eyes", artist: 'potsu, shiloh', art: 'https://i.ytimg.com/vi/ckWPBR7-EFQ/hqdefault.jpg', duration: '2:07', genre: 'Lo-Fi', bpm: 85, energy: 35, valence: 40 }
    ]
  },
  {
    id: 'radar-mumbai',
    city: 'Mumbai',
    title: 'Mumbai Neon Streets',
    subtitle: 'Soulful indie acoustics, Desi lo-fi & fresh independent voices',
    gradient: 'linear-gradient(135deg, #ff9e00 0%, #e85d04 100%)',
    badge: 'BANDRA RADAR',
    tracks: [
      { id: 'PJWemSzExXs', title: 'Baarishein', artist: 'Anuv Jain', art: 'https://i.ytimg.com/vi/PJWemSzExXs/hqdefault.jpg', duration: '3:27', genre: 'Desi Indie', bpm: 104, energy: 42, valence: 50 },
      { id: 'Il7Nv270zNk', title: 'cold/mess', artist: 'Prateek Kuhad', art: 'https://i.ytimg.com/vi/Il7Nv270zNk/hqdefault.jpg', duration: '4:35', genre: 'Desi Indie', bpm: 92, energy: 38, valence: 45 },
      { id: 'sFMRqxCexDk', title: 'Choo Lo', artist: 'The Local Train', art: 'https://i.ytimg.com/vi/sFMRqxCexDk/hqdefault.jpg', duration: '3:53', genre: 'Indie Rock', bpm: 118, energy: 65, valence: 55 },
      { id: 'RLzC55ai0eo', title: 'Heeriye', artist: 'Jasleen Royal, Arijit Singh', art: 'https://i.ytimg.com/vi/RLzC55ai0eo/hqdefault.jpg', duration: '3:14', genre: 'Desi Melodic', bpm: 116, energy: 62, valence: 70 },
      { id: 'A66TYFdz8YA', title: 'Tu Aake Dekhle', artist: 'King', art: 'https://i.ytimg.com/vi/A66TYFdz8YA/hqdefault.jpg', duration: '4:50', genre: 'Punjabi / Pop', bpm: 95, energy: 70, valence: 65 }
    ]
  },
  {
    id: 'radar-paris',
    city: 'Paris',
    title: 'Paris Café & Nocturne',
    subtitle: 'Chic French touch, warm downtempo & Seine reverberations',
    gradient: 'linear-gradient(135deg, #9d4edd 0%, #240046 100%)',
    badge: 'MARAIS RADAR',
    tracks: [
      { id: 'MV_3Dpw-BRY', title: 'Nightcall', artist: 'Kavinsky', art: 'https://i.ytimg.com/vi/MV_3Dpw-BRY/hqdefault.jpg', duration: '4:19', genre: 'Synthwave / French', bpm: 92, energy: 64, valence: 50 },
      { id: 'Gt2wnz7oTwo', title: 'Innerbloom', artist: 'RÜFÜS DU SOL', art: 'https://i.ytimg.com/vi/Gt2wnz7oTwo/hqdefault.jpg', duration: '9:38', genre: 'Electronic', bpm: 122, energy: 70, valence: 55 },
      { id: 'dm4tkSNKfFI', title: 'Awake', artist: 'Tycho', art: 'https://i.ytimg.com/vi/dm4tkSNKfFI/hqdefault.jpg', duration: '4:43', genre: 'Ambient', bpm: 88, energy: 48, valence: 65 },
      { id: 'MJoSyNdffGo', title: 'Chamber of Reflection', artist: 'Mac DeMarco', art: 'https://i.ytimg.com/vi/MJoSyNdffGo/hqdefault.jpg', duration: '3:51', genre: 'Indie', bpm: 130, energy: 50, valence: 45 },
      { id: '8GW6sLrK40k', title: 'Resonance', artist: 'HOME', art: 'https://i.ytimg.com/vi/8GW6sLrK40k/hqdefault.jpg', duration: '3:32', genre: 'Synthwave', bpm: 85, energy: 56, valence: 60 }
    ]
  }
];

// ----------------------------------------------------
// 2. EDITORIAL DISCOVERY STATIONS
// ----------------------------------------------------
export const EDITORIAL_DISCOVERY_STATIONS = [
  {
    id: 'station-velocity',
    title: 'Velocity Prime',
    genreKey: 'pop_grooves',
    description: 'High-energy anthems, infectious hooks and fast-lane tempo',
    gradient: 'linear-gradient(135deg, #ff007f 0%, #7928ca 100%)',
    badge: 'HIGH ENERGY'
  },
  {
    id: 'station-nocturnal',
    title: 'Nocturnal Reverie',
    genreKey: 'deep_melancholy',
    description: 'Slowcore guitars, atmospheric depth and reflective nightfall',
    gradient: 'linear-gradient(135deg, #2b5876 0%, #4e4376 100%)',
    badge: 'ATMOSPHERIC'
  },
  {
    id: 'station-focus',
    title: 'Deep Focus & Flow',
    genreKey: 'lofi_chill',
    description: 'Gentle vinyl crackle, warm chords and zero-distraction pulse',
    gradient: 'linear-gradient(135deg, #11998e 0%, #38ef7d 100%)',
    badge: 'STUDY & CODE'
  },
  {
    id: 'station-coffee',
    title: 'Acoustic Coffeehouse',
    genreKey: 'acoustic_coffee',
    description: 'Intimate fingerpicking, acoustic guitars and organic vocals',
    gradient: 'linear-gradient(135deg, #e65c00 0%, #f9d423 100%)',
    badge: 'ORGANIC'
  },
  {
    id: 'station-synth',
    title: 'Prism Synthwave',
    genreKey: 'synthwave',
    description: 'Gated reverbs, neon arpeggiators and retro-futuristic bass',
    gradient: 'linear-gradient(135deg, #f72585 0%, #3a0ca3 100%)',
    badge: 'RETRO NEON'
  },
  {
    id: 'station-pulse',
    title: 'Urban Pulse',
    genreKey: 'hiphop_trap',
    description: '808 sub-bass, nocturnal rap cadences and kinetic rhythm',
    gradient: 'linear-gradient(135deg, #833ab4 0%, #fd1d1d 100%)',
    badge: '808 BASS'
  }
];

// ----------------------------------------------------
// 3. UNIVERSAL CULTURE, LANGUAGE & CATEGORY DETECTOR
// ----------------------------------------------------
const LANG_TO_CULTURE = {
  'Tamil': 'south_indian',
  'South Indian': 'south_indian',
  'K-Pop': 'korean',
  'Japanese': 'japanese',
  'Mandarin / CJK': 'cjk',
  'Thai': 'thai',
  'Russian / Cyrillic': 'cyrillic',
  'Turkish': 'turkish',
  'Arabic': 'arabic',
  'French': 'french',
  'Spanish / Latin': 'latin',
  'Hindi': 'desi',
  'Punjabi': 'desi',
  'Bengali': 'desi',
  'Marathi': 'desi',
  'Bhojpuri': 'desi',
  'Gujarati': 'desi',
  'Odia': 'desi',
  'Urdu / Sufi': 'desi'
};

export function detectTrackCulture(track) {
  if (!track) return 'universal';
  const lang = inferLanguageFromTrack(track);
  if (LANG_TO_CULTURE[lang]) return LANG_TO_CULTURE[lang];

  const raw = `${track.title || ''} ${track.artist || ''} ${track.genre || ''}`;
  const str = raw.toLowerCase();
  const genreInfo = inferGenreCategory(track);

  if (genreInfo?.category === 'lofi_ambient') return 'lofi';
  if (genreInfo?.category === 'hiphop_rap') return 'hiphop';
  if (genreInfo?.category === 'electronic_edm') return 'synthwave';
  if (genreInfo?.category === 'metal_rock') return 'rock';
  if (genreInfo?.category === 'classical') return 'classical';
  if (genreInfo?.category === 'jazz_blues') return 'jazz';
  if (/r&b|soul|frank ocean|daniel caesar|sza|steve lacy|giveon|leon bridges/i.test(str)) {
    return 'neo_soul';
  }
  return lang === 'English' ? 'pop' : 'universal';
}

function getCultureSphere(culture) {
  if (!culture || culture === 'universal' || culture === 'global') return 'universal';
  if (['desi', 'south_indian', 'korean', 'japanese', 'cjk', 'thai', 'cyrillic', 'turkish', 'arabic', 'french', 'latin'].includes(culture)) {
    return culture;
  }
  if (culture === 'classical' || culture === 'jazz') return 'universal';
  return 'western';
}

// ----------------------------------------------------
// 4. STRICT NOVELTY FILTER & ACOUSTIC DISTANCE MATH
// ----------------------------------------------------

function toUnitFeature(val, fallback = 0.55) {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return val > 1 ? Math.min(1, val / 100) : Math.max(0, Math.min(1, val));
}

/**
 * Calculates acoustic distance between two track vectors.
 * Accepts both explicit 0..100 metadata and inferred 0..1 audio profiles.
 * Returns similarity 0.0 (opposite) to 1.0 (identical).
 */
export function calculateAcousticSimilarity(trackA, trackB) {
  const hasExplicitA = typeof trackA?.energy === 'number' && typeof trackA?.valence === 'number';
  const hasExplicitB = typeof trackB?.energy === 'number' && typeof trackB?.valence === 'number';
  const vecA = hasExplicitA ? trackA : { ...inferTrackAudioProfile(trackA), ...trackA };
  const vecB = hasExplicitB ? trackB : { ...inferTrackAudioProfile(trackB), ...trackB };

  const eA = toUnitFeature(vecA.energy, 0.55);
  const eB = toUnitFeature(vecB.energy, 0.55);

  const vA = toUnitFeature(vecA.valence, 0.55);
  const vB = toUnitFeature(vecB.valence, 0.55);

  const bpmA = vecA.bpm || vecA.tempo || 110;
  const bpmB = vecB.bpm || vecB.tempo || 110;
  const bpmDiff = Math.abs(bpmA - bpmB) / 110;

  const dist = Math.sqrt(
    0.42 * Math.pow(eA - eB, 2) +
    0.40 * Math.pow(vA - vB, 2) +
    0.18 * Math.pow(Math.min(1, bpmDiff), 2)
  );

  return Math.max(0, 1 - dist);
}

const CULTURE_GENRE_MAP = {
  south_indian: ['desi_indie'],
  korean: ['indie_pop', 'pop_grooves'],
  japanese: ['synthwave'],
  desi: ['desi_indie', 'punjabi_hits'],
  latin: ['pop_grooves', 'hiphop_trap'],
  arabic: ['desi_indie', 'neo_soul'],
  classical: ['acoustic_coffee', 'lofi_chill'],
  jazz: ['acoustic_coffee', 'neo_soul'],
  lofi: ['lofi_chill'],
  hiphop: ['hiphop_trap'],
  synthwave: ['synthwave'],
  rock: ['rock_alt'],
  neo_soul: ['neo_soul'],
  pop: ['pop_grooves', 'indie_pop', 'acoustic_coffee']
};

/**
 * Generates the SonicView Discovery Station Queue
 * 
 * Rules:
 * 1. Strict Novelty Filter: NEVER includes any track the user already played, liked, or skipped.
 * 2. Taste Alignment: Calibrated to user's favorite genres and acoustic centroid.
 * 3. Harmonic Continuity: Arranged so transitions are pleasing with no jarring mood shocks.
 * 4. Zero Lag: Pure client-side computation (<3ms).
 */
export async function getDiscoveryStationQueue(seedTrack = null) {
  const history = getRecentHistory() || [];
  const favorites = getFavorites() || [];
  const profile = getUserTasteProfile() || {};
  const feedback = profile.trackFeedback || {};

  // Build exclusion set: ANY track user has already encountered
  const excludedIds = new Set();
  history.forEach(t => t?.id && excludedIds.add(t.id));
  favorites.forEach(t => t?.id && excludedIds.add(t.id));
  Object.keys(feedback).forEach(id => excludedIds.add(id));
  if (seedTrack?.id) excludedIds.add(seedTrack.id);

  // 1. Prioritize live musical & cultural radio graph from seed
  const effectiveSeed = seedTrack || (history.length > 0 ? history[history.length - 1] : null);
  if (effectiveSeed?.id) {
    try {
      const liveRadio = await fetchRadioRecommendationsClient(effectiveSeed.id);
      if (liveRadio && liveRadio.length > 0) {
        const novelRadio = liveRadio.filter(t => !excludedIds.has(t.id));
        if (novelRadio.length >= 5) {
          return novelRadio.slice(0, 25);
        }
      }
    } catch (e) {}
  }

  // 2. Cultural awareness: prioritize candidates matching seed culture
  const culture = detectTrackCulture(effectiveSeed);
  const allowedGenres = CULTURE_GENRE_MAP[culture] || Object.keys(GENRE_SOUNDBANKS);

  const allCandidates = [];
  allowedGenres.forEach(gKey => {
    (GENRE_SOUNDBANKS[gKey] || []).forEach(item => {
      if (item && item.id && !excludedIds.has(item.id)) {
        allCandidates.push({ ...item });
      }
    });
  });

  // Also include matching city radar tracks
  GLOBAL_SOUND_RADARS.forEach(radar => {
    if (detectTrackCulture(radar.tracks[0]) === culture) {
      radar.tracks.forEach(t => {
        if (t && t.id && !excludedIds.has(t.id) && !allCandidates.some(c => c.id === t.id)) {
          allCandidates.push({ ...t });
        }
      });
    }
  });

  let pool = allCandidates;
  if (pool.length < 5) {
    Object.values(GENRE_SOUNDBANKS).forEach(list => {
      list.forEach(item => {
        if (item && item.id && !excludedIds.has(item.id) && !pool.some(c => c.id === item.id)) {
          pool.push({ ...item });
        }
      });
    });
  }

  // Determine Target Acoustic Vector
  let targetEnergy = 60;
  let targetValence = 55;
  let targetBpm = 110;

  if (seedTrack) {
    targetEnergy = seedTrack.energy || 60;
    targetValence = seedTrack.valence || 55;
    targetBpm = seedTrack.bpm || 110;
  } else if (profile.hasHistory && favorites.length > 0) {
    const avgE = favorites.reduce((acc, f) => acc + (f.energy || 60), 0) / favorites.length;
    const avgV = favorites.reduce((acc, f) => acc + (f.valence || 55), 0) / favorites.length;
    targetEnergy = avgE;
    targetValence = avgV;
  }

  const targetVector = { energy: targetEnergy, valence: targetValence, bpm: targetBpm };

  // Score all candidate tracks against the target vector
  const scored = pool.map(track => {
    const sim = calculateAcousticSimilarity(track, targetVector);
    // Add small deterministic jitter to avoid identical sorting every launch
    const jitter = (Math.random() - 0.5) * 0.15;
    return { track, score: sim + jitter };
  });

  // Sort descending by discovery score
  scored.sort((a, b) => b.score - a.score);

  // Sequence tracks for Harmonic Continuity (greedy nearest-neighbor walk)
  const discoveryQueue = [];
  const remaining = scored.map(s => s.track);
  
  if (remaining.length > 0) {
    let current = remaining.shift();
    discoveryQueue.push(current);

    while (remaining.length > 0 && discoveryQueue.length < 25) {
      let bestIdx = 0;
      let bestSim = -1;
      for (let i = 0; i < remaining.length; i++) {
        const sim = calculateAcousticSimilarity(current, remaining[i]);
        if (sim > bestSim) {
          bestSim = sim;
          bestIdx = i;
        }
      }
      current = remaining.splice(bestIdx, 1)[0];
      discoveryQueue.push(current);
    }
  }

  // Asynchronous background live expansion: if seedTrack is given, fetch live peers
  if (seedTrack?.id) {
    setTimeout(async () => {
      try {
        const liveRecs = await fetchRadioRecommendationsClient(seedTrack.id);
        if (liveRecs && liveRecs.length > 0) {
          const novelLive = liveRecs.filter(t => !excludedIds.has(t.id));
          if (novelLive.length > 0) {
            // Can be merged into active queue dynamically
          }
        }
      } catch (e) {}
    }, 200);
  }

  return discoveryQueue;
}

/**
 * Gets the single next continuous discovery track maintaining harmonic flow & cultural coherence
 */
export function getNextContinuousDiscoveryTrack(currentTrack, activeQueue = []) {
  const activeIds = new Set(activeQueue.map(t => t.id));
  const history = getRecentHistory() || [];
  const favorites = getFavorites() || [];

  const excluded = new Set(activeIds);
  history.forEach(t => t?.id && excluded.add(t.id));
  favorites.forEach(t => t?.id && excluded.add(t.id));

  const culture = detectTrackCulture(currentTrack);
  const targetGenres = CULTURE_GENRE_MAP[culture] || ['pop_grooves', 'indie_pop'];

  // Collect culturally aligned candidate pool
  let candidates = [];
  targetGenres.forEach(genreKey => {
    const list = GENRE_SOUNDBANKS[genreKey] || [];
    list.forEach(t => {
      if (t?.id && !excluded.has(t.id)) candidates.push(t);
    });
  });

  // Also check city radars matching culture (e.g. Mumbai for Desi, Tokyo for synth/city pop, etc.)
  GLOBAL_SOUND_RADARS.forEach(radar => {
    const radarCulture = detectTrackCulture(radar.tracks[0]);
    if (radarCulture === culture) {
      radar.tracks.forEach(t => {
        if (t?.id && !excluded.has(t.id) && !candidates.some(c => c.id === t.id)) {
          candidates.push(t);
        }
      });
    }
  });

  // Fallback if all culture-specific tracks have been heard: allow un-favorited culture tracks
  if (candidates.length === 0) {
    targetGenres.forEach(genreKey => {
      const list = GENRE_SOUNDBANKS[genreKey] || [];
      list.forEach(t => {
        if (t?.id && !activeIds.has(t.id)) candidates.push(t);
      });
    });
  }

  // Final fallback: allow any non-active tracks from target genres
  if (candidates.length === 0) {
    const all = Object.values(GENRE_SOUNDBANKS).flat();
    candidates = all.filter(t => t?.id && !activeIds.has(t.id));
  }

  if (candidates.length === 0) return null;

  // Find candidate with closest acoustic match to currentTrack
  let best = candidates[0];
  let bestScore = -1;
  const ref = currentTrack || { energy: 60, valence: 55, bpm: 110 };

  for (const cand of candidates) {
    const sim = calculateAcousticSimilarity(ref, cand);
    if (sim > bestScore) {
      bestScore = sim;
      best = cand;
    }
  }

  return best;
}

/**
 * SONICVIEW UNIFIED RECOMMENDATION ENGINE
 *
 * 100% On-Device Multi-Signal Ranking (Zero Server Overhead):
 * 1. Dual Collaborative Graph (YouTube Music RDAMVM Radio + "Related / You might also like")
 * 2. Junk Variant & Duplicate Filtering (Mashups, Slowed+Reverb, 8D, Covers, Same-Song Clones)
 * 3. Cultural, Linguistic & Era Proximity Coherence
 * 4. Implicit Dwell/Completion Session Momentum & Skip Penalty Filtering
 * 5. Diversity-Aware Greedy Sequencing (No Back-to-Back Artist Stacking + Smooth Flow)
 * 6. Zero-Failure Multi-Hop Fallback to InnerTube Search & Soundbanks
 */
const JUNK_VARIANT_TERMS = [
  'mashup', 'mixtape', 'megamix', 'non stop', 'nonstop', 'slowed', 'reverb',
  '8d audio', '8d song', 'sped up', 'speed up', 'nightcore', 'karaoke',
  'without music', 'only vocal', 'whatsapp status', 'full screen status',
  'chipmunk', 'ringtone', 'reaction', 'parody', 'remake', 'jhankar'
];

const CONDITIONAL_VARIANT_REGEX = /\b(cover|remix|lofi|lo-fi|unplugged|live|instrumental|reprise)\b/i;

function extractPrimaryArtist(artistStr) {
  if (!artistStr) return '';
  return artistStr.split(/[,&/|×]|feat\.|ft\./i)[0].trim().toLowerCase();
}

function isJunkTrackVariant(cand, seedTrack, seedProfile = null) {
  const titleLower = `${cand?.title || ''}`.toLowerCase();
  const seedText = `${seedTrack?.title || ''} ${seedTrack?.artist || ''}`.toLowerCase();
  const allowedByCategory = new Set(seedProfile?.allowVariants || []);

  for (const term of JUNK_VARIANT_TERMS) {
    if (titleLower.includes(term) && !seedText.includes(term)) {
      return true;
    }
  }
  const condMatch = titleLower.match(CONDITIONAL_VARIANT_REGEX);
  if (condMatch) {
    const token = condMatch[1].toLowerCase();
    // Allow authentic category formats (e.g., EDM Remix, Classical Instrumental, Jazz Live)
    if (!seedText.includes(token) && !allowedByCategory.has(token)) {
      return true;
    }
  }
  return false;
}

function buildSessionMomentum(seedTrack, history, feedback) {
  const seedProfile = inferTrackAudioProfile(seedTrack);
  const completedRecent = [];
  const skippedArtists = new Map();

  for (const h of (history || []).slice(0, 12)) {
    if (!h || !h.id || h.id === seedTrack.id) continue;
    const fb = feedback[h.id];
    const pArtist = extractPrimaryArtist(h.artist);
    if (fb && fb.skips > fb.completions && fb.skips >= 1) {
      if (pArtist) skippedArtists.set(pArtist, (skippedArtists.get(pArtist) || 0) + fb.skips);
      continue;
    }
    if (!fb || fb.completions > 0 || (h.playCount || 0) >= 1) {
      completedRecent.push(inferTrackAudioProfile(h));
      if (completedRecent.length >= 4) break;
    }
  }

  let centroid = { ...seedProfile };
  if (completedRecent.length > 0) {
    const avgE = completedRecent.reduce((s, p) => s + p.energy, 0) / completedRecent.length;
    const avgV = completedRecent.reduce((s, p) => s + p.valence, 0) / completedRecent.length;
    const avgBpm = completedRecent.reduce((s, p) => s + p.bpm, 0) / completedRecent.length;
    centroid = {
      ...seedProfile,
      energy: seedProfile.energy * 0.68 + avgE * 0.32,
      valence: seedProfile.valence * 0.68 + avgV * 0.32,
      bpm: Math.round(seedProfile.bpm * 0.68 + avgBpm * 0.32)
    };
  }
  return { seedProfile, centroid, skippedArtists };
}

export async function getSonicViewRecommendations({
  seedTrack,
  activeQueue = [],
  limit = 25
}) {
  if (!seedTrack || !seedTrack.id) return [];

  const feedback = getTrackFeedback() || {};
  const artistStats = getArtistStats() || {};
  const favorites = getFavorites() || [];
  const history = getRecentHistory() || [];
  const favoriteIds = new Set(favorites.map(f => f?.id).filter(Boolean));
  const { seedProfile, centroid, skippedArtists } = buildSessionMomentum(seedTrack, history, feedback);

  const normalizeTitle = (str) => {
    if (!str) return '';
    const clean = str.split(/ - | \| |: /)[0];
    return clean.toLowerCase()
      .replace(/[\(\[\{].*?[\)\]\}]/g, '')
      .replace(/feat\..*|ft\..*/g, '')
      .replace(/official.*|music.*|video.*|audio.*|lyric.*|full song.*|lyrical.*/g, '')
      .replace(/[^a-z0-9]/g, '');
  };

  const isDuplicateTitle = (t1, t2) => {
    if (!t1 || !t2) return false;
    if (t1 === t2) return true;
    if (t1.length >= 5 && t2.length >= 5) {
      if (t1.includes(t2) || t2.includes(t1)) return true;
      const minLen = Math.min(t1.length, t2.length);
      const diffLen = Math.abs(t1.length - t2.length);
      if (diffLen <= 2) {
        let diffs = diffLen;
        for (let i = 0; i < minLen; i++) {
          if (t1[i] !== t2[i]) diffs++;
        }
        if (diffs <= 2) return true;
      }
    }
    return false;
  };

  const seedTitleNorm = normalizeTitle(seedTrack.title);
  const seedPrimaryArtist = extractPrimaryArtist(seedTrack.artist);
  const seedCulture = detectTrackCulture(seedTrack);
  const seedSphere = getCultureSphere(seedCulture);
  const seedYearNum = parseInt(seedProfile.releaseYear, 10) || 0;

  const seenTitles = new Set(seedTitleNorm ? [seedTitleNorm] : []);
  const seenIds = new Set([seedTrack.id]);

  if (Array.isArray(activeQueue)) {
    activeQueue.forEach(t => {
      if (t?.id) seenIds.add(t.id);
      if (t?.title) {
        const norm = normalizeTitle(t.title);
        if (norm.length >= 4) seenTitles.add(norm);
      }
    });
  }

  // 1. Fetch Dual Collaborative & Related Candidates (RDAMVM + MPTRt_ Related shelf)
  let candidates = [];
  try {
    const liveRadio = await fetchRadioRecommendationsClient(seedTrack.id, seedTrack.title, seedTrack.artist);
    if (Array.isArray(liveRadio) && liveRadio.length > 0) {
      candidates = liveRadio;
    }
  } catch (e) {
    console.warn('SonicView Radio fetch warning:', e);
  }

  // 2. Clean 2-Hop Artist/Language/Category Augmentation if live graph is sparse
  if (candidates.length < 14 && seedPrimaryArtist) {
    try {
      const langCue = (seedProfile.language !== 'Universal' && seedProfile.language !== 'English')
        ? seedProfile.language
        : (seedProfile.category !== 'pop' ? seedProfile.category.replace(/_/g, ' ') : 'songs');
      const searchExpansion = await searchYouTubeMusic(`${seedPrimaryArtist} ${langCue}`.trim(), { skipRelated: true });
      if (Array.isArray(searchExpansion) && searchExpansion.length > 0) {
        candidates = [...candidates, ...searchExpansion.map((s, idx) => ({ ...s, _searchRank: idx }))];
      }
    } catch {}
  }
  if (candidates.length < 10) {
    try {
      const stationQueue = await getDiscoveryStationQueue(seedTrack);
      if (Array.isArray(stationQueue) && stationQueue.length > 0) {
        candidates = [...candidates, ...stationQueue];
      }
    } catch {}
  }

  const isSeedInstrumental = INSTRUMENTAL_CATEGORIES.has(seedProfile.category);

  // 3. Stage 1 & 2: Novelty, Junk Variant, Skip/Dislike, Duplicate & Culture Filtering
  const validCandidates = [];
  for (const track of candidates) {
    if (!track || !track.id || seenIds.has(track.id)) continue;

    const fb = feedback[track.id];
    if (fb && (fb.disliked || (fb.skips >= 2 && fb.completions === 0))) {
      continue;
    }
    if (isJunkTrackVariant(track, seedTrack, seedProfile)) {
      continue;
    }

    const norm = normalizeTitle(track.title);
    if (norm.length >= 4 && Array.from(seenTitles).some(st => isDuplicateTitle(norm, st))) {
      continue;
    }

    const candCulture = detectTrackCulture(track);
    const candSphere = getCultureSphere(candCulture);

    // Filter only when BOTH tracks have confident, conflicting non-universal language spheres
    // (Never filter unknown Roman-script tracks as 'western', and never restrict instrumental genres across languages)
    if (
      !isSeedInstrumental &&
      seedSphere !== 'universal' &&
      candSphere !== 'universal' &&
      candSphere !== seedSphere
    ) {
      if (!track._inBothGraphs && !favoriteIds.has(track.id)) {
        continue;
      }
    }

    seenIds.add(track.id);
    if (norm.length >= 4) seenTitles.add(norm);
    validCandidates.push(track);
  }

  // 4. Stage 3: Multi-Signal Utility Scoring (Graph + Acoustic DNA + Era + Culture + Category + Taste)
  const scoredCandidates = validCandidates.map((track) => {
    const candProfile = inferTrackAudioProfile(track);
    const candCulture = detectTrackCulture(track);
    const candSphere = getCultureSphere(candCulture);
    const candPrimaryArtist = extractPrimaryArtist(track.artist);
    let score = 20;

    // A. Preserve Collaborative Filtering Rank Decay (never flatten #1 vs #40!)
    if (typeof track._rdRank === 'number') {
      score += Math.max(0, 30 - track._rdRank * 0.72);
    }
    if (typeof track._relRank === 'number') {
      score += Math.max(0, 28 - track._relRank * 1.15);
    }
    if (track._inBothGraphs) {
      score += 14;
    } else if (typeof track._searchRank === 'number') {
      score += Math.max(0, 12 - track._searchRank * 0.6);
    }

    // B. Acoustic DNA + Session Momentum Similarity
    const acousticSim = calculateAcousticSimilarity(candProfile, centroid);
    score += acousticSim * 18;
    if (Math.abs(candProfile.bpm - seedProfile.bpm) <= 18) {
      score += 4;
    }
    if (candProfile.category === seedProfile.category && seedProfile.category !== 'pop') {
      score += 8;
    }

    // C. Cultural & Language Coherence (fair to unknown/Universal Romanized tracks)
    if (candProfile.language !== 'Universal' && candProfile.language === seedProfile.language) {
      score += 12;
    } else if (candSphere === seedSphere && seedSphere !== 'universal') {
      score += 6;
    } else if (candSphere === 'universal') {
      score += 2;
    } else if (!isSeedInstrumental) {
      score -= 10;
    }

    // D. Release Era Proximity (when real year metadata is present)
    const candExplicitYear = parseInt(String(track.year || '').match(/\b(19\d{2}|20\d{2})\b/)?.[1] || '0', 10);
    if (seedYearNum >= 1960 && candExplicitYear >= 1960) {
      const yearGap = Math.abs(seedYearNum - candExplicitYear);
      if (yearGap <= 5) score += 8;
      else if (yearGap <= 12) score += 3;
      else if (yearGap >= 20) score -= 6;
    }

    // E. Personalized Artist Affinity (bounded so one artist doesn't flood) & Skip Penalty
    if (candPrimaryArtist) {
      const matchedStatKey = Object.keys(artistStats).find(
        k => extractPrimaryArtist(k) === candPrimaryArtist
      );
      if (matchedStatKey) {
        const aStat = artistStats[matchedStatKey];
        const affinity = typeof aStat?.affinity === 'number' ? aStat.affinity : (aStat?.count || 0);
        score += Math.min(14, Math.max(0, affinity * 2.2));
      }
      const skipCount = skippedArtists.get(candPrimaryArtist) || 0;
      if (skipCount > 0) {
        score -= Math.min(18, skipCount * 7);
      }
    }

    if (favoriteIds.has(track.id)) {
      score += 6;
    }

    // Mild bounded tie-break jitter for fresh rotation without corrupting rank hierarchy
    score += (Math.random() - 0.5) * 2.4;

    return { track, score, candProfile, candPrimaryArtist };
  });

  scoredCandidates.sort((a, b) => b.score - a.score);

  // 5. Diversity-Aware Greedy Sequencing (Prevents back-to-back identical artist stacking + smooth flow)
  const pool = [...scoredCandidates];
  const prioritizedTracks = [];
  const artistSelectedCount = new Map();
  let lastArtist = seedPrimaryArtist;
  let lastProfile = seedProfile;

  while (pool.length > 0 && prioritizedTracks.length < limit) {
    let bestIdx = 0;
    let bestAdjustedScore = -Infinity;

    // Inspect top window to keep runtime instant (<1ms)
    const scanLen = Math.min(pool.length, 30);
    for (let i = 0; i < scanLen; i++) {
      const cand = pool[i];
      let adj = cand.score;

      if (cand.candPrimaryArtist) {
        if (cand.candPrimaryArtist === lastArtist) {
          adj -= 24; // Avoid immediate consecutive song from same artist
        }
        const priorCount = artistSelectedCount.get(cand.candPrimaryArtist) || 0;
        if (priorCount > 0) {
          adj -= priorCount * 14; // Prevent 4-5 songs by one artist dominating top 10
        }
      }

      // Gentle harmonic flow continuity with previous picked track
      adj += calculateAcousticSimilarity(lastProfile, cand.candProfile) * 4;

      if (adj > bestAdjustedScore) {
        bestAdjustedScore = adj;
        bestIdx = i;
      }
    }

    const chosen = pool.splice(bestIdx, 1)[0];
    prioritizedTracks.push(chosen.track);
    if (chosen.candPrimaryArtist) {
      lastArtist = chosen.candPrimaryArtist;
      artistSelectedCount.set(chosen.candPrimaryArtist, (artistSelectedCount.get(chosen.candPrimaryArtist) || 0) + 1);
    } else {
      lastArtist = '';
    }
    lastProfile = chosen.candProfile;
  }

  // 6. Final safety net to guarantee queue never underflows
  if (prioritizedTracks.length < Math.min(5, limit)) {
    const fallbackPick = getNextContinuousDiscoveryTrack(seedTrack, prioritizedTracks);
    if (fallbackPick && !seenIds.has(fallbackPick.id)) {
      prioritizedTracks.push(fallbackPick);
    }
  }

  return prioritizedTracks.slice(0, limit);
}

