import { searchYtmSongs } from './_ytm.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const q = (req.query?.q || '').toString().trim().toLowerCase();
  if (!q) {
    return res.status(200).json([]);
  }
  try {
    const songs = await searchYtmSongs(q);
    res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
    return res.status(200).json(songs);
  } catch (err) {
    console.error('Vercel /api/search error:', err);
    return res.status(200).json([]);
  }
}
