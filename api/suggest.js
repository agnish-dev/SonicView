import { guardGetMethod, sanitizeQueryParam } from './_http.js';

const _SUGGEST_CACHE = new Map();
const _SUGGEST_INFLIGHT = new Map();
const SUGGEST_CACHE_MAX = 400;
const SUGGEST_CACHE_TTL_MS = 10 * 60 * 1000;

export default async function handler(req, res) {
  if (!guardGetMethod(req, res)) return;
  const parsed = sanitizeQueryParam(req.query?.q, 100);
  if (!parsed.ok) {
    return res.status(400).json({ error: "Parameter 'q' exceeds maximum length (100)." });
  }
  const q = parsed.value.toLowerCase();
  if (!q) {
    return res.status(200).json([]);
  }
  try {
    const cached = _SUGGEST_CACHE.get(q);
    if (cached && (Date.now() - cached.ts) < SUGGEST_CACHE_TTL_MS) {
      res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
      return res.status(200).json(cached.list);
    }

    let pending = _SUGGEST_INFLIGHT.get(q);
    if (!pending) {
      pending = (async () => {
        try {
          const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(q)}`;
          const upstream = await fetch(url, { signal: AbortSignal.timeout(3500) });
          if (!upstream.ok) return [];
          const data = await upstream.json();
          const list = Array.isArray(data?.[1]) ? data[1] : [];
          if (list.length > 0) {
            if (_SUGGEST_CACHE.size >= SUGGEST_CACHE_MAX) {
              const oldest = _SUGGEST_CACHE.keys().next().value;
              if (oldest) _SUGGEST_CACHE.delete(oldest);
            }
            _SUGGEST_CACHE.set(q, { list, ts: Date.now() });
          }
          return list;
        } finally {
          _SUGGEST_INFLIGHT.delete(q);
        }
      })();
      _SUGGEST_INFLIGHT.set(q, pending);
    }

    const list = await pending;
    res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
    return res.status(200).json(list);
  } catch (err) {
    console.error('Vercel /api/suggest error:', err?.name || 'Error');
    return res.status(502).json({ error: 'Upstream suggestion unavailable.' });
  }
}
