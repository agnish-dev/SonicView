/**
 * Shared zero-dependency InnerTube / YouTube Music parsing helpers.
 * Reused across client (`src/utils/ytClient.js`), Vercel fallback (`api/_ytm.js`),
 * and automated unit/contract tests.
 */

export function findBestThumbnail(thumbs) {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  let best = thumbs[thumbs.length - 1]?.url || '';
  if (best.includes('googleusercontent.com') && best.includes('=')) {
    best = best.split('=')[0] + '=w544-h544-l90-rj';
  }
  return best;
}

export function parseDurationSeconds(durText) {
  if (typeof durText === 'number' && Number.isFinite(durText) && durText > 0) {
    return durText;
  }
  if (!durText || typeof durText !== 'string') return 0;
  const parts = durText.trim().split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function walkInnerTube(root, visitor) {
  if (!root || typeof root !== 'object') return;
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    visitor(node);
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
    } else {
      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const val = node[keys[i]];
        if (typeof val === 'object' && val !== null) {
          stack.push(val);
        }
      }
    }
  }
}

export function parseYtmSearchResponse(data, maxResults = 35) {
  const songs = [];
  const seen = new Set();

  walkInnerTube(data, (node) => {
    const r = node.musicResponsiveListItemRenderer;
    if (!r) return;
    const videoId =
      r.playlistItemData?.videoId ||
      r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;

    if (!videoId || seen.has(videoId)) return;

    const flexCols = r.flexColumns || [];
    const titleRuns = flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
    const subRuns = flexCols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];

    const title = titleRuns.map((x) => x.text).join('').trim();
    if (!title) return;

    const subParts = subRuns
      .map((x) => x.text)
      .filter((t) => t && t !== ' • ' && t !== ' & ' && t !== ', ');
    const durationMatch = subParts.find((p) => /^\d+:\d{2}$/.test(p.trim()));
    const yearMatch = subParts.find((p) => /^(19|20)\d{2}$/.test(p.trim()));
    const artist =
      subParts
        .filter((p) => p !== durationMatch && p !== yearMatch && p !== 'Song' && p !== 'Video')
        .slice(0, 2)
        .join(', ') || 'Unknown Artist';
    const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
    const art = findBestThumbnail(thumbs) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    seen.add(videoId);
    songs.push({
      id: videoId,
      title,
      artist,
      art,
      duration: durationMatch || '',
      year: yearMatch || '',
    });
  });

  return songs.slice(0, maxResults);
}

export function parseYtmNextResponse(data, seedVideoId = '', maxResults = 40) {
  const tracks = [];
  const seen = new Set(seedVideoId ? [seedVideoId] : []);

  walkInnerTube(data, (node) => {
    const v = node.playlistPanelVideoRenderer;
    if (!v) return;
    const vid = v.videoId;
    if (!vid || seen.has(vid)) return;

    const title = (v.title?.runs || []).map((r) => r.text).join('').trim();
    if (!title) return;

    const artist =
      (v.longBylineText?.runs || v.shortBylineText?.runs || [])
        .map((r) => r.text)
        .filter((t) => t && t !== ' • ')
        .slice(0, 1)
        .join('')
        .trim() || 'Unknown Artist';
    const duration = (v.lengthText?.runs || []).map((r) => r.text).join('').trim();
    const art =
      findBestThumbnail(v.thumbnail?.thumbnails) ||
      `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

    seen.add(vid);
    tracks.push({ id: vid, title, artist, art, duration });
  });

  return tracks.slice(0, maxResults);
}
