// Shared async promise bridge for non-blocking native Android calls

const pendingRequests = new Map();
let requestCounter = 0;

if (typeof window !== 'undefined') {
  const prevHandler = window.onNativeAsyncResult;
  window.onNativeAsyncResult = (requestId, payloadJson) => {
    const entry = pendingRequests.get(requestId);
    if (entry) {
      pendingRequests.delete(requestId);
      clearTimeout(entry.timer);
      try {
        const parsed = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson;
        entry.resolve(parsed);
      } catch (err) {
        entry.reject(err);
      }
      return;
    }
    if (typeof prevHandler === 'function') {
      prevHandler(requestId, payloadJson);
    }
  };
}

export function isNativeAndroidBridge() {
  return typeof window !== 'undefined' && Boolean(window.AndroidAudio);
}

export function callNativeAsync(methodName, args = [], timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.AndroidAudio || typeof window.AndroidAudio[methodName] !== 'function') {
      reject(new Error(`Native bridge method unavailable: ${methodName}`));
      return;
    }

    const requestId = `sv_req_${Date.now()}_${++requestCounter}`;
    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error(`Native request timed out (${methodName})`));
    }, timeoutMs);

    pendingRequests.set(requestId, { resolve, reject, timer });

    try {
      window.AndroidAudio[methodName](requestId, ...args);
    } catch (err) {
      pendingRequests.delete(requestId);
      clearTimeout(timer);
      reject(err);
    }
  });
}
