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

export async function nativeHttpFetch(url, options = {}) {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }

  if (typeof window === 'undefined' || typeof window.AndroidAudio?.httpRequestAsync !== 'function') {
    return fetch(url, options);
  }

  const method = (options.method || 'GET').toUpperCase();
  const headersObj = options.headers || {};
  const headersJson = JSON.stringify(headersObj);
  const body = options.body != null ? String(options.body) : '';

  const callPromise = callNativeAsync('httpRequestAsync', [method, url, headersJson, body], 15000);

  const res = signal
    ? await new Promise((resolve, reject) => {
        const onAbort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
        signal.addEventListener('abort', onAbort, { once: true });
        callPromise.then(
          (val) => {
            signal.removeEventListener('abort', onAbort);
            resolve(val);
          },
          (err) => {
            signal.removeEventListener('abort', onAbort);
            reject(err);
          }
        );
      })
    : await callPromise;

  const textBody = typeof res?.body === 'string' ? res.body : '';
  const status = Number(res?.status) || 0;
  return {
    ok: Boolean(res?.ok),
    status,
    text: async () => textBody,
    json: async () => JSON.parse(textBody || 'null')
  };
}
