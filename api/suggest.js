export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const q = (req.query?.q || '').toString().trim();
  if (!q) {
    return res.status(200).json([]);
  }
  try {
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(q)}`;
    const upstream = await fetch(url);
    if (!upstream.ok) return res.status(200).json([]);
    const data = await upstream.json();
    const list = Array.isArray(data?.[1]) ? data[1] : [];
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    return res.status(200).json(list);
  } catch (err) {
    console.error('Vercel /api/suggest error:', err);
    return res.status(200).json([]);
  }
}
