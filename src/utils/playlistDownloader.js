// Sequential line-by-line playlist offline downloader (Spotify-style)
// Persists across tab switches and view changes until finished or cancelled.
import { saveTrackToDB } from './db.js';
import { callNativeAsync } from './nativeBridge.js';
import { getAppSettings } from './settings.js';
import { resolveDirectAudioUrlClient } from './ytClient.js';

const listeners = new Set();

let state = {
  isDownloading: false,
  activePlaylistId: null,
  activePlaylistTitle: '',
  activeTrackId: null,
  activeTrackProgress: 0,
  completedCount: 0,
  totalCount: 0,
  failedCount: 0,
  queuedTrackIds: [],
  failedTrackIds: [],
  completedTrackIds: [],
  isCancelling: false
};

let cancelRequested = false;

function emit() {
  const snapshot = { ...state };
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {}
  });
}

export function getPlaylistDownloadState() {
  return { ...state };
}

export function subscribePlaylistDownload(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  listener(getPlaylistDownloadState());
  return () => listeners.delete(listener);
}

export function cancelPlaylistDownload() {
  if (!state.isDownloading) return;
  cancelRequested = true;
  state = { ...state, isCancelling: true };
  emit();
}

async function downloadSingleTrack(track, quality) {
  if (!track?.id) throw new Error('Missing track ID');

  // Native Android Media3 offline engine
  if (
    typeof window !== 'undefined' &&
    typeof window.AndroidAudio?.downloadOfflineTrackAsync === 'function'
  ) {
    let pollTimer = setInterval(() => {
      try {
        if (typeof window.AndroidAudio?.getOfflineDownloadProgress === 'function') {
          const pct = Number(window.AndroidAudio.getOfflineDownloadProgress(track.id));
          if (Number.isFinite(pct) && pct >= 0) {
            state = {
              ...state,
              activeTrackProgress: Math.max(state.activeTrackProgress, Math.min(99, pct))
            };
            emit();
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

/**
 * Starts downloading all missing tracks of a playlist one by one (line by line).
 * Returns summary { started, skippedAll, completed, failed, cancelled }.
 */
export async function startPlaylistDownload(playlist, alreadySavedIds = new Set()) {
  if (!playlist?.id || !Array.isArray(playlist.tracks) || playlist.tracks.length === 0) {
    return { started: false, skippedAll: true };
  }

  if (state.isDownloading) {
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

  const quality = getAppSettings()?.audioQuality || 'high';
  cancelRequested = false;

  state = {
    isDownloading: true,
    activePlaylistId: playlist.id,
    activePlaylistTitle: playlist.title || 'Playlist',
    activeTrackId: pending[0].id,
    activeTrackProgress: 0,
    completedCount: alreadyDoneIds.length,
    totalCount: eligible.length,
    failedCount: 0,
    queuedTrackIds: pending.slice(1).map((t) => t.id),
    failedTrackIds: [],
    completedTrackIds: [...alreadyDoneIds],
    isCancelling: false
  };
  emit();

  let completedInRun = 0;
  let failedInRun = 0;

  for (let i = 0; i < pending.length; i++) {
    if (cancelRequested) break;

    const track = pending[i];
    const remainingIds = pending.slice(i + 1).map((t) => t.id);
    state = {
      ...state,
      activeTrackId: track.id,
      activeTrackProgress: 4,
      queuedTrackIds: remainingIds
    };
    emit();

    try {
      await downloadSingleTrack(track, quality);
      completedInRun++;
      state = {
        ...state,
        activeTrackProgress: 100,
        completedCount: state.completedCount + 1,
        completedTrackIds: [...state.completedTrackIds, track.id]
      };
      emit();
    } catch {
      failedInRun++;
      state = {
        ...state,
        failedCount: state.failedCount + 1,
        failedTrackIds: [...state.failedTrackIds, track.id]
      };
      emit();
    }
  }

  const wasCancelled = cancelRequested;
  cancelRequested = false;
  state = {
    isDownloading: false,
    activePlaylistId: null,
    activePlaylistTitle: '',
    activeTrackId: null,
    activeTrackProgress: 0,
    completedCount: 0,
    totalCount: 0,
    failedCount: 0,
    queuedTrackIds: [],
    failedTrackIds: [],
    completedTrackIds: [],
    isCancelling: false
  };
  emit();

  return {
    started: true,
    completed: completedInRun,
    failed: failedInRun,
    cancelled: wasCancelled
  };
}
