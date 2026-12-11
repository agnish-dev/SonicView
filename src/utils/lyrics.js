import { getCachedLyricsFromDB, saveLyricsToDB } from './db.js';
import { fetchYTMusicLyricsClient, fetchYouTubeCaptionsLyricsClient } from './ytClient.js';
import { nativeHttpFetch } from './nativeBridge.js';

const _inFlightLyrics = new Map();
const _notFoundCache = new Map();
const NOT_FOUND_TTL_MS = 10 * 60 * 1000;
const IDB_NOT_FOUND_TTL_MS = 6 * 60 * 60 * 1000;
const BASE_LRCLIB_COOLDOWN_MS = 5 * 60 * 1000;
let _lrclibCooldownUntil = 0;
let _lrclibCooldownMultiplier = 1;

function _isLrclibCoolingDown() {
  return Date.now() < _lrclibCooldownUntil;
}

async function _lrclibFetchJson(url, timeoutMs = 4000) {
  if (_isLrclibCoolingDown()) return null;
  const res = await nativeHttpFetch(url, {
    headers: {
      'User-Agent': 'SonicView/1.2.1',
      Accept: 'application/json'
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (res.status === 429 || res.status >= 500) {
    const waitMs = Math.min(20 * 60 * 1000, BASE_LRCLIB_COOLDOWN_MS * _lrclibCooldownMultiplier);
    _lrclibCooldownUntil = Date.now() + waitMs;
    _lrclibCooldownMultiplier = Math.min(4, _lrclibCooldownMultiplier * 2);
    return null;
  }
  if (!res.ok) return null;
  _lrclibCooldownMultiplier = 1;
  return res.json();
}

async function _fetchLyricsOvhPlain(artist, title) {
  if (!artist || !title) return null;
  try {
    const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`;
    const res = await nativeHttpFetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = typeof data?.lyrics === 'string' ? data.lyrics.trim() : '';
    if (text && text.split('\n').length > 2) {
      return { hasTimestamps: false, lyrics: text, source: 'lyrics_ovh' };
    }
  } catch {}
  return null;
}

const HANGUL_INITIALS = ['g','kk','n','d','tt','r','m','b','pp','s','ss','','j','jj','ch','k','t','p','h'];
const HANGUL_MEDIALS = ['a','ae','ya','yae','eo','e','yeo','ye','o','wa','wae','oe','yo','u','wo','we','wi','yu','eu','ui','i'];
const HANGUL_FINALS = ['','k','k','ks','n','nj','nh','t','l','lk','lm','lb','ls','lt','lp','lh','m','p','ps','t','t','ng','t','t','k','t','p','h'];

const KANA_MAP = {
  'あ':'a','い':'i','う':'u','え':'e','お':'o','か':'ka','き':'ki','く':'ku','け':'ke','こ':'ko',
  'さ':'sa','し':'shi','す':'su','せ':'se','そ':'so','た':'ta','ち':'chi','つ':'tsu','て':'te','と':'to',
  'な':'na','に':'ni','ぬ':'nu','ね':'ne','の':'no','は':'ha','ひ':'hi','ふ':'fu','へ':'he','ほ':'ho',
  'ま':'ma','み':'mi','む':'mu','め':'me','も':'mo','や':'ya','ゆ':'yu','よ':'yo',
  'ら':'ra','り':'ri','る':'ru','れ':'re','ろ':'ro','わ':'wa','を':'wo','ん':'n',
  'が':'ga','ぎ':'gi','ぐ':'gu','げ':'ge','ご':'go','ざ':'za','じ':'ji','ず':'zu','ぜ':'ze','ぞ':'zo',
  'だ':'da','ぢ':'ji','づ':'zu','で':'de','ど':'do','ば':'ba','び':'bi','ぶ':'bu','べ':'be','ぼ':'bo',
  'ぱ':'pa','ぴ':'pi','ぷ':'pu','ぺ':'pe','ぽ':'po',
  'ア':'a','イ':'i','ウ':'u','エ':'e','オ':'o','カ':'ka','キ':'ki','ク':'ku','ケ':'ke','コ':'ko',
  'サ':'sa','シ':'shi','ス':'su','セ':'se','ソ':'so','タ':'ta','チ':'chi','ツ':'tsu','テ':'te','ト':'to',
  'ナ':'na','ニ':'ni','ヌ':'nu','ネ':'ne','ノ':'no','ハ':'ha','ヒ':'hi','フ':'fu','ヘ':'he','ホ':'ho',
  'マ':'ma','ミ':'mi','ム':'mu','メ':'me','モ':'mo','ヤ':'ya','ユ':'yu','ヨ':'yo',
  'ラ':'ra','リ':'ri','ル':'ru','レ':'re','ロ':'ro','ワ':'wa','ヲ':'wo','ン':'n',
  'ガ':'ga','ギ':'gi','グ':'gu','ゲ':'ge','ゴ':'go','ザ':'za','ジ':'ji','ズ':'zu','ゼ':'ze','ゾ':'zo',
  'ダ':'da','ヂ':'ji','ヅ':'zu','デ':'de','ド':'do','バ':'ba','ビ':'bi','ブ':'bu','ベ':'be','ボ':'bo',
  'パ':'pa','ピ':'pi','プ':'pu','ペ':'pe','ポ':'po','ー':'-'
};

const CYRILLIC_MAP = {
  'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'yo','ж':'zh','з':'z','и':'i','й':'y',
  'к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f',
  'х':'kh','ц':'ts','ч':'ch','ш':'sh','щ':'shch','ъ':'','ы':'y','ь':'','э':'e','ю':'yu','я':'ya'
};

const DEVANAGARI_CONSONANTS = {
  'क':'k','ख':'kh','ग':'g','घ':'gh','ङ':'ng','च':'ch','छ':'chh','ज':'j','झ':'jh','ञ':'ny',
  'ट':'t','ठ':'th','ड':'d','ढ':'dh','ण':'n','त':'t','थ':'th','द':'d','ध':'dh','न':'n',
  'प':'p','फ':'ph','ब':'b','भ':'bh','म':'m','य':'y','र':'r','ल':'l','व':'v','श':'sh',
  'ष':'sh','स':'s','ह':'h','क़':'q','ख़':'kh','ग़':'gh','ज़':'z','ड़':'r','ढ़':'rh','फ़':'f'
};
const DEVANAGARI_VOWELS = {
  'अ':'a','आ':'aa','इ':'i','ई':'ee','उ':'u','ऊ':'oo','ऋ':'ri','ए':'e','ऐ':'ai','ओ':'o','औ':'au',
  'ा':'aa','ि':'i','ी':'ee','ु':'u','ू':'oo','ृ':'ri','े':'e','ै':'ai','ो':'o','ौ':'au',
  'ं':'n','ँ':'n','ः':'h','्':''
};

export function romanizeText(text) {
  if (!text || typeof text !== 'string') return text || '';
  if (!/[\u0900-\u097F\u3040-\u30FF\uAC00-\uD7AF\u0400-\u04FF]/.test(text)) {
    return text;
  }
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = ch.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) {
      const syl = code - 0xAC00;
      const ini = Math.floor(syl / 588);
      const med = Math.floor((syl % 588) / 28);
      const fin = syl % 28;
      out += HANGUL_INITIALS[ini] + HANGUL_MEDIALS[med] + HANGUL_FINALS[fin];
    } else if (KANA_MAP[ch] !== undefined) {
      out += KANA_MAP[ch];
    } else if (CYRILLIC_MAP[ch.toLowerCase()] !== undefined) {
      const rom = CYRILLIC_MAP[ch.toLowerCase()];
      out += ch === ch.toUpperCase() && rom ? rom[0].toUpperCase() + rom.slice(1) : rom;
    } else if (DEVANAGARI_CONSONANTS[ch]) {
      const next = text[i + 1];
      const hasMatraOrVirama = next && DEVANAGARI_VOWELS[next] !== undefined;
      out += DEVANAGARI_CONSONANTS[ch] + (hasMatraOrVirama ? '' : 'a');
    } else if (DEVANAGARI_VOWELS[ch] !== undefined) {
      out += DEVANAGARI_VOWELS[ch];
    } else {
      out += ch;
    }
  }
  return out;
}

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
    const rawGap = Math.max(700, nextStartMs - startMs);
    const explicitEndMs = entry.endTime ? (parseInt(entry.endTime, 10) || 0) : 0;
    const explicitSpan = explicitEndMs > startMs ? Math.max(550, explicitEndMs - startMs) : 0;
    const activeWindowMs = explicitSpan > 0
      ? Math.min(explicitSpan, Math.max(550, rawGap))
      : (idx + 1 < lines.length
        ? Math.min(Math.max(1000, rawGap - 120), 7500)
        : 4200);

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

export function cleanTrackTitle(title, artistHint = '') {
  if (!title) return '';
  let cleaned = title
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/\b(feat|ft|featuring)\.?\s+.*$/gi, '')
    .replace(/\b(official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|lyrics|audio|video|visualizer|hd|4k)\b/gi, '')
    .replace(/[-–—]\s*(from\s+.*|ost|soundtrack)/gi, '')
    .trim();
  // Handle "Artist - Song Title" format common on YouTube Music Videos
  const dashIdx = cleaned.indexOf(' - ');
  if (dashIdx > 1) {
    const left = cleaned.slice(0, dashIdx).trim();
    const right = cleaned.slice(dashIdx + 3).trim();
    const normArtist = (artistHint || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const normLeft = left.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (right && (normLeft === normArtist || (normArtist && normLeft.includes(normArtist)) || !artistHint)) {
      cleaned = right;
    }
  }
  return cleaned;
}

export function cleanArtistName(artist) {
  if (!artist) return '';
  return artist
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/[,&/].*$/, '')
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

  const cleanArtist = cleanArtistName(artist);
  const cleanTitle = cleanTrackTitle(title, cleanArtist);
  const durationSec = parseDurationToSeconds(duration);
  const cacheKey = trackId || `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`;
  const CURRENT_CACHE_SCHEMA = 2;

  // 0. Instant IndexedDB Local Lyrics Cache (0 network calls on replay, 1M+ scalable)
  // Legacy cacheSchema < 2 entries that lacked timestamps automatically re-check new synced Google CDN sources once.
  const cached = await getCachedLyricsFromDB(cacheKey);
  if (cached) {
    const cachedSchema = Number(cached.cacheSchema) || 1;
    if (cached.hasTimestamps && Array.isArray(cached.lyrics) && cached.lyrics.length > 0) {
      return { hasTimestamps: true, lyrics: cached.lyrics, source: cached.source || 'cache' };
    }
    if (cachedSchema >= CURRENT_CACHE_SCHEMA) {
      if (cached.notFound) {
        if (typeof cached.cachedAt === 'number' && (Date.now() - cached.cachedAt) < IDB_NOT_FOUND_TTL_MS) {
          return { hasTimestamps: false, lyrics: "Lyrics not available for this track." };
        }
      } else if (cached.lyrics) {
        return { hasTimestamps: false, lyrics: cached.lyrics, source: cached.source || 'cache' };
      }
    }
  }

  // 0.5 Negative cache for tracks recently confirmed unavailable (10-min TTL)
  const negExpiresAt = _notFoundCache.get(cacheKey);
  if (typeof negExpiresAt === 'number') {
    if (Date.now() < negExpiresAt) {
      return { hasTimestamps: false, lyrics: "Lyrics not available for this track." };
    }
    _notFoundCache.delete(cacheKey);
  }

  // Deduplicate simultaneous calls for the same track
  if (_inFlightLyrics.has(cacheKey)) {
    return _inFlightLyrics.get(cacheKey);
  }

  const work = (async () => {
    let ytPlainFallback = null;
    let lrclibPlainFallback = null;

    // 1. Primary (1M+ Users Scalable): YouTube Music ANDROID_MUSIC timedLyricsModel on Google CDN
    if (trackId) {
      try {
        const ytLyrics = await fetchYTMusicLyricsClient(trackId);
        if (ytLyrics && ytLyrics.lyrics) {
          if (ytLyrics.hasTimestamps && Array.isArray(ytLyrics.lyrics)) {
            const timed = buildWordTimings(ytLyrics.lyrics);
            const out = { hasTimestamps: true, lyrics: timed, source: ytLyrics.source || 'ytmusic_synced', cacheSchema: CURRENT_CACHE_SCHEMA };
            saveLyricsToDB(cacheKey, out).catch(() => {});
            return out;
          }
          ytPlainFallback = ytLyrics;
        }
      } catch {
        // Continue to Google CDN manual captions
      }

      // 2. Secondary (1M+ Users Scalable): YouTube Manual Video Captions on Google CDN (exact sync for MVs)
      try {
        const capLyrics = await fetchYouTubeCaptionsLyricsClient(trackId);
        if (capLyrics && capLyrics.hasTimestamps && Array.isArray(capLyrics.lyrics)) {
          const timed = buildWordTimings(capLyrics.lyrics);
          const out = { hasTimestamps: true, lyrics: timed, source: 'yt_captions', cacheSchema: CURRENT_CACHE_SCHEMA };
          saveLyricsToDB(cacheKey, out).catch(() => {});
          return out;
        }
      } catch {
        // Continue to LRCLIB synced fallback
      }
    }

    // 3. Tertiary: Direct LRCLIB exact match (only reached when both Google CDN synced sources missed)
    try {
      let getUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(cleanArtist)}`;
      if (durationSec > 0) {
        getUrl += `&duration=${durationSec}`;
      }
      const data = await _lrclibFetchJson(getUrl, 4000);
      if (data) {
        if (data.syncedLyrics) {
          const parsed = parseLrc(data.syncedLyrics);
          if (parsed.length > 2) {
            const out = { hasTimestamps: true, lyrics: parsed, source: 'lrclib', cacheSchema: CURRENT_CACHE_SCHEMA };
            saveLyricsToDB(cacheKey, out).catch(() => {});
            return out;
          }
        }
        if (data.plainLyrics && data.plainLyrics.trim().split('\n').length > 2) {
          lrclibPlainFallback = { hasTimestamps: false, lyrics: data.plainLyrics, source: 'lrclib' };
        }
      }
    } catch {
      // Continue
    }

    // 4. Direct LRCLIB search fallback (never blocked early by ytPlainFallback!)
    try {
      const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`.trim())}`;
      const results = await _lrclibFetchJson(searchUrl, 4000);
      if (Array.isArray(results) && results.length > 0) {
        const validResults = results.filter(
          (r) => (r.syncedLyrics && r.syncedLyrics.split('\n').length > 2) || (r.plainLyrics && r.plainLyrics.split('\n').length > 2)
        );

        if (validResults.length > 0) {
          let bestMatch = null;
          if (durationSec > 0) {
            bestMatch = validResults.find(
              (r) => r.syncedLyrics && r.duration && Math.abs(r.duration - durationSec) <= 6
            );
          }
          if (!bestMatch) {
            // Avoid applying studio LRC onto MVs with >25s intro offset difference
            bestMatch = validResults.find(
              (r) => r.syncedLyrics && (!durationSec || !r.duration || Math.abs(r.duration - durationSec) <= 22)
            ) || (!ytPlainFallback ? validResults[0] : null);
          }

          if (bestMatch?.syncedLyrics) {
            const parsed = parseLrc(bestMatch.syncedLyrics);
            if (parsed.length > 2) {
              const out = { hasTimestamps: true, lyrics: parsed, source: 'lrclib', cacheSchema: CURRENT_CACHE_SCHEMA };
              saveLyricsToDB(cacheKey, out).catch(() => {});
              return out;
            }
          }
          if (!lrclibPlainFallback && bestMatch?.plainLyrics) {
            lrclibPlainFallback = { hasTimestamps: false, lyrics: bestMatch.plainLyrics, source: 'lrclib' };
          }
        }
      }
    } catch {
      // Continue to plain lyrics fallbacks
    }

    // 5. Plain Lyrics Fallbacks (only after all synced sources missed)
    if (ytPlainFallback) {
      const out = { ...ytPlainFallback, cacheSchema: CURRENT_CACHE_SCHEMA };
      saveLyricsToDB(cacheKey, out).catch(() => {});
      return out;
    }
    if (lrclibPlainFallback) {
      const out = { ...lrclibPlainFallback, cacheSchema: CURRENT_CACHE_SCHEMA };
      saveLyricsToDB(cacheKey, out).catch(() => {});
      return out;
    }

    const ovhLyrics = await _fetchLyricsOvhPlain(cleanArtist, cleanTitle);
    if (ovhLyrics) {
      const out = { ...ovhLyrics, cacheSchema: CURRENT_CACHE_SCHEMA };
      saveLyricsToDB(cacheKey, out).catch(() => {});
      return out;
    }

    // 5. Desktop browser CORS fallback to backend /api/lyrics (strictly skipped on native Android)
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

    if (!_isLrclibCoolingDown()) {
      _notFoundCache.set(cacheKey, Date.now() + NOT_FOUND_TTL_MS);
      if (_notFoundCache.size > 500) {
        const oldestKey = _notFoundCache.keys().next().value;
        if (oldestKey) _notFoundCache.delete(oldestKey);
      }
      saveLyricsToDB(cacheKey, { hasTimestamps: false, lyrics: null, notFound: true, source: 'none', cacheSchema: CURRENT_CACHE_SCHEMA }).catch(() => {});
    }
    return { hasTimestamps: false, lyrics: "Lyrics not available for this track." };
  })();

  _inFlightLyrics.set(cacheKey, work);
  try {
    return await work;
  } finally {
    _inFlightLyrics.delete(cacheKey);
  }
}
