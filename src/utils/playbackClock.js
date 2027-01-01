// Lightweight pub-sub clock so playback ticks (~4Hz) never re-render the entire App tree.
let _currentTimeSec = 0;
const _listeners = new Set();

export function getPlaybackTime() {
  return _currentTimeSec;
}

export function setPlaybackTime(sec) {
  const next = Number.isFinite(sec) && sec >= 0 ? sec : 0;
  if (Math.abs(next - _currentTimeSec) < 0.001) return;
  _currentTimeSec = next;
  for (const fn of _listeners) {
    try {
      fn(next);
    } catch {
      // Never let a single subscriber crash the clock loop
    }
  }
}

export function subscribePlaybackTime(listener) {
  if (typeof listener !== 'function') return () => {};
  _listeners.add(listener);
  return () => {
    _listeners.delete(listener);
  };
}
