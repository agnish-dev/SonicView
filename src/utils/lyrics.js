import { getCachedLyricsFromDB, saveLyricsToDB } from './db.js';
import { fetchYTMusicLyricsClient } from './ytClient.js';

const WORD_TAG_REGEX = /<(\d+):(\d+\.?\d*)>/g;
const LINE_TAG_REGEX = /\[(\d+):(\d+\.?\d*)\]/g;

function parseWordTimedSegment(rawText, lineStartMs) {
  WORD_TAG_REGEX.lastIndex = 0;
  const matches = [...rawText.matchAll(WORD_TAG_REGEX)];
  if (matches.length === 0) {
    return { cleanLine: rawText.trim(), explicitWords: null };
  }

  const words = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const startMs = Math.round(parseInt(m[1], 10) * 60000 + parseFloat(m[2]) * 1000);
    const segStart = m.index + m[0].length;
    const segEnd = i + 1 < matches.length ? matches[i + 1].index : rawText.length;
    const fragment = rawText.slice(segStart, segEnd).trim();
    if (!fragment) continue;
    for (const token of fragment.split(/\s+/)) {
      if (token) words.push({ text: token, startMs, endMs: startMs });
    }
  }

  if (words.length === 0) {
    return { cleanLine: rawText.replace(WORD_TAG_REGEX, '').trim(), explicitWords: null };
  }

  // Group tokens that share the exact same tag timestamp and spread sub-tokens evenly
  for (let i = 0; i < words.length; i++) {
    const nextDiff = words.find((w, idx) => idx > i && w.startMs > words[i].startMs);
    words[i].endMs = nextDiff ? nextDiff.startMs : Math.max(words[i].startMs + 420, lineStartMs + 2500);
  }

  return {
    cleanLine: words.map(w => w.text).join(' '),
    explicitWords: words
  };
}

export function buildWordTimings(lines) {
  if (!Array.isArray(lines) || lines.length === 0) return [];
  return lines.map((entry, idx) => {
    const startMs = parseInt(entry.startTime, 10) || 0;
    const nextStartMs = idx + 1 < lines.length ? (parseInt(lines[idx + 1].startTime, 10) || startMs + 4000) : startMs + 4500;
    const rawGap = Math.max(900, nextStartMs - startMs);
    const activeWindowMs = idx + 1 < lines.length
      ? Math.min(Math.max(1000, rawGap - 120), 7500)
      : 4200;

    if (Array.isArray(entry.words) && entry.words.length > 0) {
      return { ...entry, startMs, endMs: startMs + activeWindowMs };
    }

    const lineText = (entry.line || '').trim();
    if (!lineText) {
      return { ...entry, startMs, endMs: startMs + activeWindowMs, words: [] };
    }

    const tokens = lineText.split(/\s+/).filter(Boolean);
    const weights = tokens.map(tok => {
      const letters = tok.replace(/[^\p{L}\p{N}]/gu, '').length;
      return Math.max(1, letters) + 0.65;
    });
    const totalWeight = weights.reduce((s, w) => s + w, 0) || 1;

    let cursorMs = startMs;
    const words = tokens.map((tok, wIdx) => {
      const spanMs = (weights[wIdx] / totalWeight) * activeWindowMs;
      const wStart = Math.round(cursorMs);
      const wEnd = wIdx === tokens.length - 1
        ? Math.round(startMs + activeWindowMs)
        : Math.round(cursorMs + spanMs);
      cursorMs += spanMs;
      return { text: tok, startMs: wStart, endMs: Math.max(wStart + 80, wEnd) };
    });

    return { ...entry, startMs, endMs: startMs + activeWindowMs, words };
  });
}

export function parseLrc(lrcText) {
  if (!lrcText) return [];
  const lines = lrcText.trim().split('\n');
  const parsed = [];
  for (const rawLine of lines) {
    LINE_TAG_REGEX.lastIndex = 0;
    const tags = [...rawLine.matchAll(LINE_TAG_REGEX)];
    if (tags.length === 0) continue;
    const rawContent = rawLine.replace(LINE_TAG_REGEX, '').trim();
    for (const match of tags) {
      const mins = parseInt(match[1], 10);
      const secs = parseFloat(match[2]);
      const startMs = Math.round(mins * 60000 + secs * 1000);
      const { cleanLine, explicitWords } = parseWordTimedSegment(rawContent, startMs);
      parsed.push({
        startTime: String(startMs),
        line: cleanLine,
        ...(explicitWords ? { words: explicitWords } : {})
      });
    }
  }
  parsed.sort((a, b) => parseInt(a.startTime, 10) - parseInt(b.startTime, 10));
  return buildWordTimings(parsed);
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

  // 4. Desktop browser CORS fallback to backend /api/lyrics (strictly skipped on native Android)
  const isNative = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.() || window.AndroidAudio);
  const isDeadLocalhost = isNative || !apiBase || apiBase.includes('localhost') || apiBase.includes('127.0.0.1');
  if (!isNative && !isDeadLocalhost) {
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
