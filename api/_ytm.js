import {
  parseYtmSearchResponse,
  parseYtmNextResponse,
} from '../src/utils/ytmShared.js';

const INNERTUBE_API_BASE = 'https://music.youtube.com/youtubei/v1';

const BROWSER_CONTEXT = {
  client: {
    clientName: 'WEB_REMIX',
    clientVersion: '1.20240415.01.00',
    hl: 'en',
    gl: 'IN'
  }
};

const YTM_HEADERS = {
  'Content-Type': 'application/json',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Origin': 'https://music.youtube.com',
  'Referer': 'https://music.youtube.com/'
};

const _YTM_CACHE = new Map();
const _YTM_INFLIGHT = new Map();
const YTM_CACHE_MAX = 300;
const YTM_CACHE_TTL_MS = 5 * 60 * 1000;

async function _withYtmCache(cacheKey, loader) {
  const cached = _YTM_CACHE.get(cacheKey);
  if (cached && (Date.now() - cached.ts) < YTM_CACHE_TTL_MS) {
    _YTM_CACHE.delete(cacheKey);
    _YTM_CACHE.set(cacheKey, cached);
    return cached.data;
  }
  if (_YTM_INFLIGHT.has(cacheKey)) {
    return _YTM_INFLIGHT.get(cacheKey);
  }
  const promise = (async () => {
    try {
      const data = await loader();
      if (Array.isArray(data) && data.length > 0) {
        if (_YTM_CACHE.size >= YTM_CACHE_MAX) {
          const oldest = _YTM_CACHE.keys().next().value;
          if (oldest) _YTM_CACHE.delete(oldest);
        }
        _YTM_CACHE.set(cacheKey, { data, ts: Date.now() });
      }
      return data;
    } finally {
      _YTM_INFLIGHT.delete(cacheKey);
    }
  })();
  _YTM_INFLIGHT.set(cacheKey, promise);
  return promise;
}

export async function searchYtmSongs(query) {
  const normalized = String(query || '').trim().toLowerCase();
  if (!normalized) return [];
  return _withYtmCache(`search:${normalized}`, () => _fetchYtmSearchSongs(normalized));
}

async function _fetchYtmSearchSongs(query) {
  const res = await fetch(`${INNERTUBE_API_BASE}/search?prettyPrint=false`, {
    method: 'POST',
    headers: YTM_HEADERS,
    signal: AbortSignal.timeout(4500),
    body: JSON.stringify({
      context: BROWSER_CONTEXT,
      query,
      params: 'EgWKAQIIAWoMEA4QChADEAQQCRAF'
    })
  });
  if (!res.ok) return [];
  const data = await res.json();
  return parseYtmSearchResponse(data, 35);
}

export async function recommendYtmSongs(seedVideoId) {
  const cleanId = String(seedVideoId || '').trim();
  if (!cleanId) return [];
  return _withYtmCache(`rec:${cleanId}`, () => _fetchYtmRecommendSongs(cleanId));
}

async function _fetchYtmRecommendSongs(seedVideoId) {
  const res = await fetch(`${INNERTUBE_API_BASE}/next?prettyPrint=false`, {
    method: 'POST',
    headers: YTM_HEADERS,
    signal: AbortSignal.timeout(4500),
    body: JSON.stringify({
      context: BROWSER_CONTEXT,
      videoId: seedVideoId,
      playlistId: `RDAMVM${seedVideoId}`,
      isAudioOnly: true
    })
  });
  if (!res.ok) return [];
  const data = await res.json();
  return parseYtmNextResponse(data, seedVideoId, 40);
}
