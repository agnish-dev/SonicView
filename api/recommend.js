import { recommendYtmSongs, searchYtmSongs } from './_ytm.js';
import { guardGetMethod, sanitizeQueryParam } from './_http.js';

export default async function handler(req, res) {
  if (!guardGetMethod(req, res)) return;
  const pSeed = sanitizeQueryParam(req.query?.seed, 64);
  const pTitle = sanitizeQueryParam(req.query?.title, 120);
  const pArtist = sanitizeQueryParam(req.query?.artist, 120);
  if (!pSeed.ok || !pTitle.ok || !pArtist.ok) {
    return res.status(400).json({ error: 'Query parameter exceeds maximum length.' });
  }
  const seed = pSeed.value;
  const title = pTitle.value;
  const artist = pArtist.value;

  if (!seed && !title) {
    return res.status(200).json([]);
  }
  try {
    let tracks = seed ? await recommendYtmSongs(seed) : [];
    if ((!tracks || tracks.length === 0) && (title || artist)) {
      tracks = await searchYtmSongs(`${title} ${artist}`.trim());
    }
    res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
    return res.status(200).json(tracks || []);
  } catch (err) {
    console.error('Vercel /api/recommend error:', err?.name || 'Error');
    return res.status(502).json({ error: 'Upstream recommendation unavailable.' });
  }
}
