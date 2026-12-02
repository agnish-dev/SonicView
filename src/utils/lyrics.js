import { getCachedLyricsFromDB, saveLyricsToDB } from './db.js';
import { fetchYTMusicLyricsClient } from './ytClient.js';

export function parseLrc(lrcText) {
  if (!lrcText) return [];
  const lines = lrcText.trim().split('\n');
  const parsed = [];
  const pattern = /\[(\d+):(\d+\.?\d*)\](.*)/;
  for (const line of lines) {
    const match = line.match(pattern);
    if (match) {
      const mins = parseInt(match[1], 10);
      const secs = parseFloat(match[2]);
      const text = match[3].trim();
      const startMs = Math.round(mins * 60000 + secs * 1000);
      parsed.push({ startTime: String(startMs), line: text });
    }
  }
  return parsed;
}

export function cleanTrackTitle(title) {
  if (!title) return '';
  return title
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/\b(feat|ft|featuring)\.?\s+.*$/gi, '')
    .replace(/\b(official\s+video|official\s+audio|lyric\s+video|lyrics|audio|video|visualizer|hd|4k)\b/gi, '')
    .replace(/[-–—]\s*(from\s+.*|ost|soundtrack)/gi, '')
    .trim();
}

export function cleanArtistName(artist) {
  if (!artist) return '';
  return artist
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/,\s*.*$/, '')
    .trim();
}

export function parseDurationToSeconds(duration) {
  if (!duration) return 0;
  const parts = String(duration).split(':');
  if (parts.length === 3) {
    return parseInt(parts[0], 10) * 3600 + parseInt(parts[1], 10) * 60 + parseInt(parts[2], 10);
  }
  if (parts.length === 2) {
    return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
  }
  return parseInt(duration, 10) || 0;
}

/**
 * Fetches synced or plain lyrics directly on the client side via LRCLIB (CORS-friendly, no API key).
 * Falls back to our backend /api/lyrics only if LRCLIB has no results or network fails.
 */
export async function fetchLyricsClient(trackOrTitle, maybeArtistOrApiBase, maybeDurationOrCustomFetch, maybeDuration) {
  let title = '';
  let artist = '';
  let duration = '';
  let apiBase = 'http://localhost:8000';
  let trackId = '';

  if (typeof trackOrTitle === 'object' && trackOrTitle !== null) {
    title = trackOrTitle.title || '';
    artist = trackOrTitle.artist || '';
    duration = trackOrTitle.duration || '';
    trackId = trackOrTitle.id || '';
    if (typeof maybeArtistOrApiBase === 'string') apiBase = maybeArtistOrApiBase;
  } else {
    title = trackOrTitle || '';
    artist = maybeArtistOrApiBase || '';
    duration = maybeDurationOrCustomFetch || '';
  }

  if (!title) return { hasTimestamps: false, lyrics: "Lyrics not available for this track." };

  const cleanTitle = cleanTrackTitle(title);
  const cleanArtist = cleanArtistName(artist);
  const durationSec = parseDurationToSeconds(duration);
  const cacheKey = trackId || `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`;

  // 0. Instant IndexedDB Local Lyrics Cache (0 network calls on replay, 1M+ scalable)
  const cached = await getCachedLyricsFromDB(cacheKey);
  if (cached && cached.lyrics) {
    return { hasTimestamps: Boolean(cached.hasTimestamps), lyrics: cached.lyrics };
  }

  // 1. Direct LRCLIB exact match attempt (100% client-side, zero backend load)
  try {
    let getUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(cleanArtist)}`;
    if (durationSec > 0) {
      getUrl += `&duration=${durationSec}`;
    }
    const res = await fetch(getUrl, { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const data = await res.json();
      if (data.syncedLyrics) {
        const parsed = parseLrc(data.syncedLyrics);
        if (parsed.length > 2) {
          const out = { hasTimestamps: true, lyrics: parsed, source: 'lrclib' };
          saveLyricsToDB(cacheKey, out).catch(() => {});
          return out;
        }
      }
      if (data.plainLyrics && data.plainLyrics.trim().split('\n').length > 2) {
        const out = { hasTimestamps: false, lyrics: data.plainLyrics, source: 'lrclib' };
        saveLyricsToDB(cacheKey, out).catch(() => {});
        return out;
      }
    }
  } catch (err) {
    // Continue to search attempt
  }

  // 2. Direct LRCLIB search fallback (100% client-side)
  try {
    const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`)}`;
    const searchRes = await fetch(searchUrl, { signal: AbortSignal.timeout(4000) });
    if (searchRes.ok) {
      const results = await searchRes.json();
      if (Array.isArray(results) && results.length > 0) {
        // Filter out junk/probe entries
        const validResults = results.filter(
          (r) => (r.syncedLyrics && r.syncedLyrics.split('\n').length > 2) || (r.plainLyrics && r.plainLyrics.split('\n').length > 2)
        );

        if (validResults.length > 0) {
          let bestMatch = null;
          if (durationSec > 0) {
            bestMatch = validResults.find(
              (r) => r.syncedLyrics && r.duration && Math.abs(r.duration - durationSec) <= 4
            );
          }
          if (!bestMatch) {
            bestMatch = validResults.find((r) => r.syncedLyrics) || validResults[0];
          }

          if (bestMatch?.syncedLyrics) {
            const parsed = parseLrc(bestMatch.syncedLyrics);
            if (parsed.length > 2) {
              const out = { hasTimestamps: true, lyrics: parsed, source: 'lrclib' };
              saveLyricsToDB(cacheKey, out).catch(() => {});
              return out;
            }
          }
          if (bestMatch?.plainLyrics) {
            const out = { hasTimestamps: false, lyrics: bestMatch.plainLyrics, source: 'lrclib' };
            saveLyricsToDB(cacheKey, out).catch(() => {});
            return out;
          }
        }
      }
    }
  } catch (err) {
    // Continue to on-device YouTube Music backup lyrics
  }

  // 3. On-Device Backup Lyrics via YouTube Music Official Lyrics Tab (Zero backend load)
  if (trackId) {
    try {
      const ytLyrics = await fetchYTMusicLyricsClient(trackId);
      if (ytLyrics && ytLyrics.lyrics) {
        saveLyricsToDB(cacheKey, ytLyrics).catch(() => {});
        return ytLyrics;
      }
    } catch {
      // Continue to optional backend fallback
    }
  }

  // 4. Desktop browser CORS fallback to backend /api/lyrics (skipped on native Android if localhost)
  const isNative = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.() || window.AndroidAudio);
  const isDeadLocalhost = isNative && (!apiBase || apiBase.includes('localhost') || apiBase.includes('127.0.0.1'));
  if (!isDeadLocalhost) {
    try {
      const durationParam = duration ? `&duration=${encodeURIComponent(duration)}` : '';
      const idParam = trackId ? `video_id=${encodeURIComponent(trackId)}&` : '';
      const fetchFn = (typeof maybeDurationOrCustomFetch === 'function')
        ? maybeDurationOrCustomFetch
        : (typeof maybeDuration === 'function' ? maybeDuration : fetch);

      const backendRes = await fetchFn(
        `${apiBase}/api/lyrics?${idParam}title=${encodeURIComponent(cleanTitle)}&artist=${encodeURIComponent(cleanArtist)}${durationParam}`,
        { headers: { "ngrok-skip-browser-warning": "69420" } }
      );
      if (backendRes.ok) {
        const data = await backendRes.json();
        if (data && data.lyrics && data.lyrics !== "Lyrics not available for this track.") {
          saveLyricsToDB(cacheKey, data).catch(() => {});
        }
        return data;
      }
    } catch (err) {
      console.warn("Backend lyrics fallback error:", err);
    }
  }

  return { hasTimestamps: false, lyrics: "Lyrics not available for this track." };
}
