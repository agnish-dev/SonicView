import { getCachedLyricsFromDB, saveLyricsToDB } from './db.js';
import { fetchYTMusicLyricsClient, fetchYouTubeCaptionsLyricsClient } from './ytClient.js';
import { nativeHttpFetch } from './nativeBridge.js';

const _inFlightLyrics = new Map();
const _notFoundCache = new Map();
const _providerCooldowns = new Map();

const NOT_FOUND_TTL_MS = 10 * 60 * 1000;
const IDB_NOT_FOUND_TTL_MS = 6 * 60 * 60 * 1000;
const BASE_PROVIDER_COOLDOWN_MS = 5 * 60 * 1000;
const MAX_PROVIDER_COOLDOWN_MS = 20 * 60 * 1000;
const CURRENT_CACHE_SCHEMA = 5;
const MIN_SYNCED_CACHE_SCHEMA = 4;
const MIN_SYNCED_LINES = 3;

function _isProviderCoolingDown(providerKey) {
  const state = _providerCooldowns.get(providerKey);
  return Boolean(state && Date.now() < state.until);
}

function _anyExternalProviderCoolingDown() {
  for (const key of _providerCooldowns.keys()) {
    if (_isProviderCoolingDown(key)) return true;
  }
  return false;
}

async function _providerFetchJson(providerKey, url, { headers = {}, timeoutMs = 2600 } = {}) {
  if (_isProviderCoolingDown(providerKey)) return null;
  const res = await nativeHttpFetch(url, {
    headers: {
      'User-Agent': 'SonicView/1.2.1',
      Accept: 'application/json',
      ...headers
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (res.status === 429 || res.status >= 500) {
    const prev = _providerCooldowns.get(providerKey) || { multiplier: 1 };
    const waitMs = Math.min(MAX_PROVIDER_COOLDOWN_MS, BASE_PROVIDER_COOLDOWN_MS * prev.multiplier);
    _providerCooldowns.set(providerKey, {
      until: Date.now() + waitMs,
      multiplier: Math.min(4, prev.multiplier * 2)
    });
    return null;
  }
  if (!res.ok) return null;
  _providerCooldowns.set(providerKey, { until: 0, multiplier: 1 });
  return res.json();
}

const HANGUL_INITIALS = ['g','kk','n','d','tt','r','m','b','pp','s','ss','','j','jj','ch','k','t','p','h'];
const HANGUL_MEDIALS = ['a','ae','ya','yae','eo','e','yeo','ye','o','wa','wae','oe','yo','u','wo','we','wi','yu','eu','ui','i'];
const HANGUL_FINALS = ['','k','k','ks','n','nj','nh','t','l','lk','lm','lb','ls','lt','lp','lh','m','p','ps','t','t','ng','t','t','k','t','p','h'];

const KANA_MAP = {
  'あ':'a','い':'i','う':'u','え':'e','お':'o','か':'ka','き':'ki','く':'ku','け':'ke','こ':'ko',
  'さ':'sa','し':'shi','す':'su','せ':'se','そ':'so','た':'ta','ち':'chi','つ':'tsu','て':'te','と':'to',
  'な':'na','に':'ni','ぬ':'nu','ね':'ne','の':'no','は':'ha','ひ':'hi','ふ':'fu','へ':'he','ほ':'ho',
  'ま':'ma','み':'mi','む':'mu','め':'me','も':'mo','や':'ya','ゆ':'yu','よ':'yo',
  'ら':'ra','り':'ri','る':'ru','れ':'re','ろ':'ro','わ':'wa','を':'wo','ん':'n',
  'が':'ga','ぎ':'gi','ぐ':'gu','げ':'ge','ご':'go','ざ':'za','じ':'ji','ず':'zu','ぜ':'ze','ぞ':'zo',
  'だ':'da','ぢ':'ji','づ':'zu','で':'de','ど':'do','ば':'ba','び':'bi','ぶ':'bu','べ':'be','ぼ':'bo',
  'ぱ':'pa','ぴ':'pi','ぷ':'pu','ぺ':'pe','ぽ':'po',
  'ア':'a','イ':'i','ウ':'u','エ':'e','オ':'o','カ':'ka','キ':'ki','ク':'ku','ケ':'ke','コ':'ko',
  'サ':'sa','シ':'shi','ス':'su','セ':'se','ソ':'so','タ':'ta','チ':'chi','ツ':'tsu','テ':'te','ト':'to',
  'ナ':'na','ニ':'ni','ヌ':'nu','ネ':'ne','ノ':'no','ハ':'ha','ヒ':'hi','フ':'fu','ヘ':'he','ホ':'ho',
  'マ':'ma','ミ':'mi','ム':'mu','メ':'me','モ':'mo','ヤ':'ya','ユ':'yu','ヨ':'yo',
  'ラ':'ra','リ':'ri','ル':'ru','レ':'re','ロ':'ro','ワ':'wa','ヲ':'wo','ン':'n',
  'ガ':'ga','ギ':'gi','グ':'gu','ゲ':'ge','ゴ':'go','ザ':'za','ジ':'ji','ズ':'zu','ゼ':'ze','ゾ':'zo',
  'ダ':'da','ヂ':'ji','ヅ':'zu','デ':'de','ド':'do','バ':'ba','ビ':'bi','ブ':'bu','ベ':'be','ボ':'bo',
  'パ':'pa','ピ':'pi','プ':'pu','ペ':'pe','ポ':'po','ー':'-'
};

const CYRILLIC_MAP = {
  'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'yo','ж':'zh','з':'z','и':'i','й':'y',
  'к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f',
  'х':'kh','ц':'ts','ч':'ch','ш':'sh','щ':'shch','ъ':'','ы':'y','ь':'','э':'e','ю':'yu','я':'ya'
};

const DEVANAGARI_CONSONANTS = {
  'क':'k','ख':'kh','ग':'g','घ':'gh','ङ':'ng','च':'ch','छ':'chh','ज':'j','झ':'jh','ञ':'ny',
  'ट':'t','ठ':'th','ड':'d','ढ':'dh','ण':'n','त':'t','थ':'th','द':'d','ध':'dh','न':'n',
  'प':'p','फ':'ph','ब':'b','भ':'bh','म':'m','य':'y','र':'r','ल':'l','व':'v','श':'sh',
  'ष':'sh','स':'s','ह':'h','क़':'q','ख़':'kh','ग़':'gh','ज़':'z','ड़':'r','ढ़':'rh','फ़':'f'
};
const DEVANAGARI_VOWELS = {
  'अ':'a','आ':'aa','इ':'i','ई':'ee','उ':'u','ऊ':'oo','ऋ':'ri','ए':'e','ऐ':'ai','ओ':'o','औ':'au',
  'ा':'aa','ि':'i','ी':'ee','ु':'u','ू':'oo','ृ':'ri','े':'e','ै':'ai','ो':'o','ौ':'au',
  'ं':'n','ँ':'n','ः':'h','्':''
};

export function romanizeText(text) {
  if (!text || typeof text !== 'string') return text || '';
  if (!/[\u0900-\u097F\u3040-\u30FF\uAC00-\uD7AF\u0400-\u04FF]/.test(text)) {
    return text;
  }
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = ch.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) {
      const syl = code - 0xAC00;
      const ini = Math.floor(syl / 588);
      const med = Math.floor((syl % 588) / 28);
      const fin = syl % 28;
      out += HANGUL_INITIALS[ini] + HANGUL_MEDIALS[med] + HANGUL_FINALS[fin];
    } else if (KANA_MAP[ch] !== undefined) {
      out += KANA_MAP[ch];
    } else if (CYRILLIC_MAP[ch.toLowerCase()] !== undefined) {
      const rom = CYRILLIC_MAP[ch.toLowerCase()];
      out += ch === ch.toUpperCase() && rom ? rom[0].toUpperCase() + rom.slice(1) : rom;
    } else if (DEVANAGARI_CONSONANTS[ch]) {
      const next = text[i + 1];
      const hasMatraOrVirama = next && DEVANAGARI_VOWELS[next] !== undefined;
      out += DEVANAGARI_CONSONANTS[ch] + (hasMatraOrVirama ? '' : 'a');
    } else if (DEVANAGARI_VOWELS[ch] !== undefined) {
      out += DEVANAGARI_VOWELS[ch];
    } else {
      out += ch;
    }
  }
  return out;
}

const WORD_TAG_REGEX = /<(\d+):(\d+\.?\d*)>/g;
const LINE_TAG_REGEX = /\[(\d+):(\d+\.?\d*)\]/g;

function decodeXmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)));
}

function decodeBase64Utf8(b64) {
  const binary = atob(String(b64).replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function parseTtmlTimestampMs(raw) {
  if (!raw) return 0;
  const parts = String(raw).trim().split(':');
  if (parts.length === 3) {
    return Math.round(
      parseInt(parts[0], 10) * 3600000 + parseInt(parts[1], 10) * 60000 + parseFloat(parts[2]) * 1000
    );
  }
  if (parts.length === 2) {
    return Math.round(parseInt(parts[0], 10) * 60000 + parseFloat(parts[1]) * 1000);
  }
  const secs = parseFloat(parts[0]);
  return Number.isFinite(secs) ? Math.round(secs * 1000) : 0;
}

function parseWordTimedSegment(rawText, lineStartMs) {
  WORD_TAG_REGEX.lastIndex = 0;
  const matches = [...rawText.matchAll(WORD_TAG_REGEX)];
  if (matches.length === 0) {
    return { cleanLine: rawText.trim(), explicitWords: null };
  }

  const words = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const startMs = Math.round(parseInt(m[1], 10) * 60000 + parseFloat(m[2]) * 1000);
    const segStart = m.index + m[0].length;
    const segEnd = i + 1 < matches.length ? matches[i + 1].index : rawText.length;
    const fragment = rawText.slice(segStart, segEnd).trim();
    if (!fragment) continue;
    for (const token of fragment.split(/\s+/)) {
      if (token) words.push({ text: token, startMs, endMs: startMs });
    }
  }

  if (words.length === 0) {
    return { cleanLine: rawText.replace(WORD_TAG_REGEX, '').trim(), explicitWords: null };
  }

  // Group tokens sharing the same timestamp cleanly
  for (let i = 0; i < words.length; i++) {
    const nextDiff = words.find((w, idx) => idx > i && w.startMs > words[i].startMs);
    words[i].endMs = nextDiff ? nextDiff.startMs : Math.max(words[i].startMs + 420, lineStartMs + 2500);
  }

  return {
    cleanLine: words.map(w => w.text).join(' '),
    explicitWords: words
  };
}

export function buildWordTimings(lines) {
  if (!Array.isArray(lines) || lines.length === 0) return [];
  return lines.map((entry, idx) => {
    const startMs = parseInt(entry.startTime, 10) || 0;
    const nextStartMs = idx + 1 < lines.length ? (parseInt(lines[idx + 1].startTime, 10) || startMs + 4000) : startMs + 4500;
    const rawGap = Math.max(700, nextStartMs - startMs);
    const explicitEndMs = entry.endTime ? (parseInt(entry.endTime, 10) || 0) : 0;
    const explicitSpan = explicitEndMs > startMs ? Math.max(550, explicitEndMs - startMs) : 0;
    const activeWindowMs = explicitSpan > 0
      ? Math.min(explicitSpan, Math.max(550, rawGap))
      : (idx + 1 < lines.length
        ? Math.min(Math.max(1000, rawGap - 120), 7500)
        : 4200);

    if (Array.isArray(entry.words) && entry.words.length > 0) {
      return { ...entry, startMs, endMs: startMs + activeWindowMs };
    }

    const lineText = (entry.line || '').trim();
    if (!lineText) {
      return { ...entry, startMs, endMs: startMs + activeWindowMs, words: [] };
    }

    const tokens = lineText.split(/\s+/).filter(Boolean);
    const weights = tokens.map(tok => {
      const letters = tok.replace(/[^\p{L}\p{N}]/gu, '').length;
      return Math.max(1, letters) + 0.65;
    });
    const totalWeight = weights.reduce((s, w) => s + w, 0) || 1;

    let cursorMs = startMs;
    const words = tokens.map((tok, wIdx) => {
      const spanMs = (weights[wIdx] / totalWeight) * activeWindowMs;
      const wStart = Math.round(cursorMs);
      const wEnd = wIdx === tokens.length - 1
        ? Math.round(startMs + activeWindowMs)
        : Math.round(cursorMs + spanMs);
      cursorMs += spanMs;
      return { text: tok, startMs: wStart, endMs: Math.max(wStart + 80, wEnd) };
    });

    return { ...entry, startMs, endMs: startMs + activeWindowMs, words };
  });
}

function hasUsableSyncedLines(lines) {
  if (!Array.isArray(lines)) return false;
  let nonEmpty = 0;
  for (const item of lines) {
    const txt = (item?.line || '').trim();
    if (txt && !/^[\s♪♫]+$/.test(txt)) nonEmpty++;
  }
  return nonEmpty >= MIN_SYNCED_LINES;
}

export function parseLrc(lrcText) {
  if (!lrcText) return [];
  const lines = lrcText.trim().split('\n');
  const parsed = [];
  for (const rawLine of lines) {
    LINE_TAG_REGEX.lastIndex = 0;
    const tags = [...rawLine.matchAll(LINE_TAG_REGEX)];
    if (tags.length === 0) continue;
    const rawContent = rawLine.replace(LINE_TAG_REGEX, '').trim();
    for (const match of tags) {
      const mins = parseInt(match[1], 10);
      const secs = parseFloat(match[2]);
      const startMs = Math.round(mins * 60000 + secs * 1000);
      const { cleanLine, explicitWords } = parseWordTimedSegment(rawContent, startMs);
      parsed.push({
        startTime: String(startMs),
        line: cleanLine,
        ...(explicitWords ? { words: explicitWords } : {})
      });
    }
  }
  parsed.sort((a, b) => parseInt(a.startTime, 10) - parseInt(b.startTime, 10));
  return buildWordTimings(parsed);
}

function parseTtml(ttmlText) {
  if (!ttmlText || typeof ttmlText !== 'string') return [];
  const parsed = [];
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let pMatch;
  while ((pMatch = pRegex.exec(ttmlText)) !== null) {
    const attrs = pMatch[1];
    const beginMatch = attrs.match(/\bbegin="([^"]+)"/i);
    if (!beginMatch) continue;
    const endMatch = attrs.match(/\bend="([^"]+)"/i);
    const startMs = parseTtmlTimestampMs(beginMatch[1]);
    const endMs = endMatch ? parseTtmlTimestampMs(endMatch[1]) : 0;

    const inner = pMatch[2];
    const spanRegex = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
    const words = [];
    let lastSpanEndIdx = 0;
    let sMatch;
    while ((sMatch = spanRegex.exec(inner)) !== null) {
      const sAttrs = sMatch[1];
      if (/role="x-bg"/i.test(sAttrs)) continue;
      const gapBetween = inner.slice(lastSpanEndIdx, sMatch.index);
      const hasSpaceBefore = words.length === 0 || /\s/.test(gapBetween);
      lastSpanEndIdx = sMatch.index + sMatch[0].length;

      const sText = decodeXmlEntities(sMatch[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (!sText) continue;

      const sbMatch = sAttrs.match(/\bbegin="([^"]+)"/i);
      const seMatch = sAttrs.match(/\bend="([^"]+)"/i);
      const wStart = sbMatch ? parseTtmlTimestampMs(sbMatch[1]) : startMs;
      const wEnd = seMatch ? Math.max(wStart + 80, parseTtmlTimestampMs(seMatch[1])) : Math.max(wStart + 250, endMs);

      if (!hasSpaceBefore && words.length > 0) {
        const prev = words[words.length - 1];
        prev.text += sText;
        prev.endMs = Math.max(prev.endMs, wEnd);
      } else {
        for (const tok of sText.split(/\s+/)) {
          if (tok) words.push({ text: tok, startMs: wStart, endMs: wEnd });
        }
      }
    }

    const lineText = words.length > 0
      ? words.map(w => w.text).join(' ')
      : decodeXmlEntities(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

    if (!lineText) continue;
    parsed.push({
      startTime: String(startMs),
      ...(endMs > startMs ? { endTime: String(endMs) } : {}),
      line: lineText,
      ...(words.length > 0 ? { words } : {})
    });
  }
  parsed.sort((a, b) => parseInt(a.startTime, 10) - parseInt(b.startTime, 10));
  return buildWordTimings(parsed);
}

function parseLyricsPlusPayload(data, durationSec) {
  const rawList = data?.lyrics;
  if (!Array.isArray(rawList) || rawList.length < MIN_SYNCED_LINES) return [];

  const metaDur = Number(data?.selectedSongMetadata?.duration || 0);
  if (durationSec > 0 && metaDur > 0 && Math.abs(metaDur - durationSec) > 22) {
    return [];
  }

  const parsed = [];
  for (const item of rawList) {
    const startMs = Math.round(Number(item?.time));
    const lineText = String(item?.text || '').trim();
    if (!Number.isFinite(startMs) || !lineText) continue;
    const durMs = Math.max(0, Math.round(Number(item?.duration) || 0));

    let words = null;
    if (Array.isArray(item?.syllabus) && item.syllabus.length > 0) {
      words = [];
      let prevHadTrailingSpace = true;
      for (const syl of item.syllabus) {
        const rawTok = String(syl?.text || '');
        const cleanTok = rawTok.trim();
        if (!cleanTok) {
          prevHadTrailingSpace = true;
          continue;
        }
        const wStart = Math.round(Number(syl?.time) || startMs);
        const wEnd = Math.max(wStart + 80, wStart + Math.round(Number(syl?.duration) || 200));
        if (!prevHadTrailingSpace && words.length > 0) {
          const prev = words[words.length - 1];
          prev.text += cleanTok;
          prev.endMs = Math.max(prev.endMs, wEnd);
        } else {
          words.push({ text: cleanTok, startMs: wStart, endMs: wEnd });
        }
        prevHadTrailingSpace = /\s$/.test(rawTok);
      }
      if (words.length === 0) words = null;
    }

    parsed.push({
      startTime: String(startMs),
      ...(durMs > 200 ? { endTime: String(startMs + durMs) } : {}),
      line: lineText,
      ...(words ? { words } : {})
    });
  }
  return buildWordTimings(parsed);
}

export function cleanTrackTitle(title, artistHint = '') {
  if (!title) return '';
  let cleaned = title
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/\b(feat|ft|featuring)\.?\s+.*$/gi, '')
    .replace(/\b(official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|lyrics|audio|video|visualizer|hd|4k)\b/gi, '')
    .replace(/[-–—]\s*(from\s+.*|ost|soundtrack)/gi, '')
    .trim();
  // Handle "Artist - Song Title" format common on YouTube Music Videos
  const dashIdx = cleaned.indexOf(' - ');
  if (dashIdx > 1) {
    const left = cleaned.slice(0, dashIdx).trim();
    const right = cleaned.slice(dashIdx + 3).trim();
    const normArtist = (artistHint || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const normLeft = left.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (right && (normLeft === normArtist || (normArtist && normLeft.includes(normArtist)) || !artistHint)) {
      cleaned = right;
    }
  }
  return cleaned;
}

export function cleanArtistName(artist) {
  if (!artist) return '';
  return artist
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/[,&/].*$/, '')
    .trim();
}

export function parseDurationToSeconds(duration) {
  if (!duration) return 0;
  const parts = String(duration).split(':');
  if (parts.length === 3) {
    return parseInt(parts[0], 10) * 3600 + parseInt(parts[1], 10) * 60 + parseInt(parts[2], 10);
  }
  if (parts.length === 2) {
    return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
  }
  return parseInt(duration, 10) || 0;
}

const UNWANTED_VARIANT_REGEX = /\b(instrumental|karaoke|off\s*vocal|backing\s*track|8d\s*audio|slowed|reverb|sped\s*up|nightcore|remix|cover|parody|tribute|ringtone)\b/i;

function normalizeMatchText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtistTokens(artistStr) {
  if (!artistStr) return [];
  return String(artistStr)
    .split(/[,&/|•]+|\b(?:feat|ft|featuring|with|and|x)\b\.?/gi)
    .map(part => normalizeMatchText(part.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '')))
    .filter(part => part.length >= 2);
}

function hasArtistOverlap(candArtist, targetArtists) {
  if (!candArtist || !Array.isArray(targetArtists) || targetArtists.length === 0) return false;
  const candParts = splitArtistTokens(candArtist);
  const candFull = normalizeMatchText(candArtist);
  if (candParts.length === 0 && !candFull) return false;

  for (const tArt of targetArtists) {
    if (candFull === tArt || candFull.includes(tArt) || tArt.includes(candFull)) return true;
    for (const cArt of candParts) {
      if (cArt === tArt || cArt.includes(tArt) || tArt.includes(cArt)) return true;
      const tWords = tArt.split(' ').filter(w => w.length >= 3);
      if (tWords.length > 0 && tWords.every(w => cArt.includes(w))) return true;
    }
  }
  return false;
}

function stripTitleParens(title) {
  return String(title || '')
    .replace(/\(.*?\)|\[.*?\]|【.*?】|（.*?）/g, '')
    .replace(/\b(feat|ft|featuring)\.?\s+.*$/gi, '')
    .replace(/\b(official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|lyrics|audio|video|visualizer|hd|4k)\b/gi, '')
    .replace(/[-–—]\s*(from\s+.*|ost|soundtrack)\s*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTitleMatchScore(candTitle, targetCleanTitle, targetRawTitle = '') {
  const normRawTarget = normalizeMatchText(targetRawTitle || targetCleanTitle);
  const normTarget = normalizeMatchText(stripTitleParens(targetCleanTitle));
  const normRawCand = normalizeMatchText(candTitle);
  const normCand = normalizeMatchText(stripTitleParens(candTitle));

  if (!normTarget || !normCand) return -1;

  // Reject instrumental/karaoke/remix/cover mismatches when the user didn't search for them
  const targetWantsVariant = UNWANTED_VARIANT_REGEX.test(targetRawTitle || targetCleanTitle);
  if (!targetWantsVariant) {
    if (/\b(instrumental|karaoke|off\s*vocal|backing\s*track)\b/i.test(candTitle)) return -1;
  }

  let penalty = 0;
  if (!targetWantsVariant && UNWANTED_VARIANT_REGEX.test(candTitle)) {
    penalty += 35;
  }

  if (normRawCand === normRawTarget) return 110 - penalty;
  if (normCand === normTarget) return 100 - penalty;

  const tWords = normTarget.split(' ').filter(Boolean);
  const cWords = normCand.split(' ').filter(Boolean);

  // Short / single-word titles (e.g. "Dil", "Pal", "Tum", "Stay") must match the stripped title exactly
  // so songs like "Dil Ibaadat" or "Ae Dil Hai Mushkil" never false-match "Dil".
  if (tWords.length <= 1 || cWords.length <= 1) {
    return -1;
  }

  const cSet = new Set(cWords);
  const tSet = new Set(tWords);
  let targetHits = 0;
  for (const w of tWords) {
    if (cSet.has(w)) targetHits++;
  }
  let candHits = 0;
  for (const w of cWords) {
    if (tSet.has(w)) candHits++;
  }

  const recall = targetHits / tWords.length;
  const precision = candHits / cWords.length;
  if (recall < 0.75 || precision < 0.65) return -1;

  return Math.round(((recall + precision) / 2) * 85) - penalty;
}

function scoreLyricsCandidate({ candTitle, candArtist, candDurationSec }, { cleanTitle, rawTitle, targetArtists, durationSec, maxDurationDiff = 15, requireArtistIfPresent = true }) {
  const titleScore = getTitleMatchScore(candTitle, cleanTitle, rawTitle);
  if (titleScore < 50) return -1;

  let durDiff = 0;
  if (durationSec > 0 && candDurationSec > 0) {
    durDiff = Math.abs(candDurationSec - durationSec);
    if (durDiff > maxDurationDiff) return -1;
  }

  const hasTargetArtist = Array.isArray(targetArtists) && targetArtists.length > 0;
  const artistMatched = hasTargetArtist && candArtist ? hasArtistOverlap(candArtist, targetArtists) : false;

  if (requireArtistIfPresent && hasTargetArtist && candArtist && !artistMatched) {
    return -1;
  }

  return titleScore + (artistMatched ? 40 : 0) - Math.round(durDiff * 2);
}

async function fetchLrclibSynced(cleanTitle, cleanArtist, durationSec, matchContext = {}) {
  const targetArtists = matchContext.targetArtists || splitArtistTokens(cleanArtist);
  const rawTitle = matchContext.rawTitle || cleanTitle;

  const tryExactGet = async () => {
    let getUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(cleanArtist)}`;
    if (durationSec > 0) getUrl += `&duration=${durationSec}`;
    const data = await _providerFetchJson('lrclib', getUrl, { timeoutMs: 2500 });
    if (data?.syncedLyrics) {
      const titleOk = !data.trackName || getTitleMatchScore(data.trackName, cleanTitle, rawTitle) >= 50;
      const durOk = !durationSec || !data.duration || Math.abs(data.duration - durationSec) <= 22;
      if (titleOk && durOk) {
        const parsed = parseLrc(data.syncedLyrics);
        if (hasUsableSyncedLines(parsed)) {
          return { hasTimestamps: true, lyrics: parsed, source: 'lrclib' };
        }
      }
    }
    return null;
  };

  const trySearch = async () => {
    const searchUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`.trim())}`;
    const results = await _providerFetchJson('lrclib', searchUrl, { timeoutMs: 2500 });
    if (Array.isArray(results) && results.length > 0) {
      let best = null;
      let bestScore = -1;
      for (const r of results) {
        if (!r?.syncedLyrics || r.syncedLyrics.split('\n').length < MIN_SYNCED_LINES) continue;
        const score = scoreLyricsCandidate(
          { candTitle: r.trackName || r.name || '', candArtist: r.artistName || '', candDurationSec: Number(r.duration || 0) },
          { cleanTitle, rawTitle, targetArtists, durationSec, maxDurationDiff: 15, requireArtistIfPresent: true }
        );
        if (score > bestScore) {
          bestScore = score;
          best = r;
        }
      }
      if (best?.syncedLyrics) {
        const parsed = parseLrc(best.syncedLyrics);
        if (hasUsableSyncedLines(parsed)) {
          return { hasTimestamps: true, lyrics: parsed, source: 'lrclib' };
        }
      }
    }
    return null;
  };

  // Hedge: start exact /get immediately; if still unresolved after 250ms, run /search in parallel
  return new Promise((resolve) => {
    let settled = false;
    let remaining = 2;
    let hedgeTimer = null;

    const finish = (val) => {
      if (settled) return;
      if (val) {
        settled = true;
        if (hedgeTimer) clearTimeout(hedgeTimer);
        resolve(val);
      } else {
        remaining--;
        if (remaining <= 0) {
          settled = true;
          if (hedgeTimer) clearTimeout(hedgeTimer);
          resolve(null);
        }
      }
    };

    const launchSearch = () => {
      hedgeTimer = null;
      if (settled) return;
      trySearch().then(finish).catch(() => finish(null));
    };

    hedgeTimer = setTimeout(launchSearch, 250);
    tryExactGet()
      .then((hit) => {
        if (hit) {
          finish(hit);
        } else {
          if (hedgeTimer) {
            clearTimeout(hedgeTimer);
            launchSearch();
          }
          finish(null);
        }
      })
      .catch(() => {
        if (hedgeTimer) {
          clearTimeout(hedgeTimer);
          launchSearch();
        }
        finish(null);
      });
  });
}

async function fetchLrclibStrictTitleFallback(cleanTitle, durationSec, matchContext = {}) {
  if (!cleanTitle || !durationSec || durationSec <= 0) return null;
  const rawTitle = matchContext.rawTitle || cleanTitle;
  const cleanAlbum = normalizeMatchText(stripTitleParens(matchContext.cleanAlbum || ''));
  const normTarget = normalizeMatchText(stripTitleParens(cleanTitle));
  const tWords = normTarget.split(' ').filter(Boolean);
  // Single-word titles require album/movie overlap when artist differs so random tracks never collide.
  if (tWords.length <= 1 && cleanAlbum.length < 3) return null;

  try {
    let url = `https://lrclib.net/api/search?track_name=${encodeURIComponent(cleanTitle)}`;
    if (cleanAlbum.length >= 3) {
      url += `&q=${encodeURIComponent(`${cleanTitle} ${matchContext.cleanAlbum}`.trim())}`;
    }
    const results = await _providerFetchJson('lrclib', url, { timeoutMs: 2500 });
    if (!Array.isArray(results) || results.length === 0) return null;

    let best = null;
    let bestDiff = Infinity;
    for (const r of results) {
      if (!r?.syncedLyrics || r.syncedLyrics.split('\n').length < MIN_SYNCED_LINES) continue;
      const candTitle = r.trackName || r.name || '';
      const normCand = normalizeMatchText(stripTitleParens(candTitle));
      if (!normCand || normCand !== normTarget) continue;
      const titleScore = getTitleMatchScore(candTitle, cleanTitle, rawTitle);
      if (titleScore < 95) continue;

      const candDur = Number(r.duration || 0);
      if (candDur <= 0) continue;
      const durDiff = Math.abs(candDur - durationSec);
      if (durDiff > 4) continue;

      if (cleanAlbum.length >= 3) {
        const albumHaystack = normalizeMatchText(`${r.albumName || ''} ${candTitle}`);
        const albumWords = cleanAlbum.split(' ').filter(w => w.length >= 3);
        const albumMatched = albumWords.length > 0 && albumWords.every(w => albumHaystack.includes(w));
        if (!albumMatched && tWords.length <= 1) continue;
      }

      if (durDiff < bestDiff) {
        bestDiff = durDiff;
        best = r;
      }
    }

    if (best?.syncedLyrics) {
      const parsed = parseLrc(best.syncedLyrics);
      if (hasUsableSyncedLines(parsed)) {
        return { hasTimestamps: true, lyrics: parsed, source: 'lrclib' };
      }
    }
  } catch {}

  return null;
}

async function fetchLyricsPlusSynced(cleanTitle, cleanArtist, durationSec, matchContext = {}) {
  if (!cleanTitle) return null;
  const rawTitle = matchContext.rawTitle || cleanTitle;
  try {
    let url = `https://lyricsplus.binimum.org/v2/lyrics/get?title=${encodeURIComponent(cleanTitle)}&artist=${encodeURIComponent(cleanArtist || '')}`;
    if (durationSec > 0) url += `&duration=${durationSec}`;
    const data = await _providerFetchJson('lyricsplus', url, { timeoutMs: 2800 });
    if (data) {
      const metaTitle = data?.selectedSongMetadata?.title;
      if (metaTitle && getTitleMatchScore(metaTitle, cleanTitle, rawTitle) < 50) {
        return null;
      }
      const parsed = parseLyricsPlusPayload(data, durationSec);
      if (hasUsableSyncedLines(parsed)) {
        return { hasTimestamps: true, lyrics: parsed, source: 'lyricsplus' };
      }
    }
  } catch {}
  return null;
}

async function fetchBetterLyricsSynced(cleanTitle, cleanArtist, durationSec) {
  if (!cleanTitle || !cleanArtist) return null;
  try {
    let url = `https://lyrics-api.boidu.dev/getLyrics?s=${encodeURIComponent(cleanTitle)}&a=${encodeURIComponent(cleanArtist)}`;
    if (durationSec > 0) url += `&d=${durationSec}`;
    const data = await _providerFetchJson('betterlyrics', url, { timeoutMs: 2500 });
    if (!data) return null;

    if (typeof data.ttml === 'string' && data.ttml.length > 20) {
      const ttmlLines = parseTtml(data.ttml);
      if (hasUsableSyncedLines(ttmlLines)) {
        return { hasTimestamps: true, lyrics: ttmlLines, source: 'betterlyrics' };
      }
    }
    if (typeof data.lrc === 'string' && data.lrc.length > 20) {
      const lrcLines = parseLrc(data.lrc);
      if (hasUsableSyncedLines(lrcLines)) {
        return { hasTimestamps: true, lyrics: lrcLines, source: 'betterlyrics' };
      }
    }
  } catch {}
  return null;
}

async function fetchKugouSynced(cleanTitle, cleanArtist, durationSec, matchContext = {}) {
  if (!cleanTitle) return null;
  const targetArtists = matchContext.targetArtists || splitArtistTokens(cleanArtist);
  const rawTitle = matchContext.rawTitle || cleanTitle;
  try {
    const keyword = cleanArtist ? `${cleanArtist} - ${cleanTitle}` : cleanTitle;
    const durMsParam = durationSec > 0 ? `&duration=${durationSec * 1000}` : '';
    const searchUrl = `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(keyword)}${durMsParam}`;
    const searchData = await _providerFetchJson('kugou', searchUrl, { timeoutMs: 2500 });
    const candidates = Array.isArray(searchData?.candidates) ? searchData.candidates : [];
    if (candidates.length === 0) return null;

    let picked = null;
    let bestScore = -1;
    for (const c of candidates) {
      if (!c?.id || !c?.accesskey) continue;
      const score = scoreLyricsCandidate(
        { candTitle: c.song || '', candArtist: c.singer || '', candDurationSec: Number(c.duration || 0) / 1000 },
        { cleanTitle, rawTitle, targetArtists, durationSec, maxDurationDiff: 15, requireArtistIfPresent: true }
      );
      if (score > bestScore) {
        bestScore = score;
        picked = c;
      }
    }
    if (!picked) return null;

    const dlUrl = `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(picked.id)}&accesskey=${encodeURIComponent(picked.accesskey)}&fmt=lrc`;
    const dlData = await _providerFetchJson('kugou', dlUrl, { timeoutMs: 2500 });
    if (!dlData?.content) return null;

    const lrcText = decodeBase64Utf8(dlData.content);
    const parsed = parseLrc(lrcText);
    if (hasUsableSyncedLines(parsed)) {
      return { hasTimestamps: true, lyrics: parsed, source: 'kugou' };
    }
  } catch {}
  return null;
}

async function fetchNeteaseSynced(cleanTitle, cleanArtist, durationSec, matchContext = {}) {
  if (!cleanTitle) return null;
  const targetArtists = matchContext.targetArtists || splitArtistTokens(cleanArtist);
  const rawTitle = matchContext.rawTitle || cleanTitle;
  try {
    const q = `${cleanTitle} ${cleanArtist || ''}`.trim();
    const headers = {
      Referer: 'https://music.163.com/',
      'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36'
    };
    const searchUrl = `https://music.163.com/api/search/get/web?s=${encodeURIComponent(q)}&type=1&limit=5`;
    const searchData = await _providerFetchJson('netease', searchUrl, { headers, timeoutMs: 2500 });
    const songs = Array.isArray(searchData?.result?.songs) ? searchData.result.songs : [];
    if (songs.length === 0) return null;

    let picked = null;
    let bestScore = -1;
    for (const s of songs) {
      if (!s?.id) continue;
      const candArtist = Array.isArray(s.artists) ? s.artists.map(a => a?.name).filter(Boolean).join(', ') : '';
      const score = scoreLyricsCandidate(
        { candTitle: s.name || '', candArtist, candDurationSec: Number(s.duration || 0) / 1000 },
        { cleanTitle, rawTitle, targetArtists, durationSec, maxDurationDiff: 15, requireArtistIfPresent: true }
      );
      if (score > bestScore) {
        bestScore = score;
        picked = s;
      }
    }
    if (!picked) return null;

    const lyricUrl = `https://music.163.com/api/song/lyric?id=${encodeURIComponent(picked.id)}&lv=1&kv=1&tv=-1`;
    const lyricData = await _providerFetchJson('netease', lyricUrl, { headers, timeoutMs: 2500 });
    const rawLrc = lyricData?.lrc?.lyric;
    if (!rawLrc) return null;

    const parsed = parseLrc(rawLrc);
    if (hasUsableSyncedLines(parsed)) {
      return { hasTimestamps: true, lyrics: parsed, source: 'netease' };
    }
  } catch {}
  return null;
}

/**
 * Fetches strictly time-synced (line or word-level) lyrics completely on-device.
 * Preserves 50K-250K+ scalability via Google CDN first, IndexedDB persistence,
 * per-provider rate-limit backoff, and sequential short-circuit waterfall.
 */
export async function fetchLyricsClient(trackOrTitle, maybeArtistOrApiBase, maybeDurationOrCustomFetch, maybeDuration) {
  let title = '';
  let artist = '';
  let duration = '';
  let trackId = '';
  let album = '';

  if (typeof trackOrTitle === 'object' && trackOrTitle !== null) {
    title = trackOrTitle.title || '';
    artist = trackOrTitle.artist || '';
    duration = trackOrTitle.duration || '';
    trackId = trackOrTitle.id || '';
    album = trackOrTitle.album || '';
  } else {
    title = trackOrTitle || '';
    artist = maybeArtistOrApiBase || '';
    duration = maybeDurationOrCustomFetch || '';
  }

  if (!title) return { hasTimestamps: false, lyrics: 'Lyrics not available for this track.' };

  const cleanArtist = cleanArtistName(artist);
  const cleanTitle = cleanTrackTitle(title, cleanArtist);
  const durationSec = parseDurationToSeconds(duration);
  const matchContext = {
    rawTitle: title,
    targetArtists: splitArtistTokens(artist),
    cleanAlbum: cleanTrackTitle(album, '')
  };
  const cacheKey = trackId || `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`;

  // 0. Instant IndexedDB Local Lyrics Cache (0 network calls on replay)
  // Re-queries stale/low-schema or plain/unavailable entries when online so matching upgrades take effect.
  const cached = await getCachedLyricsFromDB(cacheKey);
  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (cached) {
    const cachedSchema = Number(cached.cacheSchema) || 1;
    if ((cachedSchema >= MIN_SYNCED_CACHE_SCHEMA || !isOnline) && cached.hasTimestamps && hasUsableSyncedLines(cached.lyrics)) {
      return { hasTimestamps: true, lyrics: cached.lyrics, source: cached.source || 'cache' };
    }
    if (cachedSchema >= CURRENT_CACHE_SCHEMA && cached.notFound) {
      if (typeof cached.cachedAt === 'number' && (Date.now() - cached.cachedAt) < IDB_NOT_FOUND_TTL_MS) {
        return { hasTimestamps: false, lyrics: 'Lyrics not available for this track.' };
      }
    }
  }

  // 0.5 Negative cache for tracks recently confirmed unavailable
  const negExpiresAt = _notFoundCache.get(cacheKey);
  if (typeof negExpiresAt === 'number') {
    if (Date.now() < negExpiresAt) {
      return { hasTimestamps: false, lyrics: 'Lyrics not available for this track.' };
    }
    _notFoundCache.delete(cacheKey);
  }

  // Deduplicate simultaneous calls for the same track
  if (_inFlightLyrics.has(cacheKey)) {
    return _inFlightLyrics.get(cacheKey);
  }

  const cacheAndReturn = (result) => {
    const out = { ...result, cacheSchema: CURRENT_CACHE_SCHEMA };
    saveLyricsToDB(cacheKey, out).catch(() => {});
    return out;
  };

  const work = (async () => {
    // 1-2. Google CDN Primary & Secondary in parallel (infinite scale), with hedged LRCLIB overlap
    const runSyncedRace = (attempts) => new Promise((resolve) => {
      let pending = attempts.length;
      let resolved = false;
      if (pending === 0) {
        resolve(null);
        return;
      }
      for (const fn of attempts) {
        Promise.resolve()
          .then(fn)
          .then((hit) => {
            if (!resolved && hit?.hasTimestamps && hasUsableSyncedLines(hit.lyrics)) {
              resolved = true;
              resolve(hit);
            }
          })
          .catch(() => {})
          .finally(() => {
            pending--;
            if (!resolved && pending <= 0) {
              resolved = true;
              resolve(null);
            }
          });
      }
    });

    if (trackId) {
      let lrclibPromise = null;
      const startLrclibOnce = () => {
        if (!lrclibPromise) {
          lrclibPromise = fetchLrclibSynced(cleanTitle, cleanArtist, durationSec, matchContext).catch(() => null);
        }
        return lrclibPromise;
      };
      // If neither Google CDN provider responds within 350ms, overlap LRCLIB to eliminate waterfall delay
      const lrclibTimer = setTimeout(startLrclibOnce, 350);

      const cdnHit = await runSyncedRace([
        async () => {
          const ytLyrics = await fetchYTMusicLyricsClient(trackId);
          if (ytLyrics?.hasTimestamps && hasUsableSyncedLines(ytLyrics.lyrics)) {
            return {
              hasTimestamps: true,
              lyrics: buildWordTimings(ytLyrics.lyrics),
              source: ytLyrics.source || 'ytmusic_synced'
            };
          }
          return null;
        },
        async () => {
          const capLyrics = await fetchYouTubeCaptionsLyricsClient(trackId);
          if (capLyrics?.hasTimestamps && hasUsableSyncedLines(capLyrics.lyrics)) {
            return {
              hasTimestamps: true,
              lyrics: buildWordTimings(capLyrics.lyrics),
              source: 'yt_captions'
            };
          }
          return null;
        }
      ]);

      clearTimeout(lrclibTimer);
      if (cdnHit) {
        return cacheAndReturn(cdnHit);
      }

      // 3. Await already-hedged LRCLIB promise
      try {
        const lrclibHit = await startLrclibOnce();
        if (lrclibHit?.hasTimestamps && hasUsableSyncedLines(lrclibHit.lyrics)) {
          return cacheAndReturn(lrclibHit);
        }
      } catch {}
    } else {
      // No trackId: go straight to LRCLIB
      try {
        const lrclibHit = await fetchLrclibSynced(cleanTitle, cleanArtist, durationSec, matchContext);
        if (lrclibHit?.hasTimestamps && hasUsableSyncedLines(lrclibHit.lyrics)) {
          return cacheAndReturn(lrclibHit);
        }
      } catch {}
    }

    // 4. Staged parallel synced fallbacks (fast response + isolated per-provider cooldowns)

    const wordSyncedHit = await runSyncedRace([
      () => fetchLyricsPlusSynced(cleanTitle, cleanArtist, durationSec, matchContext),
      () => fetchBetterLyricsSynced(cleanTitle, cleanArtist, durationSec)
    ]);
    if (wordSyncedHit) {
      return cacheAndReturn(wordSyncedHit);
    }

    const asianCdnHit = await runSyncedRace([
      () => fetchKugouSynced(cleanTitle, cleanArtist, durationSec, matchContext),
      () => fetchNeteaseSynced(cleanTitle, cleanArtist, durationSec, matchContext)
    ]);
    if (asianCdnHit) {
      return cacheAndReturn(asianCdnHit);
    }

    // 5. Final guarded fallback for composer-credited soundtracks (exact title + <=4s duration, or 1-word + album)
    try {
      const relaxedHit = await fetchLrclibStrictTitleFallback(cleanTitle, durationSec, matchContext);
      if (relaxedHit?.hasTimestamps && hasUsableSyncedLines(relaxedHit.lyrics)) {
        return cacheAndReturn(relaxedHit);
      }
    } catch {}

    // Persist negative cache only when providers were healthy (no transient rate-limit cooldown)
    if (!_anyExternalProviderCoolingDown()) {
      _notFoundCache.set(cacheKey, Date.now() + NOT_FOUND_TTL_MS);
      if (_notFoundCache.size > 500) {
        const oldestKey = _notFoundCache.keys().next().value;
        if (oldestKey) _notFoundCache.delete(oldestKey);
      }
      saveLyricsToDB(cacheKey, {
        hasTimestamps: false,
        lyrics: null,
        notFound: true,
        source: 'none',
        cacheSchema: CURRENT_CACHE_SCHEMA
      }).catch(() => {});
    }

    return { hasTimestamps: false, lyrics: 'Lyrics not available for this track.' };
  })();

  _inFlightLyrics.set(cacheKey, work);
  try {
    return await work;
  } finally {
    _inFlightLyrics.delete(cacheKey);
  }
}
