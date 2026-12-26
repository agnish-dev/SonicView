// Isolated on-device IndexedDB storage for the Advanced Recommendation Engine.
// Kept strictly separate from SonicViewDB so existing storage schema is untouched.

const ADV_DB_NAME = 'SonicViewAdaptiveGraphDB';
const ADV_DB_VERSION = 2;

const STORE_EDGES = 'edges';
const STORE_EVENTS = 'events';
const STORE_FEEDBACK = 'feedback';
const STORE_TRANSITIONS = 'transitions';
const STORE_RESULTS = 'results';

export const EDGE_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours
export const RESULTS_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours (stays locked across restarts)
export const MAX_CACHED_SEEDS = 600;
export const MAX_CACHED_RESULTS = 120;
export const MAX_EVENTS = 1000;
export const MAX_TRANSITIONS = 600;

let _dbPromise = null;

function openAdaptiveDB() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (_dbPromise) return _dbPromise;

  _dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(ADV_DB_NAME, ADV_DB_VERSION);
      req.onerror = () => {
        _dbPromise = null;
        resolve(null);
      };
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_EDGES)) {
          const edges = db.createObjectStore(STORE_EDGES, { keyPath: 'seedId' });
          edges.createIndex('fetchedAt', 'fetchedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_EVENTS)) {
          const events = db.createObjectStore(STORE_EVENTS, { keyPath: 'id', autoIncrement: true });
          events.createIndex('ts', 'ts', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_FEEDBACK)) {
          db.createObjectStore(STORE_FEEDBACK, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_TRANSITIONS)) {
          db.createObjectStore(STORE_TRANSITIONS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_RESULTS)) {
          const results = db.createObjectStore(STORE_RESULTS, { keyPath: 'cacheKey' });
          results.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          _dbPromise = null;
        };
        resolve(db);
      };
    } catch {
      _dbPromise = null;
      resolve(null);
    }
  });

  return _dbPromise;
}

function txPromise(db, storeName, mode, runner) {
  return new Promise((resolve) => {
    if (!db) {
      resolve(null);
      return;
    }
    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = runner(store);
      if (req && typeof req === 'object' && 'onsuccess' in req) {
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } else {
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(null);
      }
    } catch {
      resolve(null);
    }
  });
}

function compactTrack(track) {
  if (!track || !track.id) return null;
  const entry = {
    id: String(track.id),
    title: String(track.title || '').slice(0, 180),
    artist: String(track.artist || '').slice(0, 140),
    art: String(track.art || ''),
    duration: String(track.duration || ''),
  };
  if (track.year) entry.year = String(track.year).slice(0, 12);
  if (track.views) entry.views = String(track.views).slice(0, 40);
  if (track.rawSubtitle) entry.rawSubtitle = String(track.rawSubtitle).slice(0, 180);
  if (track.genre) entry.genre = String(track.genre).slice(0, 40);
  if (typeof track._rdRank === 'number') entry._rdRank = track._rdRank;
  if (typeof track._relRank === 'number') entry._relRank = track._relRank;
  if (track._inBothGraphs) entry._inBothGraphs = true;
  if (track._fromRelated) entry._fromRelated = true;
  return entry;
}

export async function getCachedSeedEdge(seedId, allowStale = false) {
  if (!seedId) return null;
  const db = await openAdaptiveDB();
  const row = await txPromise(db, STORE_EDGES, 'readonly', (s) => s.get(String(seedId)));
  if (!row || !Array.isArray(row.tracks)) return null;
  if (!allowStale && Date.now() - (row.fetchedAt || 0) > EDGE_TTL_MS) {
    return null;
  }
  return row;
}

export async function putCachedSeedEdge(seedId, tracks, meta = {}) {
  if (!seedId || !Array.isArray(tracks) || tracks.length === 0) return false;
  const db = await openAdaptiveDB();
  if (!db) return false;
  const compacted = tracks.slice(0, 60).map(compactTrack).filter(Boolean);
  if (compacted.length === 0) return false;

  const record = {
    seedId: String(seedId),
    tracks: compacted,
    fetchedAt: Date.now(),
    artistKey: String(meta.artistKey || ''),
    language: String(meta.language || 'Universal'),
    category: String(meta.category || 'pop'),
  };
  await txPromise(db, STORE_EDGES, 'readwrite', (s) => s.put(record));

  // Trim LRU when exceeding cap (best-effort async housekeeping)
  trimStoreByTimestamp(db, STORE_EDGES, 'seedId', 'fetchedAt', MAX_CACHED_SEEDS).catch(() => {});
  return true;
}

export async function getAllCachedEdges(limit = 40) {
  const db = await openAdaptiveDB();
  const rows = await txPromise(db, STORE_EDGES, 'readonly', (s) => s.getAll());
  if (!Array.isArray(rows) || rows.length === 0) return [];
  rows.sort((a, b) => (b.fetchedAt || 0) - (a.fetchedAt || 0));
  return rows.slice(0, limit);
}

export async function countCachedEdges() {
  const db = await openAdaptiveDB();
  const count = await txPromise(db, STORE_EDGES, 'readonly', (s) => s.count());
  return typeof count === 'number' ? count : 0;
}

export async function appendAdaptiveEvent(event) {
  if (!event || !event.trackId) return false;
  const db = await openAdaptiveDB();
  if (!db) return false;
  const payload = {
    trackId: String(event.trackId),
    title: String(event.title || '').slice(0, 140),
    artistKey: String(event.artistKey || ''),
    language: String(event.language || 'Universal'),
    category: String(event.category || 'pop'),
    year: Number(event.year) || 0,
    hour: typeof event.hour === 'number' ? event.hour : new Date().getHours(),
    dwellSeconds: Math.max(0, Number(event.dwellSeconds) || 0),
    totalDuration: Math.max(0, Number(event.totalDuration) || 0),
    dwellRatio: Math.max(0, Math.min(1, Number(event.dwellRatio) || 0)),
    completed: Boolean(event.completed),
    skipped: Boolean(event.skipped),
    earlySkip: Boolean(event.earlySkip),
    ts: Number(event.ts) || Date.now(),
  };
  await txPromise(db, STORE_EVENTS, 'readwrite', (s) => s.add(payload));
  trimStoreByTimestamp(db, STORE_EVENTS, 'id', 'ts', MAX_EVENTS).catch(() => {});
  return true;
}

export async function getAllAdaptiveEvents() {
  const db = await openAdaptiveDB();
  const rows = await txPromise(db, STORE_EVENTS, 'readonly', (s) => s.getAll());
  if (!Array.isArray(rows)) return [];
  rows.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return rows;
}

export async function getFeedbackMap() {
  const db = await openAdaptiveDB();
  const rows = await txPromise(db, STORE_FEEDBACK, 'readonly', (s) => s.getAll());
  const map = new Map();
  if (Array.isArray(rows)) {
    for (const r of rows) {
      if (r && r.key) map.set(r.key, r);
    }
  }
  return map;
}

export async function putFeedbackEntry(key, data) {
  if (!key) return false;
  const db = await openAdaptiveDB();
  return Boolean(await txPromise(db, STORE_FEEDBACK, 'readwrite', (s) => s.put({
    key: String(key),
    ...data,
    updatedAt: Date.now(),
  })));
}

export async function deleteFeedbackEntry(key) {
  if (!key) return false;
  const db = await openAdaptiveDB();
  return Boolean(await txPromise(db, STORE_FEEDBACK, 'readwrite', (s) => s.delete(String(key))));
}

export async function incrementTransitionEdge(fromId, toTrack) {
  if (!fromId || !toTrack || !toTrack.id || fromId === toTrack.id) return false;
  const db = await openAdaptiveDB();
  if (!db) return false;
  const key = `${fromId}->${toTrack.id}`;
  const existing = await txPromise(db, STORE_TRANSITIONS, 'readonly', (s) => s.get(key));
  const next = {
    key,
    fromId: String(fromId),
    toId: String(toTrack.id),
    count: (existing?.count || 0) + 1,
    updatedAt: Date.now(),
    track: compactTrack(toTrack),
  };
  await txPromise(db, STORE_TRANSITIONS, 'readwrite', (s) => s.put(next));
  trimStoreByTimestamp(db, STORE_TRANSITIONS, 'key', 'updatedAt', MAX_TRANSITIONS).catch(() => {});
  return true;
}

export async function getTransitionsFrom(fromId) {
  if (!fromId) return [];
  const db = await openAdaptiveDB();
  const rows = await txPromise(db, STORE_TRANSITIONS, 'readonly', (s) => s.getAll());
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => r && r.fromId === String(fromId) && r.count > 0)
    .sort((a, b) => (b.count - a.count) || ((b.updatedAt || 0) - (a.updatedAt || 0)));
}

export async function getAdaptiveDbStats() {
  const db = await openAdaptiveDB();
  if (!db) {
    return { cachedSeeds: 0, events: 0, hiddenItems: 0, transitions: 0 };
  }
  const [cachedSeeds, events, feedbackRows, transitions] = await Promise.all([
    txPromise(db, STORE_EDGES, 'readonly', (s) => s.count()),
    txPromise(db, STORE_EVENTS, 'readonly', (s) => s.count()),
    txPromise(db, STORE_FEEDBACK, 'readonly', (s) => s.getAll()),
    txPromise(db, STORE_TRANSITIONS, 'readonly', (s) => s.count()),
  ]);
  const hiddenItems = Array.isArray(feedbackRows)
    ? feedbackRows.filter((r) => r && r.suggestLess).length
    : 0;
  return {
    cachedSeeds: Number(cachedSeeds) || 0,
    events: Number(events) || 0,
    hiddenItems,
    transitions: Number(transitions) || 0,
  };
}

export async function getCachedResult(cacheKey) {
  if (!cacheKey) return null;
  const db = await openAdaptiveDB();
  const row = await txPromise(db, STORE_RESULTS, 'readonly', (s) => s.get(String(cacheKey)));
  if (!row || !row.payload || !Array.isArray(row.payload.tracks)) return null;
  if (Date.now() - (row.updatedAt || 0) > RESULTS_TTL_MS) {
    return null;
  }
  return { payload: row.payload, updatedAt: row.updatedAt };
}

export async function putCachedResult(cacheKey, payload) {
  if (!cacheKey || !payload || !Array.isArray(payload.tracks) || payload.tracks.length === 0) {
    return false;
  }
  const db = await openAdaptiveDB();
  if (!db) return false;
  const record = {
    cacheKey: String(cacheKey),
    payload,
    updatedAt: Date.now(),
  };
  await txPromise(db, STORE_RESULTS, 'readwrite', (s) => s.put(record));
  trimStoreByTimestamp(db, STORE_RESULTS, 'cacheKey', 'updatedAt', MAX_CACHED_RESULTS).catch(() => {});
  return true;
}

export async function removeTrackFromCachedResults(trackId) {
  if (!trackId) return false;
  const db = await openAdaptiveDB();
  if (!db) return false;
  const rows = await txPromise(db, STORE_RESULTS, 'readonly', (s) => s.getAll());
  if (!Array.isArray(rows) || rows.length === 0) return false;
  const targetId = String(trackId);
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_RESULTS, 'readwrite');
      const store = tx.objectStore(STORE_RESULTS);
      for (const row of rows) {
        if (!row?.payload?.tracks) continue;
        const filtered = row.payload.tracks.filter((t) => t && t.id !== targetId);
        if (filtered.length !== row.payload.tracks.length) {
          store.put({
            ...row,
            payload: { ...row.payload, tracks: filtered },
          });
        }
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
  return true;
}

export async function clearCachedResults() {
  const db = await openAdaptiveDB();
  if (!db) return false;
  await txPromise(db, STORE_RESULTS, 'readwrite', (s) => s.clear());
  return true;
}

export async function clearAllAdaptiveData() {
  const db = await openAdaptiveDB();
  if (!db) return false;
  await Promise.all([
    txPromise(db, STORE_EDGES, 'readwrite', (s) => s.clear()),
    txPromise(db, STORE_EVENTS, 'readwrite', (s) => s.clear()),
    txPromise(db, STORE_FEEDBACK, 'readwrite', (s) => s.clear()),
    txPromise(db, STORE_TRANSITIONS, 'readwrite', (s) => s.clear()),
    txPromise(db, STORE_RESULTS, 'readwrite', (s) => s.clear()),
  ]);
  return true;
}

async function trimStoreByTimestamp(db, storeName, keyField, tsField, maxCount) {
  const rows = await txPromise(db, storeName, 'readonly', (s) => s.getAll());
  if (!Array.isArray(rows) || rows.length <= maxCount) return;
  rows.sort((a, b) => (a[tsField] || 0) - (b[tsField] || 0));
  const dropCount = rows.length - maxCount;
  const toDelete = rows.slice(0, dropCount);
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const item of toDelete) {
        if (item && item[keyField] !== undefined) {
          store.delete(item[keyField]);
        }
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
