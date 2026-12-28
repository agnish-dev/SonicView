// ========================================================
// SONICVIEW STRICT MUSIC-ONLY FILTER
// Blocks podcasts, episodes, web series, audiobooks, talk shows,
// interviews, lectures, comedy sketches, and news across the app.
// ========================================================

const NON_MUSIC_PHRASE_RE =
  /\b(podcasts?|podcasters?|vodcasts?|audiobooks?|audio\s+books?|audio\s+stor(?:y|ies)|talk\s+shows?|radio\s+shows?|full\s+episodes?|web\s+series|webseries|stand[\s-]?up\s+comedy|comedy\s+shows?|news\s+bulletins?|live\s+news|breaking\s+news|documentar(?:y|ies)|lectures?|sermons?|ted\s*talks?|tedx|motivational\s+speech(?:es)?|full\s+interviews?|exclusive\s+interviews?|unfiltered\s+with|q\s*&\s*a\s+session|storytelling|horror\s+stor(?:y|ies)|moral\s+stor(?:y|ies)|bedtime\s+stor(?:y|ies)|bhoot\s+ki\s+kahani|true\s+crime|mystery\s+explained|case\s+stud(?:y|ies)|natok|tv\s+serials?|full\s+movies?|movie\s+trailers?|official\s+trailers?|official\s+teasers?|reaction\s+videos?)\b/i;

// Catches "EP 05", "Ep. 4", "Episode 12", "S01E03", "| EP ..." while keeping songs like "The Next Episode" safe
const EPISODE_NUMBER_RE =
  /\bep(?:isode)?\.?\s*[#.:-]?\s*0*\d+\b|\bs\d{1,2}\s*e\d{1,2}\b|\bseason\s*\d+\b.*\b(?:ep|episode)\b|\|\s*(?:ep|episode)\b/i;

// YouTube Music subtitle/metadata item type tags for podcasts & episodes
const PODCAST_TYPE_META_RE =
  /(?:^|•|\|)\s*(?:podcast|podcasts|episode|audiobook)\s*(?:$|•|\|)|\bpodcast\s+episode\b|\bvideo\s+podcast\b/i;

// Known non-music comedy sketch, commentary, news & podcast channels
const NON_MUSIC_CHANNEL_RE =
  /\b(bb\s+ki\s+vines|ashish\s+chanchlani|harsh\s+beniwal|amit\s+bhadana|round2hell|r2h|ranveer\s+allahbadia|beer\s*biceps|raj\s+shamani|trs\s+clips|nikhil\s+kamath|lex\s+fridman|joe\s+rogan|huberman\s+lab|dhruv\s+rathee|nitish\s+rajput|abhi\s+and\s+niyu|think\s+school|soch\s+by\s+mohak|curious\s+cobra|prakhar\s+ke\s+pravachan)\b/i;

// Default upper length cap for music shelves (20 minutes)
export const DEFAULT_MAX_MUSIC_DURATION_SEC = 1200;

export function parseDurationToSec(duration) {
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
    return duration;
  }
  const s = String(duration || '').trim();
  if (!s) return 0;
  const parts = s.split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function isPodcastBrowseId(browseId) {
  const bid = String(browseId || '').trim();
  if (!bid) return false;
  return (
    bid.startsWith('MPSP') ||
    bid.startsWith('MPED') ||
    bid.startsWith('FEmusic_podcasts') ||
    bid.startsWith('FEmusic_library_privately_owned_podcast')
  );
}

/**
 * Returns true if a track object or (title, artist, extraMeta) represents a podcast,
 * episode, web-series clip, audiobook, talk show, lecture, comedy sketch, or news item.
 */
export function isPodcastOrNonMusic(trackOrTitle, artistArg = '', options = {}) {
  let title;
  let artist;
  let meta;
  let duration;

  if (trackOrTitle && typeof trackOrTitle === 'object') {
    title = String(trackOrTitle.title || '');
    artist = String(trackOrTitle.artist || '');
    meta = [
      trackOrTitle.rawSubtitle,
      trackOrTitle.subtitle,
      trackOrTitle.type,
      trackOrTitle.genre,
      trackOrTitle.itemType,
      options?.extraMeta,
    ]
      .filter(Boolean)
      .join(' • ');
    duration = parseDurationToSec(trackOrTitle.duration);
  } else {
    title = String(trackOrTitle || '');
    artist = String(artistArg || '');
    meta = typeof options === 'string' ? options : String(options?.extraMeta || '');
    duration = typeof options === 'object' ? parseDurationToSec(options?.duration) : 0;
  }

  const combined = `${title} ${artist}`;
  if (PODCAST_TYPE_META_RE.test(meta)) return true;
  if (NON_MUSIC_PHRASE_RE.test(combined)) return true;
  if (EPISODE_NUMBER_RE.test(title)) return true;
  if (NON_MUSIC_CHANNEL_RE.test(artist)) return true;

  const checkDuration = typeof options === 'object' ? options?.checkDuration !== false : true;
  const maxDurationSec =
    typeof options === 'object' && options?.maxDurationSec > 0
      ? options.maxDurationSec
      : DEFAULT_MAX_MUSIC_DURATION_SEC;

  if (checkDuration && duration > maxDurationSec) {
    return true;
  }

  return false;
}

export function filterMusicOnly(tracks, options = {}) {
  if (!Array.isArray(tracks)) return [];
  return tracks.filter((t) => t && t.id && !isPodcastOrNonMusic(t, '', options));
}
