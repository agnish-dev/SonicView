// Concurrent per-playlist sequential offline downloader (Spotify-style)
// Supports multiple playlists downloading simultaneously without blocking each other.
import { saveTrackToDB } from './db.js';
import { callNativeAsync } from './nativeBridge.js';
import { getAppSettings, canDownloadOnCurrentNetwork } from './settings.js';
import { resolveDirectAudioUrlClient } from './ytClient.js';

const listeners = new Set();
const jobs = new Map();
const inFlightTracks = new Map();

function buildSnapshot() {
  const byPlaylistId = {};
  const activePlaylistIds = [];
  for (const [pid, job] of jobs.entries()) {
    const { cancelRequested: _ignored, ...publicJob } = job;
    byPlaylistId[pid] = { ...publicJob };
    if (job.isDownloading) activePlaylistIds.push(pid);
  }
  return {
    byPlaylistId,
    activePlaylistIds,
    isAnyDownloading: activePlaylistIds.length > 0
  };
}

function emit() {
  const snapshot = buildSnapshot();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {}
  });
}

export function getPlaylistDownloadState() {
  return buildSnapshot();
}

export function subscribePlaylistDownload(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  listener(getPlaylistDownloadState());
  return () => listeners.delete(listener);
}

export function cancelPlaylistDownload(playlistId = null) {
  if (playlistId) {
    const job = jobs.get(playlistId);
    if (!job || !job.isDownloading) return;
    job.cancelRequested = true;
    job.isCancelling = true;
    emit();
    return;
  }
  let changed = false;
  for (const job of jobs.values()) {
    if (job.isDownloading && !job.cancelRequested) {
      job.cancelRequested = true;
      job.isCancelling = true;
      changed = true;
    }
  }
  if (changed) emit();
}

async function performSingleTrackDownload(track, quality, notifyProgress) {
  if (!track?.id) throw new Error('Missing track ID');

  // Native Android Media3 offline engine
  if (
    typeof window !== 'undefined' &&
    typeof window.AndroidAudio?.downloadOfflineTrackAsync === 'function'
  ) {
    const pollTimer = setInterval(() => {
      try {
        if (typeof window.AndroidAudio?.getOfflineDownloadProgress === 'function') {
          const pct = Number(window.AndroidAudio.getOfflineDownloadProgress(track.id));
          if (Number.isFinite(pct) && pct >= 0) {
            notifyProgress(Math.min(99, pct));
          }
        }
      } catch {}
    }, 220);

    try {
      const nativeRes = await callNativeAsync(
        'downloadOfflineTrackAsync',
        [
          track.id,
          quality,
          track.title || 'SonicView',
          track.artist || '',
          track.art || ''
        ],
        180000
      );
      if (!nativeRes?.ok || !nativeRes?.audioUri) {
        throw new Error(nativeRes?.error || 'Audio stream unavailable');
      }
      await saveTrackToDB(track, null, null, {
        audioUri: nativeRes.audioUri,
        artDataUrl: nativeRes.artDataUrl || track.art || ''
      });
      return true;
    } finally {
      clearInterval(pollTimer);
    }
  }

  // Web fallback (desktop browser)
  const resolvedUrl = await resolveDirectAudioUrlClient(track.id, quality);
  if (!resolvedUrl) throw new Error('Audio stream unavailable');
  const audioRes = await fetch(resolvedUrl);
  if (!audioRes.ok) throw new Error('Failed to download audio');
  const audioBlob = await audioRes.blob();
  let imgBlob = null;
  if (track.art) {
    try {
      const imgRes = await fetch(track.art);
      if (imgRes.ok) imgBlob = await imgRes.blob();
    } catch {}
  }
  await saveTrackToDB(track, audioBlob, imgBlob);
  return true;
}

function downloadSingleTrack(track, quality, onProgress) {
  if (!track?.id) return Promise.reject(new Error('Missing track ID'));

  const existing = inFlightTracks.get(track.id);
  if (existing) {
    if (typeof onProgress === 'function') existing.progressListeners.add(onProgress);
    return existing.promise.finally(() => {
      if (typeof onProgress === 'function') existing.progressListeners.delete(onProgress);
    });
  }

  const progressListeners = new Set();
  if (typeof onProgress === 'function') progressListeners.add(onProgress);

  const notifyProgress = (pct) => {
    progressListeners.forEach((cb) => {
      try { cb(pct); } catch {}
    });
  };

  const promise = performSingleTrackDownload(track, quality, notifyProgress).finally(() => {
    inFlightTracks.delete(track.id);
  });

  inFlightTracks.set(track.id, { promise, progressListeners });
  return promise;
}

/**
 * Starts downloading all missing tracks of a playlist one by one (line by line).
 * Multiple playlists can run simultaneously in parallel.
 * Returns summary { started, skippedAll, completed, failed, cancelled }.
 */
export async function startPlaylistDownload(playlist, alreadySavedIds = new Set()) {
  if (!playlist?.id || !Array.isArray(playlist.tracks) || playlist.tracks.length === 0) {
    return { started: false, skippedAll: true };
  }

  if (jobs.has(playlist.id)) {
    return { started: false, busy: true };
  }

  const eligible = playlist.tracks.filter(
    (t) => t && t.id && !t.id.startsWith('local_')
  );
  if (eligible.length === 0) {
    return { started: false, skippedAll: true };
  }

  const alreadyDoneIds = eligible
    .filter((t) => alreadySavedIds.has(t.id))
    .map((t) => t.id);

  const pending = eligible.filter((t) => !alreadySavedIds.has(t.id));
  if (pending.length === 0) {
    return { started: false, skippedAll: true };
  }

  // Enforce Wi-Fi Only policy inside native Android mobile app (browsers always allowed)
  const netCheck = canDownloadOnCurrentNetwork();
  if (!netCheck.allowed) {
    return { started: false, blockedByNetwork: true, reason: netCheck.reason };
  }

  const quality = getAppSettings()?.audioQuality || 'high';

  const job = {
    isDownloading: true,
    playlistId: playlist.id,
    playlistTitle: playlist.title || 'Playlist',
    activeTrackId: pending[0].id,
    activeTrackProgress: 0,
    completedCount: alreadyDoneIds.length,
    totalCount: eligible.length,
    failedCount: 0,
    queuedTrackIds: pending.slice(1).map((t) => t.id),
    failedTrackIds: [],
    completedTrackIds: [...alreadyDoneIds],
    isCancelling: false,
    cancelRequested: false
  };
  jobs.set(playlist.id, job);
  emit();

  let completedInRun = 0;
  let failedInRun = 0;

  for (let i = 0; i < pending.length; i++) {
    if (job.cancelRequested) break;
    if (!canDownloadOnCurrentNetwork().allowed) {
      job.cancelRequested = true;
      break;
    }

    const track = pending[i];
    job.activeTrackId = track.id;
    job.activeTrackProgress = 4;
    job.queuedTrackIds = pending.slice(i + 1).map((t) => t.id);
    emit();

    try {
      await downloadSingleTrack(track, quality, (pct) => {
        if (job.activeTrackId === track.id) {
          job.activeTrackProgress = Math.max(job.activeTrackProgress, pct);
          emit();
        }
      });
      completedInRun++;
      job.activeTrackProgress = 100;
      job.completedCount += 1;
      job.completedTrackIds = [...job.completedTrackIds, track.id];
      emit();
    } catch {
      failedInRun++;
      job.failedCount += 1;
      job.failedTrackIds = [...job.failedTrackIds, track.id];
      emit();
    }
  }

  const wasCancelled = job.cancelRequested;
  jobs.delete(playlist.id);
  emit();

  return {
    started: true,
    completed: completedInRun,
    failed: failedInRun,
    cancelled: wasCancelled
  };
}
