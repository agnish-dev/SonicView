// Recency-decayed, multi-cluster listener taste model.
// Learns strictly on-device from existing read-only history plus Adaptive Graph DB events.

import {
  getRecentHistory,
  getFavorites,
  getArtistStats,
  getListeningStatsRaw,
} from '../utils/db.js';
import {
  getAllAdaptiveEvents,
  getFeedbackMap,
} from './graphStore.js';
import {
  extractTrackFeatures,
  extractPrimaryArtistKey,
  getLanguageSphere,
} from './featureHygiene.js';
import {
  getCategoryCompatibility,
  areCategoriesIncompatible,
} from './categoryTaxonomy.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const FAST_HALF_LIFE_DAYS = 7;
const SLOW_HALF_LIFE_DAYS = 60;

function decayWeight(timestampMs, halfLifeDays, nowMs) {
  if (!timestampMs || timestampMs <= 0) return 0.5;
  const ageDays = Math.max(0, (nowMs - timestampMs) / DAY_MS);
  return Math.pow(0.5, ageDays / halfLifeDays);
}

/**
 * Converts dwell fraction + completion/skip flags into a normalized signal [-1.0, +1.0].
 */
export function scorePlaybackOutcome({ dwellSeconds = 0, totalDuration = 0, completed = false, skipped = false }) {
  const dur = totalDuration > 10 ? totalDuration : 210;
  const ratio = Math.max(0, Math.min(1, dwellSeconds / dur));

  if (completed || ratio >= 0.78) {
    return { signal: 1.0, ratio, earlySkip: false, strongPositive: true };
  }
  if (skipped) {
    if (dwellSeconds >= 1.5 && (dwellSeconds < 15 || ratio < 0.12)) {
      return { signal: -1.0, ratio, earlySkip: true, strongPositive: false };
    }
    if (dwellSeconds < 1.5) {
      return { signal: 0, ratio, earlySkip: false, strongPositive: false };
    }
    if (ratio < 0.42) {
      return { signal: -0.45, ratio, earlySkip: false, strongPositive: false };
    }
    return { signal: 0.3, ratio, earlySkip: false, strongPositive: false };
  }
  if (ratio >= 0.48) {
    return { signal: 0.45, ratio, earlySkip: false, strongPositive: false };
  }
  return { signal: 0, ratio, earlySkip: false, strongPositive: false };
}

/**
 * Computes maturity progress based on real recorded interactions + cached graph depth.
 */
export function computeMaturity(eventCount, historyCount, cachedSeeds) {
  const interactionScore = Math.min(1, (eventCount * 1.0 + historyCount * 0.45) / 160);
  const graphScore = Math.min(1, cachedSeeds / 28);
  const combined = Math.round((interactionScore * 0.65 + graphScore * 0.35) * 100);

  let stage = 'cold';
  let label = 'Cold start';
  if (combined >= 78) {
    stage = 'calibrated';
    label = 'Calibrated';
  } else if (combined >= 40) {
    stage = 'adapting';
    label = 'Adapting';
  } else if (combined >= 12) {
    stage = 'warming';
    label = 'Warming up';
  }

  return {
    stage,
    label,
    progressPct: combined,
    eventCount,
    cachedSeeds,
  };
}

/**
 * Builds the multi-cluster, time-decayed listener profile + live session pivot state.
 */
export async function buildAdaptiveTasteModel(seedTrack = null, cachedSeedsCount = 0) {
  const now = Date.now();
  const currentHour = new Date(now).getHours();

  const [events, feedbackMap] = await Promise.all([
    getAllAdaptiveEvents(),
    getFeedbackMap(),
  ]);

  const history = getRecentHistory() || [];
  const favorites = getFavorites() || [];
  const artistStats = getArtistStats() || {};
  const listeningStats = getListeningStatsRaw() || {};

  const favoriteIds = new Set(favorites.map((f) => f?.id).filter(Boolean));
  const seenHistoryIds = new Set(history.map((h) => h?.id).filter(Boolean));
  const trackPlayCounts = new Map();

  for (const h of history) {
    if (h?.id) trackPlayCounts.set(h.id, Math.max(trackPlayCounts.get(h.id) || 0, h.playCount || 1));
  }
  for (const [id, st] of Object.entries(listeningStats.trackSeconds || {})) {
    if (id && st?.playCount) {
      trackPlayCounts.set(id, Math.max(trackPlayCounts.get(id) || 0, st.playCount));
    }
  }

  // Maps store separate fast (recent vibe) & slow (core taste) weights
  const artistAffinity = new Map();
  const clusterFast = new Map();
  const clusterSlow = new Map();
  const hourlyClusters = new Map(); // hour -> Map<clusterKey, weight>
  const hourlyArtists = new Map();  // hour -> Map<artistKey, weight>
  const earlySkipTracks = new Map();
  const completionTracks = new Map();
  const artistEarlySkips = new Map();

  const addNestedWeight = (outer, outerKey, innerKey, delta) => {
    if (!innerKey || !delta) return;
    let inner = outer.get(outerKey);
    if (!inner) {
      inner = new Map();
      outer.set(outerKey, inner);
    }
    inner.set(innerKey, (inner.get(innerKey) || 0) + delta);
  };

  // 1. Ingest fine-grained adaptive events (strongest dwell/skip/hour signals)
  for (const ev of events) {
    if (!ev || !ev.trackId) continue;
    const wFast = decayWeight(ev.ts, FAST_HALF_LIFE_DAYS, now);
    const wSlow = decayWeight(ev.ts, SLOW_HALF_LIFE_DAYS, now);
    const outcome = scorePlaybackOutcome({
      dwellSeconds: ev.dwellSeconds,
      totalDuration: ev.totalDuration,
      completed: ev.completed,
      skipped: ev.skipped,
    });
    const clusterKey = `${getLanguageSphere(ev.language)}|${ev.category || 'unknown'}`;

    if (ev.earlySkip) {
      earlySkipTracks.set(ev.trackId, (earlySkipTracks.get(ev.trackId) || 0) + 1);
      if (ev.artistKey) {
        artistEarlySkips.set(ev.artistKey, (artistEarlySkips.get(ev.artistKey) || 0) + wFast);
      }
    }
    if (ev.completed) {
      completionTracks.set(ev.trackId, (completionTracks.get(ev.trackId) || 0) + 1);
    }

    const combined = outcome.signal * (0.65 * wFast + 0.35 * wSlow);
    if (ev.artistKey) {
      artistAffinity.set(ev.artistKey, (artistAffinity.get(ev.artistKey) || 0) + combined * 1.4);
    }
    if (outcome.signal !== 0) {
      clusterFast.set(clusterKey, (clusterFast.get(clusterKey) || 0) + outcome.signal * wFast);
      clusterSlow.set(clusterKey, (clusterSlow.get(clusterKey) || 0) + outcome.signal * wSlow);
      if (outcome.signal > 0 && typeof ev.hour === 'number') {
        addNestedWeight(hourlyClusters, ev.hour, clusterKey, outcome.signal * wSlow);
        if (ev.artistKey) {
          addNestedWeight(hourlyArtists, ev.hour, ev.artistKey, outcome.signal * wSlow);
        }
      }
    }
  }

  // 2. Fold in existing read-only favorites, history & artist stats (gives immediate warm start!)
  for (const fav of favorites) {
    if (!fav?.id) continue;
    const f = extractTrackFeatures(fav);
    if (f.primaryArtist) {
      artistAffinity.set(f.primaryArtist, (artistAffinity.get(f.primaryArtist) || 0) + 2.2);
    }
    clusterSlow.set(f.clusterKey, (clusterSlow.get(f.clusterKey) || 0) + 1.8);
    clusterFast.set(f.clusterKey, (clusterFast.get(f.clusterKey) || 0) + 0.7);
  }

  for (const h of history.slice(0, 120)) {
    if (!h?.id) continue;
    const f = extractTrackFeatures(h);
    const wFast = decayWeight(h.playedAt || now - 3 * DAY_MS, FAST_HALF_LIFE_DAYS, now);
    const wSlow = decayWeight(h.playedAt || now - 3 * DAY_MS, SLOW_HALF_LIFE_DAYS, now);
    const plays = Math.min(8, Math.max(1, h.playCount || 1));
    const weight = 0.55 * Math.log2(plays + 1);
    if (f.primaryArtist) {
      artistAffinity.set(f.primaryArtist, (artistAffinity.get(f.primaryArtist) || 0) + weight * (0.6 * wFast + 0.4 * wSlow));
    }
    clusterFast.set(f.clusterKey, (clusterFast.get(f.clusterKey) || 0) + weight * wFast);
    clusterSlow.set(f.clusterKey, (clusterSlow.get(f.clusterKey) || 0) + weight * wSlow);
  }

  for (const [name, st] of Object.entries(artistStats)) {
    const key = extractPrimaryArtistKey(name);
    if (!key) continue;
    const base = typeof st?.affinity === 'number' ? st.affinity : (st?.count || 0);
    if (base > 0) {
      const wSlow = decayWeight(st?.lastPlayed || now - 7 * DAY_MS, SLOW_HALF_LIFE_DAYS, now);
      artistAffinity.set(key, (artistAffinity.get(key) || 0) + Math.min(6, base * 0.4) * wSlow);
    }
  }

  // 3. Explicit negative feedback sets ("Suggest Less")
  const blockedTrackIds = new Set();
  const blockedArtistKeys = new Set();
  for (const [key, entry] of feedbackMap.entries()) {
    if (!entry?.suggestLess) continue;
    if (key.startsWith('track:')) blockedTrackIds.add(key.slice(6));
    else if (key.startsWith('artist:')) blockedArtistKeys.add(key.slice(7));
  }

  // 4. Detect consecutive early skips in the last 30 minutes -> live session pivot!
  const recentWindow = events.filter((e) => now - (e.ts || 0) <= 30 * 60 * 1000).slice(0, 6);
  let consecutiveEarlySkips = 0;
  const pivotAvoidArtists = new Set();
  const pivotAvoidClusters = new Set();
  for (const ev of recentWindow) {
    if (ev.earlySkip) {
      consecutiveEarlySkips++;
      if (ev.artistKey) pivotAvoidArtists.add(ev.artistKey);
      if (ev.language && ev.category) {
        pivotAvoidClusters.add(`${getLanguageSphere(ev.language)}|${ev.category}`);
      }
    } else if (ev.completed || ev.dwellRatio >= 0.45) {
      break;
    }
  }
  const sessionPivotActive = consecutiveEarlySkips >= 2;

  // 5. Rank distinct taste clusters (multi-modal: keep separate modes intact)
  const allClusterKeys = new Set([...clusterFast.keys(), ...clusterSlow.keys()]);
  const clusters = [];
  for (const key of allClusterKeys) {
    const score = (clusterFast.get(key) || 0) * 0.62 + (clusterSlow.get(key) || 0) * 0.38;
    if (score > 0.2 && !key.startsWith('unknown|unknown')) {
      clusters.push({ key, score });
    }
  }
  clusters.sort((a, b) => b.score - a.score);

  // 6. Current-hour affinity lookup (neighbors +/- 1 hour smoothed)
  const currentHourClusters = new Map();
  const currentHourArtists = new Map();
  const hoursWindow = [(currentHour + 23) % 24, currentHour, (currentHour + 1) % 24];
  hoursWindow.forEach((hr, idx) => {
    const w = idx === 1 ? 1.0 : 0.45;
    const cMap = hourlyClusters.get(hr);
    if (cMap) {
      for (const [ck, val] of cMap.entries()) {
        currentHourClusters.set(ck, (currentHourClusters.get(ck) || 0) + val * w);
      }
    }
    const aMap = hourlyArtists.get(hr);
    if (aMap) {
      for (const [ak, val] of aMap.entries()) {
        currentHourArtists.set(ak, (currentHourArtists.get(ak) || 0) + val * w);
      }
    }
  });

  // 7. Pick up to 2 complementary anchor seeds strictly compatible with the active seed category.
  // Never pull an anchor from a conflicting or unrelated category (e.g. hip-hop anchor for a soft ballad).
  const seedFeatures = seedTrack ? extractTrackFeatures(seedTrack) : null;
  const anchorCandidates = [];
  const usedAnchorIds = new Set(seedTrack?.id ? [seedTrack.id] : []);

  const poolForAnchors = [...favorites, ...history.slice(0, 40)]
    .filter((t) => t?.id && !usedAnchorIds.has(t.id) && !blockedTrackIds.has(t.id) && !String(t.id).startsWith('local_'));

  const rankedAnchors = [];
  for (const t of poolForAnchors) {
    const f = extractTrackFeatures(t);

    if (seedFeatures) {
      if (seedFeatures.category !== 'unknown') {
        // Require a known, tightly compatible category when the seed itself is classified
        if (f.category === 'unknown') continue;
        if (areCategoriesIncompatible(seedFeatures.category, f.category)) continue;
        const compat = getCategoryCompatibility(seedFeatures.category, f.category);
        if (compat < 0.65) continue;
      }
      if (
        !seedFeatures.isInstrumental &&
        seedFeatures.languageSphere !== 'unknown' &&
        f.languageSphere !== 'unknown' &&
        f.languageSphere !== seedFeatures.languageSphere
      ) {
        continue;
      }
    }

    let score = 0;
    if (favoriteIds.has(t.id)) score += 2.6;
    score += Math.min(2.5, Math.log2((trackPlayCounts.get(t.id) || 1) + 1));
    score += (completionTracks.get(t.id) || 0) * 1.4;
    score -= (earlySkipTracks.get(t.id) || 0) * 3.0;

    if (seedFeatures) {
      if (sessionPivotActive) {
        if (f.primaryArtist && pivotAvoidArtists.has(f.primaryArtist)) score -= 6;
      }
      if (seedFeatures.category !== 'unknown' && f.category === seedFeatures.category) {
        score += 4.0;
      } else if (seedFeatures.category !== 'unknown') {
        score += 2.0 * getCategoryCompatibility(seedFeatures.category, f.category);
      }
      if (seedFeatures.languageSphere !== 'unknown' && f.languageSphere === seedFeatures.languageSphere) {
        score += 1.6;
      }
      if (f.primaryArtist && f.primaryArtist === seedFeatures.primaryArtist) {
        score -= 1.0; // Prefer peer artists for broader consensus within the same category
      }
    }

    if (score > 0) {
      rankedAnchors.push({ track: t, features: f, score });
    }
  }

  rankedAnchors.sort((a, b) => b.score - a.score);
  for (const item of rankedAnchors) {
    if (item.score <= 0 || usedAnchorIds.has(item.track.id)) continue;
    usedAnchorIds.add(item.track.id);
    anchorCandidates.push(item.track);
    if (anchorCandidates.length >= 2) break;
  }

  const maturity = computeMaturity(events.length, history.length, cachedSeedsCount);

  return {
    now,
    currentHour,
    eventsCount: events.length,
    favoriteIds,
    seenHistoryIds,
    trackPlayCounts,
    artistAffinity,
    artistEarlySkips,
    earlySkipTracks,
    completionTracks,
    blockedTrackIds,
    blockedArtistKeys,
    clusters,
    topClusterKey: clusters[0]?.key || null,
    currentHourClusters,
    currentHourArtists,
    sessionPivotActive,
    consecutiveEarlySkips,
    pivotAvoidArtists,
    pivotAvoidClusters,
    anchorSeeds: anchorCandidates,
    maturity,
  };
}
