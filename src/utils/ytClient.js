// src/utils/ytClient.js
// Standalone direct client for YouTube Music InnerTube API (Zero Server Needed)
import { nativeHttpFetch } from './nativeBridge.js';
import { isPodcastOrNonMusic, isPodcastBrowseId, filterMusicOnly } from './nonMusicFilter.js';
import { initDB } from './db.js';

const INNERTUBE_API_BASE = 'https://music.youtube.com/youtubei/v1';
const YT_INNERTUBE_PLAYER = 'https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false';
const YT_INNERTUBE_VISITOR = 'https://youtubei.googleapis.com/youtubei/v1/visitor_id?prettyPrint=false';
const REMOTE_CONFIG_STORAGE_KEY = 'sonicview_remote_client_config';

const DEFAULT_CLIENT_CONFIG = {
  visionOsVersion: '1.04',
  visionOsModel: 'RealityDevice17,1',
  visionOsOsVersion: '26.6.0.23O770',
  visionOsUserAgent: 'com.google.visionos.youtube/1.04(RealityDevice17,1; U; CPU visionOS 26_6_0 like Mac OS X; en_IN)',
  webRemixVersion: '1.20260401.01.00',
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
    if (cached.updatedAt && cached.visionOsVersion && (Date.now() - cached.updatedAt < 12 * 3600 * 1000)) return;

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
    clientVersion: '1.20260401.01.00',
    hl: 'en',
    gl: 'IN'
  }
};

const FORBIDDEN_KEYWORDS = [
  'mix', 'remix', 'dholki', 'dj', 'mashup', 'mixtape', 'megamix', 'lofi', 'lo-fi', 'slowed', 'reverb',
  'karaoke', 'instrumental', 'ringtone', 'status', 'cover', 'chipmunk', 'satsang',
  'bass boosted', '8d audio', '8d', 'nightcore', 'sped up', 'speed up', 'reaction',
  'parody', 'remake', 'dance mix', 'club mix', 'dj mix', 'jhankar', 'electro',
  'non stop', 'non-stop', 'unplugged', 'acoustic cover',
  'string quartet', 'quartet', 'all stars', 'tribute', 'lullaby', '8-bit',
  'music box', 'piano cover', 'cover band', 'originally performed', 'made famous'
];

const SHORT_WORD_FORBIDDEN = new Set(['mix', 'dj', '8d', 'cover', 'remix', 'lofi', 'live']);
const EXPLICIT_VARIANT_TOKENS = ['slowed', 'reverb', 'remix', 'lofi', 'lo-fi', 'mashup', 'mixtape', 'cover', 'karaoke', 'instrumental', '8d', 'sped up', 'speed up', 'unplugged', 'live', ' x ', 'extended'];
const MASHUP_TITLE_REGEX = /\S+\s+x\s+\S+/i;
const VARIANT_EDITION_REGEX = /\((?:[^)]*\b(?:live|acoustic|concert|tour|session|sessions|unplugged|tiny desk|victoria'?s secret|vmas|amas|grammys|snl|bbmas|festival|coachella|lollapalooza|glastonbury|performance|rehearsal|soundcheck|medley|karaoke|instrumental|sped up|speed up|slowed|reverb|lofi|lo-fi|remix|nightcore|8d|extended|edit|cover|tribute|remake)\b[^)]*)\)|\[(?:[^\]]*\b(?:live|acoustic|concert|tour|session|sessions|unplugged|remix|slowed|reverb|lofi|lo-fi|cover|karaoke|instrumental|8d|extended|edit)\b[^\]]*)\]|\b(?:live\s+(?:at|from|in|on|performance)\b|official\s+live|extended\s+mix|8d\s+audio)\b/i;

function hasVariantIntent(qClean) {
  return EXPLICIT_VARIANT_TOKENS.some(tok => qClean.includes(tok));
}

function normSongKey(title, artist, keepVariantParen = false) {
  const baseTitle = keepVariantParen ? (title || '') : (title || '').replace(/\(.*?\)|\[.*?\]/g, '');
  const t = baseTitle.toLowerCase().replace(/[^a-z0-9]/g, '');
  const a = extractPrimaryArtistKey(artist).replace(/[^a-z0-9]/g, '');
  return t ? `${t}::${a}` : '';
}

function isForbiddenResult(titleLower, artistLower, qClean, extraMeta = '', duration = 0) {
  if (isPodcastOrNonMusic(titleLower, artistLower, { extraMeta, duration, checkDuration: duration > 0 })) {
    return true;
  }
  const doc = `${titleLower} ${artistLower}`;
  if (MASHUP_TITLE_REGEX.test(titleLower) && !qClean.includes(' x ') && !qClean.includes('mashup')) {
    return true;
  }
  return FORBIDDEN_KEYWORDS.some(k => {
    if (qClean.includes(k)) return false;
    if (SHORT_WORD_FORBIDDEN.has(k)) {
      const re = new RegExp(`\\b${k}\\b`, 'i');
      return re.test(doc);
    }
    return doc.includes(k);
  });
}

function parseTrackViewCount(track) {
  if (!track) return 0;
  if (track.view_count) return Number(track.view_count) || 0;
  const raw = track.views || '';
  if (raw) {
    const clean = String(raw).toLowerCase().replace(/(views?|plays?)/g, '').replace(/,/g, '').trim();
    if (clean.includes('b')) return (parseFloat(clean) || 0) * 1e9;
    if (clean.includes('m')) return (parseFloat(clean) || 0) * 1e6;
    if (clean.includes('k')) return (parseFloat(clean) || 0) * 1e3;
    return parseFloat(clean) || 0;
  }
  const subtitle = (track.rawSubtitle || '').toLowerCase();
  const viewMatch = subtitle.match(/([\d.]+)\s*([kmb])\s*(views?|plays?)/i);
  if (viewMatch) {
    const num = parseFloat(viewMatch[1]) || 0;
    const unit = viewMatch[2].toLowerCase();
    const mult = unit === 'b' ? 1e9 : unit === 'm' ? 1e6 : 1e3;
    return num * mult;
  }
  return 0;
}

function extractPrimaryArtistKey(artistStr) {
  if (!artistStr) return '';
  return artistStr.split(/[,&/|×]|feat\.|ft\./i)[0].trim().toLowerCase();
}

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

// Bounded 15-minute search, suggest & radio caches (hydrated from IndexedDB kv_store on startup)
const _searchCache = new Map();
const _suggestCache = new Map();
const _releaseYearCache = new Map();
const _radioCache = new Map();
const _radioInflight = new Map();

const PERSIST_CACHE_TTL_MS = 15 * 60 * 1000;
const _persistTimers = new Map();

const _hydrateMap = (targetMap, entries, requireFreshTs = true) => {
  if (!Array.isArray(entries)) return;
  const now = Date.now();
  for (const pair of entries) {
    if (!Array.isArray(pair) || pair.length !== 2) continue;
    const [k, v] = pair;
    if (!k || v == null || targetMap.has(k)) continue;
    if (requireFreshTs && (!v.ts || now - v.ts > PERSIST_CACHE_TTL_MS)) continue;
    targetMap.set(k, v);
  }
};

const _schedulePersistCache = (storeKey, map, maxEntries = 100) => {
  if (typeof indexedDB === 'undefined') return;
  if (_persistTimers.has(storeKey)) return;
  const timer = setTimeout(() => {
    _persistTimers.delete(storeKey);
    try {
      const entries = Array.from(map.entries()).slice(-maxEntries);
      initDB()
        .then((db) => {
          const tx = db.transaction('kv_store', 'readwrite');
          tx.objectStore('kv_store').put({ key: storeKey, value: entries, updatedAt: Date.now() });
        })
        .catch(() => {});
    } catch {
      // Non-fatal persistence failure
    }
  }, 800);
  _persistTimers.set(storeKey, timer);
};

// Non-blocking startup hydration from existing IndexedDB kv_store (zero schema change)
if (typeof indexedDB !== 'undefined') {
  initDB()
    .then((db) => {
      const tx = db.transaction('kv_store', 'readonly');
      const store = tx.objectStore('kv_store');
      const readKey = (k, cb) => {
        const req = store.get(k);
        req.onsuccess = () => cb(req.result?.value);
      };
      readKey('yt_cache_search', (v) => _hydrateMap(_searchCache, v, true));
      readKey('yt_cache_suggest', (v) => _hydrateMap(_suggestCache, v, true));
      readKey('yt_cache_radio', (v) => _hydrateMap(_radioCache, v, true));
      readKey('yt_cache_year', (v) => _hydrateMap(_releaseYearCache, v, false));
    })
    .catch(() => {});
}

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
 * Spotify / YT Music Level Ranking Engine (V4)
 * 1. Exact & Phrase-Order Title/Artist Relevance
 * 2. Popularity & Relative Knockoff Suppression vs Top Hit
 * 3. Retrieval Confidence + Official Artist Authority
 */
export function scoreTrackPopularity(track, query, ytIndex = 0, expandedQuery = '', maxViewsInBatch = 0) {
  const qLower = (query || '').toLowerCase().trim();
  const expLower = (expandedQuery || '').toLowerCase().trim();
  const title = (track.title || '').toLowerCase().trim();
  const titleClean = title.replace(/\(.*?\)|\[.*?\]/g, '').replace(/\s+/g, ' ').trim();
  const artist = (track.artist || '').toLowerCase().trim();
  const subtitle = (track.rawSubtitle || '').toLowerCase();
  const coreStr = `${title} ${artist}`.trim();

  const variantWanted = hasVariantIntent(qLower);
  const isUnwantedVariant = !variantWanted && VARIANT_EDITION_REGEX.test(title);

  const qTokens = cleanTokens(qLower);
  const expTokens = expLower ? cleanTokens(expLower) : [];
  const coreTokens = cleanTokens(coreStr);
  const subTokens = cleanTokens(subtitle);
  const titleTokens = cleanTokens(titleClean || title);

  const relCore = tokenSimilarity(qTokens, coreTokens);
  const relTitle = tokenSimilarity(qTokens, titleTokens);
  const relArtist = tokenSimilarity(qTokens, cleanTokens(artist));
  const relSub = tokenSimilarity(qTokens, subTokens);
  const relExp = expTokens.length > 0 ? tokenSimilarity(expTokens, coreTokens) : 0.0;
  const bestCoreRel = Math.max(relCore, relExp * 0.94);
  // Prevent album-name-only matches in rawSubtitle from impersonating direct title hits
  const effectiveRel = bestCoreRel > 0.25 ? bestCoreRel : Math.max(bestCoreRel, relSub * 0.38);

  let score = 0.0;

  // 1. Exact Phrase & Contiguous Match Hierarchy (studio tracks earn full exact-title credit; live/variant uploads do not)
  if (!isUnwantedVariant) {
    if (titleClean === qLower || title === qLower) {
      score += 260.0;
    } else if (titleClean.startsWith(qLower) || title.startsWith(qLower)) {
      score += 245.0;
    } else if (artist === qLower || artist.startsWith(qLower)) {
      score += 235.0;
    } else if (expLower && (titleClean === expLower || titleClean.startsWith(expLower))) {
      score += 225.0;
    } else if (titleClean.includes(qLower) || title.includes(qLower)) {
      score += 205.0;
    } else if (expLower && title.includes(expLower)) {
      score += 180.0;
    }
  } else {
    // Heavily demote unintended live concerts / acoustics / edits so official studio tracks always rank #1
    score -= 550.0;
  }

  // 2. Token + Phrase Similarity
  score += effectiveRel * 220.0;
  score += relTitle * 55.0;
  score += relArtist * 45.0;

  const totalViews = parseTrackViewCount(track);
  const isVerifiedAliasTopResult =
    !isUnwantedVariant &&
    ((track._isTopCard && !isForbiddenResult(title, artist, qLower)) ||
      (ytIndex === 0 && totalViews >= 5_000_000));

  // 3. Heavy suppression for weak partial/unrelated filler, while respecting YouTube Top Card & #0 mega-hits
  if (!isVerifiedAliasTopResult) {
    if (qTokens.length >= 2 && bestCoreRel < 0.45 && effectiveRel < 0.45) {
      score -= 340.0;
    } else if (qTokens.length === 1 && qTokens[0].length >= 3 && effectiveRel < 0.55) {
      score -= 240.0;
    }
  }

  if (track._isTopCard && !isUnwantedVariant) {
    score += 110.0;
  }
  // Prefer official Songs-tab studio tracks over Video / ALL-tab uploads when both match well
  if (!track._isVideoCard && !isUnwantedVariant) {
    score += 75.0;
  }
  if (track._fromSongsTab && !isUnwantedVariant) {
    if (track._songsTabIdx === 0 && (relTitle >= 0.7 || bestCoreRel >= 0.65)) {
      score += 140.0;
    } else if (track._songsTabIdx <= 2 && relTitle >= 0.85) {
      score += 45.0;
    }
    if (relTitle >= 0.85 && FAMOUS_ARTISTS.some(fa => artist.includes(fa))) {
      score += 90.0;
    }
  }

  // 4. Play/View Dominance + Relative Knockoff Cover Suppression
  if (totalViews > 0 && !isUnwantedVariant) {
    score += Math.log10(Math.max(10, totalViews)) * 30.0;
    if (totalViews < 5000) score -= 130.0;
    // Penalize low-play copycats/covers trying to match a massive hit title verbatim
    if (maxViewsInBatch >= 5_000_000 && totalViews < maxViewsInBatch * 0.005 && relArtist < 0.5) {
      score -= 170.0;
    } else if (maxViewsInBatch >= 20_000_000 && totalViews < maxViewsInBatch * 0.05 && totalViews < 3_000_000 && !track._isTopCard) {
      score -= 75.0;
    }
  } else if (totalViews <= 0 && !track._fromSongsTab && !track._isTopCard) {
    score -= 30.0;
  }

  // 5. Official Record Label & Established Artist Authority
  const officialLabels = [
    't-series', 'sony music', 'yrf', 'zee music', 'tips', 'saregama',
    'speed records', 'geet mp3', 'desi music factory', 'white hill',
    'vevo', 'warner', 'universal music', 'atlantic', 'columbia',
    'interscope', 'def jam', 'republic records', 'emi', 'topic',
    'svf', 'hoichoi', 'windows'
  ];
  if (officialLabels.some(label => artist.includes(label) || subtitle.includes(label))) {
    score += 30.0;
  }
  if (FAMOUS_ARTISTS.some(fa => artist.includes(fa))) {
    score += 45.0;
  } else if (track._isVideoCard && /^[^-]{2,40}\s+-\s+.+$/.test(title) && !officialLabels.some(l => artist.includes(l))) {
    // Demote third-party "Artist - Song" lyric/re-upload channels (e.g. Pizza Music, 7clouds) below official artist catalog
    score -= 180.0;
  }

  // 6. Sanity duration check (penalize snippets <70s or megamixes >11m)
  if (track.duration) {
    const parts = track.duration.split(':').map(Number);
    if (parts.length === 2) {
      const sec = parts[0] * 60 + parts[1];
      if (sec < 70) score -= 110;
      else if (sec > 660) score -= 90;
    }
  }

  // 7. Google / YouTube Music Retrieval Confidence
  score += Math.max(0, (20 - ytIndex) * 5.0);

  return score;
}

function parseInnerTubeSearchItems(data, qClean, rawIdxStart = 0, options = {}) {
  const fromAllTab = Boolean(options?.fromAllTab);
  const secList = data.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  const songs = [];
  let rawIdx = rawIdxStart;

  for (const s of secList) {
    let cardFallbackArtist = '';
    if (s.musicCardShelfRenderer) {
      const mc = s.musicCardShelfRenderer;
      const mcTitle = (mc.title?.runs || []).map(r => r.text || '').join('').trim();
      const subRuns = mc.subtitle?.runs || [];
      const subtitle = subRuns.map(r => r.text || '').join('');
      const vid = mc.onTap?.watchEndpoint?.videoId ||
        mc.title?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;

      if (!vid && /^artist\b/i.test(subtitle.trim()) && mcTitle) {
        cardFallbackArtist = mcTitle;
      }

      if (vid) {
        const artistRun = subRuns.find(r =>
          r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC') ||
          r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('FEmusic_library_privately_owned_artist')
        );
        const artist = artistRun ? artistRun.text : (subRuns.find(r => r.text && !/^(song|video|artist|album|playlist|•|\s|\d+:\d+|[\d.]+\s*[kmb]?\s*(views?|plays?))$/i.test(r.text.trim()))?.text || 'Unknown Artist');
        const durRun = subRuns.find(r => /^\d+:\d+$/.test((r.text || '').trim()));
        const viewMatch = subtitle.match(/([\d.]+)\s*([kmb])\s*(views?|plays?)/i);
        const viewsStr = viewMatch ? `${viewMatch[1]}${viewMatch[2].toUpperCase()}` : '';
        const yearMatch = subtitle.match(/\b(19\d{2}|20\d{2})\b/);
        const mcThumbs = mc.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || mc.thumbnail?.thumbnails || [];
        let mcArt = mcThumbs.length ? mcThumbs[mcThumbs.length - 1].url : '';
        if (mcArt && mcArt.startsWith('//')) mcArt = 'https:' + mcArt;
        if (!mcArt) mcArt = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

        if (mcTitle && !isForbiddenResult(mcTitle.toLowerCase(), artist.toLowerCase(), qClean)) {
          songs.push({
            id: vid,
            title: mcTitle,
            artist,
            art: mcArt,
            duration: durRun ? durRun.text.trim() : '3:30',
            genre: 'Pop',
            year: yearMatch ? yearMatch[1] : '',
            views: viewsStr,
            rawSubtitle: subtitle,
            _isTopCard: true,
            _fromSongsTab: !fromAllTab,
            _songsTabIdx: !fromAllTab ? rawIdx : 99,
            _isVideoCard: /\bvideo\b/i.test(subtitle),
            _ytIdx: rawIdx++
          });
        }
      }
    }

    const isCardSection = Boolean(s.musicCardShelfRenderer);
    const shelfItems = s.musicCardShelfRenderer?.contents || s.musicShelfRenderer?.contents || s.itemSectionRenderer?.contents || [];
    const listItems = shelfItems.length > 0 ? shelfItems : [s];

    for (const node of listItems) {
      const item = node?.musicResponsiveListItemRenderer;
      if (!item) continue;

      const title = item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map(x => x.text).join('') || '';
      const subtitleRuns = item.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
      const subtitle = subtitleRuns.map(x => x.text).join('');
      const col2Text = item.flexColumns?.[2]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map(x => x.text).join('') || '';
      const combinedMeta = col2Text ? `${subtitle} • ${col2Text}` : subtitle;

      const isVideoItem = /^video\b|\bvideo\s*•/i.test(subtitle.trim());
      const isSongItem = /^song\b|\bsong\s*•/i.test(subtitle.trim());
      if (fromAllTab && !isCardSection && !isSongItem && !isVideoItem) continue;
      const hasViewMeta = /\b(views?|plays?)\b/i.test(subtitle);

      const viewMatch = combinedMeta.match(/([\d\.]+)\s*([kmb])\s*(views?|plays?)/i);
      const viewsStr = viewMatch ? `${viewMatch[1]}${viewMatch[2].toUpperCase()}` : '';

      const artistRun = subtitleRuns.find(r =>
        r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC') ||
        r.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('FEmusic_library_privately_owned_artist')
      );
      let artist = artistRun ? artistRun.text : (subtitleRuns[0]?.text || 'Unknown Artist');
      if ((!artistRun && /^(song|video|album|playlist|episode)$/i.test(artist.trim())) && cardFallbackArtist) {
        artist = cardFallbackArtist;
      }

      const vid = item.playlistItemData?.videoId ||
        item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
        item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;

      if (!vid) continue;
      if (fromAllTab && !isCardSection && !isSongItem && parseTrackViewCount({ views: viewsStr, rawSubtitle: combinedMeta }) < 5_000_000) {
        continue;
      }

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

      const itemBrowseId = item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';
      if (isPodcastBrowseId(itemBrowseId)) continue;
      if (isForbiddenResult(titleLower, artistLower, qClean, combinedMeta, duration)) continue;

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
        _fromSongsTab: !fromAllTab,
        _songsTabIdx: !fromAllTab ? rawIdx : 99,
        _isVideoCard: Boolean(fromAllTab && !isSongItem && (isVideoItem || hasViewMeta)),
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
      _schedulePersistCache('yt_cache_year', _releaseYearCache, 250);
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
      const variantMode = hasVariantIntent(qClean);
      const fetchInnerTubeSongs = async (searchText, rawIdxStart = 0, useSongsTab = true) => {
        const { signal, cleanup } = createCombinedSignal(callerSignal, 6000);
        try {
          const searchBody = {
            context: BROWSER_CONTEXT,
            query: searchText
          };
          // Omit restrictive Songs filter when fetching Unfiltered Top Result Card or explicit remix/slowed edits
          if (useSongsTab && !variantMode) {
            searchBody.params = 'EgWKAQIIAWoMEA4QChADEAQQCRAF'; // Filter: Songs
          }
          const res = await nativeHttpFetch(`${INNERTUBE_API_BASE}/search?prettyPrint=false`, {
            method: 'POST',
            signal,
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            },
            body: JSON.stringify(searchBody)
          });
          if (!res.ok) return [];
          const data = await res.json();
          return parseInnerTubeSearchItems(data, qClean, rawIdxStart, { fromAllTab: !useSongsTab });
        } finally {
          cleanup();
        }
      };

      const shouldExpand = qClean.length >= 2 && qClean.split(/\s+/).length <= 2 && qClean.length <= 16;

      // Launch Songs Tab, Unfiltered Top Result Card, and Prefix Expansion concurrently
      const primaryPromise = fetchInnerTubeSongs(trimmed, 0, true);
      const topCardPromise = (!variantMode && !options?.skipRelated)
        ? fetchInnerTubeSongs(trimmed, 0, false).catch(() => [])
        : Promise.resolve([]);
      let expandedQ = '';
      const expPromise = shouldExpand
        ? fetchSearchSuggestionsClient(trimmed, { signal: callerSignal })
            .catch(() => [])
            .then(sugs => {
              for (const s of (sugs || [])) {
                const cleaned = cleanSuggestionPhrase(s);
                const lower = cleaned.toLowerCase();
                if (
                  cleaned &&
                  lower !== qClean &&
                  lower.startsWith(qClean) &&
                  !isForbiddenResult(lower, '', qClean) &&
                  !/\b(maa|pravah|jalsha|utsav|vijay|serial|episode|natok|news|sports|tv)\b/i.test(lower)
                ) {
                  expandedQ = cleaned;
                  break;
                }
              }
              return expandedQ ? fetchInnerTubeSongs(expandedQ, 12, true).catch(() => []) : [];
            })
        : Promise.resolve([]);

      const [primarySongs, topCardSongs, expSongs] = await Promise.all([primaryPromise, topCardPromise, expPromise]);

      // Merge by videoId so matching Songs-tab entries retain play counts & studio-audio priority while inheriting _isTopCard
      const byId = new Map();
      for (const s of [...(primarySongs || []), ...(topCardSongs || []), ...(expSongs || [])]) {
        if (!s?.id) continue;
        const existing = byId.get(s.id);
        if (!existing) {
          byId.set(s.id, { ...s });
        } else {
          const mergedFromSongs = Boolean(existing._fromSongsTab || s._fromSongsTab);
          byId.set(s.id, {
            ...existing,
            _isTopCard: Boolean(existing._isTopCard || s._isTopCard),
            _fromSongsTab: mergedFromSongs,
            _songsTabIdx: Math.min(existing._songsTabIdx ?? 99, s._songsTabIdx ?? 99),
            _isVideoCard: mergedFromSongs ? false : Boolean(existing._isVideoCard && s._isVideoCard),
            views: existing.views || s.views,
            year: existing.year || s.year,
            rawSubtitle: (existing.rawSubtitle?.length || 0) >= (s.rawSubtitle?.length || 0) ? existing.rawSubtitle : s.rawSubtitle,
            _ytIdx: Math.min(existing._ytIdx ?? 20, s._ytIdx ?? 20)
          });
        }
      }
      let songs = Array.from(byId.values());

      const maxViews = Math.max(0, ...songs.map(s => parseTrackViewCount(s)));
      const scored = songs.map(s => ({
        track: s,
        score: scoreTrackPopularity(s, trimmed, s._ytIdx ?? 12, expandedQ, maxViews)
      }));
      scored.sort((a, b) => b.score - a.score);

      const topEntry = scored[0];
      const topHit = topEntry?.track;
      let finalList = scored.map(x => x.track);

      // Spotify-Level Indexing: when searching a specific song, place Top Hit(s) first,
      // followed immediately by clean collaborative Related hits (not low-play copycat covers).
      const topPrimaryArtist = topHit ? extractPrimaryArtistKey(topHit.artist) : '';
      const qTokens = cleanTokens(qClean);
      const artistMatchedInTop = scored.slice(0, 6).filter(x =>
        tokenSimilarity(qTokens, cleanTokens(x.track.artist)) >= 0.65
      ).length;
      const isArtistSearch = Boolean(topHit && artistMatchedInTop >= 3 && tokenSimilarity(qTokens, cleanTokens(topHit.artist)) >= 0.65);

      if (topHit && !isArtistSearch && !options?.skipRelated && qClean.length >= 3 && !callerSignal?.aborted) {
        const directHits = [topHit];
        const directIds = new Set([topHit.id]);
        const directKeys = new Set([normSongKey(topHit.title, topHit.artist)].filter(Boolean));
        for (const item of scored.slice(1)) {
          if (directHits.length >= 2) break;
          const t = item.track;
          const songKey = normSongKey(t.title, t.artist);
          if (songKey && directKeys.has(songKey)) continue;
          const samePrimaryArtist = topPrimaryArtist && extractPrimaryArtistKey(t.artist) === topPrimaryArtist;
          const views = parseTrackViewCount(t);
          const strongHit = item.score >= topEntry.score - 110 &&
            (samePrimaryArtist || views >= Math.max(2_000_000, maxViews * 0.04));
          if (strongHit && !directIds.has(t.id)) {
            directIds.add(t.id);
            if (songKey) directKeys.add(songKey);
            directHits.push(t);
          }
        }

        let relatedPool = [];
        try {
          const radioPromise = fetchRadioRecommendationsClient(topHit.id, topHit.title, topHit.artist, { fastMode: true });
          const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve([]), 2800));
          relatedPool = await Promise.race([radioPromise, timeoutPromise]);
        } catch {
          relatedPool = [];
        }

        const cleanRelated = [];
        const usedIds = new Set(directIds);
        const topTitleNorm = topHit.title.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z0-9]/g, '');

        for (const rel of (relatedPool || [])) {
          if (!rel || !rel.id || usedIds.has(rel.id)) continue;
          const rTitle = (rel.title || '').toLowerCase();
          const rArtist = (rel.artist || '').toLowerCase();
          if (isForbiddenResult(rTitle, rArtist, qClean)) continue;
          if (!variantMode && VARIANT_EDITION_REGEX.test(rTitle)) continue;
          const relKey = normSongKey(rel.title, rel.artist);
          if (relKey && directKeys.has(relKey)) continue;
          const rTitleNorm = rTitle.replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z0-9]/g, '');
          if (topTitleNorm.length >= 4 && rTitleNorm === topTitleNorm && extractPrimaryArtistKey(rel.artist) === topPrimaryArtist) continue;
          usedIds.add(rel.id);
          cleanRelated.push(rel);
          if (cleanRelated.length >= 14) break;
        }

        const remainingSearch = scored
          .map(x => x.track)
          .filter(t => {
            if (!t || !t.id || usedIds.has(t.id)) return false;
            const sk = normSongKey(t.title, t.artist);
            return !(sk && directKeys.has(sk));
          });

        finalList = [...directHits, ...cleanRelated, ...remainingSearch];
      }

      // Deduplicate repeated single/soundtrack copies of the exact same song+artist (keeps highest ranked copy)
      const dedupedKeys = new Set();
      const dedupedList = [];
      for (const item of finalList) {
        const sk = normSongKey(item.title, item.artist, variantMode);
        if (sk && dedupedKeys.has(sk)) continue;
        if (sk) dedupedKeys.add(sk);
        dedupedList.push(item);
        if (dedupedList.length >= 35) break;
      }

      songs = dedupedList;

      if (songs.length > 0) {
        songs[0].isTopHit = true;
      }

      if (callerSignal?.aborted) return [];
      if (_searchCache.size >= 200) _searchCache.clear();
      if (songs.length > 0) {
        _searchCache.set(qClean, { ts: Date.now(), data: songs });
        _schedulePersistCache('yt_cache_search', _searchCache, 80);
      }
      return songs;
    } catch (err) {
      if (err?.name === 'AbortError' || callerSignal?.aborted) throw err;
      // Fallback to backend below if available
    }
  }

  // Desktop Web / Fallback: query backend /api/search (skip on native Android where no local /api exists)
  if (!isBrowserWebOnly) return [];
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
          return !isForbiddenResult(t, a, qClean);
        });
        if (cleanData.length > 0) cleanData[0].isTopHit = true;
        if (_searchCache.size >= 200) _searchCache.clear();
        if (cleanData.length > 0) {
          _searchCache.set(qClean, { ts: Date.now(), data: cleanData });
          _schedulePersistCache('yt_cache_search', _searchCache, 80);
        }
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
export async function fetchRadioRecommendationsClient(videoId, title = '', artist = '', options = {}) {
  if (!videoId) return [];
  const fastMode = Boolean(options?.fastMode);

  const cached = _radioCache.get(videoId);
  if (cached && (Date.now() - cached.ts < 15 * 60 * 1000)) {
    return cached.data;
  }
  const inflightKey = fastMode ? `${videoId}:fast` : videoId;
  if (_radioInflight.has(inflightKey)) {
    return _radioInflight.get(inflightKey);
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
            if (isPodcastOrNonMusic(titleText, meta.artist, { extraMeta: meta.rawSubtitle, duration })) {
              continue;
            }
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

        const mergeRelatedTab = async () => {
          if (!relatedBrowseId) return;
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
                if (isPodcastOrNonMusic(rs, '', { checkDuration: true })) continue;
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
        };

        if (fastMode) {
          // Return RDAMVM tracks immediately (~450ms for live search) and enrich full cache passively
          mergeRelatedTab().then(() => {
            if (songs.length > 0) {
              if (_radioCache.size >= 120) _radioCache.clear();
              _radioCache.set(videoId, { ts: Date.now(), data: [...songs] });
              _schedulePersistCache('yt_cache_radio', _radioCache, 60);
            }
          }).catch(() => {});
          if (songs.length > 0) return songs;
        } else {
          await mergeRelatedTab();
        }

        if (songs.length > 0) {
          if (_radioCache.size >= 120) _radioCache.clear();
          _radioCache.set(videoId, { ts: Date.now(), data: songs });
          _schedulePersistCache('yt_cache_radio', _radioCache, 60);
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
          if (Array.isArray(data) && data.length > 0) return filterMusicOnly(data, { checkDuration: true });
        }
      } catch {}
    }
    return [];
  })();

  _radioInflight.set(inflightKey, runPromise);
  try {
    return await runPromise;
  } finally {
    _radioInflight.delete(inflightKey);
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
          _schedulePersistCache('yt_cache_suggest', _suggestCache, 100);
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
        _schedulePersistCache('yt_cache_suggest', _suggestCache, 100);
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

function prioritizeAudioFormats(formats, quality = 'high') {
  if (!Array.isArray(formats) || formats.length === 0) return [];
  const audioFormats = formats.filter(
    f => f && f.url && typeof f.mimeType === 'string' && f.mimeType.startsWith('audio/')
  );
  if (audioFormats.length === 0) return [];

  const sorted = [...audioFormats].sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
  const out = [];
  const pushUnique = (f) => {
    if (f && !out.includes(f)) out.push(f);
  };

  if (quality === 'low' || quality === 'standard') {
    sorted.filter(f => (Number(f.bitrate) || 0) <= 105000).forEach(pushUnique);
    pushUnique(sorted[sorted.length - 1]);
    // Step up to standard AAC/MP4 if low-bitrate itags (139/249/599/600) are 403-gated
    sorted.filter(f => f.mimeType.includes('audio/mp4')).forEach(pushUnique);
  } else if (quality === 'normal' || quality === 'good') {
    sorted.filter(f => (Number(f.bitrate) || 0) <= 170000 && f.mimeType.includes('audio/mp4')).forEach(pushUnique);
    sorted.filter(f => (Number(f.bitrate) || 0) <= 170000).forEach(pushUnique);
    sorted.filter(f => f.mimeType.includes('audio/mp4')).forEach(pushUnique);
  }
  sorted.forEach(pushUnique);
  return out;
}

async function probeClientStreamMidPlayable(url, userAgent, callerSignal) {
  if (typeof window === 'undefined' || typeof window.AndroidAudio?.httpRequestAsync !== 'function') {
    return true;
  }
  if (callerSignal?.aborted) return false;
  const { signal, cleanup } = createCombinedSignal(callerSignal, 3000);
  try {
    const res = await nativeHttpFetch(url, {
      method: 'GET',
      signal,
      headers: {
        'User-Agent': userAgent,
        Range: 'bytes=524288-526335'
      }
    });
    return res.status === 200 || res.status === 206 || res.status === 416;
  } catch {
    return false;
  } finally {
    cleanup();
  }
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
export function getEffectiveAudioQuality(requestedQuality = 'high') {
  try {
    const conn = typeof navigator !== 'undefined'
      ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection)
      : null;
    if (!conn) return requestedQuality;
    if (conn.saveData) return 'low';
    const eff = String(conn.effectiveType || '').toLowerCase();
    const downlink = Number(conn.downlink) || 0;
    if (eff === 'slow-2g' || eff === '2g') return 'low';
    if ((eff === '3g' || (downlink > 0 && downlink < 1.5)) && requestedQuality === 'high') {
      return 'good';
    }
  } catch {
    // Fallback cleanly to user-selected quality if Network Information API is unavailable
  }
  return requestedQuality;
}

export async function fetchDirectYouTubePlayerStreamClient(videoId, quality = 'high') {
  if (!videoId || typeof videoId !== 'string' || videoId.startsWith('jiosaavn:') || videoId.startsWith('local_')) {
    return null;
  }

  const effectiveQuality = getEffectiveAudioQuality(quality);
  const cfg = getDynamicClientConfig();
  syncRemoteClientConfig().catch(() => {});
  const visitorData = await getYouTubeVisitorData();

  const clientAttempts = [
    {
      name: 'VISIONOS',
      endpoint: `https://www.youtube.com/youtubei/v1/player?prettyPrint=false&id=${encodeURIComponent(videoId)}`,
      ua: cfg.visionOsUserAgent,
      extraHeaders: { 'X-Goog-Api-Format-Version': '2' },
      client: {
        clientName: 'VISIONOS',
        clientVersion: cfg.visionOsVersion,
        deviceMake: 'Apple',
        deviceModel: cfg.visionOsModel,
        osName: 'visionOS',
        osVersion: cfg.visionOsOsVersion,
        platform: 'MOBILE',
        ...(visitorData ? { visitorData } : {}),
        hl: 'en',
        gl: 'IN'
      },
      extraBody: { contentCheckOk: true, racyCheckOk: true }
    },
    {
      name: 'ANDROID',
      endpoint: YT_INNERTUBE_PLAYER,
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
      endpoint: YT_INNERTUBE_PLAYER,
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
      endpoint: YT_INNERTUBE_PLAYER,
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

  const runSingleAttempt = async (attempt, controller) => {
    const timeoutId = setTimeout(() => controller.abort(), 2800);
    try {
      const res = await nativeHttpFetch(attempt.endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': attempt.ua,
          ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
          ...(attempt.extraHeaders || {})
        },
        body: JSON.stringify({
          context: { client: attempt.client },
          videoId,
          ...(attempt.extraBody || {})
        })
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.playabilityStatus?.status !== 'OK') return null;

      const sd = data?.streamingData;
      const formats = [
        ...(Array.isArray(sd?.adaptiveFormats) ? sd.adaptiveFormats : []),
        ...(Array.isArray(sd?.formats) ? sd.formats : [])
      ];
      const candidates = prioritizeAudioFormats(formats, effectiveQuality).slice(0, 4);
      if (candidates.length === 0) return null;

      // Probe top 2 format candidates in parallel first for faster cold start
      const topTwo = candidates.slice(0, 2);
      const topHit = await new Promise((resolve) => {
        let pending = topTwo.length;
        let done = false;
        for (const fmt of topTwo) {
          probeClientStreamMidPlayable(fmt.url, attempt.ua, controller.signal)
            .then((ok) => {
              if (!done && ok) {
                done = true;
                resolve(fmt.url);
              }
            })
            .catch(() => {})
            .finally(() => {
              pending--;
              if (!done && pending <= 0) {
                done = true;
                resolve(null);
              }
            });
        }
      });
      if (topHit) return topHit;

      for (const fmt of candidates.slice(2)) {
        if (controller.signal.aborted) return null;
        if (await probeClientStreamMidPlayable(fmt.url, attempt.ua, controller.signal)) {
          return fmt.url;
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeoutId);
    }
  };

  // Staggered hedging: start VISIONOS at 0ms, ANDROID at 350ms, IOS & ANDROID_VR at 900ms; cancel losers on first hit
  const hedgeDelays = [0, 350, 900, 900];
  const controllers = clientAttempts.map(() => new AbortController());
  const timers = [];

  return new Promise((resolve) => {
    let settled = false;
    let remaining = clientAttempts.length;

    const cleanupAll = () => {
      for (const t of timers) clearTimeout(t);
      for (const c of controllers) {
        try { c.abort(); } catch { /* ignore abort errors */ }
      }
    };

    const finish = (url) => {
      if (settled) return;
      if (url) {
        settled = true;
        cleanupAll();
        resolve(url);
      } else {
        remaining--;
        if (remaining <= 0) {
          settled = true;
          cleanupAll();
          resolve(null);
        }
      }
    };

    clientAttempts.forEach((attempt, idx) => {
      const delay = hedgeDelays[idx] ?? 900;
      const launch = () => {
        if (settled) {
          finish(null);
          return;
        }
        runSingleAttempt(attempt, controllers[idx]).then(finish).catch(() => finish(null));
      };
      if (delay === 0) {
        launch();
      } else {
        timers.push(setTimeout(launch, delay));
      }
    });
  });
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
    const plSubtitleText = subtitleRuns.map(x => x.text).join('');
    const plItemBrowseId = item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';

    if (isPodcastBrowseId(plItemBrowseId)) continue;
    if (isPodcastOrNonMusic(title, artist, { extraMeta: plSubtitleText, duration })) continue;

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
            if (isPodcastOrNonMusic(title, artist, { duration: durText })) continue;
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
      const payload = await res.json();
      if (payload && Array.isArray(payload.tracks)) {
        payload.tracks = filterMusicOnly(payload.tracks, { checkDuration: true });
        payload.item_count = payload.tracks.length;
      }
      return payload;
    }
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Failed to fetch playlist (HTTP ${res.status})`);
  }

  throw new Error('Could not load playlist. Make sure the playlist is Public or Unlisted.');
}

const _musicVideosCache = new Map();
const MUSIC_VIDEOS_CACHE_TTL_MS = 30 * 60 * 1000;

function parseDurationSeconds(durText) {
  if (!durText || typeof durText !== 'string') return 0;
  const parts = durText.trim().split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function parseViewCount(text) {
  if (!text || typeof text !== 'string') return 0;
  const m = text.match(/([\d.]+)\s*([KMB])\s*views?/i);
  if (!m) return 0;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num)) return 0;
  const mult = m[2].toUpperCase() === 'B' ? 1e9 : m[2].toUpperCase() === 'M' ? 1e6 : 1e3;
  return Math.round(num * mult);
}

const MUSIC_VIDEOS_STORAGE_KEY = 'sonicview_cached_music_videos_v3';
const MUSIC_VIDEOS_PERSIST_TTL_MS = 6 * 60 * 60 * 1000;

function readPersistedMusicVideosMap(storageKey = MUSIC_VIDEOS_STORAGE_KEY) {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(storageKey);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getCachedMusicVideos(language = 'Mix') {
  const cleanLang = (language || 'Mix').trim().toLowerCase();
  const mem = _musicVideosCache.get(`v3:${cleanLang}`);
  if (mem && Array.isArray(mem.data) && mem.data.length > 0) return mem.data;
  const map = readPersistedMusicVideosMap(MUSIC_VIDEOS_STORAGE_KEY);
  const hit = map?.[cleanLang];
  if (hit && Array.isArray(hit.data) && hit.data.length > 0 && (Date.now() - (hit.ts || 0)) < MUSIC_VIDEOS_PERSIST_TTL_MS) {
    return hit.data;
  }
  // Safe fallback to any previously cached v2 list so upgrades or transient 403s never blank the shelf
  const v2Map = readPersistedMusicVideosMap('sonicview_cached_music_videos_v2');
  const v2Hit = v2Map?.[cleanLang] || v2Map?.english || v2Map?.hindi || Object.values(v2Map || {})[0];
  if (v2Hit && Array.isArray(v2Hit.data) && v2Hit.data.length > 0) {
    return v2Hit.data;
  }
  return [];
}

function persistMusicVideos(cleanLangLower, videos) {
  try {
    if (typeof localStorage === 'undefined' || !Array.isArray(videos) || videos.length === 0) return;
    const map = readPersistedMusicVideosMap();
    map[cleanLangLower] = { ts: Date.now(), data: videos };
    // Keep at most 6 cached languages
    const keys = Object.keys(map);
    if (keys.length > 6) {
      keys.sort((a, b) => (map[a]?.ts || 0) - (map[b]?.ts || 0));
      for (let i = 0; i < keys.length - 6; i++) delete map[keys[i]];
    }
    localStorage.setItem(MUSIC_VIDEOS_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

/**
 * Fetch REAL 16:9 official / major-label music videos from YouTube Music (Videos tab filter).
 * Runs queries in parallel for fast startup, persists in localStorage for instant cold loads,
 * and excludes static Art Tracks, jukeboxes, live streams, vlogs, rhymes, and unofficial uploads.
 */
export async function fetchTrendingMusicVideosClient(language = 'Mix', forceRefresh = false) {
  const cleanLang = (language || 'Mix').trim();
  const langLower = cleanLang.toLowerCase();
  const langKey = `v3:${langLower}`;
  const isEnglish = langLower === 'english';
  const isMix = langLower === 'mix';
  if (!forceRefresh) {
    const cached = _musicVideosCache.get(langKey);
    if (cached && (Date.now() - cached.ts) < MUSIC_VIDEOS_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const querySpecs = isMix
    ? [
        { query: 'Bollywood Hit Video Songs T-Series Sony Zee', bucket: 'indian' },
        { query: 'Top Global Official Music Videos', bucket: 'global' }
      ]
    : isEnglish
      ? [
          { query: 'Top Global Official Music Videos', bucket: 'global' }
        ]
      : langLower === 'hindi'
        ? [
            { query: 'Bollywood Hit Video Songs', bucket: 'indian' },
            { query: 'Arijit Singh Official Video', bucket: 'indian' }
          ]
        : [
            { query: `Top ${cleanLang} Hit Songs Official Music Video`, bucket: 'indian' }
          ];

  const badTitleRe = /\b(jukebox|non[\s-]?stop|mashup|full album|compilation|audio only|lyrical video|lyrics video|playlist|back to back|hour|mins|minutes|1 hour|2 hour|station|lofi|lo-fi|slowed|reverb|mixtape|rhymes|nursery|kids|commercials?|reaction|tutorial|karaoke|instrumental|status|whatsapp|shorts?|episode|ep\s*\d+|live recording|8d audio|cover)\b/i;
  const badChannelRe = /\b(vlogs?|rhymes|kids|lofi|lo-fi|status|reaction|highlights?|clips?|visuals?|muzikvala|limelight|sxycip)\b/i;
  const officialLabelRe = /\b(vevo|t-series|tseries|sony music|zee music|yrf|yash raj|saregama|tips official|speed records|svf|coke studio|windows|surinder|aditya music|lahari|think music|junglee music|universal music|warner music|atlantic records|republic records|interscope|columbia records|rca records|def jam|hybe|bighit|jyp|smtown|yg entertainment|desi music factory|white hill|geet mp3|eros now|shemaroo|pen movies|times music|dharma|vyrl|ishtar|venus|panorama music|hombale|sun tv|asha audio|eskay movies|anand audio|dbeats|mass appeal india)\b/i;

  const minArtistViews = isEnglish ? 10_000_000 : 5_000_000;
  const seen = new Set();
  const tier1 = [];
  const tier2 = [];
  const tier3 = [];

  const settled = [];
  for (let qi = 0; qi < querySpecs.length; qi++) {
    const { query, bucket } = querySpecs[qi];
    if (qi > 0) {
      await new Promise((r) => setTimeout(r, 180));
    }
    try {
      const payload = {
        context: BROWSER_CONTEXT,
        query,
        // YouTube Music "Videos" search filter
        params: 'EgWKAQIQAWoKEAkQBRAKEAMQBA%3D%3D'
      };
      const res = await nativeHttpFetch(`${INNERTUBE_API_BASE}/search?prettyPrint=false`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Origin': 'https://music.youtube.com',
          'Referer': 'https://music.youtube.com/'
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(9000)
      });
      if (!res.ok) {
        settled.push({ status: 'fulfilled', value: { bucket, sections: [] } });
        continue;
      }
      const data = await res.json();
      settled.push({
        status: 'fulfilled',
        value: {
          bucket,
          sections:
            data?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || []
        }
      });
    } catch {
      settled.push({ status: 'fulfilled', value: { bucket, sections: [] } });
    }
  }

  for (const outcome of settled) {
    if (outcome.status !== 'fulfilled' || !Array.isArray(outcome.value?.sections)) continue;
    const bucket = outcome.value.bucket;
    for (const sec of outcome.value.sections) {
      const contents = sec?.musicShelfRenderer?.contents || [];
      for (const item of contents) {
        const mr = item?.musicResponsiveListItemRenderer;
        if (!mr) continue;
        const vid =
          mr?.playlistItemData?.videoId ||
          mr?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
        if (!vid || seen.has(vid)) continue;

        const flex = mr?.flexColumns || [];
        const titleRuns = flex[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const title = titleRuns.map((r) => r?.text || '').join('').trim();
        if (!title || badTitleRe.test(title)) continue;

        const metaRuns = flex[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const rawSub = metaRuns.map((r) => r?.text || '').join('');
        if (isPodcastOrNonMusic(title, '', { extraMeta: rawSub, checkDuration: false })) continue;
        if (/\bwatching\b/i.test(rawSub)) continue;

        const durRun = [...metaRuns].reverse().find((r) => /^\d{1,2}:\d{2}(:\d{2})?$/.test((r?.text || '').trim()));
        const duration = durRun ? durRun.text.trim() : '';
        const secs = parseDurationSeconds(duration);
        // Require individual music video length when duration is reported (1:30 to 8:30)
        if (secs > 0 && (secs < 90 || secs > 510)) continue;

        const thumbs = mr?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const bestThumb = thumbs[thumbs.length - 1];
        // Ensure landscape 16:9 video thumbnail (skip square audio art tracks)
        if (bestThumb?.width && bestThumb?.height && bestThumb.width <= bestThumb.height * 1.15) {
          continue;
        }

        const { artist } = extractBylineArtistAndMeta(metaRuns);
        const channelLabel = rawSub.split('•')[0].trim();
        if (badChannelRe.test(channelLabel) || badChannelRe.test(artist || '')) continue;

        const views = parseViewCount(rawSub);
        const isVerifiedArtist = metaRuns.some(
          (r) =>
            r?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
              ?.browseEndpointContextMusicConfig?.pageType === 'MUSIC_PAGE_TYPE_ARTIST'
        );
        const isOfficialLabel = officialLabelRe.test(channelLabel) || officialLabelRe.test(title);

        const cleanThumb = `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`;
        const entry = {
          id: vid,
          title,
          artist: artist || channelLabel || (bucket === 'indian' ? 'Indian Hit' : 'Global Hit'),
          duration,
          art: bestThumb?.url || cleanThumb,
          thumb: cleanThumb,
          genre: isMix ? (bucket === 'indian' ? 'Indian' : 'Global') : cleanLang,
          isMusicVideo: true,
          _bucket: bucket
        };
        seen.add(vid);
        const bucketMinViews = bucket === 'global' ? 10_000_000 : minArtistViews;
        if ((isVerifiedArtist && views >= bucketMinViews) || (isOfficialLabel && views >= 1_000_000)) {
          tier1.push(entry);
        } else if (isVerifiedArtist && views >= 2_000_000) {
          tier2.push(entry);
        } else if (isVerifiedArtist || isOfficialLabel) {
          tier3.push(entry);
        }
      }
    }
  }

  const rawVideos =
    tier1.length >= 6
      ? tier1
      : tier1.length + tier2.length >= 4
        ? [...tier1, ...tier2]
        : [...tier1, ...tier2, ...tier3];

  const shuffleArr = (arr) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  let videos = [];
  if (isMix) {
    let indian = rawVideos.filter((v) => v._bucket === 'indian');
    let global = rawVideos.filter((v) => v._bucket === 'global');
    if (forceRefresh) {
      indian = shuffleArr(indian);
      global = shuffleArr(global);
    }
    // Interleave Indian hits (majority ~2:1) with Global VEVO hits
    let ii = 0;
    let gi = 0;
    while (videos.length < 14 && (ii < indian.length || gi < global.length)) {
      if (ii < indian.length) videos.push(indian[ii++]);
      if (videos.length < 14 && ii < indian.length) videos.push(indian[ii++]);
      if (videos.length < 14 && gi < global.length) videos.push(global[gi++]);
    }
  } else {
    const pool = forceRefresh ? shuffleArr(rawVideos) : [...rawVideos];
    videos = pool.slice(0, 14);
  }

  if (videos.length > 0) {
    _musicVideosCache.set(langKey, { ts: Date.now(), data: videos });
    persistMusicVideos(langLower, videos);
  }
  return videos;
}




