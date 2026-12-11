// src/utils/ytClient.js
// Standalone direct client for YouTube Music InnerTube API (Zero Server Needed)
import { nativeHttpFetch } from './nativeBridge.js';

const INNERTUBE_API_BASE = 'https://music.youtube.com/youtubei/v1';
const YT_INNERTUBE_PLAYER = 'https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false';
const YT_INNERTUBE_VISITOR = 'https://youtubei.googleapis.com/youtubei/v1/visitor_id?prettyPrint=false';
const REMOTE_CONFIG_STORAGE_KEY = 'sonicview_remote_client_config';

const DEFAULT_CLIENT_CONFIG = {
  webRemixVersion: `1.${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.01.00`,
  androidVersion: '20.10.38',
  androidSdkVersion: 30,
  androidUserAgent: 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip',
  iosVersion: '20.10.4',
  iosModel: 'iPhone16,2',
  iosOsVersion: '18.3.2.22D82',
  iosUserAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
  updatedAt: 0
};

export function getDynamicClientConfig() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(REMOTE_CONFIG_STORAGE_KEY) : null;
    if (raw) {
      return { ...DEFAULT_CLIENT_CONFIG, ...JSON.parse(raw) };
    }
  } catch {}
  return DEFAULT_CLIENT_CONFIG;
}

const RAW_REMOTE_CONFIG_URL = 'https://raw.githubusercontent.com/agnish-dev/SonicView/main/public/remote-config.json';

export async function syncRemoteClientConfig() {
  try {
    const cached = getDynamicClientConfig();
    if (cached.updatedAt && (Date.now() - cached.updatedAt < 12 * 3600 * 1000)) return;

    const isNative = Boolean(
      typeof window !== 'undefined' && (window.AndroidAudio || window.Capacitor?.isNativePlatform?.())
    );
    const urls = [
      typeof import.meta !== 'undefined' ? import.meta.env?.VITE_REMOTE_CONFIG_URL : '',
      typeof localStorage !== 'undefined' ? localStorage.getItem('sonicview_remote_config_url') : '',
      !isNative ? '/remote-config.json' : '',
      RAW_REMOTE_CONFIG_URL
    ].filter(Boolean);

    for (const remoteUrl of urls) {
      try {
        const res = await nativeHttpFetch(remoteUrl, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(4000)
        });
        if (!res.ok) continue;
        const cfg = await res.json();
        if (cfg && typeof cfg === 'object') {
          const merged = { ...cfg, updatedAt: Date.now() };
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(REMOTE_CONFIG_STORAGE_KEY, JSON.stringify(merged));
          }
          if (typeof window !== 'undefined' && typeof window.AndroidAudio?.updateClientConfig === 'function') {
            try {
              window.AndroidAudio.updateClientConfig(JSON.stringify(merged));
            } catch {}
          }
          return;
        }
      } catch {
        // Try next remote config mirror
      }
    }
  } catch {}
}

// Bounded in-memory direct stream URL cache (90 minutes TTL, max 250 entries)
const _directStreamCache = new Map();
const STREAM_CACHE_TTL_MS = 90 * 60 * 1000;

function getCachedDirectStream(videoId, quality) {
  const key = `${videoId}:${quality}`;
  const hit = _directStreamCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > STREAM_CACHE_TTL_MS) {
    _directStreamCache.delete(key);
    return null;
  }
  return hit.url;
}

function setCachedDirectStream(videoId, quality, url) {
  if (!videoId || !url) return;
  const key = `${videoId}:${quality}`;
  if (_directStreamCache.size >= 250) {
    const oldestKey = _directStreamCache.keys().next().value;
    if (oldestKey) _directStreamCache.delete(oldestKey);
  }
  _directStreamCache.set(key, { url, ts: Date.now() });
}

export function clearCachedDirectStream(videoId, quality) {
  if (!videoId) return;
  if (quality) {
    _directStreamCache.delete(`${videoId}:${quality}`);
    return;
  }
  for (const key of Array.from(_directStreamCache.keys())) {
    if (key.startsWith(`${videoId}:`)) {
      _directStreamCache.delete(key);
    }
  }
}

const BROWSER_CONTEXT = {
  client: {
    clientName: 'WEB_REMIX',
    clientVersion: `1.${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.01.00`,
    hl: 'en',
    gl: 'IN'
  }
};

const FORBIDDEN_KEYWORDS = [
  'mix', 'remix', 'dholki', 'dj', 'mashup', 'lofi', 'slowed', 'reverb',
  'karaoke', 'instrumental', 'ringtone', 'status', 'cover', 'chipmunk',
  'bass boosted', '8d audio', '8d', 'nightcore', 'sped up', 'reaction',
  'parody', 'remake', 'dance mix', 'club mix', 'jhankar', 'electro',
  'non stop', 'non-stop', 'unplugged', 'acoustic cover'
];

const FAMOUS_ARTISTS = [
  'atif aslam', 'shreya ghoshal', 'lata mangeshkar', 'arijit singh', 'kishore kumar',
  'sonu nigam', 'kumar sanu', 'alka yagnik', 'udit narayan', 'asha bhosle', 'mukesh',
  'mohammed rafi', 'pritam', 'a.r. rahman', 'ar rahman', 'anirudh', 'diljit dosanjh',
  'sidhu moosewala', 'badshah', 'ap dhillon', 'neha kakkar', 'sunidhi chauhan',
  'kk', 'mohit chauhan', 'sachin-jigar', 'vishal-shekhar', 'amit trivedi',
  'taylor swift', 'ed sheeran', 'the weeknd', 'drake', 'justin bieber', 'dua lipa',
  'bruno mars', 'billie eilish', 'coldplay', 'bts', 'charlie puth', 'post malone',
  'eminem', 'shakira', 'rihanna', 'selena gomez', 'alan walker', 'armaan malik',
  'darshan raval', 'jubin nautiyal', 'himesh reshammiya', 'honey singh', 'yo yo honey singh',
  'faheem abdullah', 'vishal mishra', 'sachet tandon', 'shankar mahadevan', 'kailash kher',
  'shankar ehsaan loy', 'mithoon', 'anuv jain', 'prateek kuhad', 'karan aujla', 'shubh'
];

// Bounded 15-minute in-memory search, suggest & radio recommendation caches
const _searchCache = new Map();
const _suggestCache = new Map();
const _releaseYearCache = new Map();
const _radioCache = new Map();
const _radioInflight = new Map();

export function cleanTokens(text) {
  if (!text) return [];
  const clean = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  return clean.split(/\s+/).filter(w => w.length >= 1);
}

function charEditClose(a, b) {
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  if (a.includes(b) || b.includes(a)) return true;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; }
    else {
      if (++edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else { i++; j++; }
    }
  }
  return true;
}

export function tokenSimilarity(qTokens, docTokens) {
  if (!qTokens || qTokens.length === 0) return 0.0;
  const docBigrams = [];
  for (let i = 0; i < docTokens.length - 1; i++) {
    docBigrams.push(docTokens[i] + docTokens[i + 1]);
  }
  const allDoc = docTokens.concat(docBigrams);
  let matched = 0.0;
  const lastIdx = qTokens.length - 1;
  for (let i = 0; i < qTokens.length; i++) {
    const qt = qTokens[i];
    const isLast = i === lastIdx;
    if (allDoc.some(dt => qt === dt)) {
      matched += 1.0;
    } else if ((qt.length >= 2 || isLast) && allDoc.some(dt => dt.startsWith(qt))) {
      matched += 0.95;
    } else if (qt.length >= 4 && allDoc.some(dt => dt.length >= 4 && (dt.includes(qt) || qt.includes(dt) || charEditClose(qt, dt)))) {
      matched += 0.85;
    }
  }
  return matched / qTokens.length;
}

function cleanSuggestionPhrase(text) {
  return (text || '')
    .replace(/\b(song|songs|audio|video|lyrics|lyrical|full song|status)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Spotify / YT Music Level Ranking Engine (V3)
 * 1. Prefix + Autocomplete Relevance Gate
 * 2. Popularity & Official Stature Dominance among genuine matches
 */
export function scoreTrackPopularity(track, query, ytIndex = 0, expandedQuery = '') {
  const qLower = (query || '').toLowerCase().trim();
  const expLower = (expandedQuery || '').toLowerCase().trim();
  const title = (track.title || '').toLowerCase().trim();
  const titleClean = title.replace(/\(.*?\)|\[.*?\]/g, '').trim();
  const artist = (track.artist || '').toLowerCase().trim();
  const subtitle = (track.rawSubtitle || '').toLowerCase();
  const docStr = `${title} ${artist} ${subtitle}`;

  const qTokens = cleanTokens(qLower);
  const expTokens = expLower ? cleanTokens(expLower) : [];
  const docTokens = cleanTokens(docStr);
  const titleTokens = cleanTokens(titleClean || title);

  const relRaw = tokenSimilarity(qTokens, docTokens);
  const relTitle = tokenSimilarity(qTokens, titleTokens);
  const relExp = expTokens.length > 0 ? tokenSimilarity(expTokens, docTokens) : 0.0;
  const bestRel = Math.max(relRaw, relExp * 0.96);

  let score = 0.0;

  // 1. Qualified Match Band: keeps exact & prefix matches in the same top tier so famous hits lead
  if (titleClean === qLower || title === qLower) {
    score += 290.0;
  } else if (titleClean.startsWith(qLower) || title.startsWith(qLower)) {
    score += 275.0;
  } else if (expLower && (titleClean === expLower || titleClean.startsWith(expLower))) {
    score += 270.0;
  } else if (title.includes(qLower)) {
    score += 240.0;
  } else if (expLower && title.includes(expLower)) {
    score += 225.0;
  }

  // 2. Token + Prefix Overlap Relevance
  score += bestRel * 260.0;
  score += relTitle * 40.0;

  // 3. Heavy suppression for unrelated filler tracks
  if (qTokens.length >= 2 && bestRel < 0.35) {
    score -= 320.0;
  } else if (qTokens.length === 1 && qTokens[0].length >= 3 && bestRel < 0.50) {
    score -= 220.0;
  }

  // 4. View / Play Count Dominance Among Qualified Matches
  let totalViews = 0;
  if (track.view_count) {
    totalViews = Number(track.view_count);
  } else if (track.views) {
    const clean = String(track.views).toLowerCase().replace(/(views?|plays?)/g, '').replace(/,/g, '').trim();
    if (clean.includes('b')) totalViews = parseFloat(clean) * 1e9;
    else if (clean.includes('m')) totalViews = parseFloat(clean) * 1e6;
    else if (clean.includes('k')) totalViews = parseFloat(clean) * 1e3;
    else totalViews = parseFloat(clean) || 0;
  } else if (subtitle) {
    const viewMatch = subtitle.match(/([\d\.]+)\s*([kmb])\s*(views?|plays?)/i);
    if (viewMatch) {
      const num = parseFloat(viewMatch[1]);
      const unit = viewMatch[2].toLowerCase();
      const mult = unit === 'b' ? 1e9 : unit === 'm' ? 1e6 : 1e3;
      totalViews = num * mult;
    }
  }

  if (totalViews > 0) {
    score += Math.log10(Math.max(10, totalViews)) * 22.0;
    if (totalViews < 1000) score -= 120.0;
  }

  // 5. Official Record Label & Artist Authority
  const officialLabels = [
    't-series', 'sony music', 'yrf', 'zee music', 'tips', 'saregama',
    'speed records', 'geet mp3', 'desi music factory', 'white hill',
    'vevo', 'warner', 'universal music', 'atlantic', 'columbia',
    'interscope', 'def jam', 'republic records', 'emi', 'topic'
  ];
  if (officialLabels.some(label => artist.includes(label) || subtitle.includes(label))) {
    score += 30.0;
  }
  if (FAMOUS_ARTISTS.some(fa => artist.includes(fa))) {
    score += 40.0;
  }

  // 6. Sanity duration check
  if (track.duration) {
    const parts = track.duration.split(':').map(Number);
    if (parts.length === 2) {
      const sec = parts[0] * 60 + parts[1];
      if (sec < 75) score -= 100;
      else if (sec > 660) score -= 80;
    }
  }

  // 7. Retrieval confidence tie-breaker
  score += Math.max(0, (15 - ytIndex) * 2.0);

  return score;
}

function parseInnerTubeSearchItems(data, qClean, rawIdxStart = 0) {
  const secList = data.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  const songs = [];
  let rawIdx = rawIdxStart;

  for (const s of secList) {
    const shelfItems = s.musicShelfRenderer?.contents || s.itemSectionRenderer?.contents || [];
    const listItems = shelfItems.length > 0 ? shelfItems : [s];

    for (const node of listItems) {
      const item = node?.musicResponsiveListItemRenderer;
      if (!item) continue;

      const title = item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map(x => x.text).join('') || '';
      const subtitleRuns = item.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
      const subtitle = subtitleRuns.map(x => x.text).join('');
      const col2Text = item.flexColumns?.[2]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map(x => x.text).join('') || '';
      const combinedMeta = col2Text ? `${subtitle} • ${col2Text}` : subtitle;

      const viewMatch = combinedMeta.match(/([\d\.]+)\s*([kmb])\s*(views?|plays?)/i);
      const viewsStr = viewMatch ? `${viewMatch[1]}${viewMatch[2].toUpperCase()}` : '';

      const artistRun = subtitleRuns.find(r =>
        r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC') ||
        r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('FEmusic_library_privately_owned_artist')
      );
      const artist = artistRun ? artistRun.text : (subtitleRuns[0]?.text || 'Unknown Artist');

      const vid = item.playlistItemData?.videoId ||
        item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
        item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;

      if (!vid) continue;

      const thumbs = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || item.thumbnail?.thumbnails || [];
      let art = thumbs.length ? thumbs[thumbs.length - 1].url : '';
      if (art && art.startsWith('//')) art = 'https:' + art;
      if (!art) art = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

      const durationRun = subtitleRuns[subtitleRuns.length - 1];
      const duration = (durationRun && /^\d+:\d+$/.test(durationRun.text?.trim())) ? durationRun.text.trim() : '3:30';
      const yearRun = subtitleRuns.find(r => /^(19\d{2}|20\d{2})$/.test((r.text || '').trim()))
        || (col2Text.match(/\b(19\d{2}|20\d{2})\b/) ? { text: col2Text.match(/\b(19\d{2}|20\d{2})\b/)[1] } : null);
      const year = yearRun ? yearRun.text.trim() : '';

      const titleLower = title.toLowerCase();
      const artistLower = artist.toLowerCase();

      const isForbidden = FORBIDDEN_KEYWORDS.some(k =>
        (titleLower.includes(k) || artistLower.includes(k)) && !qClean.includes(k)
      );
      if (isForbidden) continue;

      songs.push({
        id: vid,
        title: title || 'Unknown Track',
        artist: artist || 'Unknown Artist',
        art,
        duration: (duration && duration !== '0:00') ? duration : '3:30',
        genre: 'Pop',
        year,
        views: viewsStr,
        rawSubtitle: combinedMeta,
        _ytIdx: rawIdx++
      });
    }
  }
  return songs;
}

function createCombinedSignal(callerSignal, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Timeout')), timeoutMs);
  if (callerSignal) {
    if (callerSignal.aborted) {
      clearTimeout(timer);
      controller.abort(callerSignal.reason);
    } else {
      const onAbort = () => {
        clearTimeout(timer);
        controller.abort(callerSignal.reason);
      };
      callerSignal.addEventListener('abort', onAbort, { once: true });
    }
  }
  return { signal: controller.signal, cleanup: () => clearTimeout(timer) };
}

/**
 * Enriches search results from already-cached / InnerTube release years (0 external iTunes rate-limit hits)
 */
export async function enrichSearchYearsClient(tracks, _query, _options = {}) {
  if (!Array.isArray(tracks) || tracks.length === 0) return tracks;

  return tracks.map(t => {
    if (t.year) {
      _releaseYearCache.set(t.id, t.year);
      if (t.title) {
        _releaseYearCache.set(`${t.title.toLowerCase()}|${(t.artist || '').toLowerCase()}`, t.year);
      }
      return t;
    }
    const cached = _releaseYearCache.get(t.id) ||
      _releaseYearCache.get(`${(t.title || '').toLowerCase()}|${(t.artist || '').toLowerCase()}`);
    return cached ? { ...t, year: cached } : t;
  });
}

/**
 * Direct search on YouTube Music catalog (with Autocomplete Prefix Expansion, AbortSignal & Caching)
 */
export async function searchYouTubeMusic(query, options = {}) {
  if (!query || !query.trim()) return [];
  const trimmed = query.trim();
  const qClean = trimmed.toLowerCase();
  const callerSignal = options?.signal;

  // Check bounded 15-min cache first
  const cached = _searchCache.get(qClean);
  if (cached && (Date.now() - cached.ts < 15 * 60 * 1000)) {
    return cached.data;
  }

  // On desktop web browsers (non-native Capacitor), InnerTube POST is blocked by CORS.
  // Skip the wasted CORS preflight and query /api/search directly for instant typing!
  const isBrowserWebOnly = typeof window !== 'undefined' &&
    !window.Capacitor?.isNativePlatform?.() &&
    !window.AndroidAudio;

  if (!isBrowserWebOnly) {
    try {
      const fetchInnerTubeSongs = async (searchText) => {
        const { signal, cleanup } = createCombinedSignal(callerSignal, 6000);
        try {
          const res = await nativeHttpFetch(`${INNERTUBE_API_BASE}/search?prettyPrint=false`, {
            method: 'POST',
            signal,
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            },
            body: JSON.stringify({
              context: BROWSER_CONTEXT,
              query: searchText,
              params: 'EgWKAQIIAWoMEA4QChADEAQQCRAF' // Filter: Songs
            })
          });
          if (!res.ok) return [];
          const data = await res.json();
          return parseInnerTubeSearchItems(data, qClean);
        } finally {
          cleanup();
        }
      };

      const shouldExpand = qClean.length >= 2 && qClean.split(/\s+/).length <= 3 && qClean.length <= 22;

      // Launch primary search AND suggest immediately; overlap expanded search the instant suggest completes!
      const primaryPromise = fetchInnerTubeSongs(trimmed);
      let expandedQ = '';
      const expPromise = shouldExpand
        ? fetchSearchSuggestionsClient(trimmed, { signal: callerSignal })
            .catch(() => [])
            .then(sugs => {
              for (const s of (sugs || [])) {
                const cleaned = cleanSuggestionPhrase(s);
                if (cleaned && cleaned.toLowerCase() !== qClean && cleaned.toLowerCase().startsWith(qClean)) {
                  expandedQ = cleaned;
                  break;
                }
              }
              if (!expandedQ && sugs && sugs.length > 0) {
                const cleaned = cleanSuggestionPhrase(sugs[0]);
                if (cleaned && cleaned.toLowerCase() !== qClean) expandedQ = cleaned;
              }
              return expandedQ ? fetchInnerTubeSongs(expandedQ).catch(() => []) : [];
            })
        : Promise.resolve([]);

      const [primarySongs, expSongs] = await Promise.all([primaryPromise, expPromise]);
      const combined = [...(primarySongs || []), ...(expSongs || [])];

      const seen = new Set();
      let songs = [];
      for (const s of combined) {
        if (s.id && !seen.has(s.id)) {
          seen.add(s.id);
          songs.push(s);
        }
      }

      const scored = songs.map(s => ({
        track: s,
        score: scoreTrackPopularity(s, trimmed, s._ytIdx ?? 10, expandedQ)
      }));
      scored.sort((a, b) => b.score - a.score);

      // Always preserve full ranked list (never collapse to a single track)
      songs = scored.map(x => x.track).slice(0, 35);

      if (songs.length > 0) {
        songs[0].isTopHit = true;
      }

      if (callerSignal?.aborted) return [];
      if (_searchCache.size >= 200) _searchCache.clear();
      if (songs.length > 0) _searchCache.set(qClean, { ts: Date.now(), data: songs });
      return songs;
    } catch (err) {
      if (err?.name === 'AbortError' || callerSignal?.aborted) throw err;
      // Fallback to backend below if available
    }
  }

  // Desktop Web / Fallback: query backend /api/search
  const { signal, cleanup } = createCombinedSignal(callerSignal, 6000);
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
      signal,
      headers: { "ngrok-skip-browser-warning": "69420" }
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const cleanData = data.filter(s => {
          const t = (s.title || '').toLowerCase();
          const a = (s.artist || '').toLowerCase();
          return !FORBIDDEN_KEYWORDS.some(k => (t.includes(k) || a.includes(k)) && !qClean.includes(k));
        });
        if (cleanData.length > 0) cleanData[0].isTopHit = true;
        if (_searchCache.size >= 200) _searchCache.clear();
        if (cleanData.length > 0) _searchCache.set(qClean, { ts: Date.now(), data: cleanData });
        return cleanData;
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError' || callerSignal?.aborted) throw err;
  } finally {
    cleanup();
  }
  return [];
}

/**
 * Fetch Regional Top Trending Charts directly from YouTube Music
 */
export async function fetchRegionalTopSongsClient(language = 'Hindi') {
  const query = `Top ${language} Songs`;
  try {
    const songs = await searchYouTubeMusic(query);
    if (songs && songs.length > 0) {
      return songs.map(s => ({ ...s, genre: language }));
    }
  } catch (err) {
    console.error('fetchRegionalTopSongsClient error:', err);
  }
  return [];
}

function extractBylineArtistAndMeta(runs) {
  if (!Array.isArray(runs) || runs.length === 0) {
    return { artist: 'Unknown Artist', year: '', views: '', rawSubtitle: '' };
  }
  const rawSubtitle = runs.map(r => r?.text || '').join('');
  const artistRuns = runs.filter(r =>
    r?.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC') ||
    r?.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('FEmusic_library_privately_owned_artist')
  );
  let artist = '';
  if (artistRuns.length > 0) {
    artist = artistRuns.map(r => r.text.trim()).filter(Boolean).join(', ');
  } else {
    const firstParts = [];
    for (const r of runs) {
      const txt = (r?.text || '').trim();
      if (!txt || txt === '•' || txt === '|') continue;
      if (/^[\d.]+\s*[KMB]?\s*(views?|likes?|plays?)$/i.test(txt)) break;
      if (/^(19\d{2}|20\d{2})$/.test(txt)) break;
      if (/^\d+:\d+$/.test(txt)) break;
      if (r?.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('MPRE')) break;
      firstParts.push(txt);
      if (firstParts.length >= 2) break;
    }
    artist = firstParts[0] || runs[0]?.text?.trim() || 'Unknown Artist';
  }
  const yearRun = runs.find(r => /^(19\d{2}|20\d{2})$/.test((r?.text || '').trim()));
  const yearMatch = yearRun ? yearRun.text.trim() : (rawSubtitle.match(/\b(19\d{2}|20\d{2})\b/)?.[1] || '');
  const viewMatch = rawSubtitle.match(/([\d.]+)\s*([kmb])\s*(views?|plays?)/i);
  const views = viewMatch ? `${viewMatch[1]}${viewMatch[2].toUpperCase()}` : '';
  return { artist, year: yearMatch, views, rawSubtitle };
}

function parseRelatedBrowseTracks(browseData, seedVideoId) {
  const secs = browseData?.contents?.sectionListRenderer?.contents || [];
  const related = [];
  const seen = new Set();

  for (const sec of secs) {
    const car = sec?.musicCarouselShelfRenderer;
    if (!car) continue;
    const headerTitle = (car.header?.musicCarouselShelfBasicHeaderRenderer?.title?.runs || [])
      .map(r => r.text || '').join('').trim().toLowerCase();

    // Only keep curated collaborative similarity shelves ("You might also like"); skip fan covers ("Other performances")
    const isRecommendedShelf = headerTitle.includes('you might also like') || headerTitle.includes('similar');
    if (!isRecommendedShelf) continue;

    for (const itemNode of (car.contents || [])) {
      const item = itemNode?.musicResponsiveListItemRenderer;
      if (item) {
        const titleText = (item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [])
          .map(x => x.text || '').join('').trim();
        const subRuns = item.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const vid = item.playlistItemData?.videoId ||
          item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
        if (!vid || vid === seedVideoId || seen.has(vid)) continue;
        seen.add(vid);

        const meta = extractBylineArtistAndMeta(subRuns);
        const thumbs = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || item.thumbnail?.thumbnails || [];
        let art = thumbs.length ? thumbs[thumbs.length - 1].url : '';
        if (art && art.startsWith('//')) art = 'https:' + art;
        if (!art) art = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        const durRun = subRuns[subRuns.length - 1];
        const duration = (durRun && /^\d+:\d+$/.test(durRun.text?.trim())) ? durRun.text.trim() : '3:30';

        related.push({
          id: vid,
          title: titleText || 'Unknown Title',
          artist: meta.artist,
          art,
          duration: duration === '0:00' ? '3:30' : duration,
          year: meta.year,
          views: meta.views,
          rawSubtitle: meta.rawSubtitle,
          genre: 'Recommended',
          _relRank: related.length,
          _fromRelated: true
        });
        continue;
      }

      const twoRow = itemNode?.musicTwoRowItemRenderer;
      if (twoRow) {
        const vid = twoRow.navigationEndpoint?.watchEndpoint?.videoId;
        if (!vid || vid === seedVideoId || seen.has(vid)) continue;
        seen.add(vid);
        const titleText = (twoRow.title?.runs || []).map(r => r.text || '').join('').trim();
        const subRuns = twoRow.subtitle?.runs || [];
        const meta = extractBylineArtistAndMeta(subRuns);
        const thumbs = twoRow.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        let art = thumbs.length ? thumbs[thumbs.length - 1].url : '';
        if (art && art.startsWith('//')) art = 'https:' + art;
        if (!art) art = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

        related.push({
          id: vid,
          title: titleText || 'Unknown Title',
          artist: meta.artist,
          art,
          duration: '3:30',
          year: meta.year,
          views: meta.views,
          rawSubtitle: meta.rawSubtitle,
          genre: 'Recommended',
          _relRank: related.length,
          _fromRelated: true
        });
      }
    }
  }
  return related;
}

/**
 * Fetch 50+ Up-Next / Radio & Related Graph Recommendations directly from YouTube Music
 */
export async function fetchRadioRecommendationsClient(videoId, title = '', artist = '') {
  if (!videoId) return [];

  const cached = _radioCache.get(videoId);
  if (cached && (Date.now() - cached.ts < 15 * 60 * 1000)) {
    return cached.data;
  }
  if (_radioInflight.has(videoId)) {
    return _radioInflight.get(videoId);
  }

  const runPromise = (async () => {
    try {
      const url = `${INNERTUBE_API_BASE}/next?prettyPrint=false`;
      const res = await nativeHttpFetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(5500),
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        },
        body: JSON.stringify({
          context: BROWSER_CONTEXT,
          videoId: videoId,
          playlistId: 'RDAMVM' + videoId
        })
      });

      if (res.ok) {
        const data = await res.json();
        const tabs = data.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs || [];
        const mq = tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer;
        const panel = mq?.content?.playlistPanelRenderer;
        const items = panel?.contents || [];

        const relatedTab = tabs.find(t =>
          t?.tabRenderer?.title === 'Related' ||
          t?.tabRenderer?.endpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === 'MUSIC_PAGE_TYPE_TRACK_RELATED'
        );
        const relatedBrowseId = relatedTab?.tabRenderer?.endpoint?.browseEndpoint?.browseId || '';

        const byId = new Map();
        const songs = [];

        for (const it of items) {
          const r = it.playlistPanelVideoRenderer;
          if (!r || !r.videoId || r.videoId === videoId) continue;

          const titleText = (r.title?.runs || []).map(x => x.text || '').join('').trim() || 'Unknown Title';
          const bylineRuns = r.longBylineText?.runs || r.shortBylineText?.runs || [];
          const meta = extractBylineArtistAndMeta(bylineRuns);
          const thumbs = r.thumbnail?.thumbnails || [];
          let art = thumbs.length ? thumbs[thumbs.length - 1].url : '';
          if (art && art.startsWith('//')) art = 'https:' + art;
          if (!art && r.videoId) art = `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg`;
          const durRaw = r.lengthText?.runs?.[0]?.text || r.lengthText?.simpleText || '';
          const duration = (durRaw && durRaw !== '0:00') ? durRaw : '3:30';

          if (!byId.has(r.videoId)) {
            const entry = {
              id: r.videoId,
              title: titleText,
              artist: meta.artist,
              art,
              duration,
              year: meta.year,
              views: meta.views,
              rawSubtitle: meta.rawSubtitle,
              genre: 'Recommended',
              _rdRank: songs.length
            };
            byId.set(r.videoId, entry);
            songs.push(entry);
          }
        }

        // Merge curated "You might also like" tracks from the track's Related tab (MPTRt_...)
        if (relatedBrowseId) {
          try {
            const relRes = await nativeHttpFetch(`${INNERTUBE_API_BASE}/browse?prettyPrint=false`, {
              method: 'POST',
              signal: AbortSignal.timeout(4000),
              headers: {
                'Content-Type': 'application/json',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
              },
              body: JSON.stringify({
                context: BROWSER_CONTEXT,
                browseId: relatedBrowseId
              })
            });
            if (relRes.ok) {
              const relData = await relRes.json();
              const relatedSongs = parseRelatedBrowseTracks(relData, videoId);
              for (const rs of relatedSongs) {
                const existing = byId.get(rs.id);
                if (existing) {
                  existing._relRank = rs._relRank;
                  existing._fromRelated = true;
                  existing._inBothGraphs = true;
                  if (!existing.year && rs.year) existing.year = rs.year;
                  if (rs.artist && rs.artist !== 'Unknown Artist' && existing.artist === 'Unknown Artist') {
                    existing.artist = rs.artist;
                  }
                } else {
                  byId.set(rs.id, rs);
                  songs.push(rs);
                }
              }
            }
          } catch {}
        }

        if (songs.length > 0) {
          if (_radioCache.size >= 120) _radioCache.clear();
          _radioCache.set(videoId, { ts: Date.now(), data: songs });
          return songs;
        }
      }
    } catch (err) {
      // Fallback below for desktop web CORS if running locally with backend
    }

    const isNative = typeof window !== 'undefined' && Boolean(window.AndroidAudio || window.Capacitor?.isNativePlatform?.());
    if (!isNative) {
      try {
        const queryParams = new URLSearchParams({
          seed: videoId,
          title: title || '',
          artist: artist || ''
        });
        const res = await fetch(`/api/recommend?${queryParams.toString()}`, {
          headers: { "ngrok-skip-browser-warning": "69420" }
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) return data;
        }
      } catch {}
    }
    return [];
  })();

  _radioInflight.set(videoId, runPromise);
  try {
    return await runPromise;
  } finally {
    _radioInflight.delete(videoId);
  }
}

/**
 * Real-time search query suggestions
 */
export async function fetchSearchSuggestionsClient(query, options = {}) {
  if (!query || !query.trim()) return [];
  const trimmed = query.trim();
  const key = trimmed.toLowerCase();
  const callerSignal = options?.signal;
  const cached = _suggestCache.get(key);
  if (cached && (Date.now() - cached.ts < 15 * 60 * 1000)) {
    return cached.data;
  }

  const isBrowserWebOnly = typeof window !== 'undefined' &&
    !window.Capacitor?.isNativePlatform?.() &&
    !window.AndroidAudio;

  // On desktop web, try backend /api/suggest first (zero CORS failure)
  if (isBrowserWebOnly) {
    const { signal, cleanup } = createCombinedSignal(callerSignal, 3000);
    try {
      const res = await fetch(`/api/suggest?q=${encodeURIComponent(trimmed)}`, {
        signal,
        headers: { "ngrok-skip-browser-warning": "69420" }
      });
      if (res.ok) {
        const sugs = await res.json();
        if (Array.isArray(sugs) && sugs.length > 0) {
          if (_suggestCache.size >= 200) _suggestCache.clear();
          _suggestCache.set(key, { ts: Date.now(), data: sugs });
          return sugs;
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError' || callerSignal?.aborted) return [];
    } finally {
      cleanup();
    }
  }

  const { signal, cleanup } = createCombinedSignal(callerSignal, 2000);
  try {
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(trimmed)}`;
    const res = await nativeHttpFetch(url, { signal });
    if (res.ok) {
      const data = await res.json();
      const sugs = Array.isArray(data[1]) ? data[1].slice(0, 8) : [];
      if (sugs.length > 0) {
        if (_suggestCache.size >= 200) _suggestCache.clear();
        _suggestCache.set(key, { ts: Date.now(), data: sugs });
      }
      return sugs;
    }
  } catch {
    // Fail silently on suggestion error
  } finally {
    cleanup();
  }
  return [];
}


/**
 * Fetch songs curated for a specific mood/activity
 */
export async function fetchMoodSongsClient(mood) {
  if (!mood) return [];
  const query = `${mood} music hits`;
  try {
    const songs = await searchYouTubeMusic(query);
    return songs || [];
  } catch (err) {
    console.error('fetchMoodSongsClient error:', err);
    return [];
  }
}

/**
 * Fetch top tracks for an artist radio
 */
export async function fetchArtistSongsClient(artist) {
  if (!artist) return [];
  const query = `${artist} top songs`;
  try {
    const songs = await searchYouTubeMusic(query);
    return songs || [];
  } catch (err) {
    console.error('fetchArtistSongsClient error:', err);
    return [];
  }
}

function selectBestAudioUrl(formats, quality = 'high') {
  if (!Array.isArray(formats) || formats.length === 0) return null;
  const audioFormats = formats.filter(
    f => f && f.url && typeof f.mimeType === 'string' && f.mimeType.startsWith('audio/')
  );
  if (audioFormats.length === 0) return null;

  const sorted = [...audioFormats].sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

  if (quality === 'low' || quality === 'standard') {
    const mediumOrLow = sorted.filter(f => (Number(f.bitrate) || 0) <= 105000);
    return (mediumOrLow[0] || sorted[sorted.length - 1]).url;
  }
  if (quality === 'normal' || quality === 'good') {
    const mid = sorted.find(f => (Number(f.bitrate) || 0) <= 170000 && f.mimeType.includes('audio/mp4')) ||
      sorted.find(f => (Number(f.bitrate) || 0) <= 170000);
    return (mid || sorted[0]).url;
  }
  // 'high' or 'lossless': prefer highest bitrate Opus/WebM or AAC/MP4
  return sorted[0].url;
}

let _cachedVisitorData = { id: '', ts: 0 };

async function getYouTubeVisitorData() {
  if (_cachedVisitorData.id && (Date.now() - _cachedVisitorData.ts < 30 * 60 * 1000)) {
    return _cachedVisitorData.id;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => { try { controller.abort(); } catch {} }, 2500);
  try {
    const res = await nativeHttpFetch(YT_INNERTUBE_VISITOR, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'ANDROID_VR',
            clientVersion: '1.65.10',
            hl: 'en',
            gl: 'IN'
          }
        }
      })
    });
    if (res.ok) {
      const data = await res.json();
      const vd = data?.responseContext?.visitorData || '';
      if (vd) {
        _cachedVisitorData = { id: vd, ts: Date.now() };
        return vd;
      }
    }
  } catch {} finally {
    clearTimeout(timer);
  }
  return _cachedVisitorData.id || '';
}

/**
 * Resolves a direct progressive/adaptive CDN audio URL directly via YouTube InnerTube /player
 * Runs on-device using the user's own IP (Zero server load, 1M+ scalable)
 */
export async function fetchDirectYouTubePlayerStreamClient(videoId, quality = 'high') {
  if (!videoId || typeof videoId !== 'string' || videoId.startsWith('jiosaavn:') || videoId.startsWith('local_')) {
    return null;
  }

  const cfg = getDynamicClientConfig();
  syncRemoteClientConfig().catch(() => {});
  const visitorData = await getYouTubeVisitorData();

  const clientAttempts = [
    {
      name: 'ANDROID',
      ua: cfg.androidUserAgent,
      client: {
        clientName: 'ANDROID',
        clientVersion: cfg.androidVersion,
        androidSdkVersion: cfg.androidSdkVersion,
        ...(visitorData ? { visitorData } : {}),
        hl: 'en',
        gl: 'IN'
      }
    },
    {
      name: 'IOS',
      ua: cfg.iosUserAgent,
      client: {
        clientName: 'IOS',
        clientVersion: cfg.iosVersion,
        deviceMake: 'Apple',
        deviceModel: cfg.iosModel,
        osName: 'iPhone',
        osVersion: cfg.iosOsVersion,
        ...(visitorData ? { visitorData } : {}),
        hl: 'en',
        gl: 'IN'
      }
    },
    {
      name: 'ANDROID_VR',
      ua: 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
      client: {
        clientName: 'ANDROID_VR',
        clientVersion: '1.65.10',
        deviceMake: 'Oculus',
        deviceModel: 'Quest 3',
        osName: 'Android',
        osVersion: '12L',
        androidSdkVersion: 32,
        ...(visitorData ? { visitorData } : {}),
        hl: 'en',
        gl: 'IN'
      }
    }
  ];

  for (const attempt of clientAttempts) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await nativeHttpFetch(YT_INNERTUBE_PLAYER, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': attempt.ua,
          ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {})
        },
        body: JSON.stringify({
          context: { client: attempt.client },
          videoId
        })
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (data?.playabilityStatus?.status !== 'OK') continue;

      const sd = data?.streamingData;
      const formats = [
        ...(Array.isArray(sd?.adaptiveFormats) ? sd.adaptiveFormats : []),
        ...(Array.isArray(sd?.formats) ? sd.formats : [])
      ];
      const directUrl = selectBestAudioUrl(formats, quality);
      if (directUrl) {
        return directUrl;
      }
    } catch {
      // Try next InnerTube client
    } finally {
      clearTimeout(timeoutId);
    }
  }
  return null;
}

/**
 * Legacy helper retained for API compatibility; public shared proxy instances are disabled at scale.
 */
export async function fetchDirectAudioStreamClient(_videoId) {
  return null;
}

/**
 * Unified 100% On-Device Direct Audio Resolver (Cache -> InnerTube Player)
 */
export async function resolveDirectAudioUrlClient(videoId, quality = 'high') {
  if (!videoId) return null;
  const cached = getCachedDirectStream(videoId, quality);
  if (cached) return cached;

  const directYtUrl = await fetchDirectYouTubePlayerStreamClient(videoId, quality);
  if (directYtUrl) {
    setCachedDirectStream(videoId, quality, directYtUrl);
    return directYtUrl;
  }

  return null;
}

const ANDROID_MUSIC_CLIENT = {
  clientName: 'ANDROID_MUSIC',
  clientVersion: '7.11.50',
  androidSdkVersion: 34,
  hl: 'en',
  gl: 'IN'
};
const ANDROID_MUSIC_UA = 'com.google.android.apps.youtube.music/7.11.50 (Linux; U; Android 14) gzip';

function extractTimedLyricsArray(browseData) {
  const direct = browseData?.contents?.elementRenderer?.newElement?.type?.componentType?.model?.timedLyricsModel?.lyricsData?.timedLyricsData;
  if (Array.isArray(direct) && direct.length > 0) return direct;

  const sections = browseData?.contents?.sectionListRenderer?.contents || [];
  for (const sec of sections) {
    const nested = sec?.elementRenderer?.newElement?.type?.componentType?.model?.timedLyricsModel?.lyricsData?.timedLyricsData;
    if (Array.isArray(nested) && nested.length > 0) return nested;
  }
  return null;
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)));
}

function normalizeCaptionText(raw) {
  let txt = decodeHtmlEntities(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[(?:music|applause|laughter|cheering|instrumental|singing).*?\]/gi, ' ')
    .replace(/[♪♫]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!txt) return '';
  // Convert SHOUTING CAPS caption lines into natural readable sentence case
  const letters = txt.replace(/[^a-zA-Z]/g, '');
  const upperCount = (txt.match(/[A-Z]/g) || []).length;
  if (letters.length >= 6 && upperCount / letters.length > 0.78) {
    txt = txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase();
    txt = txt.replace(/\bi\b/g, 'I').replace(/\bi'([a-z]+)/g, "I'$1");
  }
  return txt;
}

/**
 * Fetch official/synced lyrics directly on-device via YouTube Music InnerTube (Google CDN scale)
 * Uses ANDROID_MUSIC first so native timedLyricsModel line timestamps are preserved.
 */
export async function fetchYTMusicLyricsClient(videoId) {
  if (!videoId || typeof videoId !== 'string' || videoId.startsWith('local_') || videoId.startsWith('jiosaavn:')) {
    return null;
  }

  const clientAttempts = [
    { context: { client: ANDROID_MUSIC_CLIENT }, ua: ANDROID_MUSIC_UA },
    { context: BROWSER_CONTEXT, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
  ];

  let plainFallback = null;

  for (const attempt of clientAttempts) {
    try {
      const nextRes = await nativeHttpFetch(`${INNERTUBE_API_BASE}/next?prettyPrint=false`, {
        method: 'POST',
        signal: AbortSignal.timeout(6000),
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': attempt.ua
        },
        body: JSON.stringify({
          context: attempt.context,
          videoId
        })
      });
      if (!nextRes.ok) continue;

      const nextData = await nextRes.json();
      const tabs = nextData?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs || [];
      const lyricsTab = tabs.find(t =>
        (t?.tabRenderer?.title || '').toLowerCase() === 'lyrics' &&
        t?.tabRenderer?.endpoint?.browseEndpoint?.browseId
      );
      const browseId = lyricsTab?.tabRenderer?.endpoint?.browseEndpoint?.browseId;
      if (!browseId) continue;

      const browseRes = await nativeHttpFetch(`${INNERTUBE_API_BASE}/browse?prettyPrint=false`, {
        method: 'POST',
        signal: AbortSignal.timeout(6000),
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': attempt.ua
        },
        body: JSON.stringify({
          context: attempt.context,
          browseId
        })
      });
      if (!browseRes.ok) continue;

      const browseData = await browseRes.json();
      const timedData = extractTimedLyricsArray(browseData);
      if (Array.isArray(timedData) && timedData.length > 2) {
        const timedLines = [];
        const plainLines = [];
        for (const entry of timedData) {
          const lineTxt = String(entry?.lyricLine || '').trim();
          const startRaw = entry?.cueRange?.startTimeMilliseconds;
          const endRaw = entry?.cueRange?.endTimeMilliseconds;
          const hasValidStart = startRaw !== undefined && startRaw !== null && Number.isFinite(Number(startRaw));
          if (hasValidStart && lineTxt && !/^[\s♪♫]+$/.test(lineTxt)) {
            const startMs = Math.max(0, Math.round(Number(startRaw)));
            const endMs = endRaw !== undefined && endRaw !== null && Number.isFinite(Number(endRaw))
              ? Math.round(Number(endRaw))
              : 0;
            timedLines.push({
              startTime: String(startMs),
              ...(endMs > startMs ? { endTime: String(endMs) } : {}),
              line: lineTxt
            });
          }
          if (lineTxt && !/^[\s♪♫]+$/.test(lineTxt)) {
            plainLines.push(lineTxt);
          }
        }
        if (timedLines.length >= 3) {
          return { hasTimestamps: true, lyrics: timedLines, source: 'ytmusic_synced' };
        }
        if (!plainFallback && plainLines.length >= 3) {
          plainFallback = { hasTimestamps: false, lyrics: plainLines.join('\n'), source: 'ytmusic' };
        }
      }

      const contents = browseData?.contents?.sectionListRenderer?.contents || [];
      for (const sec of contents) {
        const descRuns = sec?.musicDescriptionShelfRenderer?.description?.runs;
        if (Array.isArray(descRuns) && descRuns.length > 0) {
          const text = descRuns.map(r => r.text || '').join('').trim();
          if (text && text.split('\n').length >= 2 && !plainFallback) {
            plainFallback = { hasTimestamps: false, lyrics: text, source: 'ytmusic' };
          }
        }
      }
    } catch {
      // Try next YouTube Music client context
    }
  }

  return plainFallback;
}

/**
 * Fetch manual (non-ASR) video captions directly from Google CDN as synced lyrics fallback.
 * Ideal for official Music Videos whose intros differ from studio audio tracks.
 */
export async function fetchYouTubeCaptionsLyricsClient(videoId) {
  if (!videoId || typeof videoId !== 'string' || videoId.startsWith('local_') || videoId.startsWith('jiosaavn:')) {
    return null;
  }

  try {
    const cfg = getDynamicClientConfig();
    const res = await nativeHttpFetch(YT_INNERTUBE_PLAYER, {
      method: 'POST',
      signal: AbortSignal.timeout(6000),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': cfg.androidUserAgent
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'ANDROID',
            clientVersion: cfg.androidVersion,
            androidSdkVersion: cfg.androidSdkVersion,
            hl: 'en',
            gl: 'IN'
          }
        },
        videoId
      })
    });
    if (!res.ok) return null;

    const data = await res.json();
    const rawTracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!Array.isArray(rawTracks) || rawTracks.length === 0) return null;

    // Strictly prefer human-timed tracks (never noisy auto-generated ASR captions)
    const manualTracks = rawTracks.filter(c => c && c.baseUrl && c.kind !== 'asr');
    if (manualTracks.length === 0) return null;

    const picked =
      manualTracks.find(c => (c.languageCode || '').toLowerCase().startsWith('en') && !/karaoke/i.test(c.name?.simpleText || c.name?.runs?.[0]?.text || '')) ||
      manualTracks.find(c => (c.languageCode || '').toLowerCase().startsWith('hi')) ||
      manualTracks[0];

    const capRes = await nativeHttpFetch(picked.baseUrl, {
      signal: AbortSignal.timeout(6000),
      headers: { 'User-Agent': cfg.androidUserAgent }
    });
    if (!capRes.ok) return null;
    const xml = await capRes.text();
    if (!xml) return null;

    const parsed = [];
    // YouTube timedtext format="3" uses <p t="ms" d="ms">...</p>
    const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
    let m;
    while ((m = pRegex.exec(xml)) !== null) {
      const attrs = m[1];
      const tMatch = attrs.match(/\bt="(\d+)"/);
      if (!tMatch) continue;
      const startMs = parseInt(tMatch[1], 10);
      const dMatch = attrs.match(/\bd="(\d+)"/);
      const durMs = dMatch ? parseInt(dMatch[1], 10) : 0;
      const line = normalizeCaptionText(m[2]);
      if (line) {
        parsed.push({
          startTime: String(startMs),
          ...(durMs > 300 ? { endTime: String(startMs + durMs) } : {}),
          line
        });
      }
    }

    // Legacy timedtext XML fallback (<text start="sec" dur="sec">...</text>)
    if (parsed.length === 0) {
      const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
      while ((m = textRegex.exec(xml)) !== null) {
        const attrs = m[1];
        const sMatch = attrs.match(/\bstart="([\d.]+)"/);
        if (!sMatch) continue;
        const startMs = Math.round(parseFloat(sMatch[1]) * 1000);
        const dMatch = attrs.match(/\bdur="([\d.]+)"/);
        const durMs = dMatch ? Math.round(parseFloat(dMatch[1]) * 1000) : 0;
        const line = normalizeCaptionText(m[2]);
        if (line) {
          parsed.push({
            startTime: String(startMs),
            ...(durMs > 300 ? { endTime: String(startMs + durMs) } : {}),
            line
          });
        }
      }
    }

    if (parsed.length >= 5) {
      parsed.sort((a, b) => parseInt(a.startTime, 10) - parseInt(b.startTime, 10));
      return { hasTimestamps: true, lyrics: parsed, source: 'yt_captions' };
    }
  } catch {
    // Fallback cleanly to LRCLIB
  }
  return null;
}

export function extractPlaylistIdClient(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return '';
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  const listMatch = trimmed.match(/[?&]list=([A-Za-z0-9_-]+)/);
  if (listMatch) return listMatch[1];

  const browseMatch = trimmed.match(/\/browse\/([A-Za-z0-9_-]+)/);
  if (browseMatch) return browseMatch[1].replace(/^VL/, '');

  return trimmed.replace(/^VL/, '');
}

function collectNodesByKey(obj, targetKey, out = []) {
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    for (const item of obj) collectNodesByKey(item, targetKey, out);
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (k === targetKey && v) out.push(v);
    else if (v && typeof v === 'object') collectNodesByKey(v, targetKey, out);
  }
  return out;
}

function parseYTMusicPlaylistResponse(data, playlistId) {
  const itemNodes = collectNodesByKey(data, 'musicResponsiveListItemRenderer');
  if (itemNodes.length === 0) return null;

  const tracks = [];
  const seen = new Set();

  for (const item of itemNodes) {
    const title = item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map(x => x.text).join('') || '';
    const subtitleRuns = item.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
    const artistRun = subtitleRuns.find(r =>
      r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC') ||
      r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('FEmusic_library_privately_owned_artist')
    );
    const artist = artistRun ? artistRun.text : (subtitleRuns[0]?.text || 'Unknown Artist');

    const vid = item.playlistItemData?.videoId ||
      item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
      item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;

    if (!vid || seen.has(vid)) continue;
    seen.add(vid);

    const thumbs = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || item.thumbnail?.thumbnails || [];
    let art = thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
    if (art && art.startsWith('//')) art = 'https:' + art;

    const fixedDur = item.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.[0]?.text?.trim();
    const subLast = subtitleRuns[subtitleRuns.length - 1]?.text?.trim();
    const durCandidate = (fixedDur && /^\d+:\d+$/.test(fixedDur)) ? fixedDur : ((subLast && /^\d+:\d+$/.test(subLast)) ? subLast : '3:30');
    const duration = durCandidate === '0:00' ? '3:30' : durCandidate;

    tracks.push({
      id: vid,
      title: title || 'Unknown Track',
      artist: artist || 'Unknown Artist',
      art,
      duration,
      genre: 'Playlist'
    });
  }

  if (tracks.length === 0) return null;

  const headerNodes = [
    ...collectNodesByKey(data, 'musicResponsiveHeaderRenderer'),
    ...collectNodesByKey(data, 'musicDetailHeaderRenderer'),
    ...collectNodesByKey(data, 'musicEditablePlaylistDetailHeaderRenderer')
  ];
  const header = headerNodes[0]?.header?.musicDetailHeaderRenderer || headerNodes[0] || {};
  const title = header.title?.runs?.map(r => r.text).join('') || 'YouTube Music Playlist';
  const subtitleText = header.subtitle?.runs?.map(r => r.text).join('') || '';
  const description = header.description?.musicDescriptionShelfRenderer?.description?.runs?.map(r => r.text).join('') ||
    header.description?.runs?.map(r => r.text).join('') || '';
  const hThumbs = header.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    header.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails || [];
  let art = hThumbs.length ? hThumbs[hThumbs.length - 1].url : (tracks[0]?.art || '');
  if (art && art.startsWith('//')) art = 'https:' + art;

  return {
    id: playlistId,
    title,
    description,
    item_count: tracks.length,
    art,
    author: subtitleText.split('•')[0]?.trim() || 'YouTube Music',
    tracks
  };
}

/**
 * Fetches a public, unlisted, or shared YouTube / YouTube Music playlist or album by URL or ID
 * Primary: 100% client-side InnerTube /browse + direct YouTube HTML fallback (Zero Server Needed on Android)
 * Secondary: Desktop browser CORS fallback via /api/playlist if configured
 */
export async function fetchPlaylistClient(playlistIdOrUrl, apiBase = '') {
  if (!playlistIdOrUrl || !playlistIdOrUrl.trim()) return null;
  const playlistId = extractPlaylistIdClient(playlistIdOrUrl);
  if (!playlistId) throw new Error('Invalid playlist URL or ID.');

  // 1. Direct YouTube Music InnerTube /browse (Zero Server)
  const browseIds = playlistId.startsWith('MPRE')
    ? [playlistId]
    : [`VL${playlistId}`, playlistId];

  for (const bid of browseIds) {
    try {
      const res = await nativeHttpFetch(`${INNERTUBE_API_BASE}/browse?prettyPrint=false`, {
        method: 'POST',
        signal: AbortSignal.timeout(6000),
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        },
        body: JSON.stringify({
          context: BROWSER_CONTEXT,
          browseId: bid
        })
      });
      if (res.ok) {
        const data = await res.json();
        const parsed = parseYTMusicPlaylistResponse(data, playlistId);
        if (parsed && parsed.tracks.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Continue to standard YouTube fallback
    }
  }

  // 2. Direct standard YouTube playlist page parse (Zero Server on Android via CapacitorHttp)
  try {
    const targetUrl = playlistIdOrUrl.trim().startsWith('http')
      ? playlistIdOrUrl.trim()
      : `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`;
    const htmlRes = await fetch(targetUrl, {
      signal: AbortSignal.timeout(6000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (htmlRes.ok) {
      const html = await htmlRes.text();
      const match = html.match(/var ytInitialData\s*=\s*(\{.*?\});<\/script>/s);
      if (match && match[1]) {
        const initData = JSON.parse(match[1]);
        const videoNodes = collectNodesByKey(initData, 'playlistVideoRenderer');
        if (videoNodes.length > 0) {
          const tracks = [];
          const seen = new Set();
          for (const v of videoNodes.slice(0, 100)) {
            const vid = v.videoId;
            if (!vid || seen.has(vid)) continue;
            seen.add(vid);
            const title = v.title?.runs?.map(r => r.text).join('') || 'Unknown Track';
            const artist = v.shortBylineText?.runs?.[0]?.text || 'YouTube';
            const durText = v.lengthText?.simpleText || '3:30';
            const thumbs = v.thumbnail?.thumbnails || [];
            const art = thumbs.length ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
            tracks.push({
              id: vid,
              title,
              artist,
              art,
              duration: durText === '0:00' ? '3:30' : durText,
              genre: 'Playlist'
            });
          }
          if (tracks.length > 0) {
            const metaTitle = initData?.metadata?.playlistMetadataRenderer?.title || 'YouTube Playlist';
            return {
              id: playlistId,
              title: metaTitle,
              description: '',
              item_count: tracks.length,
              art: tracks[0]?.art || '',
              author: 'YouTube',
              tracks
            };
          }
        }
      }
    }
  } catch {
    // Continue to backend fallback (for desktop browser CORS)
  }

  // 3. Desktop browser CORS fallback via backend if available (strictly skipped on native Android)
  const isNative = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.() || window.AndroidAudio);
  const base = apiBase || '';
  const isDeadLocalhost = isNative || !base || base.includes('localhost') || base.includes('127.0.0.1');
  if (!isNative && !isDeadLocalhost) {
    const url = `${base}/api/playlist?id=${encodeURIComponent(playlistIdOrUrl.trim())}&limit=100`;
    const res = await fetch(url, {
      headers: {
        'ngrok-skip-browser-warning': '69420'
      }
    });
    if (res.ok) {
      return await res.json();
    }
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Failed to fetch playlist (HTTP ${res.status})`);
  }

  throw new Error('Could not load playlist. Make sure the playlist is Public or Unlisted.');
}



