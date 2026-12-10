import { recommendYtmSongs, searchYtmSongs } from './_ytm.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const seed = (req.query?.seed || '').toString().trim();
  const title = (req.query?.title || '').toString().trim();
  const artist = (req.query?.artist || '').toString().trim();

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
    console.error('Vercel /api/recommend error:', err);
    return res.status(200).json([]);
  }
}
