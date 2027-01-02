import { searchYtmSongs } from './_ytm.js';
import { guardGetMethod, sanitizeQueryParam } from './_http.js';

export default async function handler(req, res) {
  if (!guardGetMethod(req, res)) return;
  const parsed = sanitizeQueryParam(req.query?.q, 120);
  if (!parsed.ok) {
    return res.status(400).json({ error: "Parameter 'q' exceeds maximum length (120)." });
  }
  const q = parsed.value.toLowerCase();
  if (!q) {
    return res.status(200).json([]);
  }
  try {
    const songs = await searchYtmSongs(q);
    res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
    return res.status(200).json(songs);
  } catch (err) {
    console.error('Vercel /api/search error:', err?.name || 'Error');
    return res.status(502).json({ error: 'Upstream search unavailable.' });
  }
}
