const INNERTUBE_API_BASE = 'https://music.youtube.com/youtubei/v1';

const BROWSER_CONTEXT = {
  client: {
    clientName: 'WEB_REMIX',
    clientVersion: '1.20240415.01.00',
    hl: 'en',
    gl: 'IN'
  }
};

const YTM_HEADERS = {
  'Content-Type': 'application/json',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Origin': 'https://music.youtube.com',
  'Referer': 'https://music.youtube.com/'
};

function findBestThumbnail(thumbs) {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  let best = thumbs[thumbs.length - 1]?.url || '';
  if (best.includes('googleusercontent.com') && best.includes('=')) {
    best = best.split('=')[0] + '=w544-h544-l90-rj';
  }
  return best;
}

export async function searchYtmSongs(query) {
  const res = await fetch(`${INNERTUBE_API_BASE}/search?prettyPrint=false`, {
    method: 'POST',
    headers: YTM_HEADERS,
    body: JSON.stringify({
      context: BROWSER_CONTEXT,
      query,
      params: 'EgWKAQIIAWoMEA4QChADEAQQCRAF'
    })
  });
  if (!res.ok) return [];
  const data = await res.json();

  const songs = [];
  const seen = new Set();
  const stack = [data];

  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;

    if (node.musicResponsiveListItemRenderer) {
      const r = node.musicResponsiveListItemRenderer;
      const videoId =
        r.playlistItemData?.videoId ||
        r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;

      if (videoId && !seen.has(videoId)) {
        const flexCols = r.flexColumns || [];
        const titleRuns = flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const subRuns = flexCols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];

        const title = titleRuns.map((x) => x.text).join('').trim();
        const subParts = subRuns.map((x) => x.text).filter((t) => t && t !== ' • ' && t !== ' & ' && t !== ', ');
        const durationMatch = subParts.find((p) => /^\d+:\d{2}$/.test(p.trim()));
        const yearMatch = subParts.find((p) => /^(19|20)\d{2}$/.test(p.trim()));
        const artist = subParts.filter((p) => p !== durationMatch && p !== yearMatch && p !== 'Song' && p !== 'Video').slice(0, 2).join(', ') || 'Unknown Artist';
        const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const art = findBestThumbnail(thumbs) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        if (title) {
          seen.add(videoId);
          songs.push({
            id: videoId,
            title,
            artist,
            art,
            duration: durationMatch || '',
            year: yearMatch || ''
          });
        }
      }
    }

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
    } else {
      for (const key of Object.keys(node)) {
        if (typeof node[key] === 'object' && node[key] !== null) {
          stack.push(node[key]);
        }
      }
    }
  }

  return songs.slice(0, 35);
}

export async function recommendYtmSongs(seedVideoId) {
  const res = await fetch(`${INNERTUBE_API_BASE}/next?prettyPrint=false`, {
    method: 'POST',
    headers: YTM_HEADERS,
    body: JSON.stringify({
      context: BROWSER_CONTEXT,
      videoId: seedVideoId,
      playlistId: `RDAMVM${seedVideoId}`,
      isAudioOnly: true
    })
  });
  if (!res.ok) return [];
  const data = await res.json();

  const tracks = [];
  const seen = new Set([seedVideoId]);
  const stack = [data];

  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;

    if (node.playlistPanelVideoRenderer) {
      const v = node.playlistPanelVideoRenderer;
      const vid = v.videoId;
      if (vid && !seen.has(vid)) {
        const title = (v.title?.runs || []).map((r) => r.text).join('').trim();
        const artist = (v.longBylineText?.runs || v.shortBylineText?.runs || [])
          .map((r) => r.text)
          .filter((t) => t && t !== ' • ')
          .slice(0, 1)
          .join('')
          .trim() || 'Unknown Artist';
        const duration = (v.lengthText?.runs || []).map((r) => r.text).join('').trim();
        const art = findBestThumbnail(v.thumbnail?.thumbnails) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        if (title) {
          seen.add(vid);
          tracks.push({ id: vid, title, artist, art, duration });
        }
      }
    }

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
    } else {
      for (const key of Object.keys(node)) {
        if (typeof node[key] === 'object' && node[key] !== null) {
          stack.push(node[key]);
        }
      }
    }
  }

  return tracks.slice(0, 40);
}
