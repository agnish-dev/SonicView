const DB_NAME = 'SonicViewDB';
const DB_VERSION = 4;
const STORE_NAME = 'offline_tracks';
const LOCAL_STORE = 'local_tracks';
const LYRICS_STORE = 'lyrics_cache';
const KV_STORE = 'kv_store';

let _dbPromise = null;

export const initDB = () => {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => {
      _dbPromise = null;
      reject(request.error);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        _dbPromise = null;
      };
      resolve(db);
    };
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(LOCAL_STORE)) {
        db.createObjectStore(LOCAL_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(LYRICS_STORE)) {
        db.createObjectStore(LYRICS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(KV_STORE)) {
        db.createObjectStore(KV_STORE, { keyPath: 'key' });
      }
    };
  });
  return _dbPromise;
};

const _kvMemoryCache = new Map();
let _kvHydrated = false;

const durableSetItem = (key, valueObj) => {
  try {
    _kvMemoryCache.set(key, valueObj);
  } catch {}
  try {
    localStorage.setItem(key, JSON.stringify(valueObj));
  } catch {
    // Fallback cleanly to IndexedDB if localStorage 5MB quota is exceeded
  }
  initDB()
    .then((db) => {
      const tx = db.transaction(KV_STORE, 'readwrite');
      tx.objectStore(KV_STORE).put({ key, value: valueObj, updatedAt: Date.now() });
    })
    .catch(() => {});
};

const durableGetItem = (key, fallback = null) => {
  if (_kvMemoryCache.has(key)) {
    return _kvMemoryCache.get(key);
  }
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      _kvMemoryCache.set(key, parsed);
      return parsed;
    }
  } catch {}
  return fallback;
};

const durableRemoveItem = (key) => {
  _kvMemoryCache.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {}
  initDB()
    .then((db) => {
      const tx = db.transaction(KV_STORE, 'readwrite');
      tx.objectStore(KV_STORE).delete(key);
    })
    .catch(() => {});
};

export const hydrateStorageFromIDB = async () => {
  if (_kvHydrated || typeof indexedDB === 'undefined') return;
  _kvHydrated = true;
  try {
    const db = await initDB();
    const rows = await new Promise((resolve) => {
      const tx = db.transaction(KV_STORE, 'readonly');
      const req = tx.objectStore(KV_STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
    let updatedPlaylists = false;
    let updatedStats = false;
    for (const row of rows) {
      if (!row?.key || row.value === undefined) continue;
      // Keep large volatile YouTube caches strictly in IndexedDB, never localStorage
      if (row.key.startsWith('yt_cache_')) continue;
      if (!localStorage.getItem(row.key)) {
        _kvMemoryCache.set(row.key, row.value);
        try {
          localStorage.setItem(row.key, JSON.stringify(row.value));
        } catch {}
        if (row.key === 'sonicview_user_playlists') updatedPlaylists = true;
        if (row.key === 'sonicview_listening_stats') updatedStats = true;
      }
    }
    if (typeof window !== 'undefined') {
      if (updatedPlaylists) window.dispatchEvent(new CustomEvent('sonicview_playlists_updated'));
      if (updatedStats) window.dispatchEvent(new CustomEvent('sonicview_stats_updated'));
    }
  } catch {}
};

if (typeof window !== 'undefined') {
  hydrateStorageFromIDB().catch(() => {});
}

export const getCachedLyricsFromDB = async (cacheKey) => {
  if (!cacheKey) return null;
  try {
    const db = await initDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(LYRICS_STORE, 'readonly');
      const store = tx.objectStore(LYRICS_STORE);
      const req = store.get(cacheKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
};

export const saveLyricsToDB = async (cacheKey, lyricsData) => {
  if (!cacheKey || !lyricsData) return false;
  try {
    const db = await initDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(LYRICS_STORE, 'readwrite');
      const store = tx.objectStore(LYRICS_STORE);
      const req = store.put({
        id: cacheKey,
        hasTimestamps: Boolean(lyricsData.hasTimestamps),
        lyrics: lyricsData.lyrics,
        notFound: Boolean(lyricsData.notFound),
        source: lyricsData.source || 'cache',
        cacheSchema: Number(lyricsData.cacheSchema) || 2,
        cachedAt: Date.now()
      });
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
};

export const saveTrackToDB = async (track, audioBlob, imageBlob, nativeMeta = null) => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const item = {
      id: track.id,
      title: track.title,
      artist: track.artist,
      duration: track.duration,
      art: nativeMeta?.artDataUrl || track.art || '',
      nativeAudioUri: nativeMeta?.audioUri || null,
      audioBlob: audioBlob || null,
      imageBlob: imageBlob || null,
      savedAt: Date.now()
    };
    const request = store.put(item);
    request.onsuccess = () => {
      try {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('sonicview_downloads_updated'));
        }
      } catch {}
      resolve(true);
    };
    request.onerror = () => reject(request.error);
  });
};

export const getTrackFromDB = async (trackId) => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const request = store.get(trackId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const getAllSavedTracks = async () => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const request = store.getAll();
    request.onsuccess = () => {
      const items = (request.result || []).slice().sort((a, b) => {
        const diff = (Number(b?.savedAt) || 0) - (Number(a?.savedAt) || 0);
        if (diff !== 0) return diff;
        return String(a?.title || '').localeCompare(String(b?.title || ''));
      });
      resolve(items);
    };
    request.onerror = () => reject(request.error);
  });
};

export const deleteTrackFromDB = async (trackId) => {
  try {
    if (typeof window !== 'undefined' && typeof window.AndroidAudio?.deleteOfflineTrack === 'function') {
      window.AndroidAudio.deleteOfflineTrack(trackId);
    }
  } catch {}
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const request = store.delete(trackId);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
};

const RECENT_KEY = 'sonicview_recent_tracks';
const ARTIST_STATS_KEY = 'sonicview_artist_stats';
const TASTE_PROFILE_KEY = 'sonicview_taste_profile';
const TRACK_FEEDBACK_KEY = 'sonicview_track_feedback';
const LISTENING_STATS_KEY = 'sonicview_listening_stats';

const getLocalDayKey = (dateObj = new Date()) => {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const createEmptyListeningStats = () => ({
  totalSeconds: 0,
  totalPlays: 0,
  completions: 0,
  skips: 0,
  dailySeconds: {},
  hourlySeconds: new Array(24).fill(0),
  trackSeconds: {}
});

export const getListeningStatsRaw = () => {
  try {
    const raw = localStorage.getItem(LISTENING_STATS_KEY);
    if (!raw) return createEmptyListeningStats();
    const parsed = JSON.parse(raw);
    return {
      totalSeconds: Number(parsed?.totalSeconds) || 0,
      totalPlays: Number(parsed?.totalPlays) || 0,
      completions: Number(parsed?.completions) || 0,
      skips: Number(parsed?.skips) || 0,
      dailySeconds: parsed?.dailySeconds && typeof parsed.dailySeconds === 'object' ? parsed.dailySeconds : {},
      hourlySeconds: Array.isArray(parsed?.hourlySeconds) && parsed.hourlySeconds.length === 24
        ? parsed.hourlySeconds.map(n => Number(n) || 0)
        : new Array(24).fill(0),
      trackSeconds: parsed?.trackSeconds && typeof parsed.trackSeconds === 'object' ? parsed.trackSeconds : {}
    };
  } catch {
    return createEmptyListeningStats();
  }
};

const saveListeningStatsRaw = (stats) => {
  try {
    // Keep only recent 60 days and top 150 tracks by listen seconds to keep localStorage fast
    const dayKeys = Object.keys(stats.dailySeconds || {}).sort();
    if (dayKeys.length > 60) {
      const drop = dayKeys.slice(0, dayKeys.length - 60);
      for (const k of drop) delete stats.dailySeconds[k];
    }
    const trackEntries = Object.entries(stats.trackSeconds || {});
    if (trackEntries.length > 150) {
      trackEntries.sort((a, b) => (b[1]?.seconds || 0) - (a[1]?.seconds || 0));
      stats.trackSeconds = Object.fromEntries(trackEntries.slice(0, 150));
    }
    durableSetItem(LISTENING_STATS_KEY, stats);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sonicview_stats_updated'));
    }
  } catch {}
};

export const recordListeningSeconds = (track, deltaSeconds = 5) => {
  if (!track || !track.id || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0 || deltaSeconds > 60) return;
  try {
    const stats = getListeningStatsRaw();
    const now = new Date();
    const dayKey = getLocalDayKey(now);
    const hour = now.getHours();

    stats.totalSeconds += deltaSeconds;
    stats.dailySeconds[dayKey] = (stats.dailySeconds[dayKey] || 0) + deltaSeconds;
    stats.hourlySeconds[hour] = (stats.hourlySeconds[hour] || 0) + deltaSeconds;

    const existing = stats.trackSeconds[track.id] || {
      id: track.id,
      title: track.title || 'SonicView',
      artist: track.artist || '',
      art: track.art || '',
      duration: track.duration || '',
      seconds: 0,
      playCount: 0,
      lastPlayed: Date.now()
    };
    existing.seconds = (existing.seconds || 0) + deltaSeconds;
    if (track.title) existing.title = track.title;
    if (track.artist) existing.artist = track.artist;
    if (track.art) existing.art = track.art;
    existing.lastPlayed = Date.now();
    stats.trackSeconds[track.id] = existing;

    saveListeningStatsRaw(stats);
  } catch {}
};

export const getListeningStatsSummary = () => {
  const stats = getListeningStatsRaw();
  const recents = getRecentHistory() || [];
  const artistStats = getArtistStats() || {};

  const today = new Date();
  const todayKey = getLocalDayKey(today);
  const todaySeconds = stats.dailySeconds[todayKey] || 0;

  // Last 7 days bar chart data
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const last7Days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = getLocalDayKey(d);
    last7Days.push({
      key,
      label: i === 0 ? 'Today' : dayNames[d.getDay()],
      seconds: stats.dailySeconds[key] || 0
    });
  }

  // Compute consecutive active streak (days with >= 30s or any listening)
  let streakDays = 0;
  for (let offset = 0; offset < 60; offset++) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    const key = getLocalDayKey(d);
    const sec = stats.dailySeconds[key] || 0;
    if (sec > 0) {
      streakDays += 1;
    } else if (offset === 0) {
      // Allow streak to stay alive if user hasn't listened yet today but did yesterday
      continue;
    } else {
      break;
    }
  }

  // Peak hour & listening vibe
  let peakHour = -1;
  let peakSec = 0;
  stats.hourlySeconds.forEach((sec, h) => {
    if (sec > peakSec) {
      peakSec = sec;
      peakHour = h;
    }
  });
  let listenerVibe = 'No vibe yet';
  let peakHourLabel = '--';
  if (peakHour !== -1 && peakSec > 0) {
    const h12 = peakHour % 12 === 0 ? 12 : peakHour % 12;
    const ampm = peakHour < 12 ? 'AM' : 'PM';
    peakHourLabel = `${h12} ${ampm}`;
    if (peakHour >= 5 && peakHour < 12) listenerVibe = 'Morning Listener';
    else if (peakHour >= 12 && peakHour < 17) listenerVibe = 'Afternoon Flow';
    else if (peakHour >= 17 && peakHour < 22) listenerVibe = 'Evening Vibes';
    else listenerVibe = 'Night Owl';
  }

  // Top artists
  const topArtists = Object.entries(artistStats)
    .map(([name, data]) => ({
      name,
      count: data?.count || 1,
      art: data?.art || '',
      completions: data?.completions || 0,
      skips: data?.skips || 0,
      affinity: typeof data?.affinity === 'number' ? data.affinity : (data?.count || 1)
    }))
    .sort((a, b) => (b.count - a.count) || (b.affinity - a.affinity))
    .slice(0, 6);

  // Merge trackSeconds with recentHistory playCounts
  const trackMap = new Map();
  for (const t of recents) {
    if (t?.id) {
      trackMap.set(t.id, {
        id: t.id,
        title: t.title,
        artist: t.artist,
        art: t.art,
        duration: t.duration || '',
        playCount: t.playCount || 1,
        seconds: 0
      });
    }
  }
  for (const [id, st] of Object.entries(stats.trackSeconds || {})) {
    const existing = trackMap.get(id) || { id, playCount: 0, seconds: 0 };
    trackMap.set(id, {
      ...existing,
      ...st,
      playCount: Math.max(existing.playCount || 0, st.playCount || 0),
      seconds: st.seconds || 0
    });
  }
  const topTracks = [...trackMap.values()]
    .sort((a, b) => (b.seconds - a.seconds) || (b.playCount - a.playCount))
    .slice(0, 10);

  const feedbackTotal = stats.completions + stats.skips;
  const completionRate = feedbackTotal > 0 ? Math.round((stats.completions / feedbackTotal) * 100) : null;
  const fallbackPlays = recents.reduce((sum, t) => sum + (t.playCount || 1), 0);

  return {
    totalSeconds: stats.totalSeconds,
    todaySeconds,
    totalPlays: Math.max(stats.totalPlays, fallbackPlays),
    completions: stats.completions,
    skips: stats.skips,
    completionRate,
    streakDays,
    last7Days,
    peakHourLabel,
    listenerVibe,
    topArtists,
    topTracks
  };
};

export const getTrackFeedback = () => {
  const val = durableGetItem(TRACK_FEEDBACK_KEY, {});
  return val && typeof val === 'object' ? val : {};
};

export const getRecentHistory = () => {
  const val = durableGetItem(RECENT_KEY, []);
  return Array.isArray(val) ? val : [];
};

export const getArtistStats = () => {
  const val = durableGetItem(ARTIST_STATS_KEY, {});
  return val && typeof val === 'object' ? val : {};
};

export const getUserTasteProfile = () => {
  let taste = null;
  try {
    const raw = localStorage.getItem(TASTE_PROFILE_KEY);
    if (raw) taste = JSON.parse(raw);
  } catch {}

  const recents = getRecentHistory() || [];
  let artistStats = getArtistStats() || {};
  const trackFeedback = getTrackFeedback();

  // If artist stats is empty but recents has tracks, reconstruct stats
  if (Object.keys(artistStats).length === 0 && recents.length > 0) {
    artistStats = {};
    for (const t of recents) {
      if (!t.artist) continue;
      const clean = t.artist.split(/[,&/]/)[0].trim();
      if (!artistStats[clean]) {
        artistStats[clean] = { 
          count: 0, 
          art: t.art, 
          lastPlayed: t.playedAt || Date.now(),
          completions: 0,
          skips: 0,
          affinity: 0
        };
      }
      artistStats[clean].count += (t.playCount || 1);
      artistStats[clean].affinity += (t.playCount || 1);
    }
    try {
      localStorage.setItem(ARTIST_STATS_KEY, JSON.stringify(artistStats));
    } catch {}
  }

  // Rank artists by combined affinity score (completions * 2.5 + plays - skips * 1.5)
  const topArtists = Object.entries(artistStats)
    .map(([name, data]) => ({ 
      name, 
      count: data?.count || 1, 
      art: data?.art, 
      lastPlayed: data?.lastPlayed,
      completions: data?.completions || 0,
      skips: data?.skips || 0,
      affinity: typeof data?.affinity === 'number' ? data.affinity : (data?.count || 1)
    }))
    .sort((a, b) => (b.affinity ?? b.count) - (a.affinity ?? a.count));

  // Also include tracks from user playlists if recents are sparse
  const playlists = getUserPlaylists();
  let playlistTracks = [];
  for (const pl of playlists) {
    if (Array.isArray(pl.tracks)) {
      playlistTracks = playlistTracks.concat(pl.tracks);
    }
  }

  // Filter out tracks that have been repeatedly skipped with 0 completions
  const validRecents = recents.filter(t => !trackFeedback[t.id]?.disliked);
  const combinedTracks = validRecents.length > 0 
    ? validRecents 
    : playlistTracks.filter(t => !trackFeedback[t.id]?.disliked);

  const hasTaste = validRecents.length > 0 || topArtists.length > 0 || playlistTracks.length > 0;

  return {
    topArtists: Array.isArray(taste?.topArtists) && taste.topArtists.length > 0 ? taste.topArtists : topArtists,
    topTracks: combinedTracks.sort((a, b) => (b.playCount || 1) - (a.playCount || 1)),
    mostRecentSeed: taste?.mostRecentSeed || combinedTracks[0] || null,
    hasHistory: hasTaste,
    totalPlays: validRecents.reduce((sum, t) => sum + (t.playCount || 1), 0) + playlistTracks.length,
    trackFeedback,
    playlistTracks
  };
};

export const addRecentHistory = (track) => {
  return recordListeningEvent(track);
};

const safeStorageArt = (url) => {
  if (!url || typeof url !== 'string') return '';
  if (url.length > 1024 || url.startsWith('data:') || url.startsWith('blob:')) return '';
  return url;
};

export const recordListeningEvent = (track) => {
  if (!track || !track.id) return getUserTasteProfile();
  try {
    const recents = getRecentHistory();
    const existingIndex = recents.findIndex(t => t.id === track.id);
    let playCount = 1;

    if (existingIndex !== -1) {
      playCount = (recents[existingIndex].playCount || 1) + 1;
      recents.splice(existingIndex, 1);
    }

    const safeArt = safeStorageArt(track.art);
    const updatedTrack = {
      id: track.id,
      title: track.title,
      artist: track.artist,
      art: safeArt || (existingIndex !== -1 ? safeStorageArt(recents[existingIndex]?.art) : ''),
      duration: track.duration || '3:30',
      genre: track.genre || 'Music',
      playCount,
      playedAt: Date.now()
    };

    recents.unshift(updatedTrack);
    durableSetItem(RECENT_KEY, recents.slice(0, 50));

    // Track artist stats
    const cleanArtist = (track.artist || 'Unknown Artist').split(/[,&/]/)[0].trim();
    const artistStats = getArtistStats();
    if (!artistStats[cleanArtist]) {
      artistStats[cleanArtist] = { 
        count: 0, 
        art: safeArt, 
        lastPlayed: Date.now(),
        completions: 0,
        skips: 0,
        affinity: 0
      };
    }
    artistStats[cleanArtist].count += 1;
    artistStats[cleanArtist].affinity = (artistStats[cleanArtist].affinity || 0) + 1.0;
    artistStats[cleanArtist].lastPlayed = Date.now();
    if (safeArt) artistStats[cleanArtist].art = safeArt;
    const boundedArtistEntries = Object.entries(artistStats)
      .sort((a, b) => (b[1]?.affinity || 0) - (a[1]?.affinity || 0))
      .slice(0, 250);
    durableSetItem(ARTIST_STATS_KEY, Object.fromEntries(boundedArtistEntries));

    // Compute updated taste profile
    const topArtists = Object.entries(artistStats)
      .map(([name, data]) => ({ 
        name, 
        count: data.count, 
        art: data.art, 
        lastPlayed: data.lastPlayed,
        affinity: data.affinity ?? data.count 
      }))
      .sort((a, b) => (b.affinity ?? b.count) - (a.affinity ?? a.count));

    const tasteProfile = {
      topArtists,
      topTracks: [...recents].sort((a, b) => (b.playCount || 1) - (a.playCount || 1)),
      mostRecentSeed: updatedTrack,
      hasHistory: true,
      totalPlays: recents.reduce((sum, t) => sum + (t.playCount || 1), 0)
    };

    durableSetItem(TASTE_PROFILE_KEY, tasteProfile);

    try {
      const stats = getListeningStatsRaw();
      stats.totalPlays += 1;
      const tEntry = stats.trackSeconds[track.id] || {
        id: track.id,
        title: track.title || 'SonicView',
        artist: track.artist || '',
        art: track.art || '',
        duration: track.duration || '3:30',
        seconds: 0,
        playCount: 0,
        lastPlayed: Date.now()
      };
      tEntry.playCount = Math.max((tEntry.playCount || 0) + 1, playCount);
      if (track.title) tEntry.title = track.title;
      if (track.artist) tEntry.artist = track.artist;
      if (track.art) tEntry.art = track.art;
      tEntry.lastPlayed = Date.now();
      stats.trackSeconds[track.id] = tEntry;
      saveListeningStatsRaw(stats);
    } catch {}

    return tasteProfile;
  } catch {
    return getUserTasteProfile();
  }
};

/**
 * High-Precision Playback Feedback & Skip Penalty Engine
 * Differentiates fast skips (<15s), neutral listening, and full completions (>75%)
 */
export const recordPlaybackFeedback = ({ track, dwellSeconds = 0, totalDuration = 0, wasSkipped = false, wasCompleted = false }) => {
  if (!track || !track.id) return getUserTasteProfile();
  try {
    const duration = totalDuration > 0 ? totalDuration : 210;
    const dwell = Math.max(0, dwellSeconds);
    const ratio = duration > 0 ? (dwell / duration) : 0;

    const isCompleted = wasCompleted || ratio >= 0.70 || dwell >= 150;
    const isQuickSkip = wasSkipped && dwell < 18;

    // 1. Update Track-Level Feedback Stats
    const trackFeedback = getTrackFeedback();
    const tStat = trackFeedback[track.id] || { completions: 0, skips: 0, neutral: 0, score: 0 };

    if (isCompleted) {
      tStat.completions = (tStat.completions || 0) + 1;
      tStat.score = (tStat.score || 0) + 2.5;
    } else if (isQuickSkip) {
      tStat.skips = (tStat.skips || 0) + 1;
      tStat.score = (tStat.score || 0) - 1.5;
    } else {
      tStat.neutral = (tStat.neutral || 0) + 1;
      tStat.score = (tStat.score || 0) + 0.5;
    }
    tStat.lastDwell = Math.round(dwell);
    tStat.lastUpdated = Date.now();
    tStat.disliked = tStat.skips >= 3 && tStat.completions === 0;
    trackFeedback[track.id] = tStat;
    const boundedFeedbackEntries = Object.entries(trackFeedback)
      .sort((a, b) => (b[1]?.lastUpdated || 0) - (a[1]?.lastUpdated || 0))
      .slice(0, 400);
    durableSetItem(TRACK_FEEDBACK_KEY, Object.fromEntries(boundedFeedbackEntries));

    // 2. Update Artist-Level Affinity (Skip Penalty vs Completion Boost)
    const cleanArtist = (track.artist || 'Unknown Artist').split(/[,&/]/)[0].trim();
    const artistStats = getArtistStats();
    const aStat = artistStats[cleanArtist] || { count: 1, art: track.art, lastPlayed: Date.now(), completions: 0, skips: 0, affinity: 0 };

    if (isCompleted) {
      aStat.completions = (aStat.completions || 0) + 1;
      aStat.affinity = (aStat.affinity || 0) + 2.5;
    } else if (isQuickSkip) {
      aStat.skips = (aStat.skips || 0) + 1;
      aStat.affinity = (aStat.affinity || 0) - 1.5;
    }

    aStat.lastPlayed = Date.now();
    if (track.art) aStat.art = track.art;
    artistStats[cleanArtist] = aStat;
    durableSetItem(ARTIST_STATS_KEY, artistStats);

    try {
      if (isCompleted || isQuickSkip) {
        const stats = getListeningStatsRaw();
        if (isCompleted) stats.completions += 1;
        else if (isQuickSkip) stats.skips += 1;
        saveListeningStatsRaw(stats);
      }
    } catch {}

    return getUserTasteProfile();
  } catch (err) {
    console.error('Error in recordPlaybackFeedback:', err);
    return getUserTasteProfile();
  }
};

export const clearListeningHistory = () => {
  try {
    durableRemoveItem(RECENT_KEY);
    durableRemoveItem(ARTIST_STATS_KEY);
    durableRemoveItem(TASTE_PROFILE_KEY);
    durableRemoveItem(TRACK_FEEDBACK_KEY);
    durableRemoveItem(LISTENING_STATS_KEY);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sonicview_stats_updated'));
    }
  } catch {
    // ignore
  }
};

const FAVORITES_KEY = 'sonicview_favorites';

export const getFavorites = () => {
  const val = durableGetItem(FAVORITES_KEY, []);
  return Array.isArray(val) ? val : [];
};

export const isFavorite = (trackId) => {
  if (!trackId) return false;
  const favs = getFavorites();
  return favs.some(t => t.id === trackId);
};

export const addFavorite = (track) => {
  if (!track || !track.id) return getFavorites();
  try {
    const favs = getFavorites();
    if (!favs.some(t => t.id === track.id)) {
      const item = {
        id: track.id,
        title: track.title,
        artist: track.artist,
        art: track.art,
        duration: track.duration || '3:30',
        addedAt: Date.now()
      };
      favs.unshift(item);
      durableSetItem(FAVORITES_KEY, favs);
    }
    return favs;
  } catch {
    return getFavorites();
  }
};

export const removeFavorite = (trackId) => {
  if (!trackId) return getFavorites();
  try {
    let favs = getFavorites();
    favs = favs.filter(t => t.id !== trackId);
    durableSetItem(FAVORITES_KEY, favs);
    return favs;
  } catch {
    return getFavorites();
  }
};

export const toggleFavorite = (track) => {
  if (!track || !track.id) return false;
  if (isFavorite(track.id)) {
    removeFavorite(track.id);
    return false;
  } else {
    addFavorite(track);
    return true;
  }
};

// ========================================================
// LOCAL DEVICE AUDIO FILES (MP3, FLAC, WAV, M4A)
// ========================================================

export const saveLocalFileTrack = async (file) => {
  if (!file) return null;
  const db = await initDB();

  // Parse filename e.g. "Artist - Title.mp3" or "Title.mp3"
  const rawName = file.name.replace(/\.[^/.]+$/, '');
  let title = rawName;
  let artist = 'Local Storage';
  if (rawName.includes(' - ')) {
    const parts = rawName.split(' - ');
    artist = parts[0].trim();
    title = parts.slice(1).join(' - ').trim();
  }

  const id = `local_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const item = {
    id,
    title,
    artist,
    duration: 'Local',
    fileBlob: file,
    isLocal: true,
    addedAt: Date.now(),
    size: file.size,
    type: file.type
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(LOCAL_STORE, 'readwrite');
    const store = tx.objectStore(LOCAL_STORE);
    const req = store.put(item);
    req.onsuccess = () => resolve(item);
    req.onerror = () => reject(req.error);
  });
};

export const getAllLocalTracks = async () => {
  try {
    const db = await initDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LOCAL_STORE, 'readonly');
      const store = tx.objectStore(LOCAL_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
};

export const deleteLocalTrack = async (id) => {
  try {
    const db = await initDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LOCAL_STORE, 'readwrite');
      const store = tx.objectStore(LOCAL_STORE);
      const req = store.delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return false;
  }
};

const PLAYLISTS_KEY = 'sonicview_user_playlists';

export const getUserPlaylists = () => {
  const val = durableGetItem(PLAYLISTS_KEY, []);
  return Array.isArray(val) ? val : [];
};

export const saveUserPlaylist = (playlist) => {
  if (!playlist || !playlist.title) return getUserPlaylists();
  try {
    const lists = getUserPlaylists();
    const existingIndex = lists.findIndex(p => p.id === playlist.id);
    const item = {
      id: playlist.id || `pl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: playlist.title,
      description: playlist.description || '',
      art: playlist.art || (playlist.tracks?.[0]?.art || ''),
      author: playlist.author || 'User',
      tracks: playlist.tracks || [],
      trackCount: (playlist.tracks || []).length,
      createdAt: playlist.createdAt || Date.now(),
      updatedAt: Date.now()
    };
    if (existingIndex !== -1) {
      lists[existingIndex] = item;
    } else {
      lists.unshift(item);
    }
    durableSetItem(PLAYLISTS_KEY, lists);
    return lists;
  } catch (err) {
    console.error('Failed to save playlist', err);
    return getUserPlaylists();
  }
};

export const deleteUserPlaylist = (playlistId) => {
  try {
    let lists = getUserPlaylists();
    lists = lists.filter(p => p.id !== playlistId);
    durableSetItem(PLAYLISTS_KEY, lists);
    return lists;
  } catch {
    return getUserPlaylists();
  }
};

export const addMultipleFavorites = (tracks) => {
  if (!Array.isArray(tracks) || tracks.length === 0) return getFavorites();
  try {
    const favs = getFavorites();
    const existingIds = new Set(favs.map(t => t.id));
    for (const track of tracks) {
      if (track && track.id && !existingIds.has(track.id)) {
        existingIds.add(track.id);
        favs.unshift({
          id: track.id,
          title: track.title,
          artist: track.artist,
          art: track.art,
          duration: track.duration || '3:30',
          addedAt: Date.now()
        });
      }
    }
    durableSetItem(FAVORITES_KEY, favs);
    return favs;
  } catch {
    return getFavorites();
  }
};

export const syncPlaylistWithTasteProfile = (tracks) => {
  if (!Array.isArray(tracks) || tracks.length === 0) return getUserTasteProfile();
  try {
    const artistStats = getArtistStats();
    for (const t of tracks) {
      if (!t.artist) continue;
      const cleanArtist = t.artist.split(/[,&/]/)[0].trim();
      if (!artistStats[cleanArtist]) {
        artistStats[cleanArtist] = {
          count: 0,
          art: t.art,
          lastPlayed: Date.now(),
          completions: 0,
          skips: 0,
          affinity: 0
        };
      }
      // Give imported tracks positive artist affinity (+1.5 per song in playlist)
      artistStats[cleanArtist].count += 1;
      artistStats[cleanArtist].affinity = (artistStats[cleanArtist].affinity || 0) + 1.5;
      if (t.art && !artistStats[cleanArtist].art) {
        artistStats[cleanArtist].art = t.art;
      }
    }
    const boundedStats = Object.entries(artistStats)
      .sort((a, b) => (b[1]?.affinity || 0) - (a[1]?.affinity || 0))
      .slice(0, 250);
    durableSetItem(ARTIST_STATS_KEY, Object.fromEntries(boundedStats));

    // Recompute taste profile
    const topArtists = Object.entries(artistStats)
      .map(([name, data]) => ({
        name,
        count: data.count,
        art: data.art,
        lastPlayed: data.lastPlayed,
        affinity: data.affinity ?? data.count
      }))
      .sort((a, b) => (b.affinity ?? b.count) - (a.affinity ?? a.count));

    const recents = getRecentHistory();
    const tasteProfile = {
      topArtists,
      topTracks: recents,
      mostRecentSeed: tracks[0] || null,
      hasHistory: true,
      totalPlays: recents.reduce((sum, t) => sum + (t.playCount || 1), 0) + tracks.length
    };
    durableSetItem(TASTE_PROFILE_KEY, tasteProfile);
    
    // Invalidate sonicview recommendation cache so it regenerates freshly with new tastes
    localStorage.removeItem('sonicview_cached_feed_v5');
    
    return tasteProfile;
  } catch (err) {
    console.error('Failed to sync playlist with taste profile', err);
    return getUserTasteProfile();
  }
};

const SEARCH_HISTORY_KEY = 'sonicview_recent_searches';
const MAX_RECENT_SEARCHES = 25;

export const getRecentSearches = () => {
  const parsed = durableGetItem(SEARCH_HISTORY_KEY, []);
  return Array.isArray(parsed) ? parsed : [];
};

export const addRecentSearch = (entry) => {
  try {
    const isObj = entry && typeof entry === 'object';
    const rawQuery = isObj ? entry.query : entry;
    const trimmed = (rawQuery || '').trim();
    const track = isObj && entry.track?.id ? {
      id: entry.track.id,
      title: entry.track.title || trimmed,
      artist: entry.track.artist || 'Unknown Artist',
      art: entry.track.art || '',
      duration: entry.track.duration || '',
      year: entry.track.year || ''
    } : null;

    if (!trimmed && !track) return getRecentSearches();
    const queryText = trimmed || track.title;
    const normalized = queryText.toLowerCase();

    let list = getRecentSearches();
    const existing = list.find(item =>
      (track && item.track?.id === track.id) ||
      (item.query || '').toLowerCase() === normalized
    );

    list = list.filter(item =>
      !(
        (track && item.track?.id === track.id) ||
        (item.query || '').toLowerCase() === normalized
      )
    );

    const nextItem = {
      id: track?.id ? `track:${track.id}` : `q:${normalized}`,
      query: queryText,
      track: track || existing?.track || null,
      timestamp: Date.now()
    };

    list.unshift(nextItem);
    if (list.length > MAX_RECENT_SEARCHES) {
      list = list.slice(0, MAX_RECENT_SEARCHES);
    }
    durableSetItem(SEARCH_HISTORY_KEY, list);
    return list;
  } catch (err) {
    console.error('Failed to save recent search', err);
    return getRecentSearches();
  }
};

export const removeRecentSearch = (idOrQuery) => {
  try {
    const target = (idOrQuery || '').toLowerCase();
    const list = getRecentSearches().filter(item =>
      item.id !== idOrQuery && (item.query || '').toLowerCase() !== target
    );
    durableSetItem(SEARCH_HISTORY_KEY, list);
    return list;
  } catch {
    return getRecentSearches();
  }
};

export const clearRecentSearches = () => {
  try {
    durableRemoveItem(SEARCH_HISTORY_KEY);
  } catch {}
  return [];
};

export const getDurableJson = durableGetItem;
export const setDurableJson = durableSetItem;

export const setDurableJsonAsync = async (key, valueObj) => {
  try {
    _kvMemoryCache.set(key, valueObj);
  } catch {}
  try {
    localStorage.setItem(key, JSON.stringify(valueObj));
  } catch {
    // Fallback cleanly to IndexedDB if localStorage 5MB quota is exceeded
  }
  try {
    const db = await initDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(KV_STORE, 'readwrite');
      const req = tx.objectStore(KV_STORE).put({ key, value: valueObj, updatedAt: Date.now() });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      req.onerror = () => reject(req.error);
    });
    return true;
  } catch {
    return false;
  }
};

export const getDurableJsonAsync = async (key, fallback = null) => {
  if (_kvMemoryCache.has(key)) {
    return _kvMemoryCache.get(key);
  }
  try {
    const db = await initDB();
    const row = await new Promise((resolve) => {
      const tx = db.transaction(KV_STORE, 'readonly');
      const req = tx.objectStore(KV_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    if (row && row.value !== undefined) {
      _kvMemoryCache.set(key, row.value);
      return row.value;
    }
  } catch {}
  return durableGetItem(key, fallback);
};




