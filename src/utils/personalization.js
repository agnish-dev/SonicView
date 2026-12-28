// ========================================================
// SONICVIEW / SONICVIEW HYPER-PERSONALIZATION ENGINE
// 100% Unique, Instant (<5ms), Algorithmic Feed for Every User
// ========================================================

import { getUserTasteProfile, getRecentHistory, getFavorites } from './db.js';
import { synthesizeMusicDNA } from './dnaAnalyzer.js';
import { searchYouTubeMusic, fetchRadioRecommendationsClient, fetchRegionalTopSongsClient } from './ytClient.js';
import { isPodcastOrNonMusic } from './nonMusicFilter.js';

const LISTENER_SEED_KEY = 'sonicview_listener_unique_id';
const FEED_CACHE_KEY = 'sonicview_cached_feed_v6';
let refreshNonce = Math.floor(Math.random() * 2147483646) + 1;

// Purge legacy cache versions if present
try {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('sonicview_cached_feed');
    localStorage.removeItem('sonicview_cached_feed_v2');
    localStorage.removeItem('sonicview_cached_feed_v3');
    localStorage.removeItem('sonicview_cached_feed_v4');
    localStorage.removeItem('sonicview_cached_feed_v5');
  }
} catch (e) {}

// Deterministic DJB2 hash generator
function hashString(str) {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) + str.charCodeAt(i);
    hash = hash & 0xFFFFFFFF;
  }
  return Math.abs(hash);
}

// Deterministic Pseudo-Random Number Generator (PRNG) for per-user stable shuffling
function createPRNG(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function getUniqueListenerId() {
  try {
    let id = localStorage.getItem(LISTENER_SEED_KEY);
    if (!id) {
      id = 'usr_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now().toString(36);
      localStorage.setItem(LISTENER_SEED_KEY, id);
    }
    return id;
  } catch {
    return 'usr_' + Date.now().toString(36);
  }
}

// ----------------------------------------------------
// DIVERSE MULTI-GENRE SOUNDBANK CATALOG
// High-quality, verified tracks across 18 distinct genres
// ----------------------------------------------------
export const GENRE_SOUNDBANKS = {
  synthwave: [
    { id: 'MV_3Dpw-BRY', title: 'Nightcall', artist: 'Kavinsky', art: 'https://i.ytimg.com/vi/MV_3Dpw-BRY/hqdefault.jpg', duration: '4:19', genre: 'Synthwave' },
    { id: 'URma_gu1aNE', title: 'Sunset', artist: 'The Midnight', art: 'https://i.ytimg.com/vi/URma_gu1aNE/hqdefault.jpg', duration: '5:26', genre: 'Synthwave' },
    { id: 'TvZskcqdYcE', title: 'Running in the Night', artist: 'FM-84, Ollie Wride', art: 'https://i.ytimg.com/vi/TvZskcqdYcE/hqdefault.jpg', duration: '4:30', genre: 'Synthwave' },
    { id: '8GW6sLrK40k', title: 'Resonance', artist: 'HOME', art: 'https://i.ytimg.com/vi/8GW6sLrK40k/hqdefault.jpg', duration: '3:32', genre: 'Synthwave' },
    { id: 'wy9r2qeouiQ', title: 'Turbo Killer', artist: 'Carpenter Brut', art: 'https://i.ytimg.com/vi/wy9r2qeouiQ/hqdefault.jpg', duration: '3:28', genre: 'Synthwave' },
    { id: 'UiSB2Fbw9gs', title: 'Days of Thunder', artist: 'The Midnight', art: 'https://i.ytimg.com/vi/UiSB2Fbw9gs/hqdefault.jpg', duration: '5:15', genre: 'Synthwave' },
    { id: 'SVBpPILI72I', title: 'Summer Love', artist: 'Trevor Something', art: 'https://i.ytimg.com/vi/SVBpPILI72I/hqdefault.jpg', duration: '4:12', genre: 'Synthwave' },
    { id: '-nC5TBv3sfU', title: 'Tech Noir', artist: 'GUNSHIP', art: 'https://i.ytimg.com/vi/-nC5TBv3sfU/hqdefault.jpg', duration: '4:57', genre: 'Synthwave' }
  ],
  lofi_chill: [
    { id: 'cK3NMZAUKGw', title: 'controlla', artist: 'idealism', art: 'https://i.ytimg.com/vi/cK3NMZAUKGw/hqdefault.jpg', duration: '2:25', genre: 'Lo-Fi' },
    { id: 'ckWPBR7-EFQ', title: "i'm closing my eyes", artist: 'potsu, shiloh', art: 'https://i.ytimg.com/vi/ckWPBR7-EFQ/hqdefault.jpg', duration: '2:07', genre: 'Lo-Fi' },
    { id: 'rd42tTt7dAQ', title: 'The Technique', artist: 'kudasai', art: 'https://i.ytimg.com/vi/rd42tTt7dAQ/hqdefault.jpg', duration: '2:31', genre: 'Lo-Fi' },
    { id: 'NAkZ8gUXcIE', title: 'Affection', artist: 'jinsang', art: 'https://i.ytimg.com/vi/NAkZ8gUXcIE/hqdefault.jpg', duration: '2:40', genre: 'Lo-Fi' },
    { id: '0-gJSbiLkgA', title: 'Monday Loop', artist: 'Tomppabeats', art: 'https://i.ytimg.com/vi/0-gJSbiLkgA/hqdefault.jpg', duration: '1:45', genre: 'Lo-Fi' },
    { id: 'LhhT8Lrd7ss', title: 'Sakura Trees', artist: 'Saib', art: 'https://i.ytimg.com/vi/LhhT8Lrd7ss/hqdefault.jpg', duration: '2:36', genre: 'Lo-Fi' },
    { id: 'kAw9xGI8vgk', title: 'Lofi Hip Hop Beats', artist: 'Lofi Girl', art: 'https://i.ytimg.com/vi/kAw9xGI8vgk/hqdefault.jpg', duration: '3:10', genre: 'Lo-Fi' },
    { id: '2w2xw9ZecrA', title: 'Kingdom in Blue', artist: 'Kupla', art: 'https://i.ytimg.com/vi/2w2xw9ZecrA/hqdefault.jpg', duration: '2:52', genre: 'Lo-Fi' }
  ],
  indie_pop: [
    { id: 'Lzi7ljJiLJQ', title: 'Everytime', artist: 'boy pablo', art: 'https://i.ytimg.com/vi/Lzi7ljJiLJQ/hqdefault.jpg', duration: '3:05', genre: 'Indie' },
    { id: 'Heuxm7pZ-Fs', title: 'Pretty Girl', artist: 'Clairo', art: 'https://i.ytimg.com/vi/Heuxm7pZ-Fs/hqdefault.jpg', duration: '2:58', genre: 'Indie' },
    { id: 'OZRYzH0Q0pU', title: 'Show Me How', artist: 'Men I Trust', art: 'https://i.ytimg.com/vi/OZRYzH0Q0pU/hqdefault.jpg', duration: '3:35', genre: 'Indie' },
    { id: 'V0X-SWiDr1g', title: 'Sunflower', artist: 'Rex Orange County', art: 'https://i.ytimg.com/vi/V0X-SWiDr1g/hqdefault.jpg', duration: '4:11', genre: 'Indie' },
    { id: 'MJoSyNdffGo', title: 'Chamber of Reflection', artist: 'Mac DeMarco', art: 'https://i.ytimg.com/vi/MJoSyNdffGo/hqdefault.jpg', duration: '3:51', genre: 'Indie' },
    { id: 'RIZdjT1472Y', title: 'Are You Bored Yet?', artist: 'Wallows ft. Clairo', art: 'https://i.ytimg.com/vi/RIZdjT1472Y/hqdefault.jpg', duration: '2:58', genre: 'Indie' },
    { id: 'sElE_BfQ67s', title: 'Apocalypse', artist: 'Cigarettes After Sex', art: 'https://i.ytimg.com/vi/sElE_BfQ67s/hqdefault.jpg', duration: '4:50', genre: 'Indie' }
  ],
  neo_soul: [
    { id: 'vBy7FaapGRo', title: 'Best Part', artist: 'Daniel Caesar ft. H.E.R.', art: 'https://i.ytimg.com/vi/vBy7FaapGRo/hqdefault.jpg', duration: '3:29', genre: 'R&B / Soul' },
    { id: 'uzS3WG6__G4', title: 'Pink + White', artist: 'Frank Ocean', art: 'https://i.ytimg.com/vi/uzS3WG6__G4/hqdefault.jpg', duration: '3:04', genre: 'R&B / Soul' },
    { id: 'SQnc1Q3jQ-M', title: 'Kill Bill', artist: 'SZA', art: 'https://i.ytimg.com/vi/SQnc1Q3jQ-M/hqdefault.jpg', duration: '2:33', genre: 'R&B / Soul' },
    { id: 'VF-r5TtlT9w', title: 'Bad Habit', artist: 'Steve Lacy', art: 'https://i.ytimg.com/vi/VF-r5TtlT9w/hqdefault.jpg', duration: '3:52', genre: 'R&B / Soul' },
    { id: 'hx6vB4A98x0', title: 'Heartbreak Anniversary', artist: 'Giveon', art: 'https://i.ytimg.com/vi/hx6vB4A98x0/hqdefault.jpg', duration: '3:18', genre: 'R&B / Soul' },
    { id: 'zSWNWWREtsI', title: 'Texas Sun', artist: 'Leon Bridges, Khruangbin', art: 'https://i.ytimg.com/vi/zSWNWWREtsI/hqdefault.jpg', duration: '4:12', genre: 'R&B / Soul' }
  ],
  desi_indie: [
    { id: 'PJWemSzExXs', title: 'Baarishein', artist: 'Anuv Jain', art: 'https://i.ytimg.com/vi/PJWemSzExXs/hqdefault.jpg', duration: '3:27', genre: 'Desi Indie' },
    { id: 'Il7Nv270zNk', title: 'cold/mess', artist: 'Prateek Kuhad', art: 'https://i.ytimg.com/vi/Il7Nv270zNk/hqdefault.jpg', duration: '4:35', genre: 'Desi Indie' },
    { id: 'sFMRqxCexDk', title: 'Choo Lo', artist: 'The Local Train', art: 'https://i.ytimg.com/vi/sFMRqxCexDk/hqdefault.jpg', duration: '3:53', genre: 'Desi Indie' },
    { id: 'RLzC55ai0eo', title: 'Heeriye', artist: 'Jasleen Royal, Arijit Singh', art: 'https://i.ytimg.com/vi/RLzC55ai0eo/hqdefault.jpg', duration: '3:14', genre: 'Desi Indie' },
    { id: 'BddP6PYo2gs', title: 'Kesariya', artist: 'Arijit Singh, Pritam', art: 'https://i.ytimg.com/vi/BddP6PYo2gs/hqdefault.jpg', duration: '4:28', genre: 'Desi Indie' },
    { id: 'T94PHkuydcw', title: 'Kun Faya Kun', artist: 'A.R. Rahman, Mohit Chauhan', art: 'https://i.ytimg.com/vi/T94PHkuydcw/hqdefault.jpg', duration: '7:52', genre: 'Desi Melodic' }
  ],
  punjabi_hits: [
    { id: 'vX2cDW8LUWk', title: 'Excuses', artist: 'AP Dhillon, Gurinder Gill', art: 'https://i.ytimg.com/vi/vX2cDW8LUWk/hqdefault.jpg', duration: '2:56', genre: 'Punjabi' },
    { id: 'aoIhamvZKdQ', title: 'Lover', artist: 'Diljit Dosanjh', art: 'https://i.ytimg.com/vi/aoIhamvZKdQ/hqdefault.jpg', duration: '3:05', genre: 'Punjabi' },
    { id: 'U4qD41gPQMU', title: 'Softly', artist: 'Karan Aujla, Ikky', art: 'https://i.ytimg.com/vi/U4qD41gPQMU/hqdefault.jpg', duration: '2:35', genre: 'Punjabi' },
    { id: 'A66TYFdz8YA', title: 'Tu Aake Dekhle', artist: 'King', art: 'https://i.ytimg.com/vi/A66TYFdz8YA/hqdefault.jpg', duration: '4:50', genre: 'Punjabi' },
    { id: 'wScs3JNn8Lg', title: 'With You', artist: 'AP Dhillon', art: 'https://i.ytimg.com/vi/wScs3JNn8Lg/hqdefault.jpg', duration: '2:31', genre: 'Punjabi' }
  ],
  ambient_techno: [
    { id: 'A7ZxRs45tTg', title: 'Glue', artist: 'Bicep', art: 'https://i.ytimg.com/vi/A7ZxRs45tTg/hqdefault.jpg', duration: '4:29', genre: 'Electronic' },
    { id: 'Gt2wnz7oTwo', title: 'Innerbloom', artist: 'RÜFÜS DU SOL', art: 'https://i.ytimg.com/vi/Gt2wnz7oTwo/hqdefault.jpg', duration: '9:38', genre: 'Electronic' },
    { id: 'dm4tkSNKfFI', title: 'Awake', artist: 'Tycho', art: 'https://i.ytimg.com/vi/dm4tkSNKfFI/hqdefault.jpg', duration: '4:43', genre: 'Ambient' },
    { id: 'MYpKOOiFGqI', title: 'The Last Goodbye', artist: 'ODESZA ft. Bettye LaVette', art: 'https://i.ytimg.com/vi/MYpKOOiFGqI/hqdefault.jpg', duration: '5:59', genre: 'Electronic' },
    { id: 'aVTalm2VjDc', title: 'Beyond Beliefs', artist: 'Ben Böhmer', art: 'https://i.ytimg.com/vi/aVTalm2VjDc/hqdefault.jpg', duration: '4:52', genre: 'Electronic' }
  ],
  acoustic_coffee: [
    { id: 'uJ_1HMAGb4k', title: 'Riptide', artist: 'Vance Joy', art: 'https://i.ytimg.com/vi/uJ_1HMAGb4k/hqdefault.jpg', duration: '3:24', genre: 'Acoustic' },
    { id: 'RBumgq5yVrA', title: 'Let Her Go', artist: 'Passenger', art: 'https://i.ytimg.com/vi/RBumgq5yVrA/hqdefault.jpg', duration: '4:14', genre: 'Acoustic' },
    { id: '0yW7w8F2TVA', title: "Say You Won't Let Go", artist: 'James Arthur', art: 'https://i.ytimg.com/vi/0yW7w8F2TVA/hqdefault.jpg', duration: '3:31', genre: 'Acoustic' },
    { id: 'pTOC_q0NLTk', title: 'Ophelia', artist: 'The Lumineers', art: 'https://i.ytimg.com/vi/pTOC_q0NLTk/hqdefault.jpg', duration: '2:40', genre: 'Acoustic' },
    { id: '2Vv-BfVoq4g', title: 'Perfect', artist: 'Ed Sheeran', art: 'https://i.ytimg.com/vi/2Vv-BfVoq4g/hqdefault.jpg', duration: '4:23', genre: 'Acoustic' },
    { id: 'mtf7hC17IBM', title: 'All I Want', artist: 'Kodaline', art: 'https://i.ytimg.com/vi/mtf7hC17IBM/hqdefault.jpg', duration: '5:05', genre: 'Acoustic' }
  ],
  pop_grooves: [
    { id: '4NRXx6U8ABQ', title: 'Blinding Lights', artist: 'The Weeknd', art: 'https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg', duration: '3:20', genre: 'Pop' },
    { id: 'TUVcZfQe-Kw', title: 'Levitating', artist: 'Dua Lipa', art: 'https://i.ytimg.com/vi/TUVcZfQe-Kw/hqdefault.jpg', duration: '3:23', genre: 'Pop' },
    { id: 'V1Z586zoeeE', title: 'As It Was', artist: 'Harry Styles', art: 'https://i.ytimg.com/vi/V1Z586zoeeE/hqdefault.jpg', duration: '2:47', genre: 'Pop' },
    { id: 'wXhTHyIgQ_U', title: 'Circles', artist: 'Post Malone', art: 'https://i.ytimg.com/vi/wXhTHyIgQ_U/hqdefault.jpg', duration: '3:35', genre: 'Pop' },
    { id: 'mRD0-GxqHVo', title: 'Heat Waves', artist: 'Glass Animals', art: 'https://i.ytimg.com/vi/mRD0-GxqHVo/hqdefault.jpg', duration: '3:58', genre: 'Pop' },
    { id: 'V9PVRfjEBTI', title: 'BIRDS OF A FEATHER', artist: 'Billie Eilish', art: 'https://i.ytimg.com/vi/V9PVRfjEBTI/hqdefault.jpg', duration: '3:30', genre: 'Pop' }
  ],
  hiphop_trap: [
    { id: '61ymOWwOwuk', title: "Creepin'", artist: 'Metro Boomin, The Weeknd, 21 Savage', art: 'https://i.ytimg.com/vi/61ymOWwOwuk/hqdefault.jpg', duration: '3:41', genre: 'Hip-Hop' },
    { id: 'B9synWjqBn8', title: 'FE!N', artist: 'Travis Scott ft. Playboi Carti', art: 'https://i.ytimg.com/vi/B9synWjqBn8/hqdefault.jpg', duration: '3:11', genre: 'Hip-Hop' },
    { id: 'aeKoOhmv6u8', title: 'No Role Modelz', artist: 'J. Cole', art: 'https://i.ytimg.com/vi/aeKoOhmv6u8/hqdefault.jpg', duration: '4:52', genre: 'Hip-Hop' },
    { id: 'COz9lDCFHjw', title: 'Passionfruit', artist: 'Drake', art: 'https://i.ytimg.com/vi/COz9lDCFHjw/hqdefault.jpg', duration: '4:58', genre: 'Hip-Hop' },
    { id: 'UceaB4D0jpo', title: 'rockstar', artist: 'Post Malone ft. 21 Savage', art: 'https://i.ytimg.com/vi/UceaB4D0jpo/hqdefault.jpg', duration: '3:38', genre: 'Hip-Hop' }
  ],
  phonk_drift: [
    { id: 'TW9d8vYrVFQ', title: 'Close Eyes', artist: 'DVRST', art: 'https://i.ytimg.com/vi/TW9d8vYrVFQ/hqdefault.jpg', duration: '2:12', genre: 'Phonk' },
    { id: 'w-sQRS-Lc9k', title: 'Murder In My Mind', artist: 'KORDHELL', art: 'https://i.ytimg.com/vi/w-sQRS-Lc9k/hqdefault.jpg', duration: '2:25', genre: 'Phonk' },
    { id: 'pIZ0QRWK0zg', title: 'Sahara', artist: 'Hensonn', art: 'https://i.ytimg.com/vi/pIZ0QRWK0zg/hqdefault.jpg', duration: '2:51', genre: 'Phonk' }
  ],
  rock_alt: [
    { id: 'bpOSxM0rNPM', title: 'Do I Wanna Know?', artist: 'Arctic Monkeys', art: 'https://i.ytimg.com/vi/bpOSxM0rNPM/hqdefault.jpg', duration: '4:32', genre: 'Rock' },
    { id: 'eVTXPUF4Oz4', title: 'In The End', artist: 'Linkin Park', art: 'https://i.ytimg.com/vi/eVTXPUF4Oz4/hqdefault.jpg', duration: '3:36', genre: 'Rock' },
    { id: 'yKNxeF4KMsY', title: 'Yellow', artist: 'Coldplay', art: 'https://i.ytimg.com/vi/yKNxeF4KMsY/hqdefault.jpg', duration: '4:29', genre: 'Rock' },
    { id: 'GCdwKhTtNNw', title: 'Sweater Weather', artist: 'The Neighbourhood', art: 'https://i.ytimg.com/vi/GCdwKhTtNNw/hqdefault.jpg', duration: '4:00', genre: 'Rock' },
    { id: '7wtfhZwyrcc', title: 'Believer', artist: 'Imagine Dragons', art: 'https://i.ytimg.com/vi/7wtfhZwyrcc/hqdefault.jpg', duration: '3:24', genre: 'Rock' }
  ],
  deep_melancholy: [
    { id: 'FvOpPeKSf_4', title: 'Glimpse of Us', artist: 'Joji', art: 'https://i.ytimg.com/vi/FvOpPeKSf_4/hqdefault.jpg', duration: '3:53', genre: 'Melancholy' },
    { id: 'KtlgYxa6BMU', title: 'The Night We Met', artist: 'Lord Huron', art: 'https://i.ytimg.com/vi/KtlgYxa6BMU/hqdefault.jpg', duration: '3:28', genre: 'Melancholy' },
    { id: 'vx2u5uUu3DE', title: 'My Love Mine All Mine', artist: 'Mitski', art: 'https://i.ytimg.com/vi/vx2u5uUu3DE/hqdefault.jpg', duration: '2:18', genre: 'Melancholy' },
    { id: 'RBtlPT23PTM', title: 'Space Song', artist: 'Beach House', art: 'https://i.ytimg.com/vi/RBtlPT23PTM/hqdefault.jpg', duration: '5:20', genre: 'Melancholy' },
    { id: 'GxldQ9eX2wo', title: 'Until I Found You', artist: 'Stephen Sanchez', art: 'https://i.ytimg.com/vi/GxldQ9eX2wo/hqdefault.jpg', duration: '2:57', genre: 'Melancholy' }
  ]
};

const GENRE_KEYS = Object.keys(GENRE_SOUNDBANKS);

// Dynamic personas based on genre combinations
const PERSONAS_CONFIG = [
  { name: 'Midnight Synthwave Voyager', subtitle: 'Cruising through neon synthesizers, gated reverbs & nocturnal basslines' },
  { name: 'Lo-Fi Chillhop Alchemist', subtitle: 'Warm analog vinyl crackle, mellow piano chords & study beats' },
  { name: 'Velvet Neo-Soul Wanderer', subtitle: 'Silky R&B vocals, warm Rhodes grooves & intimate lyricism' },
  { name: 'Desi Melodic & Indie Explorer', subtitle: 'Acoustic guitar strums, soulful poetry & fresh Indian independent sounds' },
  { name: 'Atmospheric Ambient Architect', subtitle: 'Sprawling cinematic soundscapes, deep reverberation & hypnotic pulses' },
  { name: 'Acoustic Coffeehouse Dreamer', subtitle: 'Unplugged intimacy, warm fingerpicking & sincere heartfelt stories' },
  { name: 'High-Voltage Groove Connoisseur', subtitle: 'Uplifting modern pop hooks, punchy drums & infectious dance rhythms' },
  { name: 'Nocturnal Melancholy Poet', subtitle: 'Slowcore guitars, haunting reverbs & reflective late-night emotional depth' },
  { name: 'Heavy Bassline & Trap Driver', subtitle: 'Sub-bass 808s, rhythmic hi-hat rolls & hard-hitting nocturnal energy' },
  { name: 'Alternative Sonic Visionary', subtitle: 'Distorted guitar riffs, indie rock anthems & raw energetic resonance' },
  { name: 'Drift Phonk & Bass Specialist', subtitle: 'Dark aggressive cowbells, Memphis rap samples & high-velocity drift rhythm' },
  { name: 'Eclectic Sonic Explorer', subtitle: 'A multi-dimensional acoustic blend tuned to your unique listener identity' }
];

export function getTimeOfDayContext() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) {
    return {
      period: 'morning',
      greeting: 'Good morning',
      title: 'Morning Energy & Acoustic',
      subtitle: 'Gentle, uplifting melodies to start your day',
      preferredGenres: ['acoustic_coffee', 'indie_pop', 'neo_soul', 'lofi_chill']
    };
  } else if (hour >= 11 && hour < 17) {
    return {
      period: 'afternoon',
      greeting: 'Good afternoon',
      title: 'Afternoon Flow & Focus',
      subtitle: 'Upbeat rhythm and melodic vibes to power your flow',
      preferredGenres: ['indie_pop', 'pop_grooves', 'punjabi_hits', 'hiphop_trap']
    };
  } else if (hour >= 17 && hour < 22) {
    return {
      period: 'evening',
      greeting: 'Good evening',
      title: 'Sunset Chill & Evening Hits',
      subtitle: 'Smooth melodic blends for your evening wind down',
      preferredGenres: ['synthwave', 'neo_soul', 'desi_indie', 'rock_alt']
    };
  } else {
    return {
      period: 'night',
      greeting: 'Late night listening',
      title: 'Midnight Atmospheric & Lo-Fi',
      subtitle: 'Deep bass, nocturnal synthesizers, and reflective vibes',
      preferredGenres: ['synthwave', 'lofi_chill', 'deep_melancholy', 'ambient_techno', 'phonk_drift']
    };
  }
}

export function determineUserPersona(profile, timeContext, hash) {
  const top1 = profile?.topArtists?.[0]?.name;
  const top2 = profile?.topArtists?.[1]?.name;
  
  if (top1) {
    const artistStr = (profile.topArtists || []).map(a => a.name.toLowerCase()).join(' ');
    
    // 1. Bollywood / Desi Golden Melodies / Retro
    if (/kumar sanu|sonu nigam|lata mangeshkar|udit narayan|alka yagnik|shreya ghoshal|kishore kumar|arijit|mukesh|rafi|asha bhosle|anuradha|pritam|himesh|jatin-lalit|nadeem-shravan|k\.k\.|anand raj/i.test(artistStr)) {
      return {
        name: 'Bollywood Retro Melody Architect',
        subtitle: `${timeContext.greeting} • Timeless romantic classics & soulful golden melodies`,
        dominantGenre: 'Bollywood Melodies'
      };
    }
    
    // 2. Punjabi Contemporary & Folk
    if (/diljit|ap dhillon|karan aujla|sidhu|amrinder|shubh|gurinder|hardy|b praak/i.test(artistStr)) {
      return {
        name: 'Punjabi Melodic & Urban Groover',
        subtitle: `${timeContext.greeting} • High-energy rhythms, urban bass & modern Punjabi hits`,
        dominantGenre: 'Punjabi Hits'
      };
    }
    
    // 3. Hip-Hop / Nocturnal Trap
    if (/drake|travis|21 savage|cole|kendrick|metro boomin|eminem|future|post malone|carti/i.test(artistStr)) {
      return {
        name: 'Nocturnal Trap & 808 Architect',
        subtitle: `${timeContext.greeting} • Heavy sub-bass, rapid hi-hats & late-night lyricism`,
        dominantGenre: 'Hip-Hop'
      };
    }
    
    // 4. Pop / Modern Mainstream
    if (/taylor swift|billie eilish|dua lipa|harry styles|weeknd|ariana|olivia rodrigo|ed sheeran/i.test(artistStr)) {
      return {
        name: 'Modern Pop & Melodic Connoisseur',
        subtitle: `${timeContext.greeting} • Dynamic pop anthems, soaring hooks & pristine production`,
        dominantGenre: 'Modern Pop'
      };
    }
    
    // 5. Lo-Fi / Chill
    if (/potsu|shiloh|kudasai|jinsang|tomppabeats|lofi girl|idealism/i.test(artistStr)) {
      return {
        name: 'Lo-Fi Chillhop Alchemist',
        subtitle: `${timeContext.greeting} • Warm analog vinyl crackle, mellow piano chords & study beats`,
        dominantGenre: 'Lo-Fi'
      };
    }

    // 6. Generic artist-centric persona
    return {
      name: `${top1.toUpperCase()} & MELODIC PEERS`,
      subtitle: `${timeContext.greeting} • Personalized from your love for ${top1}${top2 ? ', ' + top2 : ''} & more`,
      dominantGenre: 'Curated'
    };
  }

  // Pure Cold Start (No history yet)
  const personaIndex = hash % PERSONAS_CONFIG.length;
  const personaConfig = PERSONAS_CONFIG[personaIndex];
  return {
    name: personaConfig.name,
    subtitle: `${timeContext.greeting} • ${personaConfig.subtitle}`,
    dominantGenre: 'Modern Melodic'
  };
}

// ----------------------------------------------------
// INSTANT (<5MS) SYNCHRONOUS PERSONALIZATION ENGINE
// Computes an entirely fresh feed on every launch/refresh
// ----------------------------------------------------
export function shuffleForSession(arr, extraOffset = 0) {
  const list = Array.isArray(arr) ? [...arr] : [];
  const prng = createPRNG((refreshNonce + extraOffset) >>> 0);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(prng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function getInstantPersonalizedFeed(userRegion = 'English') {
  const listenerId = getUniqueListenerId();
  const history = getRecentHistory() || [];
  const favorites = getFavorites() || [];
  const profile = getUserTasteProfile();
  const timeContext = getTimeOfDayContext();

  const hash = hashString(listenerId);
  const sessionHash = (hash ^ refreshNonce) >>> 0;
  const prng = createPRNG(sessionHash);

  // Determine user's primary, secondary, and tertiary genres (rotated per session)
  let g1Key, g2Key, g3Key;
  
  if (profile.hasHistory && profile.topArtists && profile.topArtists.length > 0) {
    // History-influenced genre picks rotated per launch
    g1Key = timeContext.preferredGenres[sessionHash % timeContext.preferredGenres.length];
    g2Key = GENRE_KEYS[(sessionHash + 3) % GENRE_KEYS.length];
    g3Key = GENRE_KEYS[(sessionHash + 7) % GENRE_KEYS.length];
  } else {
    // Pure algorithmic selection based on user's unique session hash + time of day
    const available = [...timeContext.preferredGenres];
    g1Key = available[sessionHash % available.length];
    
    const others = GENRE_KEYS.filter(k => k !== g1Key);
    g2Key = others[(sessionHash >> 2) % others.length];
    g3Key = others[((sessionHash >> 4) + 5) % others.length];
  }

  const g1Tracks = [...(GENRE_SOUNDBANKS[g1Key] || GENRE_SOUNDBANKS.synthwave)];
  const g2Tracks = [...(GENRE_SOUNDBANKS[g2Key] || GENRE_SOUNDBANKS.lofi_chill)];
  const g3Tracks = [...(GENRE_SOUNDBANKS[g3Key] || GENRE_SOUNDBANKS.neo_soul)];

  // Shuffle tracks deterministically with the listener's PRNG
  const shuffle = (arr) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(prng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  const s1 = shuffle(g1Tracks);
  const s2 = shuffle(g2Tracks);
  const s3 = shuffle(g3Tracks);

  // Combine into a multi-genre blend with 70% Exploit (familiar/high-affinity) + 30% Explore (discovery)
  const blended = [];
  const seenIds = new Set();
  const feedback = profile.trackFeedback || {};

  // Dislike, High-Skip & Strict Music-Only Filter (never surface podcasts/episodes on Home)
  const isEligible = (t) => {
    if (!t || !t.id) return false;
    if (isPodcastOrNonMusic(t, '', { checkDuration: true })) return false;
    const fb = feedback[t.id];
    if (fb && (fb.disliked || (fb.skips >= 2 && fb.completions === 0))) {
      return false;
    }
    return true;
  };

  // 1. Exploit Layer (Familiarity): User's top tracks & favorites & imported playlist tracks
  if (profile.hasHistory) {
    const userPool = [
      ...(profile.topTracks || []), 
      ...favorites, 
      ...history,
      ...(profile.playlistTracks || [])
    ].filter(isEligible);
    
    // Deterministically shuffle user's real library tracks
    const shuffledUserTracks = shuffle(userPool);
    
    for (const t of shuffledUserTracks) {
      if (t && t.id && !seenIds.has(t.id)) {
        seenIds.add(t.id);
        blended.push(t);
        if (blended.length >= 16) break;
      }
    }
  }

  // 2. Explore & Serendipity Layer: If fewer than 16, fill with genre tracks
  if (blended.length < 16) {
    const filteredS1 = s1.filter(isEligible);
    const filteredS2 = s2.filter(isEligible);
    const filteredS3 = s3.filter(isEligible);
    const maxL = Math.max(filteredS1.length, filteredS2.length, filteredS3.length);

    for (let i = 0; i < maxL && blended.length < 16; i++) {
      if (filteredS1[i] && !seenIds.has(filteredS1[i].id)) {
        seenIds.add(filteredS1[i].id);
        blended.push(filteredS1[i]);
      }
      if (filteredS2[i] && !seenIds.has(filteredS2[i].id) && blended.length < 16) {
        seenIds.add(filteredS2[i].id);
        blended.push(filteredS2[i]);
      }
      if (filteredS3[i] && !seenIds.has(filteredS3[i].id) && blended.length < 16) {
        seenIds.add(filteredS3[i].id);
        blended.push(filteredS3[i]);
      }
    }
  }

  const quickPicks = blended.slice(0, 16);

  // Compute Persona dynamically
  const personaObj = determineUserPersona(profile, timeContext, hash);
  const persona = personaObj.name;
  const greetingSub = personaObj.subtitle;

  // Compute Similar Artist Picks
  let similarArtistPicks = [];
  const top1 = profile.topArtists?.[0]?.name;
  if (top1 && profile.playlistTracks && profile.playlistTracks.length > 0) {
    // Find tracks by related top artists from their library
    const peerArtists = (profile.topArtists.slice(1, 6) || []).map(a => a.name.toLowerCase());
    const peerTracks = profile.playlistTracks.filter(t => {
      const art = (t.artist || '').toLowerCase();
      return peerArtists.some(pa => art.includes(pa)) && isEligible(t);
    });
    similarArtistPicks = shuffle(peerTracks).slice(0, 12);
  }
  if (similarArtistPicks.length === 0) {
    similarArtistPicks = s2.slice(0, 10);
  }

  // Time of day picks: if user has tracks, pick from their library, otherwise timePool
  let timeOfDayPicks = [];
  if (profile.hasHistory && profile.playlistTracks && profile.playlistTracks.length > 0) {
    timeOfDayPicks = shuffle(profile.playlistTracks.filter(isEligible)).slice(0, 12);
  } else {
    const timePool = shuffle([...(GENRE_SOUNDBANKS[g1Key] || []), ...(GENRE_SOUNDBANKS[g2Key] || [])]);
    timeOfDayPicks = timePool.slice(0, 12);
  }

  const listenerDNA = {
    energy: Math.min(95, Math.max(35, 40 + (hash % 50))),
    valence: Math.min(95, Math.max(30, 35 + ((hash >> 3) % 55))),
    danceability: Math.min(95, Math.max(40, 45 + ((hash >> 5) % 45))),
    tempo: 90 + (hash % 60),
    persona,
    dominantGenre: personaObj.dominantGenre || (GENRE_SOUNDBANKS[g1Key]?.[0]?.genre) || 'Modern Melodic'
  };

  return {
    listenerId,
    listenerDNA,
    timeContext,
    greeting: timeContext.greeting,
    greetingSub,
    quickPicks,
    timeOfDayPicks,
    similarArtistPicks,
    profile
  };
}

// ----------------------------------------------------
// ASYNC FEED BUILDER WITH INSTANT HYDRATION & BG ENRICHMENT
// ----------------------------------------------------
export async function generateUniqueFeed(userRegion = 'English', forceRefresh = false, onEnriched = null) {
  if (forceRefresh) {
    refreshNonce = ((refreshNonce + Math.floor(Math.random() * 999983) + 17) % 2147483646) || 1;
  } else {
    try {
      const cachedRaw = localStorage.getItem(FEED_CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        const age = Date.now() - (cached.timestamp || 0);
        const currentPeriod = getTimeOfDayContext().period;
        // Cache is valid for 2 hours if time period matches
        if (age < 2 * 60 * 60 * 1000 && cached.period === currentPeriod && cached.quickPicks?.length > 0) {
          return cached;
        }
      }
    } catch (e) {}
  }

  // 2. Generate instant algorithmic feed (<5ms)
  const feed = getInstantPersonalizedFeed(userRegion);
  feed.timestamp = Date.now();
  feed.period = feed.timeContext.period;

  // Persist immediately so fallback stays populated
  try {
    localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(feed));
  } catch (e) {}

  // 3. Asynchronous Enrichment: await (with 3.5s cap) on explicit forceRefresh so pull-to-refresh shows real fresh tracks ONCE before spinner stops
  if (forceRefresh) {
    // Do not pass onEnriched here so a slow background call never triggers a second visible swap after return
    const enrichPromise = enrichFeedInBackground(feed, userRegion, null, true).catch(() => {});
    await Promise.race([enrichPromise, new Promise((r) => setTimeout(r, 3500))]);
    return feed;
  }
  setTimeout(() => {
    enrichFeedInBackground(feed, userRegion, onEnriched, false).catch(() => {});
  }, 60);

  return feed;
}

export function warmFeedCache(feed) {
  if (!feed) return;
  const copy = { ...feed, timestamp: Date.now(), period: feed.timeContext?.period };
  try {
    localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(copy));
  } catch (e) {}
}

// Background enrichment: updates cache & notifies live Home UI without blocking
async function enrichFeedInBackground(currentFeed, userRegion, onEnriched = null, rotateSeed = false) {
  try {
    const profile = currentFeed.profile;
    const feedback = profile?.trackFeedback || {};
    let seedTrack = profile?.mostRecentSeed;

    if (rotateSeed) {
      const seedCandidates = [];
      const seenSeeds = new Set();
      const pushSeed = (t) => {
        if (t?.id && !t.id.startsWith('local_') && !seenSeeds.has(t.id)) {
          seenSeeds.add(t.id);
          seedCandidates.push(t);
        }
      };
      (getRecentHistory() || []).slice(0, 10).forEach(pushSeed);
      (getFavorites() || []).slice(0, 8).forEach(pushSeed);
      if (profile?.mostRecentSeed) pushSeed(profile.mostRecentSeed);
      if (seedCandidates.length > 0) {
        const idx = refreshNonce % seedCandidates.length;
        seedTrack = seedCandidates[idx];
      }
    }

    if (seedTrack?.id) {
      const liveRecs = await fetchRadioRecommendationsClient(seedTrack.id);
      if (liveRecs && liveRecs.length > 0) {
        const seen = new Set(currentFeed.quickPicks.map(p => p.id));
        const newPicks = [...currentFeed.quickPicks];
        const junkRe = /\b(mashup|slowed|reverb|mixtape|megamix|non\s*stop|nightcore|karaoke|without music|8d audio|sped up|remake)\b/i;
        const cleanRecs = liveRecs.filter(t => t && t.id && !junkRe.test(t.title || '') && !isPodcastOrNonMusic(t, '', { checkDuration: true }));
        // Prefer tracks appearing in curated Related or dual-graph matches first
        const prioritized = [...cleanRecs].sort((a, b) => (b._inBothGraphs ? 2 : b._fromRelated ? 1 : 0) - (a._inBothGraphs ? 2 : a._fromRelated ? 1 : 0));
        let added = 0;
        for (const track of prioritized) {
          const fb = feedback[track.id];
          const isBad = fb && (fb.disliked || (fb.skips >= 2 && fb.completions === 0));
          if (!seen.has(track.id) && !isBad && added < 6) {
            seen.add(track.id);
            newPicks.splice(added * 2 + 1, 0, track);
            added++;
          }
        }
        currentFeed.quickPicks = newPicks.slice(0, 16);

        // Also update similarArtistPicks with genuine curated/acoustic peers
        const similarFiltered = prioritized.filter(t => !seen.has(t.id));
        if (similarFiltered.length > 0) {
          currentFeed.similarArtistPicks = similarFiltered.slice(0, 12);
        }

        currentFeed.timestamp = Date.now();
        localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(currentFeed));
        if (typeof onEnriched === 'function') {
          onEnriched({ ...currentFeed });
        }
      }
    }
  } catch (e) {}
}

export function invalidateFeedCache() {
  try {
    localStorage.removeItem(FEED_CACHE_KEY);
  } catch (e) {}
}
