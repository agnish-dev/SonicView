// Isolated Multi-Seed Consensus Recommendation Engine.
// 100% client-side, persistent local graph, zero server overhead.

import {
  fetchRadioRecommendationsClient,
  searchYouTubeMusic,
} from '../utils/ytClient.js';
import {
  getRecentHistory,
  getFavorites,
  getTrackFeedback,
} from '../utils/db.js';
import {
  getCachedSeedEdge,
  putCachedSeedEdge,
  getAllCachedEdges,
  countCachedEdges,
  appendAdaptiveEvent,
  putFeedbackEntry,
  deleteFeedbackEntry,
  incrementTransitionEdge,
  getTransitionsFrom,
  getAdaptiveDbStats,
  getCachedResult,
  putCachedResult,
  removeTrackFromCachedResults,
  clearCachedResults,
  clearAllAdaptiveData,
  RESULTS_TTL_MS,
} from './graphStore.js';
import {
  extractTrackFeatures,
  extractPrimaryArtistKey,
  areTitlesDuplicates,
  isRejectedVariant,
} from './featureHygiene.js';
import {
  buildAdaptiveTasteModel,
  scorePlaybackOutcome,
  computeMaturity,
} from './tasteModel.js';
import {
  getCategoryLabel,
  getCategoryCompatibility,
  areCategoriesIncompatible,
  getEnergyGap,
} from './categoryTaxonomy.js';

// Per-session cooldown guard to keep per-IP network load strictly bounded
const _seedFetchCooldown = new Map(); // seedId -> untilTs
const FETCH_COOLDOWN_MS = 10 * 60 * 1000;
const _resultMemoryCache = new Map(); // key -> { ts, payload }
const MAX_RESULT_CACHE = 40;
let _lastCompletedTrackId = '';
let _lastCompletedTs = 0;

function formatClusterLabel(clusterKey) {
  if (!clusterKey || clusterKey === 'unknown|unknown') return 'Mixed taste';
  const [sphere, cat] = String(clusterKey).split('|');
  const sphereMap = {
    indic: 'Desi',
    south_indian: 'South Indian',
    english: 'Global',
    k_pop: 'K-Pop',
    japanese: 'Japanese',
    spanish___latin: 'Latin',
    french: 'French',
    arabic: 'Arabic',
    turkish: 'Turkish',
    russian___cyrillic: 'Cyrillic',
    thai: 'Thai',
    mandarin___cjk: 'CJK',
    unknown: '',
  };
  const catLabel = cat && cat !== 'unknown' ? getCategoryLabel(cat) : '';
  const parts = [sphereMap[sphere] || '', catLabel].filter(Boolean);
  return parts.length > 0 ? parts.join(' • ') : 'Personal mix';
}

function getHourLabel(hour) {
  if (hour >= 5 && hour < 12) return 'Morning fit';
  if (hour >= 12 && hour < 17) return 'Afternoon fit';
  if (hour >= 17 && hour < 22) return 'Evening fit';
  return 'Late-night fit';
}

/**
 * Records a completed or skipped playback event inside the isolated adaptive store.
 * Safe no-op if track is invalid.
 */
export async function recordAdaptiveEvent({
  track,
  dwellSeconds = 0,
  totalDuration = 0,
  wasCompleted = false,
  wasSkipped = false,
  prevTrack = null,
}) {
  if (!track || !track.id || String(track.id).startsWith('local_')) return;

  // Ignore duplicate synthetic skip fired right after natural completion (0s dwell reset)
  if (wasCompleted) {
    _lastCompletedTrackId = track.id;
    _lastCompletedTs = Date.now();
  } else if (wasSkipped && dwellSeconds < 0.8 && track.id === _lastCompletedTrackId && Date.now() - _lastCompletedTs < 5000) {
    return;
  } else if (wasSkipped && dwellSeconds < 1.5) {
    // Track barely loaded / errored / immediately switched before hearing audio
    return;
  }

  const features = extractTrackFeatures(track);
  const outcome = scorePlaybackOutcome({
    dwellSeconds,
    totalDuration: totalDuration || features.durationSec || 210,
    completed: wasCompleted,
    skipped: wasSkipped,
  });

  await appendAdaptiveEvent({
    trackId: track.id,
    title: track.title || '',
    artistKey: features.primaryArtist,
    language: features.language,
    category: features.category,
    year: features.year,
    hour: new Date().getHours(),
    dwellSeconds,
    totalDuration: totalDuration || features.durationSec || 210,
    dwellRatio: outcome.ratio,
    completed: Boolean(wasCompleted),
    skipped: Boolean(wasSkipped),
    earlySkip: outcome.earlySkip,
    ts: Date.now(),
  });

  // Record transition graph edge when user genuinely listened to track after prevTrack
  if (prevTrack?.id && prevTrack.id !== track.id && (wasCompleted || outcome.ratio >= 0.5)) {
    await incrementTransitionEdge(prevTrack.id, track);
  }
}

export async function recordSuggestLess(track, scope = 'track') {
  if (!track || !track.id) return false;
  if (scope === 'artist') {
    const artistKey = extractPrimaryArtistKey(track.artist);
    if (!artistKey) return false;
    await putFeedbackEntry(`artist:${artistKey}`, {
      suggestLess: true,
      scope: 'artist',
      label: track.artist || artistKey,
    });
    _resultMemoryCache.clear();
    await clearCachedResults();
  } else {
    await putFeedbackEntry(`track:${track.id}`, {
      suggestLess: true,
      scope: 'track',
      label: track.title || track.id,
    });
    for (const [k, entry] of _resultMemoryCache.entries()) {
      if (Array.isArray(entry?.payload?.tracks)) {
        entry.payload = {
          ...entry.payload,
          tracks: entry.payload.tracks.filter((t) => t && t.id !== track.id),
        };
        _resultMemoryCache.set(k, entry);
      }
    }
    await removeTrackFromCachedResults(track.id);
  }
  return true;
}

export async function clearSuggestLess(track, scope = 'track') {
  if (!track || !track.id) return false;
  if (scope === 'artist') {
    const artistKey = extractPrimaryArtistKey(track.artist);
    if (!artistKey) return false;
    await deleteFeedbackEntry(`artist:${artistKey}`);
  } else {
    await deleteFeedbackEntry(`track:${track.id}`);
  }
  _resultMemoryCache.clear();
  await clearCachedResults();
  return true;
}

export async function getAdaptiveStatsSummary() {
  const dbStats = await getAdaptiveDbStats();
  const history = getRecentHistory() || [];
  const maturity = computeMaturity(dbStats.events, history.length, dbStats.cachedSeeds);
  return { ...dbStats, maturity };
}

export async function resetAdaptiveEngineData() {
  _seedFetchCooldown.clear();
  _resultMemoryCache.clear();
  return clearAllAdaptiveData();
}

async function fetchAndCacheSeedGraph(seedTrack, allowNetwork = true, bypassCache = false) {
  if (!seedTrack?.id || String(seedTrack.id).startsWith('local_')) {
    return { tracks: [], fromCache: false, fetchedLive: false };
  }

  if (!bypassCache) {
    const cached = await getCachedSeedEdge(seedTrack.id, false);
    if (cached && Array.isArray(cached.tracks) && cached.tracks.length > 0) {
      return { tracks: cached.tracks, fromCache: true, fetchedLive: false };
    }
  }

  const cooldownUntil = _seedFetchCooldown.get(seedTrack.id) || 0;
  if (!allowNetwork || (!bypassCache && Date.now() < cooldownUntil)) {
    const stale = await getCachedSeedEdge(seedTrack.id, true);
    return { tracks: stale?.tracks || [], fromCache: Boolean(stale), fetchedLive: false };
  }

  try {
    const live = await fetchRadioRecommendationsClient(
      seedTrack.id,
      seedTrack.title || '',
      seedTrack.artist || ''
    );
    if (Array.isArray(live) && live.length > 0) {
      const f = extractTrackFeatures(seedTrack);
      putCachedSeedEdge(seedTrack.id, live, {
        artistKey: f.primaryArtist,
        language: f.language,
        category: f.category,
      }).catch(() => {});
      _seedFetchCooldown.set(seedTrack.id, Date.now() + FETCH_COOLDOWN_MS);
      return { tracks: live, fromCache: false, fetchedLive: true };
    }
  } catch {
    // Fall back to stale cached graph if offline / throttled
  }

  _seedFetchCooldown.set(seedTrack.id, Date.now() + 90 * 1000);
  const stale = await getCachedSeedEdge(seedTrack.id, true);
  return { tracks: stale?.tracks || [], fromCache: Boolean(stale), fetchedLive: false };
}

function pickReasonLabel({
  seedHitCount,
  inBothGraphs,
  transitionCount,
  hourScore,
  yearClose,
  clusterScore,
  artistScore,
  isNovel,
  currentHour,
}) {
  if (transitionCount > 0) return 'Next from here';
  if (seedHitCount >= 2) return 'Shared match';
  if (inBothGraphs) return 'Dual graph';
  if (hourScore >= 1.2) return getHourLabel(currentHour);
  if (yearClose) return 'Same era';
  if (artistScore >= 2.2) return 'Your taste';
  if (clusterScore >= 1.6 && isNovel) return 'Unheard pick';
  if (isNovel) return 'Fresh pick';
  return 'Close peer';
}

/**
 * Computes upcoming recommendations via multi-seed graph consensus,
 * recency-decayed taste clustering, strict hygiene, and diversity sequencing.
 */
export async function getAdvancedRecommendations({
  seedTrack,
  activeQueue = [],
  limit = 20,
  forceRefresh = false,
} = {}) {
  const history = getRecentHistory() || [];
  const favorites = getFavorites() || [];
  const effectiveSeed = seedTrack?.id
    ? seedTrack
    : (history[0]?.id ? history[0] : (favorites[0]?.id ? favorites[0] : null));

  if (!effectiveSeed || !effectiveSeed.id) {
    const cachedSeedsCount = await countCachedEdges();
    const model = await buildAdaptiveTasteModel(null, cachedSeedsCount);
    return {
      tracks: [],
      meta: {
        maturity: model.maturity,
        sourceCount: 0,
        consensusHits: 0,
        cachedSeeds: cachedSeedsCount,
        sessionPivotActive: model.sessionPivotActive,
        activeClusterLabel: formatClusterLabel(model.topClusterKey),
      },
    };
  }

  const cacheKey = `v3|${effectiveSeed.id}|${limit}`;
  const seedFeaturesForCache = extractTrackFeatures(effectiveSeed);
  const sanitizeCachedPayload = (payload) => {
    if (!payload || !Array.isArray(payload.tracks)) return payload;
    const clean = payload.tracks.filter((t) => !isRejectedVariant(t, effectiveSeed, seedFeaturesForCache));
    return clean.length === payload.tracks.length ? payload : { ...payload, tracks: clean };
  };
  if (!forceRefresh) {
    const mem = _resultMemoryCache.get(cacheKey);
    if (mem && Date.now() - mem.ts < RESULTS_TTL_MS) {
      return sanitizeCachedPayload(mem.payload);
    }
    const persisted = await getCachedResult(cacheKey);
    if (persisted?.payload?.tracks?.length > 0) {
      const cleaned = sanitizeCachedPayload(persisted.payload);
      if (_resultMemoryCache.size >= MAX_RESULT_CACHE) {
        const oldest = _resultMemoryCache.keys().next().value;
        if (oldest) _resultMemoryCache.delete(oldest);
      }
      _resultMemoryCache.set(cacheKey, { ts: persisted.updatedAt, payload: cleaned });
      return cleaned;
    }
  }

  const cachedSeedsCount = await countCachedEdges();
  const [model, transitions] = await Promise.all([
    buildAdaptiveTasteModel(effectiveSeed, cachedSeedsCount),
    getTransitionsFrom(effectiveSeed.id),
  ]);

  const legacyFeedback = getTrackFeedback() || {};
  const seedFeatures = extractTrackFeatures(effectiveSeed);

  // Build exclusion set (seed + active queue titles to avoid duplicates; keep room for comfort picks)
  const queueIds = new Set([effectiveSeed.id]);
  const seenTitles = new Set(seedFeatures.normTitle ? [seedFeatures.normTitle] : []);
  if (Array.isArray(activeQueue)) {
    for (const qt of activeQueue) {
      if (qt?.id) queueIds.add(qt.id);
    }
  }

  // Stage 0: Budgeted multi-seed graph retrieval
  // Always fetch/read primary seed + check cache for up to 2 anchor seeds + at most 1 live anchor fetch.
  let liveExtraBudget = 1;
  let sourceCount = 0;

  const primaryRes = await fetchAndCacheSeedGraph(effectiveSeed, true, forceRefresh);
  const aggregated = new Map(); // id -> { track, seedIds: Set, bestRdRank, bestRelRank, inBoth, weightedGraphScore, transitionCount }

  const ingestTracks = (tracks, sourceId, sourceWeight) => {
    if (!Array.isArray(tracks) || tracks.length === 0) return false;
    let addedAny = false;
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      if (!t?.id || t.id === effectiveSeed.id) continue;
      addedAny = true;
      let rec = aggregated.get(t.id);
      if (!rec) {
        rec = {
          track: t,
          seedIds: new Set(),
          bestRdRank: typeof t._rdRank === 'number' ? t._rdRank : Infinity,
          bestRelRank: typeof t._relRank === 'number' ? t._relRank : Infinity,
          inBoth: Boolean(t._inBothGraphs),
          weightedGraphScore: 0,
          transitionCount: 0,
        };
        aggregated.set(t.id, rec);
      } else {
        if (typeof t._rdRank === 'number' && t._rdRank < rec.bestRdRank) rec.bestRdRank = t._rdRank;
        if (typeof t._relRank === 'number' && t._relRank < rec.bestRelRank) rec.bestRelRank = t._relRank;
        if (t._inBothGraphs) rec.inBoth = true;
        if (!rec.track.year && t.year) rec.track = { ...rec.track, year: t.year };
        if (!rec.track.views && t.views) rec.track = { ...rec.track, views: t.views };
      }

      if (!rec.seedIds.has(sourceId)) {
        rec.seedIds.add(sourceId);
        const rankPos = typeof t._rdRank === 'number'
          ? t._rdRank
          : (typeof t._relRank === 'number' ? t._relRank : i);
        rec.weightedGraphScore += Math.max(2, 26 - rankPos * 0.58) * sourceWeight;
      }
    }
    return addedAny;
  };

  if (ingestTracks(primaryRes.tracks, effectiveSeed.id, 1.0)) {
    sourceCount++;
  }

  for (const anchor of model.anchorSeeds) {
    const allowLive = liveExtraBudget > 0;
    const res = await fetchAndCacheSeedGraph(anchor, allowLive, false);
    if (res.fetchedLive && liveExtraBudget > 0) liveExtraBudget--;
    if (ingestTracks(res.tracks, anchor.id, 0.72)) {
      sourceCount++;
    }
  }

  // Merge user's personal transition history (from seed -> completed track)
  for (const tr of transitions.slice(0, 8)) {
    if (!tr?.track?.id || tr.track.id === effectiveSeed.id) continue;
    let rec = aggregated.get(tr.track.id);
    if (!rec) {
      rec = {
        track: tr.track,
        seedIds: new Set(['transition']),
        bestRdRank: Infinity,
        bestRelRank: Infinity,
        inBoth: false,
        weightedGraphScore: 10,
        transitionCount: tr.count || 1,
      };
      aggregated.set(tr.track.id, rec);
    } else {
      rec.transitionCount = Math.max(rec.transitionCount, tr.count || 1);
    }
  }

  // Offline / sparse graph 2-hop enrichment using locally cached IndexedDB edges
  // Strictly requires category compatibility so unrelated past listening never bleeds in.
  if (aggregated.size < 16) {
    const localEdges = await getAllCachedEdges(20);
    for (const edge of localEdges) {
      if (!edge?.seedId || edge.seedId === effectiveSeed.id) continue;
      if (
        seedFeatures.languageSphere !== 'unknown' &&
        edge.language &&
        edge.language !== 'Universal' &&
        edge.language !== seedFeatures.language
      ) {
        continue;
      }
      if (seedFeatures.category !== 'unknown') {
        const edgeCat = edge.category || 'unknown';
        if (edgeCat === 'unknown' || areCategoriesIncompatible(seedFeatures.category, edgeCat)) continue;
        if (getCategoryCompatibility(seedFeatures.category, edgeCat) < 0.65) continue;
      }
      if (ingestTracks(edge.tracks, `local:${edge.seedId}`, 0.42)) {
        sourceCount++;
      }
      if (aggregated.size >= 40) break;
    }
  }

  // Last-resort single search expansion if still sparse
  if (aggregated.size < 12 && seedFeatures.primaryArtist) {
    try {
      const cue = seedFeatures.language !== 'Universal' && seedFeatures.language !== 'English'
        ? seedFeatures.language
        : (seedFeatures.category !== 'unknown' ? seedFeatures.category.replace(/_/g, ' ') : 'songs');
      const searchRes = await searchYouTubeMusic(`${seedFeatures.primaryArtist} ${cue}`.trim(), { skipRelated: true });
      if (ingestTracks(searchRes, 'search', 0.35)) {
        sourceCount++;
      }
    } catch {
      // Ignore network errors cleanly
    }
  }

  // Stage 1: Strict hygiene, dedupe, category-compatibility & negative filtering
  const filtered = [];
  const categoryDeferred = [];
  for (const rec of aggregated.values()) {
    const track = rec.track;
    if (!track || !track.id || track.id === effectiveSeed.id) continue;
    if (model.blockedTrackIds.has(track.id)) continue;

    const lfb = legacyFeedback[track.id];
    if (lfb && (lfb.disliked || (lfb.skips >= 2 && lfb.completions === 0))) continue;
    if ((model.earlySkipTracks.get(track.id) || 0) >= 2 && (model.completionTracks.get(track.id) || 0) === 0) continue;

    if (isRejectedVariant(track, effectiveSeed, seedFeatures)) continue;

    const features = extractTrackFeatures(track);
    if (features.primaryArtist && model.blockedArtistKeys.has(features.primaryArtist)) continue;

    // Cross-language safety: reject conflicting confident spheres unless instrumental
    if (
      !seedFeatures.isInstrumental &&
      seedFeatures.languageSphere !== 'unknown' &&
      features.languageSphere !== 'unknown' &&
      features.languageSphere !== seedFeatures.languageSphere &&
      !model.favoriteIds.has(track.id)
    ) {
      continue;
    }

    // Deduplicate identical songs / re-uploads
    if (features.normTitle.length >= 4) {
      let dup = false;
      for (const st of seenTitles) {
        if (areTitlesDuplicates(features.normTitle, st)) {
          dup = true;
          break;
        }
      }
      if (dup) continue;
      seenTitles.add(features.normTitle);
    }

    // Universal category-clash guard (e.g., never feed hip-hop/EDM/party into soft/sad/devotional/classical or vice versa)
    const compat = getCategoryCompatibility(seedFeatures.category, features.category);
    if (areCategoriesIncompatible(seedFeatures.category, features.category)) {
      categoryDeferred.push({ rec, features, compat });
      continue;
    }

    filtered.push({ rec, features, compat });
  }

  // Only relax category clash if ultra-obscure seed returned almost no compatible songs
  if (filtered.length < 4 && categoryDeferred.length > 0) {
    categoryDeferred.sort((a, b) => getEnergyGap(seedFeatures.energy, a.features.energy) - getEnergyGap(seedFeatures.energy, b.features.energy));
    filtered.push(...categoryDeferred.slice(0, Math.min(4, categoryDeferred.length)));
  }

  // Stage 2: Seed-first multi-signal utility scoring
  let consensusHits = 0;
  const scored = filtered.map(({ rec, features, compat }) => {
    const track = rec.track;
    const seedHitCount = Array.from(rec.seedIds).filter((id) => !String(id).startsWith('local:') && id !== 'search' && id !== 'transition').length;
    if (seedHitCount >= 2) consensusHits++;

    const isSeedKnown = seedFeatures.category !== 'unknown';
    const isCandKnown = features.category !== 'unknown';
    const isStrongCompat = !isSeedKnown || !isCandKnown || compat >= 0.65;
    const isClash = isSeedKnown && isCandKnown && compat === 0;
    const energyGap = (isSeedKnown && isCandKnown) ? getEnergyGap(seedFeatures.energy, features.energy) : 0;

    let score = 15 + rec.weightedGraphScore;

    // A. Seed category & energy fit (prevents cross-category drift from collaborative noise)
    if (isSeedKnown && isCandKnown) {
      if (compat === 1.0) score += 18;
      else if (compat >= 0.72) score += 10;
      else if (compat >= 0.50) score += 2;
      else if (compat > 0) score -= 14;
      else score -= 35;

      if (energyGap >= 2) {
        score -= (energyGap - 1) * 9;
      }
    }

    // B. Multi-seed consensus & dual-graph reinforcement
    if (seedHitCount >= 2 && !isClash) {
      score += 14 + (seedHitCount - 2) * 6;
    }
    if (rec.inBoth) score += 11;
    if (rec.bestRdRank < Infinity) score += Math.max(0, 14 - rec.bestRdRank * 0.45);
    if (rec.bestRelRank < Infinity) score += Math.max(0, 12 - rec.bestRelRank * 0.65);

    // C. Personal transition history (only when compatible with seed category)
    if (rec.transitionCount > 0 && isStrongCompat && !isClash) {
      score += Math.min(14, 7 + rec.transitionCount * 3);
    }

    // D. Taste cluster, artist affinity & hourly fit (GATED so global history never hijacks a new seed category!)
    const clusterEntry = model.clusters.find((c) => c.key === features.clusterKey);
    const clusterScore = (isStrongCompat && !isClash && clusterEntry)
      ? Math.min(6, clusterEntry.score * 0.9)
      : 0;
    score += clusterScore;

    const artistScoreRaw = features.primaryArtist ? (model.artistAffinity.get(features.primaryArtist) || 0) : 0;
    let artistScore = 0;
    if (artistScoreRaw < 0) {
      artistScore = Math.max(-14, artistScoreRaw * 1.6);
    } else if (isStrongCompat && !isClash) {
      artistScore = Math.min(7, artistScoreRaw * 1.1);
    }
    score += artistScore;

    const hourClusterW = model.currentHourClusters.get(features.clusterKey) || 0;
    const hourArtistW = features.primaryArtist ? (model.currentHourArtists.get(features.primaryArtist) || 0) : 0;
    const hourScore = (isStrongCompat && !isClash)
      ? Math.min(4, hourClusterW * 0.7 + hourArtistW * 0.9)
      : 0;
    score += hourScore;

    // E. Language alignment (fair to unknown/Roman-script metadata)
    if (seedFeatures.language !== 'Universal' && features.language === seedFeatures.language) {
      score += 10;
    } else if (seedFeatures.languageSphere !== 'unknown' && features.languageSphere === seedFeatures.languageSphere) {
      score += 5;
    }

    // F. Real era proximity (only when BOTH tracks carry real release years)
    let yearClose = false;
    if (seedFeatures.year >= 1950 && features.year >= 1950) {
      const gap = Math.abs(seedFeatures.year - features.year);
      if (gap <= 4) {
        score += 9;
        yearClose = true;
      } else if (gap <= 10) {
        score += 4;
      } else if (gap >= 22) {
        score -= 7;
      }
    }

    // G. Novelty calibration & popularity dampening
    const plays = model.trackPlayCounts.get(track.id) || 0;
    const isFav = model.favoriteIds.has(track.id);
    const isNovel = plays === 0 && !model.seenHistoryIds.has(track.id);
    if (isNovel) {
      score += 5;
      // Gentle dampening for ultra-viral mega-hits so deep cuts surface alongside anchors
      if (features.viewsNum > 400_000_000 && seedHitCount < 2) {
        score -= 4.5;
      } else if (features.viewsNum > 10_000 && features.viewsNum < 40_000_000) {
        score += 2.5;
      }
    } else if (plays >= 4 && !isFav) {
      score -= Math.min(10, (plays - 3) * 2.2);
    } else if (isFav) {
      score += 3;
    }

    // Slightly de-prioritize items already sitting in Up Next without deleting them completely
    if (queueIds.has(track.id)) {
      score -= 14;
    }

    // H. Skip penalties & live session pivot after consecutive early skips
    const artistSkipWeight = features.primaryArtist ? (model.artistEarlySkips.get(features.primaryArtist) || 0) : 0;
    if (artistSkipWeight > 0) {
      score -= Math.min(18, artistSkipWeight * 6.5);
    }
    if (model.sessionPivotActive) {
      if (features.primaryArtist && model.pivotAvoidArtists.has(features.primaryArtist)) {
        score -= 26;
      } else if (model.pivotAvoidClusters.has(features.clusterKey) && features.clusterKey !== 'unknown|unknown') {
        score -= 10;
      } else if (isNovel) {
        score += 4; // Encourage fresh pivot options
      }
    }

    // Rotate only when the user explicitly taps Refresh; otherwise stay 100% deterministic across restarts
    if (forceRefresh) {
      score += (Math.random() - 0.5) * 6.5;
    }

    const reason = pickReasonLabel({
      seedHitCount,
      inBothGraphs: rec.inBoth,
      transitionCount: rec.transitionCount,
      hourScore,
      yearClose,
      clusterScore,
      artistScore,
      isNovel,
      currentHour: model.currentHour,
    });

    return {
      track: {
        ...track,
        _advReason: reason,
        _advScore: Math.round(score),
        _advConsensus: seedHitCount >= 2,
        _advNovel: isNovel,
      },
      score,
      features,
    };
  });

  scored.sort((a, b) => (b.score - a.score) || String(a.track.id).localeCompare(String(b.track.id)));

  // Stage 3: Diversity-aware sequencing (no artist clumping, smooth energy & era flow)
  const pool = [...scored];
  const ordered = [];
  const artistCounts = new Map();
  let lastArtist = seedFeatures.primaryArtist;
  let lastYear = seedFeatures.year;
  let lastEnergy = seedFeatures.energy;

  while (pool.length > 0 && ordered.length < limit) {
    let bestIdx = 0;
    let bestAdj = -Infinity;
    const scanLen = Math.min(pool.length, 32);

    for (let i = 0; i < scanLen; i++) {
      const cand = pool[i];
      let adj = cand.score;
      const pk = cand.features.primaryArtist;
      if (pk) {
        if (pk === lastArtist) adj -= 28;
        const used = artistCounts.get(pk) || 0;
        if (used > 0) adj -= used * 14;
      }
      if (lastYear >= 1950 && cand.features.year >= 1950) {
        const yGap = Math.abs(lastYear - cand.features.year);
        if (yGap <= 6) adj += 2.5;
        else if (yGap >= 20) adj -= 2.5;
      }
      if (cand.features.category !== 'unknown') {
        const eGap = getEnergyGap(lastEnergy, cand.features.energy);
        if (eGap >= 2) adj -= eGap * 3.5;
      }
      if (adj > bestAdj) {
        bestAdj = adj;
        bestIdx = i;
      }
    }

    const picked = pool.splice(bestIdx, 1)[0];
    ordered.push(picked.track);
    if (picked.features.primaryArtist) {
      lastArtist = picked.features.primaryArtist;
      artistCounts.set(picked.features.primaryArtist, (artistCounts.get(picked.features.primaryArtist) || 0) + 1);
    } else {
      lastArtist = '';
    }
    if (picked.features.year >= 1950) {
      lastYear = picked.features.year;
    }
    if (picked.features.category !== 'unknown') {
      lastEnergy = picked.features.energy;
    }
  }

  const finalCachedCount = Math.max(cachedSeedsCount, primaryRes.fetchedLive ? cachedSeedsCount + 1 : cachedSeedsCount);
  const payload = {
    tracks: ordered,
    meta: {
      maturity: {
        ...model.maturity,
        cachedSeeds: finalCachedCount,
      },
      sourceCount,
      consensusHits,
      cachedSeeds: finalCachedCount,
      sessionPivotActive: model.sessionPivotActive,
      consecutiveEarlySkips: model.consecutiveEarlySkips,
      activeClusterLabel: formatClusterLabel(
        seedFeatures.clusterKey !== 'unknown|unknown' ? seedFeatures.clusterKey : model.topClusterKey
      ),
      seedId: effectiveSeed.id,
      updatedAt: Date.now(),
    },
  };

  if (_resultMemoryCache.size >= MAX_RESULT_CACHE) {
    const oldest = _resultMemoryCache.keys().next().value;
    if (oldest) _resultMemoryCache.delete(oldest);
  }
  const nowTs = Date.now();
  _resultMemoryCache.set(cacheKey, { ts: nowTs, payload });
  putCachedResult(cacheKey, payload).catch(() => {});

  return payload;
}
