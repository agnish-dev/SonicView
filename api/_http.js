const DEFAULT_ALLOWED_ORIGINS = [
  'https://sonic-view-gray.vercel.app',
  'https://localhost',
  'http://localhost',
  'http://localhost:5173',
  'http://localhost:4173',
  'capacitor://localhost',
];

const EXTRA_ORIGINS = String(process.env.CORS_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const ALLOWED_ORIGIN_SET = new Set([...DEFAULT_ALLOWED_ORIGINS, ...EXTRA_ORIGINS]);

export function applyApiSecurityHeaders(req, res) {
  const origin = req.headers?.origin || '';
  if (origin && ALLOWED_ORIGIN_SET.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

export function guardGetMethod(req, res) {
  applyApiSecurityHeaders(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return false;
  }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.status(405).json({ error: 'Method not allowed.' });
    return false;
  }
  return true;
}

export function sanitizeQueryParam(raw, maxLen = 120) {
  if (Array.isArray(raw)) {
    return { ok: false, value: '' };
  }
  const cleaned = (raw ?? '').toString().trim();
  if (cleaned.length > maxLen) {
    return { ok: false, value: '' };
  }
  return { ok: true, value: cleaned };
}
