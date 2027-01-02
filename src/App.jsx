import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback, lazy, Suspense, memo } from 'react';
import { 
  Music, ArrowLeft, Play, Activity, RefreshCw, Pause, SkipBack, SkipForward, 
  Shuffle, X, Repeat, Heart, Mic2, ListMusic, Volume2, VolumeX, Network, ArrowRight, 
  Zap, Triangle, Waves, Square, ActivitySquare, Hexagon, Search, Download, 
  CheckCircle, Trash2, Home, Library as LibraryIcon, ChevronDown, Sparkles, 
  Flame, Moon, Headphones, Disc3, Radio, Compass, User, TrendingUp, BarChart2, History,
  Sliders, Settings as SettingsIcon, ShieldCheck, Lock, LogOut, CheckCircle2,
  Infinity, Plus, ListPlus, Video, ExternalLink
} from 'lucide-react';
const Library = lazy(() => import('./Library.jsx'));
const Settings = lazy(() => import('./Settings.jsx'));
const GoogleAuthModal = lazy(() => import('./components/GoogleAuthModal.jsx'));
const DNACanvas = lazy(() => import('./components/DNACanvas.jsx'));
import SectionErrorBoundary from './components/SectionErrorBoundary.jsx';
import { fetchLyricsClient, buildWordTimings, romanizeText } from './utils/lyrics.js';
import { checkOfficialUpdate, startNativeApkUpdate } from './utils/updater.js';
import { 
  getStoredUser, 
  signOutGoogle, 
  initGoogleIdentityServices,
  handleOAuthRedirectHash,
  launchGoogleOAuthTab
} from './utils/auth.js';
import { 
  getAppSettings, 
  saveAppSettings, 
  applyThemeToDOM,
  normalizeAudioQuality,
  normalizeDownloadNetwork,
  canDownloadOnCurrentNetwork
} from './utils/settings.js';
import { 
  GENRE_SOUNDBANKS,
  generateUniqueFeed, 
  getInstantPersonalizedFeed,
  invalidateFeedCache,
  warmFeedCache,
  shuffleForSession,
  getTimeOfDayContext 
} from './utils/personalization.js';
import { 
  GLOBAL_SOUND_RADARS, 
  EDITORIAL_DISCOVERY_STATIONS, 
  getDiscoveryStationQueue, 
  getNextContinuousDiscoveryTrack,
  getSonicViewRecommendations 
} from './utils/discoveryEngine.js';
import { 
  initWebAudioEQ, 
  applyEQToNodes, 
  getStoredEQConfig, 
  saveEQConfig, 
  EQ_FREQUENCIES, 
  EQ_PRESETS 
} from './utils/equalizer.js';
import { isPodcastOrNonMusic } from './utils/nonMusicFilter.js';
import { 
  saveTrackToDB, 
  getTrackFromDB, 
  getAllSavedTracks, 
  deleteTrackFromDB, 
  getRecentHistory, 
  addRecentHistory, 
  getUserTasteProfile, 
  recordListeningEvent, 
  recordListeningSeconds,
  clearListeningHistory,
  getFavorites,
  isFavorite,
  toggleFavorite,
  recordPlaybackFeedback,
  getUserPlaylists,
  saveUserPlaylist,
  syncPlaylistWithTasteProfile,
  getRecentSearches,
  addRecentSearch,
  removeRecentSearch,
  clearRecentSearches
} from './utils/db.js';
import { searchYouTubeMusic, enrichSearchYearsClient, fetchRegionalTopSongsClient, fetchTrendingMusicVideosClient, getCachedMusicVideos, fetchRadioRecommendationsClient, fetchSearchSuggestionsClient, fetchDirectAudioStreamClient, resolveDirectAudioUrlClient, clearCachedDirectStream, fetchPlaylistClient, syncRemoteClientConfig, getDynamicClientConfig } from './utils/ytClient.js';
import { MusicVideosShelf, MusicVideoModal } from './components/MusicVideosShelf.jsx';
const ImportPlaylistModal = lazy(() => import('./components/ImportPlaylistModal.jsx'));
import { synthesizeMusicDNA } from './utils/dnaAnalyzer.js';
import { callNativeAsync } from './utils/nativeBridge.js';
import { getPlaybackTime, setPlaybackTime, subscribePlaybackTime } from './utils/playbackClock.js';
const AdvancedRecPanel = lazy(() => import('./advancedRec/AdvancedRecPanel.jsx'));
import { recordAdaptiveEvent } from './advancedRec/engine.js';

const isNativeClient = () =>
  typeof window !== 'undefined' &&
  Boolean(
    window.AndroidAudio ||
    window.Capacitor?.isNativePlatform?.() ||
    ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      /Android|iPhone|iPad/i.test(navigator.userAgent))
  );

const getApiBase = () => {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname || '';
    const port = window.location.port || '';
    // Native Android/Capacitor APK operates strictly on-device with zero central backend dependency
    if (isNativeClient()) {
      return '';
    }
    // If running in Vite dev server (port 5173), use relative path to leverage Vite proxy
    if (port === '5173') {
      return '';
    }
    if (host && (host.startsWith('192.168.') || host.startsWith('10.') || host.startsWith('172.'))) {
      return `http://${host}:8000`;
    }
    if (host === 'localhost' || host === '127.0.0.1') {
      return 'http://127.0.0.1:8000';
    }
  }
  return import.meta.env.VITE_API_BASE || '';
};

const API_BASE = getApiBase();

const customFetch = (url, options = {}) => {
  return fetch(url, {
    ...options,
    headers: {
      ...options.headers,
      "ngrok-skip-browser-warning": "69420"
    }
  });
};

const isReachableBackend = (base) => {
  if (typeof window === 'undefined') return false;
  if (isNativeClient()) {
    return false;
  }
  return Boolean(base || window.location.port === '5173');
};

const isWebDemoMode = () =>
  typeof window !== 'undefined' &&
  !window.AndroidAudio &&
  !window.Capacitor?.isNativePlatform?.();

const parseDurationSeconds = (dur) => {
  if (typeof dur === 'number' && dur > 0) return dur;
  if (typeof dur !== 'string' || !dur.includes(':')) return 210;
  const parts = dur.trim().split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 210;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 210;
};

// On-device next-track stream pre-warming for native ExoPlayer (0 server load)
let webPrefetchAudio = null;
const prefetchTrackStream = (trackId, quality = 'high', warmAudioBuffer = false) => {
  if (!trackId || typeof trackId !== 'string' || trackId.startsWith('jiosaavn:') || trackId.startsWith('local_')) return;
  if (typeof window === 'undefined' || window.AndroidAudio) return;
  resolveDirectAudioUrlClient(trackId, quality)
    .then((url) => {
      if (!warmAudioBuffer || !url || window.AndroidAudio) return;
      try {
        if (!webPrefetchAudio) {
          webPrefetchAudio = new Audio();
          webPrefetchAudio.preload = 'auto';
          webPrefetchAudio.muted = true;
        }
        if (webPrefetchAudio.src !== url) {
          webPrefetchAudio.src = url;
          webPrefetchAudio.load();
        }
      } catch {}
    })
    .catch(() => {});
};

const FALLBACK_ALBUM_ART = '/music_placeholder.svg';

const extractYtIdFromImg = (src) => {
  const m = String(src || '').match(/i\.ytimg\.com\/vi(?:_webp)?\/([A-Za-z0-9_-]{6,})\//);
  return m ? m[1] : null;
};

const resolvedThumbCache = new Map();
const resolvedHdArtCache = new Map();

const cacheResolvedArt = (cache, key, val) => {
  if (!key || !val) return;
  if (cache.size >= 400) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, val);
};

const resolveArtworkUrl = (url, trackId = null, quality = 'hd') => {
  const cleanUrl = typeof url === 'string' ? url.trim() : '';
  const hasYtId = trackId && typeof trackId === 'string' && !trackId.startsWith('local_') && !trackId.startsWith('jiosaavn:');
  const cache = quality === 'thumb' ? resolvedThumbCache : resolvedHdArtCache;

  if (hasYtId && cache.has(trackId)) {
    return cache.get(trackId);
  }

  if (!cleanUrl) {
    if (!hasYtId) return '/dna.png';
    return quality === 'thumb'
      ? `https://i.ytimg.com/vi/${trackId}/hqdefault.jpg`
      : `https://i.ytimg.com/vi/${trackId}/maxresdefault.jpg`;
  }
  if (cleanUrl.includes('googleusercontent.com') || cleanUrl.includes('ggpht.com')) {
    if (cleanUrl.includes('=')) {
      const suffix = quality === 'thumb' ? '=w360-h360-l80-rj' : '=w720-h720-l90-rj';
      return cleanUrl.split('=')[0] + suffix;
    }
    return cleanUrl;
  }
  if (cleanUrl.includes('saavncdn.com')) {
    return cleanUrl.replace(/(?:-|_)(?:50x50|150x150)(\.[a-z0-9]+)$/i, '-500x500$1');
  }
  if (quality === 'thumb') {
    if (/i\.ytimg\.com\/vi(?:_webp)?\/[A-Za-z0-9_-]+\/default\.(?:jpg|webp)/i.test(cleanUrl)) {
      const id = extractYtIdFromImg(cleanUrl) || (hasYtId ? trackId : null);
      if (id) return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    }
    return cleanUrl;
  }
  if (/i\.ytimg\.com\/vi(?:_webp)?\/[A-Za-z0-9_-]+\/(?:default|mqdefault|hqdefault|sddefault)\.(?:jpg|webp)/i.test(cleanUrl)) {
    const id = extractYtIdFromImg(cleanUrl) || (hasYtId ? trackId : null);
    if (id) return `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;
  }
  return cleanUrl;
};

const getHighResArt = (url, trackId = null) => resolveArtworkUrl(url, trackId, 'hd');
const getThumbArt = (url, trackId = null) => resolveArtworkUrl(url, trackId, 'thumb');

const handleArtworkError = (e, trackId) => {
  const img = e.currentTarget;
  const current = img.src || '';
  if (!current || current.includes('music_placeholder.svg') || current.includes('/dna.png')) {
    return;
  }
  const ytId = (trackId && typeof trackId === 'string' && !trackId.startsWith('local_') && !trackId.startsWith('jiosaavn:'))
    ? trackId
    : extractYtIdFromImg(current);

  const applyFallback = (nextUrl) => {
    if (ytId) {
      cacheResolvedArt(resolvedHdArtCache, ytId, nextUrl);
      if (!nextUrl.includes('maxresdefault.jpg')) {
        cacheResolvedArt(resolvedThumbCache, ytId, nextUrl);
      }
    }
    img.src = nextUrl;
  };

  if (ytId) {
    if (current.includes('maxresdefault.jpg')) {
      applyFallback(`https://i.ytimg.com/vi/${ytId}/sddefault.jpg`);
      return;
    }
    if (current.includes('sddefault.jpg')) {
      applyFallback(`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`);
      return;
    }
    if (current.includes('hqdefault.jpg')) {
      applyFallback(`https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`);
      return;
    }
    if (current.includes('googleusercontent.com') || current.includes('ggpht.com')) {
      applyFallback(`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`);
      return;
    }
  }
  if (ytId) {
    cacheResolvedArt(resolvedThumbCache, ytId, '/music_placeholder.svg');
    cacheResolvedArt(resolvedHdArtCache, ytId, '/music_placeholder.svg');
  }
  img.src = '/music_placeholder.svg';
};

const handleArtworkLoad = (e, trackId = null) => {
  const img = e.currentTarget;
  // YouTube returns a 120x90 grey placeholder when maxresdefault/sddefault is unavailable
  if (img.naturalWidth === 120 && img.naturalHeight === 90) {
    handleArtworkError(e, trackId || extractYtIdFromImg(img.src));
  }
};

function TrackPlayButton({ track, onPlay }) {
  return (
    <button 
      onClick={(e) => { e.stopPropagation(); onPlay(track); }}
      className="sonicview-chip"
      style={{
        padding: '0.35rem 0.85rem',
        fontSize: '0.8rem',
        background: 'rgba(255, 255, 255, 0.08)'
      }}
    >
      <Play size={13} fill="currentColor" /> Play
    </button>
  );
}

function WavySlider({ value, max, onChange, isPlaying, isLoading = false }) {
  const containerRef = useRef(null);
  const percentage = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;

  const handlePointer = (e) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const newPercent = x / rect.width;
    onChange(newPercent * max);
  };

  const handlePointerDown = (e) => {
    handlePointer(e);
    const onMove = (eMove) => handlePointer(eMove);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div 
      ref={containerRef}
      onPointerDown={handlePointerDown}
      style={{
        flex: 1,
        height: '24px',
        position: 'relative',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        touchAction: 'none'
      }}
    >
      <div className={`sonicview-slider-track ${isLoading ? 'loading' : ''}`} />
      
      <div 
        style={{
          position: 'absolute',
          left: 0,
          width: `${percentage}%`,
          height: '4px',
          background: 'var(--accent-color, #a855f7)',
          boxShadow: '0 0 10px var(--accent-color, #a855f7)',
          borderRadius: '2px',
          pointerEvents: 'none',
          opacity: isLoading ? 0.45 : 1,
          transition: 'opacity 0.2s ease'
        }} 
      />

      {isLoading && (
        <div className="sonicview-timeline-loading-wrap" aria-hidden="true">
          <div className="sonicview-timeline-loading-beam" />
        </div>
      )}

      <div style={{
        position: 'absolute',
        left: `${percentage}%`,
        top: '50%',
        width: '14px',
        height: '14px',
        backgroundColor: '#ffffff',
        borderRadius: '50%',
        transform: 'translate(-50%, -50%)',
        boxShadow: isLoading
          ? '0 0 12px rgba(255, 255, 255, 0.9), 0 2px 8px rgba(0,0,0,0.6)'
          : '0 2px 8px rgba(0,0,0,0.6)',
        pointerEvents: 'none',
        zIndex: 3
      }} />
    </div>
  );
}

/** App-Store-style clockwise progress ring (rotates 0 -> 360 deg once without infinite loop). */
function AppStoreDownloadRing({ progress = 0 }) {
  const radius = 7;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(4, Math.min(100, Number(progress) || 0));
  const dashOffset = circumference * (1 - pct / 100);
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 18 18"
      style={{ display: 'block', flexShrink: 0 }}
      aria-hidden="true"
    >
      <circle
        cx="9"
        cy="9"
        r={radius}
        fill="none"
        stroke="rgba(255, 255, 255, 0.22)"
        strokeWidth="2.2"
      />
      <circle
        cx="9"
        cy="9"
        r={radius}
        fill="none"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        transform="rotate(-90 9 9)"
        style={{ transition: 'stroke-dashoffset 0.08s linear' }}
      />
      <rect x="6.75" y="6.75" width="4.5" height="4.5" rx="1" fill="#ffffff" />
    </svg>
  );
}

/** Spotify-style swipe-right row for Search & Recent Searches: drag right -> "Add to queue". */
function SwipeToQueueRow({
  track,
  onQueue,
  onClick,
  className = '',
  style = undefined,
  dragBackground = '#12121a',
  children
}) {
  const rowRef = useRef(null);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const gestureRef = useRef({
    active: false,
    locked: null,
    startX: 0,
    startY: 0,
    distance: 0,
    lastTouchAt: 0,
    suppressClickUntil: 0,
    mouseActive: false
  });
  const onQueueRef = useRef(onQueue);
  onQueueRef.current = onQueue;
  const trackRef = useRef(track);
  trackRef.current = track;

  const commitDragEnd = () => {
    const g = gestureRef.current;
    if (!g.active) return;
    const pulled = g.distance;
    g.active = false;
    g.locked = null;
    g.distance = 0;
    g.mouseActive = false;
    setIsDragging(false);
    setDragX(0);
    if (pulled > 10) {
      g.suppressClickUntil = Date.now() + 380;
    }
    if (pulled >= 62 && trackRef.current && typeof onQueueRef.current === 'function') {
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(14);
        }
      } catch {}
      onQueueRef.current(trackRef.current);
    }
  };

  useEffect(() => {
    const el = rowRef.current;
    if (!el || !trackRef.current) return undefined;

    const startGesture = (clientX, clientY, target, isTouch) => {
      if (target?.closest?.('button, a, input')) return false;
      const g = gestureRef.current;
      g.active = true;
      g.locked = null;
      g.startX = clientX;
      g.startY = clientY;
      g.distance = 0;
      g.mouseActive = !isTouch;
      if (isTouch) g.lastTouchAt = Date.now();
      return true;
    };

    const moveGesture = (clientX, clientY, ev) => {
      const g = gestureRef.current;
      if (!g.active) return;
      const dx = clientX - g.startX;
      const dy = clientY - g.startY;
      if (g.locked === 'vertical') return;
      if (!g.locked) {
        if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx) * 0.9) {
          g.locked = 'vertical';
          g.active = false;
          setIsDragging(false);
          setDragX(0);
          return;
        }
        if (dx < 0 && Math.abs(dx) > 8) {
          g.locked = 'vertical';
          g.active = false;
          setIsDragging(false);
          setDragX(0);
          return;
        }
        if (dx > 10 && dx > Math.abs(dy) * 1.2) {
          g.locked = 'horizontal';
        } else {
          return;
        }
      }
      if (g.locked === 'horizontal') {
        if (ev?.cancelable) ev.preventDefault();
        if (dx <= 0) {
          g.distance = 0;
          setDragX(0);
          return;
        }
        const damped = dx <= 80 ? dx : 80 + (dx - 80) * 0.35;
        const clamped = Math.min(134, damped);
        g.distance = clamped;
        setIsDragging(true);
        setDragX(clamped);
      }
    };

    const onTouchStart = (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      startGesture(e.touches[0].clientX, e.touches[0].clientY, e.target, true);
    };
    const onTouchMove = (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      moveGesture(e.touches[0].clientX, e.touches[0].clientY, e);
    };
    const onTouchEnd = () => commitDragEnd();

    const onMouseDown = (e) => {
      if (e.button !== 0) return;
      if (Date.now() - gestureRef.current.lastTouchAt < 700) return;
      startGesture(e.clientX, e.clientY, e.target, false);
    };
    const onWindowMouseMove = (e) => {
      if (!gestureRef.current.mouseActive) return;
      moveGesture(e.clientX, e.clientY, e);
    };
    const onWindowMouseUp = () => {
      if (!gestureRef.current.mouseActive) return;
      commitDragEnd();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  }, [track?.id]);

  const isReady = dragX >= 62;
  const fgStyle = dragX > 0
    ? {
        ...style,
        background: style?.background || dragBackground,
        transform: `translateX(${Math.round(dragX)}px)`,
        transition: isDragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)'
      }
    : {
        ...style,
        transition: isDragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)'
      };

  return (
    <div className="sonicview-swipe-queue-outer">
      {dragX > 1 && (
        <div
          className="sonicview-swipe-queue-bg"
          aria-hidden="true"
          style={{
            opacity: Math.min(1, dragX / 32),
            background: isReady
              ? 'var(--accent-color, #da2e43)'
              : 'linear-gradient(90deg, var(--accent-color, #da2e43) 0%, var(--accent-glow, rgba(218, 46, 67, 0.7)) 100%)',
            color: 'var(--accent-contrast, #ffffff)'
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              transform: isReady ? 'scale(1.06)' : 'scale(0.96)',
              transition: 'transform 0.14s ease'
            }}
          >
            <ListPlus size={19} strokeWidth={2.4} />
            <span>Add to queue</span>
          </span>
        </div>
      )}
      <div
        ref={rowRef}
        onClick={(e) => {
          if (Date.now() < gestureRef.current.suppressClickUntil) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          onClick?.(e);
        }}
        className={`${className} sonicview-swipe-queue-fg`.trim()}
        style={fgStyle}
      >
        {children}
      </div>
    </div>
  );
}

const collectUniqueCovers = (tracksList = [], extraUrls = [], max = 4) => {
  const seen = new Set();
  const out = [];
  for (const t of tracksList || []) {
    if (!t) continue;
    const rawUrl = t.art || (t.id && !String(t.id).startsWith('local_') ? `https://i.ytimg.com/vi/${t.id}/hqdefault.jpg` : '');
    const url = rawUrl ? getThumbArt(rawUrl, t.id) : '';
    if (!url || url.includes('music_placeholder.svg') || seen.has(url)) continue;
    seen.add(url);
    out.push({ src: url, id: t.id || null });
    if (out.length >= max) return out;
  }
  for (const url of extraUrls || []) {
    if (!url || url.includes('music_placeholder.svg') || seen.has(url)) continue;
    seen.add(url);
    out.push({ src: url, id: null });
    if (out.length >= max) return out;
  }
  return out;
};

function CoverArtBackdrop({ covers }) {
  if (!covers || covers.length === 0) return null;
  if (covers.length >= 4) {
    return (
      <>
        <div className="sonicview-cover-collage" aria-hidden="true">
          {covers.slice(0, 4).map((item, i) => (
            <img
              key={`${item.src}-${i}`}
              src={item.src}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={(e) => handleArtworkLoad(e, item.id)}
              onError={(e) => handleArtworkError(e, item.id)}
            />
          ))}
        </div>
        <div className="sonicview-cover-scrim" aria-hidden="true" />
      </>
    );
  }
  return (
    <>
      <img
        src={covers[0].src}
        alt=""
        className="sonicview-cover-single"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={(e) => handleArtworkLoad(e, covers[0].id)}
        onError={(e) => handleArtworkError(e, covers[0].id)}
        aria-hidden="true"
      />
      <div className="sonicview-cover-scrim" aria-hidden="true" />
    </>
  );
}

function SoundBars() {
  return (
    <div className="sound-bars">
      <div className="sound-bar"></div>
      <div className="sound-bar"></div>
      <div className="sound-bar"></div>
      <div className="sound-bar"></div>
    </div>
  );
}

const formatTime = (time) => {
  if (!time || isNaN(time)) return '0:00';
  const mins = Math.floor(time / 60);
  const secs = Math.floor(time % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const findActiveLyricIndex = (timedLines, ms) => {
  if (!Array.isArray(timedLines) || timedLines.length === 0) return -1;
  let newIndex = -1;
  for (let i = 0; i < timedLines.length; i++) {
    const lineTime = timedLines[i].startMs ?? (parseInt(timedLines[i].startTime, 10) || 0);
    if (ms >= lineTime) {
      newIndex = i;
    } else {
      break;
    }
  }
  return newIndex;
};

function SyncedLyrics({ lyricsData, currentTime, isPlaying, onSeek, autoScroll = true, romanize = false }) {
  const containerRef = useRef(null);
  const hasInitialScrollRef = useRef(false);
  const initialMs = (currentTime || 0) * 1000;

  const timedLines = useMemo(() => {
    if (!lyricsData || !lyricsData.hasTimestamps || !Array.isArray(lyricsData.lyrics)) return [];
    return buildWordTimings(lyricsData.lyrics);
  }, [lyricsData]);
  const prevTimedLinesRef = useRef(timedLines);

  const [displayMs, setDisplayMs] = useState(initialMs);
  const syncAnchorRef = useRef({ baseMs: initialMs, ts: performance.now() });

  // Compute active lyric index synchronously so Frame 1 on open is already at the matched line
  const activeIndex = useMemo(
    () => findActiveLyricIndex(timedLines, displayMs),
    [timedLines, displayMs]
  );

  // Anchor to authoritative player time updates
  useEffect(() => {
    const baseMs = (currentTime || 0) * 1000;
    syncAnchorRef.current = { baseMs, ts: performance.now() };
    setDisplayMs(baseMs);
  }, [currentTime]);

  // Smooth word progression throttled (~20Hz) so lyrics never thrash mobile WebView GPUs
  useEffect(() => {
    if (!isPlaying || timedLines.length === 0) return;
    let rafId = null;
    let lastEmit = 0;
    const tick = (now) => {
      if (now - lastEmit >= 50) {
        lastEmit = now;
        const { baseMs, ts } = syncAnchorRef.current;
        // Cap forward interpolation to 600ms ahead of last bridge/audio tick to prevent drift
        const extrapolated = baseMs + Math.min(600, Math.max(0, now - ts));
        setDisplayMs(extrapolated);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isPlaying, timedLines]);

  useLayoutEffect(() => {
    if (prevTimedLinesRef.current !== timedLines) {
      prevTimedLinesRef.current = timedLines;
      hasInitialScrollRef.current = false;
    }
    if (!autoScroll || activeIndex === -1 || !containerRef.current) return;
    const container = containerRef.current;

    const positionToActive = (forceInstant) => {
      if (!container || container.clientHeight <= 0) return false;
      const activeEl = container.querySelector('.lyric-line.active');
      if (!activeEl) return false;
      const targetTop = Math.max(
        0,
        activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2
      );
      const distance = Math.abs(container.scrollTop - targetTop);
      if (forceInstant || distance > container.clientHeight * 0.65) {
        // Snap instantly on open, track switch, seek, or large jump so lyrics never sweep down
        container.scrollTop = targetTop;
      } else if (distance > 4) {
        container.scrollTo({
          top: targetTop,
          behavior: 'smooth'
        });
      }
      return true;
    };

    if (!hasInitialScrollRef.current) {
      if (positionToActive(true)) {
        hasInitialScrollRef.current = true;
      } else {
        const raf = requestAnimationFrame(() => {
          if (positionToActive(true)) {
            hasInitialScrollRef.current = true;
          }
        });
        return () => cancelAnimationFrame(raf);
      }
    } else {
      positionToActive(false);
    }
  }, [activeIndex, autoScroll, timedLines]);

  if (!lyricsData) return <div className="lyrics-text">Lyrics are not available for this track.</div>;

  if (!lyricsData.hasTimestamps) {
    const plainText = romanize ? romanizeText(lyricsData.lyrics) : lyricsData.lyrics;
    return <div className="lyrics-text">{plainText}</div>;
  }

  return (
    <div className="synced-lyrics-container" ref={containerRef}>
      {timedLines.map((line, idx) => {
        const isActive = idx === activeIndex;
        const isPassed = idx < activeIndex;
        const words = line.words || [];
        return (
          <div
            key={idx}
            onClick={() => {
              if (typeof onSeek === 'function') {
                onSeek((line.startMs ?? (parseInt(line.startTime, 10) || 0)) / 1000);
              }
            }}
            className={`lyric-line ${isActive ? 'active' : ''} ${isPassed ? 'passed' : ''}`}
          >
            {isActive && words.length > 0 ? (
              <span className="lyric-words-wrap">
                {words.map((w, wIdx) => {
                  const isSung = displayMs >= w.endMs;
                  const isCurrent = displayMs >= w.startMs && displayMs < w.endMs;
                  const pct = isCurrent
                    ? Math.max(0, Math.min(100, ((displayMs - w.startMs) / Math.max(1, w.endMs - w.startMs)) * 100))
                    : (isSung ? 100 : 0);
                  const wText = romanize ? romanizeText(w.text) : w.text;
                  return (
                    <span
                      key={wIdx}
                      className={`lyric-word ${isSung ? 'word-sung' : isCurrent ? 'word-current' : 'word-upcoming'}`}
                      style={isCurrent ? { '--word-progress': `${pct.toFixed(1)}%` } : undefined}
                    >
                      {wText}{wIdx < words.length - 1 ? ' ' : ''}
                    </span>
                  );
                })}
              </span>
            ) : (
              (romanize ? romanizeText(line.line) : line.line) || '♪'
            )}
          </div>
        );
      })}
    </div>
  );
}

const INDIAN_LANGUAGES = ['Hindi', '90s', 'Punjabi', 'Tamil', 'Telugu', 'Bengali', 'Malayalam', 'Kannada', 'Marathi', 'Gujarati', 'Bhojpuri', 'Odia', 'Urdu', 'Haryanvi'];
const GLOBAL_LANGUAGES = ['English', 'Spanish', 'Korean', 'Japanese', 'French', 'Arabic', 'German', 'Turkish'];

const checkDeviceOnline = () => {
  try {
    if (typeof window !== 'undefined' && typeof window.AndroidAudio?.isNetworkAvailable === 'function') {
      return Boolean(window.AndroidAudio.isNetworkAvailable());
    }
  } catch {}
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
};

const SONICVIEW_MOODS = [
  { label: 'Trending', icon: Flame },
  { label: 'Energize', icon: Zap },
  { label: 'Relax', icon: Moon },
  { label: 'Workout', icon: Flame },
  { label: 'Focus', icon: Headphones },
  { label: 'Commute', icon: Compass },
  { label: 'Party', icon: Sparkles },
  { label: 'Romance', icon: Heart },
  { label: 'Chill', icon: Disc3 }
];

const SONICVIEW_MIXES = [
  {
    id: 'supermix',
    title: 'My Supermix',
    subtitle: 'Endless blend of favorites',
    gradient: 'linear-gradient(135deg, #7928CA 0%, #FF0080 50%, #FF4D4D 100%)',
    badgeText: 'MIX',
    query: 'top hit songs 2026'
  },
  {
    id: 'discover',
    title: 'Discover Mix',
    subtitle: 'Fresh releases & hidden gems',
    gradient: 'linear-gradient(135deg, #0070F3 0%, #00DFD8 100%)',
    badgeText: 'NEW',
    query: 'new music hits trending'
  },
  {
    id: 'chill',
    title: 'Chill Mix',
    subtitle: 'Lofi & soothing acoustics',
    gradient: 'linear-gradient(135deg, #4338CA 0%, #6366F1 50%, #A855F7 100%)',
    badgeText: 'CALM',
    query: 'chill acoustic lofi songs'
  },
  {
    id: 'energy',
    title: 'Energy Boost',
    subtitle: 'High-octane pump up tracks',
    gradient: 'linear-gradient(135deg, #EA580C 0%, #F59E0B 50%, #EF4444 100%)',
    badgeText: 'BEATS',
    query: 'high energy workout EDM hits'
  },
  {
    id: 'focus',
    title: 'Focus Flow',
    subtitle: 'Deep ambient concentration',
    gradient: 'linear-gradient(135deg, #059669 0%, #10B981 50%, #34D399 100%)',
    badgeText: 'FLOW',
    query: 'focus ambient instrumental study'
  },
  {
    id: 'romance',
    title: 'Romance Mix',
    subtitle: 'Soulful acoustic ballads',
    gradient: 'linear-gradient(135deg, #DB2777 0%, #F43F5E 50%, #FDA4AF 100%)',
    badgeText: 'LOVE',
    query: 'romantic acoustic love songs'
  }
];

const SONICVIEW_ARTISTS = [
  { name: 'Arijit Singh', avatar: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=300&auto=format&fit=crop&q=80' },
  { name: 'The Weeknd', avatar: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300&auto=format&fit=crop&q=80' },
  { name: 'Taylor Swift', avatar: 'https://images.unsplash.com/photo-1520523839898-5071282543e1?w=300&auto=format&fit=crop&q=80' },
  { name: 'Diljit Dosanjh', avatar: 'https://images.unsplash.com/photo-1501386761578-eac5c94b800a?w=300&auto=format&fit=crop&q=80' },
  { name: 'Billie Eilish', avatar: 'https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=300&auto=format&fit=crop&q=80' },
  { name: 'Bruno Mars', avatar: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=300&auto=format&fit=crop&q=80' },
  { name: 'Shreya Ghoshal', avatar: 'https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?w=300&auto=format&fit=crop&q=80' },
  { name: 'Post Malone', avatar: 'https://images.unsplash.com/photo-1487180144351-b8472da7d491?w=300&auto=format&fit=crop&q=80' },
  { name: 'Dua Lipa', avatar: 'https://images.unsplash.com/photo-1465847899084-d164df4dedc6?w=300&auto=format&fit=crop&q=80' },
  { name: 'Anuv Jain', avatar: 'https://images.unsplash.com/photo-1518609878373-06d740f60d8b?w=300&auto=format&fit=crop&q=80' },
  { name: 'Ed Sheeran', avatar: 'https://images.unsplash.com/photo-1511735111819-9a3f7709049c?w=300&auto=format&fit=crop&q=80' }
];


// Isolated clock-subscribed components so 4Hz playback ticks NEVER re-render the full App tree
const MemoSyncedLyrics = memo(SyncedLyrics);

const MiniProgressBar = memo(function MiniProgressBar({ duration, isLoadingStream }) {
  const [time, setTime] = useState(() => getPlaybackTime());
  useEffect(() => {
    setTime(getPlaybackTime());
    return subscribePlaybackTime(setTime);
  }, []);
  return (
    <div
      className="sonicview-mini-progress"
      style={{
        width: `${duration > 0 ? Math.min(100, (time / duration) * 100) : 0}%`,
        opacity: isLoadingStream ? 0.45 : 1
      }}
    />
  );
});

const PlayerSeekBar = memo(function PlayerSeekBar({ duration, onSeek, isPlaying, isLoadingStream }) {
  const [time, setTime] = useState(() => getPlaybackTime());
  useEffect(() => {
    setTime(getPlaybackTime());
    return subscribePlaybackTime(setTime);
  }, []);
  return (
    <div className="pill-progress" style={{ width: '100%' }}>
      <span className="pill-time">{formatTime(time)}</span>
      <div className="pill-wave-container" style={{ flex: 1, margin: '0 0.85rem' }}>
        <WavySlider
          value={time}
          max={duration || 100}
          onChange={onSeek}
          isPlaying={isPlaying}
          isLoading={isLoadingStream}
        />
      </div>
      <span className="pill-time">{formatTime(duration)}</span>
    </div>
  );
});

const SyncedLyricsWithClock = memo(function SyncedLyricsWithClock({ lyricsData, isPlaying, onSeek, autoScroll, romanize }) {
  const [time, setTime] = useState(() => getPlaybackTime());
  useEffect(() => {
    setTime(getPlaybackTime());
    return subscribePlaybackTime(setTime);
  }, []);
  return (
    <MemoSyncedLyrics
      lyricsData={lyricsData}
      currentTime={time}
      isPlaying={isPlaying}
      onSeek={onSeek}
      autoScroll={autoScroll}
      romanize={romanize}
    />
  );
});

function App({ onCloseWeb } = {}) {
  const [deferredPrompt, setDeferredPrompt] = useState(null);

  useEffect(() => {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    });
  }, []);

  const handleInstallClick = () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(() => {
        setDeferredPrompt(null);
      });
    }
  };

  // SonicView Navigation: 'home' | 'search' | 'library' | 'settings'
  const [activeTab, setActiveTab] = useState(() => (checkDeviceOnline() ? 'home' : 'library'));
  const [isLibraryPlaylistOpen, setIsLibraryPlaylistOpen] = useState(false);
  const [backExitToast, setBackExitToast] = useState(false);
  const tabHistoryRef = useRef(checkDeviceOnline() ? ['home'] : ['library']);
  const lastBackPressAtRef = useRef(0);
  const backToastTimerRef = useRef(null);
  const wasOnlineRef = useRef(checkDeviceOnline());
  const lastFeedRefreshAtRef = useRef(Date.now());
  const [homeSessionTick, setHomeSessionTick] = useState(0);
  const [pullDistance, setPullDistance] = useState(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [isPullDragging, setIsPullDragging] = useState(false);
  const homePullRef = useRef({ active: false, blocked: false, startX: 0, startY: 0, distance: 0, threshold: 60 });
  const triggerHomePullRefreshRef = useRef(null);
  const pullGuardStateRef = useRef({});

  const navigateTab = (nextTab) => {
    setSelectedTrack(null);
    const prevTab = activeTab;
    if (nextTab === 'home') {
      tabHistoryRef.current = ['home'];
    } else {
      const hist = tabHistoryRef.current;
      if (hist[hist.length - 1] !== nextTab) {
        tabHistoryRef.current = [...hist.slice(-14), nextTab];
      }
    }
    if (typeof window !== 'undefined' && !window.AndroidAudio && nextTab !== prevTab) {
      try {
        window.history.pushState({ sonicviewTab: nextTab, ts: Date.now() }, '');
      } catch {}
    }
    setActiveTab(nextTab);
    if (nextTab === 'search') {
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch {}
    }
  };
  const [homeMood, setHomeMood] = useState(null);
  const [recentHistory, setRecentHistory] = useState(() => getRecentHistory());
  const [userTaste, setUserTaste] = useState(() => getUserTasteProfile());
  const [favorites, setFavorites] = useState(() => getFavorites());

  // Instant Algorithmic Personalized Soundbank (0ms hydration)
  const [initialFeed] = useState(() => getInstantPersonalizedFeed());
  const [listenerDNA, setListenerDNA] = useState(() => initialFeed.listenerDNA);
  const [timeContext, setTimeContext] = useState(() => initialFeed.timeContext);
  const [timeOfDaySongs, setTimeOfDaySongs] = useState(() => initialFeed.timeOfDayPicks || []);
  const [similarArtistSongs, setSimilarArtistSongs] = useState(() => initialFeed.similarArtistPicks || []);
  const [greetingText, setGreetingText] = useState(() => initialFeed.greeting);
  const [greetingSubText, setGreetingSubText] = useState(() => initialFeed.greetingSub);
  const [showTasteModal, setShowTasteModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState(null);
  const [inAppUpdateState, setInAppUpdateState] = useState(null);
  const [currentUser, setCurrentUser] = useState(() => getStoredUser());
  const [isDiscoveryMode, setIsDiscoveryMode] = useState(false);
  const [isDiscoveryLoading, setIsDiscoveryLoading] = useState(false);
  const [isLockedQueue, setIsLockedQueue] = useState(false);
  const [lockedQueueLabel, setLockedQueueLabel] = useState('');
  // App Settings (Theme, Audio Engine, Regional Content, Lyrics, Storage)
  const [appSettings, setAppSettings] = useState(() => {
    const s = getAppSettings();
    if (typeof window !== 'undefined') {
      applyThemeToDOM(s);
    }
    return s;
  });

  const [isAutoplayEnabled, setIsAutoplayEnabled] = useState(() => appSettings.continuousAutoplay !== false);
  const [showGlobalImportModal, setShowGlobalImportModal] = useState(false);
  const [offlineSaveState, setOfflineSaveState] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
  const [offlineDownloadProgress, setOfflineDownloadProgress] = useState(0);

  useEffect(() => {
    handleOAuthRedirectHash();
    window.addEventListener('hashchange', handleOAuthRedirectHash);
    const handleAuth = (e) => setCurrentUser(e.detail);
    window.addEventListener('sonicview_auth_change', handleAuth);
    const handleOpenImport = () => setShowGlobalImportModal(true);
    window.addEventListener('sonicview_open_import_playlist', handleOpenImport);
    return () => {
      window.removeEventListener('hashchange', handleOAuthRedirectHash);
      window.removeEventListener('sonicview_auth_change', handleAuth);
      window.removeEventListener('sonicview_open_import_playlist', handleOpenImport);
    };
  }, []);

  const handleLanguageChange = (langVal) => {
    if (!langVal) return;
    const aliasMap = { 'K-Pop': 'Korean', 'J-Pop': 'Japanese' };
    const mappedLang = aliasMap[langVal] || langVal;
    const nextRegion = INDIAN_LANGUAGES.includes(mappedLang) ? 'Indian' : 'Global';
    setActiveRegion(nextRegion);
    setActiveLanguage(mappedLang);
    invalidateFeedCache();
    loadPersonalizedFeed();
  };

  const handleUpdateSetting = (key, val) => {
    const updated = { ...appSettings, [key]: val };
    setAppSettings(updated);
    saveAppSettings(updated);
    applyThemeToDOM(updated);

    if (key === 'region') {
      handleLanguageChange(val);
    }
    if (key === 'audioQuality') {
      const normalizedQual = normalizeAudioQuality(val);
      setAudioQuality(normalizedQual);
      const eqUpdated = { ...eqConfig, quality: normalizedQual };
      setEqConfig(eqUpdated);
      saveEQConfig(eqUpdated);
    }
    if (key === 'downloadNetwork') {
      const mode = normalizeDownloadNetwork(val);
      try {
        if (window.AndroidAudio && typeof window.AndroidAudio.setDownloadWifiOnly === 'function') {
          window.AndroidAudio.setDownloadWifiOnly(mode !== 'any');
        }
      } catch {}
    }
    if (key === 'crossfade') {
      handleCrossfadeChange(val);
    }
    if (key === 'loudnessNormalization') {
      const nextEq = { ...eqConfig, normalization: Boolean(val) };
      setEqConfig(nextEq);
      saveEQConfig(nextEq);
      applyEQToNodes(nextEq);
    }
    if (key === 'continuousAutoplay') {
      setIsAutoplayEnabled(Boolean(val));
    }
    if (key === 'advancedRecommendationEngine' && !val && fullPlayerTab === 'advanced') {
      setFullPlayerTab('lyrics');
    }
    if (key === 'streamCacheLimitMb') {
      const clampedMb = Math.max(100, Math.min(10240, Math.round(Number(val) || 250)));
      try {
        if (window.AndroidAudio && typeof window.AndroidAudio.setStreamCacheLimitMb === 'function') {
          window.AndroidAudio.setStreamCacheLimitMb(clampedMb);
        }
      } catch {}
    }
  };
  const [isShuffle, setIsShuffle] = useState(() => localStorage.getItem('sonicview_shuffle') === 'true');
  const [repeatMode, setRepeatMode] = useState(() => localStorage.getItem('sonicview_repeat') || 'off'); // 'off' | 'all' | 'one'
  const [volume, setVolume] = useState(() => {
    if (typeof window !== 'undefined' && window.AndroidAudio && typeof window.AndroidAudio.getSystemVolume === 'function') {
      try {
        const v = window.AndroidAudio.getSystemVolume();
        if (typeof v === 'number' && !Number.isNaN(v)) return v;
      } catch {}
    }
    return 1;
  });
  const [isMuted, setIsMuted] = useState(() => {
    if (typeof window !== 'undefined' && window.AndroidAudio && typeof window.AndroidAudio.getSystemVolume === 'function') {
      try {
        return window.AndroidAudio.getSystemVolume() === 0;
      } catch {}
    }
    return false;
  });
  const lastPositiveVolumeRef = useRef(1);
  const manualVolumeLockUntilRef = useRef(0);
  const [activeQueue, setActiveQueue] = useState([]);
  const [sleepTimer, setSleepTimer] = useState(null); // { minutes, endOfTrack, targetTime }
  const [sleepRemaining, setSleepRemaining] = useState(null);
  const [showSleepModal, setShowSleepModal] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);

  useEffect(() => {
    if (!sleepTimer || sleepTimer.endOfTrack) {
      setSleepRemaining(null);
      return;
    }

    const interval = setInterval(() => {
      const remainingSec = Math.max(0, Math.round((sleepTimer.targetTime - Date.now()) / 1000));
      if (remainingSec <= 0) {
        clearInterval(interval);
        setSleepTimer(null);
        setSleepRemaining(null);
        if (window.AndroidAudio && typeof window.AndroidAudio.pause === 'function') {
          window.AndroidAudio.pause();
        }
        if (audioRef.current) audioRef.current.pause();
        if (ytPlayerRef.current && typeof ytPlayerRef.current.pauseVideo === 'function') {
          ytPlayerRef.current.pauseVideo();
        }
        setIsPlaying(false);
      } else {
        setSleepRemaining(remainingSec);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [sleepTimer]);

  const handleSetSleepTimer = (mins) => {
    if (mins === 0) {
      setSleepTimer(null);
      setShowSleepModal(false);
      return;
    }
    if (mins === 'end') {
      setSleepTimer({ endOfTrack: true });
      setShowSleepModal(false);
      return;
    }
    const targetTime = Date.now() + mins * 60 * 1000;
    setSleepTimer({ minutes: mins, endOfTrack: false, targetTime });
    setShowSleepModal(false);
  };

  const cyclePlaybackSpeed = () => {
    const speeds = [1, 1.25, 1.5, 0.75];
    const nextIdx = (speeds.indexOf(playbackSpeed) + 1) % speeds.length;
    const nextSpeed = speeds[nextIdx];
    setPlaybackSpeed(nextSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
    if (ytPlayerRef.current && typeof ytPlayerRef.current.setPlaybackRate === 'function') {
      try { ytPlayerRef.current.setPlaybackRate(nextSpeed); } catch (e) {}
    }
  };

  const isTrackFav = (id) => favorites.some(f => f.id === id);

  useEffect(() => {
    const handleBackupRestored = () => {
      setFavorites(getFavorites() || []);
      setRecentHistory(getRecentHistory() || []);
      setUserPlaylistsList(getUserPlaylists() || []);
      setUserTaste(getUserTasteProfile());
      setAppSettings(getAppSettings());
    };
    window.addEventListener('sonicview_backup_restored', handleBackupRestored);
    return () => window.removeEventListener('sonicview_backup_restored', handleBackupRestored);
  }, []);

  const showPlaylistFeedback = (msg) => {
    setPlaylistToast(msg);
    if (playlistToastTimerRef.current) clearTimeout(playlistToastTimerRef.current);
    playlistToastTimerRef.current = setTimeout(() => setPlaylistToast(null), 2600);
  };

  const openPlaylistPicker = (track, e) => {
    if (e) e.stopPropagation();
    if (!track) return;
    setUserPlaylistsList(getUserPlaylists() || []);
    setNewPlaylistName('');
    setPlaylistPickerTrack(track);
  };

  const handleAddTrackToPlaylist = (playlist) => {
    if (!playlist || !playlistPickerTrack) return;
    const existingTracks = Array.isArray(playlist.tracks) ? playlist.tracks : [];
    const alreadyIn = existingTracks.some(t => t.id === playlistPickerTrack.id);
    if (alreadyIn) {
      showPlaylistFeedback(`Already in "${playlist.title}"`);
      setPlaylistPickerTrack(null);
      return;
    }
    const updatedTracks = [...existingTracks, playlistPickerTrack];
    const updatedLists = saveUserPlaylist({
      ...playlist,
      art: playlist.art || playlistPickerTrack.art || '',
      tracks: updatedTracks
    });
    setUserPlaylistsList(updatedLists);
    window.dispatchEvent(new CustomEvent('sonicview_playlists_updated'));
    setPlaylistPickerTrack(null);
    showPlaylistFeedback(`Added to "${playlist.title}"`);
  };

  const handleCreateAndAddPlaylist = (e) => {
    e.preventDefault();
    const title = newPlaylistName.trim();
    if (!title || !playlistPickerTrack) return;
    const updatedLists = saveUserPlaylist({
      title,
      description: '',
      art: playlistPickerTrack.art || '',
      author: currentUser?.name || 'You',
      tracks: [playlistPickerTrack]
    });
    setUserPlaylistsList(updatedLists);
    window.dispatchEvent(new CustomEvent('sonicview_playlists_updated'));
    setNewPlaylistName('');
    setPlaylistPickerTrack(null);
    showPlaylistFeedback(`Created "${title}" & added song`);
  };

  const handleToggleFavorite = (track, e) => {
    if (e) e.stopPropagation();
    if (!track || !track.id) return;
    try { navigator.vibrate?.(10); } catch {}
    toggleFavorite(track);
    setFavorites(getFavorites());
  };

  // ========================================================
  // 10-BAND GRAPHIC EQUALIZER & DSP AUDIO FX
  // ========================================================
  const [showEQModal, setShowEQModal] = useState(false);
  const [eqConfig, setEqConfig] = useState(() => getStoredEQConfig());

  useEffect(() => {
    applyEQToNodes(getStoredEQConfig());
    try {
      if (window.AndroidAudio && typeof window.AndroidAudio.setDownloadWifiOnly === 'function') {
        window.AndroidAudio.setDownloadWifiOnly(normalizeDownloadNetwork(getAppSettings()?.downloadNetwork) !== 'any');
      }
    } catch {}
  }, []);

  const handleEQToggle = () => {
    const updated = { ...eqConfig, enabled: !eqConfig.enabled };
    setEqConfig(updated);
    saveEQConfig(updated);
    applyEQToNodes(updated);
  };

  const handlePresetSelect = (presetName) => {
    const preset = EQ_PRESETS[presetName];
    if (!preset) return;
    const updated = {
      ...eqConfig,
      preset: presetName,
      gains: [...preset.gains],
      bassBoost: preset.bassBoost,
      virtualizer: preset.virtualizer
    };
    setEqConfig(updated);
    saveEQConfig(updated);
    applyEQToNodes(updated);
  };

  const handleBandGainChange = (bandIdx, val) => {
    const gains = [...eqConfig.gains];
    gains[bandIdx] = Number(val);
    const updated = {
      ...eqConfig,
      preset: 'Custom',
      gains
    };
    setEqConfig(updated);
    saveEQConfig(updated);
    applyEQToNodes(updated);
  };

  const handleBassBoostChange = (val) => {
    const updated = { ...eqConfig, bassBoost: Number(val) };
    setEqConfig(updated);
    saveEQConfig(updated);
    applyEQToNodes(updated);
  };

  const handleVirtualizerChange = (val) => {
    const updated = { ...eqConfig, virtualizer: Number(val) };
    setEqConfig(updated);
    saveEQConfig(updated);
    applyEQToNodes(updated);
  };

  const handleCrossfadeChange = (sec) => {
    const updated = { ...eqConfig, crossfade: Number(sec) };
    setEqConfig(updated);
    saveEQConfig(updated);
    applyEQToNodes(updated);
  };

  const toggleShuffle = () => {
    setIsShuffle(prev => {
      const next = !prev;
      localStorage.setItem('sonicview_shuffle', String(next));
      return next;
    });
  };

  const toggleRepeat = () => {
    setRepeatMode(prev => {
      const next = prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off';
      localStorage.setItem('sonicview_repeat', next);
      return next;
    });
  };

  const handleVolumeChange = (newVol) => {
    const clamped = Math.max(0, Math.min(1, newVol));
    setVolume(clamped);
    setIsMuted(clamped === 0);
    if (clamped > 0) lastPositiveVolumeRef.current = clamped;
    manualVolumeLockUntilRef.current = Date.now() + 800;

    if (window.AndroidAudio && typeof window.AndroidAudio.setSystemVolume === 'function') {
      try { window.AndroidAudio.setSystemVolume(clamped); } catch {}
    }
    if (audioRef.current) {
      audioRef.current.volume = clamped;
    }
    if (ytPlayerRef.current && typeof ytPlayerRef.current.setVolume === 'function') {
      try { ytPlayerRef.current.setVolume(Math.round(clamped * 100)); } catch (e) {}
    }
  };

  const toggleMute = () => {
    manualVolumeLockUntilRef.current = Date.now() + 800;
    if (isMuted) {
      setIsMuted(false);
      const target = lastPositiveVolumeRef.current > 0 ? lastPositiveVolumeRef.current : (volume > 0 ? volume : 0.7);
      setVolume(target);
      if (window.AndroidAudio && typeof window.AndroidAudio.setSystemVolume === 'function') {
        try { window.AndroidAudio.setSystemVolume(target); } catch {}
      }
      if (audioRef.current) audioRef.current.volume = target;
      if (ytPlayerRef.current && typeof ytPlayerRef.current.unMute === 'function') {
        try { ytPlayerRef.current.unMute(); } catch (e) {}
      }
    } else {
      if (volume > 0) lastPositiveVolumeRef.current = volume;
      setIsMuted(true);
      if (window.AndroidAudio && typeof window.AndroidAudio.setSystemVolume === 'function') {
        try { window.AndroidAudio.setSystemVolume(0); } catch {}
      }
      if (audioRef.current) audioRef.current.volume = 0;
      if (ytPlayerRef.current && typeof ytPlayerRef.current.mute === 'function') {
        try { ytPlayerRef.current.mute(); } catch (e) {}
      }
    }
  };

  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [recentSearches, setRecentSearches] = useState(() => getRecentSearches());
  const searchTimeout = useRef(null);
  const suggestTimeout = useRef(null);
  const searchAbortRef = useRef(null);
  const suggestAbortRef = useRef(null);
  const searchInputRef = useRef(null);
  const latestSearchQueryRef = useRef('');

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  };
  
  const [selectedTrack, setSelectedTrack] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [recommendations, setRecommendations] = useState([]);
  const [languageRecommendations, setLanguageRecommendations] = useState([]);
  
  const [currentPlayingTrack, setCurrentPlayingTrack] = useState(null);
  const [sessionSeedTrack, setSessionSeedTrack] = useState(null);
  const recSessionRef = useRef(0);

  useEffect(() => {
    const trackId = currentPlayingTrack?.id;
    if (!trackId) {
      setOfflineSaveState('idle');
      setOfflineDownloadProgress(0);
      return;
    }
    if (currentPlayingTrack?.isOffline) {
      setOfflineSaveState('saved');
      setOfflineDownloadProgress(100);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const hasNative = typeof window !== 'undefined' && typeof window.AndroidAudio?.hasOfflineTrack === 'function'
          ? Boolean(window.AndroidAudio.hasOfflineTrack(trackId))
          : false;
        const dbTrack = await getTrackFromDB(trackId).catch(() => null);
        if (!cancelled) {
          if (hasNative || dbTrack?.nativeAudioUri || dbTrack?.audioBlob) {
            setOfflineSaveState('saved');
            setOfflineDownloadProgress(100);
          } else {
            setOfflineSaveState('idle');
            setOfflineDownloadProgress(0);
          }
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [currentPlayingTrack?.id, currentPlayingTrack?.isOffline]);

  const [error, setError] = useState('');
  const [isRefreshingGlobal, setIsRefreshingGlobal] = useState(false);
  const [isRefreshingGenre, setIsRefreshingGenre] = useState(false);
  const [isFetchingMoreGlobal, setIsFetchingMoreGlobal] = useState(false);
  const [isFetchingMoreGenre, setIsFetchingMoreGenre] = useState(false);

  // Regional Trending State
  const [activeRegion, setActiveRegion] = useState('Global');
  const [activeLanguage, setActiveLanguage] = useState(null);
  const [regionalSongs, setRegionalSongs] = useState(() => initialFeed.quickPicks || []);
  const [isRegionalLoading, setIsRegionalLoading] = useState(false);

  const applyFeedSnapshot = (feedData) => {
    if (!feedData) return;
    if (feedData.profile) setUserTaste(feedData.profile);
    if (feedData.listenerDNA) setListenerDNA(feedData.listenerDNA);
    if (feedData.timeContext) setTimeContext(feedData.timeContext);
    if (feedData.greeting) setGreetingText(feedData.greeting);
    if (feedData.greetingSub) setGreetingSubText(feedData.greetingSub);

    if (feedData.quickPicks && feedData.quickPicks.length > 0) {
      setRegionalSongs(feedData.quickPicks);
      feedData.quickPicks.slice(0, 3).forEach(s => prefetchTrackStream(s.id));
    }
    if (feedData.similarArtistPicks && feedData.similarArtistPicks.length > 0) {
      setSimilarArtistSongs(feedData.similarArtistPicks);
    }
    if (feedData.timeOfDayPicks && feedData.timeOfDayPicks.length > 0) {
      setTimeOfDaySongs(feedData.timeOfDayPicks);
    }
  };

  // Load Unique Personalized Feed based on this user's listening history & acoustic DNA
  const inFlightFeedRefreshRef = useRef(false);
  const loadPersonalizedFeed = async (taste, forceRefresh = false) => {
    if (forceRefresh && inFlightFeedRefreshRef.current) return;
    if (forceRefresh) inFlightFeedRefreshRef.current = true;
    try {
      const feedData = await generateUniqueFeed(
        appSettings.region || 'English',
        forceRefresh,
        forceRefresh ? null : (enrichedFeed) => applyFeedSnapshot(enrichedFeed)
      );
      applyFeedSnapshot(feedData);
      lastFeedRefreshAtRef.current = Date.now();
      if (forceRefresh) {
        setHomeSessionTick((n) => n + 1);
      }
    } catch (err) {
      console.error('Personalized feed load error:', err);
    } finally {
      if (forceRefresh) inFlightFeedRefreshRef.current = false;
    }
  };

  const redirectToDownloadedSection = () => {
    setShowTasteModal(false);
    setShowAuthModal(false);
    setSelectedTrack(null);
    tabHistoryRef.current = ['library'];
    setActiveTab('library');
    try {
      window.dispatchEvent(new CustomEvent('sonicview_force_downloaded_tab'));
    } catch {}
  };

  useEffect(() => {
    // initialFeed is already freshly shuffled on app launch; silently warm cache without double-refreshing Home
    warmFeedCache(initialFeed, appSettings.region || 'English');
    lastFeedRefreshAtRef.current = Date.now();

    if (!checkDeviceOnline()) {
      redirectToDownloadedSection();
    }

    const handleConnectivityUpdate = (onlineHint) => {
      const online = typeof onlineHint === 'boolean' ? onlineHint : checkDeviceOnline();
      wasOnlineRef.current = online;
      if (!online) {
        redirectToDownloadedSection();
      }
    };

    const onNativeConnectivity = (e) => handleConnectivityUpdate(e?.detail?.online);
    const onBrowserOffline = () => handleConnectivityUpdate(false);
    const onBrowserOnline = () => handleConnectivityUpdate(true);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const online = checkDeviceOnline();
        wasOnlineRef.current = online;
        if (!online) {
          redirectToDownloadedSection();
        }
      }
    };

    window.addEventListener('sonicview_connectivity_change', onNativeConnectivity);
    window.addEventListener('offline', onBrowserOffline);
    window.addEventListener('online', onBrowserOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Check for ?playlist= or ?import= in URL to automatically import on visit
    const handleUrlPlaylist = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const plParam = params.get('playlist') || params.get('import') || params.get('list');
        if (plParam) {
          const res = await fetchPlaylistClient(plParam, API_BASE);
          if (res && res.tracks && res.tracks.length > 0) {
            saveUserPlaylist({
              id: `yt_${res.id || Date.now()}`,
              title: res.title || 'YouTube Playlist',
              description: res.description || '',
              art: res.art || (res.tracks[0]?.art || ''),
              author: res.author || 'YouTube Music',
              tracks: res.tracks
            });
            syncPlaylistWithTasteProfile(res.tracks);
            loadPersonalizedFeed();
            navigateTab('library');
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        }
      } catch (err) {
        console.warn('Auto URL playlist import error:', err);
      }
    };
    handleUrlPlaylist();
    return () => {
      window.removeEventListener('sonicview_connectivity_change', onNativeConnectivity);
      window.removeEventListener('offline', onBrowserOffline);
      window.removeEventListener('online', onBrowserOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const rotatedGlobalRadars = useMemo(
    () => shuffleForSession(GLOBAL_SOUND_RADARS, 11 + homeSessionTick),
    [homeSessionTick]
  );
  const rotatedDiscoveryStations = useMemo(
    () => shuffleForSession(EDITORIAL_DISCOVERY_STATIONS, 29 + homeSessionTick),
    [homeSessionTick]
  );

  // Dynamic artist bubbles: user's listened artists at front, followed by curated artists
  const dynamicArtists = [
    ...(userTaste.topArtists || []).map(a => ({
      name: a.name,
      avatar: a.art || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=300&auto=format&fit=crop&q=80',
      isFavorite: true,
      count: a.count
    })),
    ...SONICVIEW_ARTISTS.filter(a => !(userTaste.topArtists || []).some(ta => ta.name.toLowerCase() === a.name.toLowerCase()))
  ];

  // Dynamic personalized mixes: adapt My Supermix and Discover Mix to user's top artists
  const getDynamicMixes = () => {
    const topArtist1 = userTaste.topArtists?.[0]?.name;
    const topArtist2 = userTaste.topArtists?.[1]?.name;
    const topArtist3 = userTaste.topArtists?.[2]?.name;
    const allUserTracks = [
      ...(userTaste.topTracks || []),
      ...(recentHistory || []),
      ...(similarArtistSongs || []),
      ...(timeOfDaySongs || []),
      ...(regionalSongs || [])
    ];
    const artistTracksFor = (name) => {
      if (!name) return [];
      const low = name.toLowerCase();
      return allUserTracks.filter(t => (t?.artist || '').toLowerCase().includes(low) || (t?.title || '').toLowerCase().includes(low));
    };

    const supermixSub = topArtist1 && topArtist2 
      ? `Blend of ${topArtist1}, ${topArtist2} & more` 
      : topArtist1 
      ? `Endless blend based on ${topArtist1}` 
      : 'Endless blend of your favorites';
    const supermixQuery = topArtist1 && topArtist2 
      ? `${topArtist1} ${topArtist2} super hits mix` 
      : topArtist1 
      ? `${topArtist1} best songs mix` 
      : 'top hit songs 2026';

    const customMixes = [];

    // 1. My Supermix (Always #1 in SonicView)
    customMixes.push({
      id: 'supermix',
      title: 'My Supermix',
      subtitle: supermixSub,
      gradient: 'linear-gradient(135deg, #7928CA 0%, #FF0080 50%, #FF4D4D 100%)',
      badgeText: 'SUPERMIX',
      query: supermixQuery,
      covers: collectUniqueCovers(
        [...(userTaste.topTracks || []), ...(recentHistory || []), ...(timeOfDaySongs || []), ...(regionalSongs || []), ...(GENRE_SOUNDBANKS.pop_grooves || [])],
        (userTaste.topArtists || []).map(a => a.art)
      )
    });

    // 2. Artist Mix 1
    if (topArtist1) {
      customMixes.push({
        id: 'artist_mix_1',
        title: `${topArtist1} Mix`,
        subtitle: `${topArtist1}${topArtist2 ? ', ' + topArtist2 : ''} & peers`,
        gradient: 'linear-gradient(135deg, #FF416C 0%, #FF4B2B 100%)',
        badgeText: 'ARTIST MIX',
        query: `${topArtist1} best songs collection`,
        covers: collectUniqueCovers(
          artistTracksFor(topArtist1),
          [userTaste.topArtists?.[0]?.art, userTaste.topArtists?.[1]?.art]
        )
      });
    }

    // 3. Artist Mix 2
    if (topArtist2) {
      customMixes.push({
        id: 'artist_mix_2',
        title: `${topArtist2} Mix`,
        subtitle: `${topArtist2}${topArtist3 ? ', ' + topArtist3 : ''} & classics`,
        gradient: 'linear-gradient(135deg, #8A2387 0%, #E94057 50%, #F27121 100%)',
        badgeText: 'ARTIST MIX',
        query: `${topArtist2} superhit songs playlist`,
        covers: collectUniqueCovers(
          artistTracksFor(topArtist2),
          [userTaste.topArtists?.[1]?.art, userTaste.topArtists?.[2]?.art]
        )
      });
    }

    // 4. Discover Mix
    customMixes.push({
      id: 'discover',
      title: 'Discover Mix',
      subtitle: topArtist1 ? `Fresh discoveries like ${topArtist1}` : 'Fresh releases & hidden gems',
      gradient: 'linear-gradient(135deg, #0070F3 0%, #00DFD8 100%)',
      badgeText: 'DISCOVER',
      query: topArtist1 ? `songs like ${topArtist1} acoustic melody` : 'new music hits trending',
      covers: collectUniqueCovers([
        ...(similarArtistSongs || []),
        ...(regionalSongs || []),
        ...(GENRE_SOUNDBANKS.indie_pop || []),
        ...(GENRE_SOUNDBANKS.synthwave || [])
      ])
    });

    // 5. Chill / Mood Mix
    customMixes.push({
      id: 'chill',
      title: 'Chill Mix',
      subtitle: 'Smooth melodies & calming vibes',
      gradient: 'linear-gradient(135deg, #4338CA 0%, #6366F1 50%, #A855F7 100%)',
      badgeText: 'CHILL',
      query: topArtist1 ? `${topArtist1} romantic slow songs` : 'chill acoustic lofi songs',
      covers: collectUniqueCovers([
        ...(GENRE_SOUNDBANKS.lofi_chill || []),
        ...(GENRE_SOUNDBANKS.acoustic_coffee || []),
        ...(GENRE_SOUNDBANKS.desi_indie || []),
        ...(timeOfDaySongs || [])
      ])
    });

    return customMixes;
  };

  const fetchRegionalSongs = async (language) => {
    setIsRegionalLoading(true);
    try {
      const clientSongs = await fetchRegionalTopSongsClient(language);
      if (clientSongs && clientSongs.length > 0) {
        setRegionalSongs(clientSongs);
        return;
      }

      const base = getApiBase();
      if (!isReachableBackend(base)) return;

      const res = await customFetch(`${base}/api/regional-top?language=${encodeURIComponent(language)}`);
      if (res.ok) {
        const data = await res.json();
        setRegionalSongs(data);
      }
    } catch (err) {
      console.error('Failed to fetch regional songs', err);
    } finally {
      setIsRegionalLoading(false);
    }
  };

  useEffect(() => {
    if (activeLanguage) {
      fetchRegionalSongs(activeLanguage);
    }
  }, [activeLanguage, activeRegion]);

  const [showFullPlayer, setShowFullPlayer] = useState(false);
  const [ambientBlob, setAmbientBlob] = useState({ url: '', preblurred: false });
  const ambientBlobCacheRef = useRef(new Map());
  const preloadedArtMapRef = useRef(new Map());
  const [fullPlayerTab, setFullPlayerTab] = useState('lyrics'); // 'lyrics' | 'queue' | 'advanced'
  const prevTrackForAdaptiveRef = useRef(null);
  const [currentLyrics, setCurrentLyrics] = useState(null);
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);
  const [activeMusicVideo, setActiveMusicVideo] = useState(null);
  const [activeMusicVideoStream, setActiveMusicVideoStream] = useState(null);
  const [trendingMusicVideos, setTrendingMusicVideos] = useState(() =>
    getCachedMusicVideos(activeLanguage || (activeRegion === 'Indian' ? 'Hindi' : 'Mix'))
  );
  const [isLoadingMusicVideos, setIsLoadingMusicVideos] = useState(() =>
    getCachedMusicVideos(activeLanguage || (activeRegion === 'Indian' ? 'Hindi' : 'Mix')).length === 0
  );

  useEffect(() => {
    let cancelled = false;
    const lang = activeLanguage || (activeRegion === 'Indian' ? 'Hindi' : 'Mix');
    const cached = getCachedMusicVideos(lang);
    if (cached.length > 0) {
      setTrendingMusicVideos(cached);
      setIsLoadingMusicVideos(false);
    } else {
      setIsLoadingMusicVideos(true);
    }
    fetchTrendingMusicVideosClient(lang)
      .then((list) => {
        if (!cancelled && Array.isArray(list) && list.length > 0) {
          setTrendingMusicVideos(list);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingMusicVideos(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeLanguage, activeRegion]);

  const pauseBackgroundAudioForVideo = useCallback(() => {
    try {
      if (window.AndroidAudio && typeof window.AndroidAudio.pause === 'function') {
        window.AndroidAudio.pause();
      }
    } catch {}
    try { if (audioRef.current) audioRef.current.pause(); } catch {}
    try {
      if (ytPlayerRef.current && typeof ytPlayerRef.current.pauseVideo === 'function') {
        ytPlayerRef.current.pauseVideo();
      }
    } catch {}
    setIsPlaying(false);
  }, []);

  const handleOpenMusicVideo = useCallback((vidTrack, streamData = null) => {
    pauseBackgroundAudioForVideo();
    setActiveMusicVideoStream(streamData || null);
    setActiveMusicVideo(vidTrack);
  }, [pauseBackgroundAudioForVideo]);

  const fluidBlobUrl = ambientBlob.url || getThumbArt(currentPlayingTrack?.art, currentPlayingTrack?.id);
  const fluidBlobStyle = useMemo(
    () => (fluidBlobUrl ? { backgroundImage: `url(${fluidBlobUrl})` } : undefined),
    [fluidBlobUrl]
  );

  // Preload high-res cover art for active + next 2 upcoming tracks so opening playback page is instant
  useEffect(() => {
    if (!currentPlayingTrack?.id && !currentPlayingTrack?.art) return;
    const toWarm = [currentPlayingTrack];
    const q = activeQueue && activeQueue.length > 0 ? activeQueue : [];
    const curIdx = currentPlayingTrack?.id ? q.findIndex(t => t && t.id === currentPlayingTrack.id) : -1;
    if (curIdx >= 0) {
      if (q[curIdx + 1]) toWarm.push(q[curIdx + 1]);
      if (q[curIdx + 2]) toWarm.push(q[curIdx + 2]);
    }
    const cache = preloadedArtMapRef.current;
    for (const item of toWarm) {
      const url = getHighResArt(item?.art, item?.id);
      if (!url || cache.has(url) || url.startsWith('/')) continue;
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      img.src = url;
      if (cache.size >= 24) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
      }
      cache.set(url, img);
    }
  }, [currentPlayingTrack?.id, currentPlayingTrack?.art, activeQueue]);

  useEffect(() => {
    const rawArt = currentPlayingTrack?.art;
    if (!rawArt) return;

    const thumbUrl = (rawArt.includes('googleusercontent.com') && rawArt.includes('='))
      ? rawArt.split('=')[0] + '=w180-h180-l80-rj'
      : rawArt;
    const fallbackUrl = getThumbArt(rawArt, currentPlayingTrack?.id);

    const cached = ambientBlobCacheRef.current.get(thumbUrl);
    if (cached) {
      setAmbientBlob(cached);
      return;
    }

    let cancelled = false;
    setAmbientBlob({ url: fallbackUrl, preblurred: false });

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      try {
        const size = 64;
        const small = document.createElement('canvas');
        small.width = 16;
        small.height = 16;
        const sctx = small.getContext('2d');
        if (!sctx) return;
        sctx.imageSmoothingEnabled = true;
        sctx.drawImage(img, 0, 0, 16, 16);

        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        if ('filter' in ctx) {
          ctx.filter = 'blur(8px) saturate(165%) brightness(0.68)';
        }
        ctx.drawImage(small, 0, 0, size, size);
        ctx.filter = 'none';

        ctx.globalCompositeOperation = 'destination-in';
        const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2 - 1);
        grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
        grad.addColorStop(0.42, 'rgba(0, 0, 0, 0.55)');
        grad.addColorStop(0.75, 'rgba(0, 0, 0, 0.14)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        const dataUrl = canvas.toDataURL('image/png');
        const entry = { url: dataUrl, preblurred: true };
        if (ambientBlobCacheRef.current.size >= 20) {
          const oldest = ambientBlobCacheRef.current.keys().next().value;
          if (oldest) ambientBlobCacheRef.current.delete(oldest);
        }
        ambientBlobCacheRef.current.set(thumbUrl, entry);
        if (!cancelled) setAmbientBlob(entry);
      } catch {}
    };
    img.onerror = () => {};
    img.src = thumbUrl;

    return () => {
      cancelled = true;
    };
  }, [currentPlayingTrack?.art]);

  pullGuardStateRef.current = {
    activeTab,
    selectedTrack,
    showFullPlayer,
    showTasteModal,
    showAuthModal,
    activeMusicVideo,
    isPullRefreshing,
    activeLanguage,
    activeRegion
  };

  triggerHomePullRefreshRef.current = async () => {
    const g = pullGuardStateRef.current;
    if (g.isPullRefreshing) return;
    if (!checkDeviceOnline()) {
      setPullDistance(0);
      setIsPullDragging(false);
      redirectToDownloadedSection();
      return;
    }
    setIsPullRefreshing(true);
    setIsPullDragging(false);
    setPullDistance(58);
    try {
      setHomeMood(null);
      setRecentHistory(getRecentHistory());
      setFavorites(getFavorites());
      const videoLang = g.activeLanguage || (g.activeRegion === 'Indian' ? 'Hindi' : 'Mix');
      await Promise.all([
        loadPersonalizedFeed(null, true),
        fetchTrendingMusicVideosClient(videoLang, true)
          .then((list) => {
            if (Array.isArray(list) && list.length > 0) {
              setTrendingMusicVideos(list);
            }
          })
          .catch(() => {}),
        new Promise((r) => setTimeout(r, 750))
      ]);
    } catch {}
    setIsPullRefreshing(false);
    setPullDistance(0);
  };

  useEffect(() => {
    const getScrollTop = () => {
      try {
        return Math.max(window.scrollY || 0, document.documentElement?.scrollTop || 0, document.body?.scrollTop || 0);
      } catch {
        return 0;
      }
    };

    const onTouchStart = (e) => {
      const g = pullGuardStateRef.current;
      if (
        g.activeTab !== 'home' ||
        g.selectedTrack ||
        g.showFullPlayer ||
        g.showTasteModal ||
        g.showAuthModal ||
        g.activeMusicVideo ||
        g.isPullRefreshing
      ) {
        return;
      }
      if (!e.touches || e.touches.length !== 1) return;
      if (getScrollTop() > 4) return;
      if (e.target?.closest?.('.sonicview-mini-player, .sonicview-bottom-nav, .sonicview-modal, .sonicview-video-modal, input, textarea')) {
        return;
      }
      homePullRef.current.active = true;
      homePullRef.current.blocked = false;
      homePullRef.current.startX = e.touches[0].clientX;
      homePullRef.current.startY = e.touches[0].clientY;
      homePullRef.current.distance = 0;
    };

    const onTouchMove = (e) => {
      const state = homePullRef.current;
      if (!state.active || state.blocked || !e.touches || e.touches.length !== 1) return;
      const g = pullGuardStateRef.current;
      if (g.activeTab !== 'home' || g.selectedTrack || g.showFullPlayer || g.activeMusicVideo || g.isPullRefreshing) {
        state.active = false;
        return;
      }
      const dx = e.touches[0].clientX - state.startX;
      const dy = e.touches[0].clientY - state.startY;
      if (state.distance === 0) {
        if (getScrollTop() > 4 || dy < -4 || Math.abs(dx) > Math.max(8, dy * 0.85)) {
          state.blocked = true;
          state.active = false;
          return;
        }
        if (dy < 8) return;
      }
      if (dy <= 0) {
        state.distance = 0;
        setPullDistance(0);
        setIsPullDragging(false);
        return;
      }
      if (e.cancelable) e.preventDefault();
      const damped = Math.min(106, Math.pow(dy, 0.8) * 1.9);
      state.distance = damped;
      setIsPullDragging(true);
      setPullDistance(damped);
    };

    const onTouchEndOrCancel = () => {
      const state = homePullRef.current;
      if (!state.active) return;
      const pulled = state.distance;
      state.active = false;
      state.blocked = false;
      state.distance = 0;
      setIsPullDragging(false);
      if (pulled >= state.threshold) {
        triggerHomePullRefreshRef.current?.();
      } else {
        setPullDistance(0);
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEndOrCancel, { passive: true });
    window.addEventListener('touchcancel', onTouchEndOrCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEndOrCancel);
      window.removeEventListener('touchcancel', onTouchEndOrCancel);
    };
  }, []);

  // Audio State
  const audioRef = useRef(null);
  const canvasVideoRef = useRef(null);
  const ytPlayerRef = useRef(null);
  const ytPollIntervalRef = useRef(null);
  const trackDwellSecondsRef = useRef(0);
  const [streamUrl, setStreamUrl] = useState(null);
  const [canvasVideoUrl, setCanvasVideoUrl] = useState(null);
  const [isLoadingStream, setIsLoadingStream] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);
  isPlayingRef.current = isPlaying;
  const nativeBufferingSinceRef = useRef(0);
  const lastReportedTimeRef = useRef(-1);
  const lastReportedDurRef = useRef(-1);
  const [nativeDebugStatus, setNativeDebugStatus] = useState('');
  const manualToggleLockUntilRef = useRef(0);
  const skipNextNativePlayRef = useRef(null);
  const currentTrackIdRef = useRef(null);
  currentTrackIdRef.current = currentPlayingTrack?.id || null;
  const sleepTimerRef = useRef(null);
  sleepTimerRef.current = sleepTimer;
  const isAutoplayEnabledRef = useRef(true);
  isAutoplayEnabledRef.current = isAutoplayEnabled;
  const autoExtendQueueInFlightRef = useRef(false);
  const playSessionRef = useRef(0);
  const jsFallbackAttemptedRef = useRef(null);
  const prefetchTimeoutRef = useRef(null);
  const activeQueueRef = useRef([]);
  activeQueueRef.current = activeQueue;
  const isLockedQueueRef = useRef(false);
  isLockedQueueRef.current = isLockedQueue;
  const currentPlaybackBlobUrlRef = useRef(null);
  const recommendationsRef = useRef([]);
  recommendationsRef.current = recommendations;
  const searchResultsRef = useRef([]);
  searchResultsRef.current = searchResults;
  const regionalSongsRef = useRef([]);
  regionalSongsRef.current = regionalSongs;
  const handleNextTrackRef = useRef(null);
  const handlePrevTrackRef = useRef(null);
  const miniPlayerRef = useRef(null);
  const fullPlayerRef = useRef(null);
  const [playerSwipeDragX, setPlayerSwipeDragX] = useState(0);
  const [isPlayerSwiping, setIsPlayerSwiping] = useState(false);
  const [trackTransition, setTrackTransition] = useState({ key: 0, phase: 'idle', dir: null });
  const playerSwipeRef = useRef({ startX: 0, startY: 0, swiped: false, suppressClick: false });
  const fullPlayerDismissRef = useRef({ startX: 0, startY: 0, active: false });
  const [fullPlayerDragY, setFullPlayerDragY] = useState(0);
  const miniWheelRef = useRef({
    sumX: 0,
    sumY: 0,
    lockedUntil: 0,
    waitingForGestureEnd: false,
    lastEventAt: 0,
    prevAbsDx: 0,
    resetTimer: null
  });
  const lastSwipeTriggerAtRef = useRef(0);
  const swipeAnimTimeoutRef = useRef(null);
  const swipeIdleTimeoutRef = useRef(null);
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState(null);
  const [demoDownloadTrack, setDemoDownloadTrack] = useState(null);
  const [userPlaylistsList, setUserPlaylistsList] = useState([]);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [playlistToast, setPlaylistToast] = useState(null);
  const playlistToastTimerRef = useRef(null);
  const [queueToast, setQueueToast] = useState('');
  const queueToastTimerRef = useRef(null);

  // Live navigation & modal refs for hardware Back button + Browser popstate
  const navStateRef = useRef({});
  navStateRef.current = {
    activeTab,
    showFullPlayer,
    selectedTrack,
    showEQModal,
    showSleepModal,
    showTasteModal,
    showAuthModal,
    showGlobalImportModal,
    showSuggestions,
    playlistPickerTrack,
    demoDownloadTrack,
    activeMusicVideo
  };

  const isHandlingPopRef = useRef(false);
  const prevOverlayCountRef = useRef(0);

  useEffect(() => {
    if (typeof window !== 'undefined' && !window.AndroidAudio && !window.history.state?.sonicviewTab) {
      try {
        window.history.replaceState({ sonicviewTab: 'home', ts: Date.now() }, '');
      } catch {}
    }

    const pushOverlayState = () => {
      if (typeof window === 'undefined' || window.AndroidAudio || isHandlingPopRef.current) return;
      try {
        window.history.pushState({ sonicviewOverlay: true, ts: Date.now() }, '');
      } catch {}
    };

    window.handleSonicViewBack = (fromBrowserPop = false) => {
      const s = navStateRef.current;

      // 1. Close top-most modals / overlays first
      if (s.activeMusicVideo) { setActiveMusicVideo(null); return true; }
      if (s.demoDownloadTrack) { setDemoDownloadTrack(null); return true; }
      if (s.playlistPickerTrack) { setPlaylistPickerTrack(null); return true; }
      if (s.showEQModal) { setShowEQModal(false); return true; }
      if (s.showSleepModal) { setShowSleepModal(false); return true; }
      if (s.showTasteModal) { setShowTasteModal(false); return true; }
      if (s.showAuthModal) { setShowAuthModal(false); return true; }
      if (s.showGlobalImportModal) { setShowGlobalImportModal(false); return true; }
      if (window.__sonicviewChildBack?.settingsAuth?.()) return true;
      if (window.__sonicviewChildBack?.libraryModal?.()) return true;

      // 2. Close Full Player -> Track DNA Detail -> Library Playlist -> Search Dropdown
      if (s.showFullPlayer) { setShowFullPlayer(false); return true; }
      if (s.selectedTrack) { setSelectedTrack(null); return true; }
      if (window.__sonicviewChildBack?.libraryPlaylist?.()) return true;
      if (s.showSuggestions) { setShowSuggestions(false); return true; }

      // 3. Navigate back to previously opened tab (or Home)
      if (tabHistoryRef.current.length > 1) {
        tabHistoryRef.current = tabHistoryRef.current.slice(0, -1);
        const prevTab = tabHistoryRef.current[tabHistoryRef.current.length - 1] || 'home';
        setActiveTab(prevTab);
        return true;
      }
      if (s.activeTab !== 'home' && checkDeviceOnline()) {
        tabHistoryRef.current = ['home'];
        setActiveTab('home');
        return true;
      }

      // 4. On Home with nothing open: Android double-back guard
      if (!fromBrowserPop && window.AndroidAudio) {
        const now = Date.now();
        if (now - lastBackPressAtRef.current < 1800) {
          if (backToastTimerRef.current) clearTimeout(backToastTimerRef.current);
          setBackExitToast(false);
          return false;
        }
        lastBackPressAtRef.current = now;
        setBackExitToast(true);
        if (backToastTimerRef.current) clearTimeout(backToastTimerRef.current);
        backToastTimerRef.current = setTimeout(() => setBackExitToast(false), 1800);
        return true;
      }
      return false;
    };

    const handlePopState = () => {
      isHandlingPopRef.current = true;
      try {
        window.handleSonicViewBack(true);
      } finally {
        setTimeout(() => { isHandlingPopRef.current = false; }, 50);
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('sonicview_nav_state', pushOverlayState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('sonicview_nav_state', pushOverlayState);
      delete window.handleSonicViewBack;
    };
  }, []);

  useEffect(() => {
    const overlayCount =
      (showEQModal ? 1 : 0) +
      (showSleepModal ? 1 : 0) +
      (showTasteModal ? 1 : 0) +
      (showAuthModal ? 1 : 0) +
      (showFullPlayer ? 1 : 0) +
      (selectedTrack ? 1 : 0) +
      (playlistPickerTrack ? 1 : 0) +
      (demoDownloadTrack ? 1 : 0) +
      (activeMusicVideo ? 1 : 0);

    if (
      typeof window !== 'undefined' &&
      !window.AndroidAudio &&
      !isHandlingPopRef.current &&
      overlayCount > prevOverlayCountRef.current
    ) {
      try {
        window.history.pushState({ sonicviewOverlay: true, ts: Date.now() }, '');
      } catch {}
    }
    prevOverlayCountRef.current = overlayCount;
  }, [showFullPlayer, selectedTrack, showEQModal, showSleepModal, showTasteModal, showAuthModal]);
  const [duration, setDuration] = useState(0);
  const [audioQuality, setAudioQuality] = useState(() =>
    normalizeAudioQuality(appSettings?.audioQuality || localStorage.getItem('sonicview_quality'))
  );

  // Load official YouTube IFrame API for client-side playback fallback
  useEffect(() => {
    if (!window.YT) {
      const tag = document.createElement('script');
      tag.src = "https://www.youtube.com/iframe_api";
      const firstScriptTag = document.getElementsByTagName('script')[0];
      if (firstScriptTag && firstScriptTag.parentNode) {
        firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
      } else {
        document.head.appendChild(tag);
      }
    }
  }, []);

  const destroyYouTubeFallbackPlayer = () => {
    if (ytPlayerRef.current) {
      try {
        if (typeof ytPlayerRef.current.stopVideo === 'function') ytPlayerRef.current.stopVideo();
      } catch (e) {}
      try {
        if (typeof ytPlayerRef.current.destroy === 'function') ytPlayerRef.current.destroy();
      } catch (e) {}
      ytPlayerRef.current = null;
    }
  };

  const initOrUpdateYouTubePlayer = (videoId) => {
    if (!videoId) return;

    if (audioRef.current) {
      try { audioRef.current.pause(); } catch (e) {}
    }

    const startPlayer = () => {
      if (!window.YT || !window.YT.Player) {
        setTimeout(startPlayer, 200);
        return;
      }

      try {
        if (ytPlayerRef.current && typeof ytPlayerRef.current.loadVideoById === 'function') {
          ytPlayerRef.current.loadVideoById(videoId);
          ytPlayerRef.current.playVideo();
          setIsPlaying(true);
        } else {
          ytPlayerRef.current = new window.YT.Player('yt-player-container', {
            height: '1',
            width: '1',
            videoId: videoId,
            playerVars: {
              autoplay: 1,
              controls: 0,
              playsinline: 1,
              disablekb: 1,
              fs: 0
            },
            events: {
              onReady: (e) => {
                try {
                  e.target.playVideo();
                  setIsPlaying(true);
                  const d = e.target.getDuration();
                  if (d) setDuration(d);
                } catch (err) {}
              },
              onStateChange: (e) => {
                if (e.data === window.YT.PlayerState.PLAYING) {
                  setIsPlaying(true);
                } else if (e.data === window.YT.PlayerState.PAUSED) {
                  setIsPlaying(false);
                } else if (e.data === window.YT.PlayerState.ENDED) {
                  setIsPlaying(false);
                  if (typeof handleNextTrackRef.current === 'function') {
                    handleNextTrackRef.current();
                  }
                }
              },
              onError: () => {
                setIsPlaying(false);
                setIsLoadingStream(false);
              }
            }
          });
        }
      } catch (err) {
        console.error("YouTube Player error:", err);
      }
    };

    startPlayer();
  };

  // Poll time from YouTube player when in zero-server client mode
  useEffect(() => {
    if (ytPollIntervalRef.current) clearInterval(ytPollIntervalRef.current);
    
    if (!streamUrl && currentPlayingTrack) {
      ytPollIntervalRef.current = setInterval(() => {
        if (ytPlayerRef.current && typeof ytPlayerRef.current.getCurrentTime === 'function') {
          try {
            const t = ytPlayerRef.current.getCurrentTime();
            if (t !== undefined) {
              setPlaybackTime(t);
              trackDwellSecondsRef.current = t;
            }
            const d = ytPlayerRef.current.getDuration();
            if (d && !isNaN(d) && d > 0) setDuration(d);
          } catch (e) {}
        }
      }, 500);
    }

    return () => {
      if (ytPollIntervalRef.current) clearInterval(ytPollIntervalRef.current);
    };
  }, [streamUrl, currentPlayingTrack]);

  useEffect(() => {
    localStorage.setItem('sonicview_quality', audioQuality);
  }, [audioQuality]);

  const handleClosePlayer = (e) => {
    if (e) e.stopPropagation();
    if (window.AndroidAudio && typeof window.AndroidAudio.stop === 'function') {
      try { window.AndroidAudio.stop(); } catch (err) {}
    }
    setCurrentPlayingTrack(null);
    setSessionSeedTrack(null);
    setStreamUrl(null);
    setIsPlaying(false);
    setPlaybackTime(0);
    setDuration(0);
    if (audioRef.current) {
      try { audioRef.current.pause(); } catch (e) {}
    }
    destroyYouTubeFallbackPlayer();
  };

  // Centralized playback feedback trigger (Implicit dwell-time & skip penalty)
  const triggerPlaybackFeedback = (track, wasCompleted = false, wasSkipped = false) => {
    if (!track || !track.id) return;
    const dwell = trackDwellSecondsRef.current || 0;
    const totalDur = duration || 210;
    const updated = recordPlaybackFeedback({
      track,
      dwellSeconds: dwell,
      totalDuration: totalDur,
      wasCompleted,
      wasSkipped
    });
    if (updated) setUserTaste(updated);
    if (appSettings.advancedRecommendationEngine) {
      recordAdaptiveEvent({
        track,
        dwellSeconds: dwell,
        totalDuration: totalDur,
        wasCompleted,
        wasSkipped,
        prevTrack: prevTrackForAdaptiveRef.current,
      }).catch(() => {});
    }
    trackDwellSecondsRef.current = 0;
  };

  // Centralized track player with immediate mobile user-gesture activation & auto-preload
  // Never send multi-hundred-KB base64 data:/blob: artwork strings across JNI or Binder IPC (prevents OOM / TransactionTooLargeException)
  const sanitizeNativeArt = (url) => {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!trimmed || trimmed.length > 1024) return '';
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('data:') || lower.startsWith('blob:')) return '';
    return trimmed;
  };

  const syncQueueToNativeAndroid = (list, activeTrackId) => {
    if (!window.AndroidAudio || typeof window.AndroidAudio.setQueue !== 'function') return;
    if (!Array.isArray(list) || list.length === 0) return;
    try {
      const eligible = list.filter(
        t => t && t.id && !t.id.startsWith('local_') && !String(t.audioUrl || '').startsWith('blob:')
      );
      if (eligible.length === 0) {
        window.AndroidAudio.setQueue('[]', -1);
        return;
      }
      // Keep the active track inside the native 60-track window while preserving exact collection order
      let windowed = eligible;
      if (eligible.length > 60) {
        const activeIdx = activeTrackId ? eligible.findIndex(t => t.id === activeTrackId) : 0;
        const safeActive = activeIdx >= 0 ? activeIdx : 0;
        const start = Math.max(0, Math.min(safeActive - 10, eligible.length - 60));
        windowed = eligible.slice(start, start + 60);
      }
      const cleanList = windowed.map(t => ({
        id: t.id,
        title: t.title || 'SonicView',
        artist: t.artist || '',
        art: sanitizeNativeArt(t.art),
        quality: audioQuality
      }));
      const startIdx = activeTrackId ? cleanList.findIndex(t => t.id === activeTrackId) : -1;
      window.AndroidAudio.setQueue(JSON.stringify(cleanList), startIdx);
    } catch {}
  };

  const handleAddToQueue = (track) => {
    if (!track || !track.id) return;
    const queuedItem = { ...track, _manualQueue: true, _queuedAt: Date.now() };

    if (!currentPlayingTrack) {
      const solo = [queuedItem];
      activeQueueRef.current = solo;
      setActiveQueue(solo);
      syncQueueToNativeAndroid(solo, null);
      if (window.AndroidAudio && typeof window.AndroidAudio.setNextTrack === 'function') {
        try {
          window.AndroidAudio.setNextTrack(queuedItem.id, audioQuality, queuedItem.title || '', queuedItem.artist || '', sanitizeNativeArt(queuedItem.art));
        } catch {}
      }
    } else {
      const existing = activeQueueRef.current.length > 0
        ? [...activeQueueRef.current]
        : [currentPlayingTrack, ...recommendationsRef.current];
      let curIdx = existing.findIndex(t => t && t.id === currentPlayingTrack.id);
      if (curIdx === -1) {
        existing.unshift(currentPlayingTrack);
        curIdx = 0;
      }
      let insertIdx = curIdx + 1;
      while (insertIdx < existing.length && existing[insertIdx]?._manualQueue) {
        insertIdx++;
      }
      const nextQueue = existing.filter((t, i) => {
        if (i < insertIdx) return true;
        if (!t || t.id !== queuedItem.id) return true;
        return Boolean(t._manualQueue);
      });
      nextQueue.splice(insertIdx, 0, queuedItem);

      activeQueueRef.current = nextQueue;
      setActiveQueue(nextQueue);
      syncQueueToNativeAndroid(nextQueue, currentPlayingTrack.id);

      // Preload if queued right after current track so transition at song end is seamless
      if (insertIdx === curIdx + 1) {
        if (!queuedItem.isOffline) {
          prefetchTrackStream(queuedItem.id, audioQuality, true);
        }
        if (window.AndroidAudio && typeof window.AndroidAudio.setNextTrack === 'function') {
          try {
            window.AndroidAudio.setNextTrack(queuedItem.id, audioQuality, queuedItem.title || '', queuedItem.artist || '', sanitizeNativeArt(queuedItem.art));
          } catch {}
        }
      }
    }

    setQueueToast(`Added "${queuedItem.title || 'Track'}" to queue`);
    if (queueToastTimerRef.current) clearTimeout(queueToastTimerRef.current);
    queueToastTimerRef.current = setTimeout(() => setQueueToast(''), 2300);
  };

  const handlePlayTrack = (track, queue = null, options = null) => {
    if (!track) return;
    if (isWebDemoMode() && !track.isOffline) {
      setDemoDownloadTrack(track);
      return;
    }
    const myPlaySeq = ++playSessionRef.current;
    jsFallbackAttemptedRef.current = null;
    skipNextNativePlayRef.current = null;
    if (prefetchTimeoutRef.current) {
      clearTimeout(prefetchTimeoutRef.current);
      prefetchTimeoutRef.current = null;
    }

    // Immediately pause any ongoing playback so the previous track doesn't keep playing while the new one loads
    if (audioRef.current) {
      try { audioRef.current.pause(); } catch (e) {}
    }
    if (ytPlayerRef.current && typeof ytPlayerRef.current.pauseVideo === 'function') {
      try { ytPlayerRef.current.pauseVideo(); } catch (e) {}
    }
    if (window.AndroidAudio && typeof window.AndroidAudio.pause === 'function') {
      try { window.AndroidAudio.pause(); } catch (e) {}
    }
    setPlaybackTime(0);
    setDuration(0);

    if (currentPlayingTrack && currentPlayingTrack.id !== track.id) {
      triggerPlaybackFeedback(currentPlayingTrack, false, true);
      prevTrackForAdaptiveRef.current = currentPlayingTrack;
    }
    const updatedTaste = recordListeningEvent(track);
    setUserTaste(updatedTaste);
    setRecentHistory(getRecentHistory());

    const hasExplicitQueue = Boolean(queue && Array.isArray(queue) && queue.length > 0);
    const preserveSession = Boolean(options?.preserveSession);
    const shouldLockQueue = typeof options?.lockQueue === 'boolean'
      ? options.lockQueue
      : (preserveSession ? isLockedQueueRef.current : (hasExplicitQueue ? isLockedQueueRef.current : false));
    isLockedQueueRef.current = shouldLockQueue;
    setIsLockedQueue(shouldLockQueue);
    if (typeof options?.queueLabel === 'string') {
      setLockedQueueLabel(options.queueLabel);
    } else if (!shouldLockQueue && !preserveSession) {
      setLockedQueueLabel('');
    }

    if (!preserveSession) {
      setSessionSeedTrack(track);
    }
    const myRecSeq = preserveSession ? recSessionRef.current : ++recSessionRef.current;

    const existingQueue = activeQueueRef.current.length > 0 ? activeQueueRef.current : [];
    const rawInitialQueue = hasExplicitQueue
      ? queue
      : (preserveSession && existingQueue.length > 0 ? existingQueue : [track]);
    const activeInQueueIdx = rawInitialQueue.findIndex(t => t && t.id === track.id);
    const initialQueue = activeInQueueIdx !== -1 && rawInitialQueue[activeInQueueIdx]?._manualQueue
      ? rawInitialQueue.map((t, i) => (i === activeInQueueIdx ? { ...t, _manualQueue: false } : t))
      : rawInitialQueue;
    if (!preserveSession || hasExplicitQueue || existingQueue.length === 0) {
      activeQueueRef.current = initialQueue;
      setActiveQueue(initialQueue);
    }
    if (!preserveSession && (!hasExplicitQueue || shouldLockQueue)) {
      setIsDiscoveryMode(false);
    }
    if (!preserveSession && (shouldLockQueue || !hasExplicitQueue || initialQueue.length <= 1)) {
      recommendationsRef.current = [];
      setRecommendations([]);
    }
    if (hasExplicitQueue || !preserveSession || activeInQueueIdx !== -1) {
      syncQueueToNativeAndroid(initialQueue, track.id);
    }

    const queueNextInNativeAndPrefetch = (list) => {
      if (!list || list.length === 0) return;
      const idx = list.findIndex(t => t.id === track.id);
      if (idx !== -1 && idx < list.length - 1) {
        const nextT = list[idx + 1];
        for (let step = 1; step <= 3; step++) {
          const cand = list[idx + step];
          if (cand?.id && !cand.isOffline && !cand.id.startsWith('local_')) {
            prefetchTrackStream(cand.id, audioQuality, step === 1);
          }
        }
        if (window.AndroidAudio && typeof window.AndroidAudio.setNextTrack === 'function' && nextT?.id) {
          try {
            window.AndroidAudio.setNextTrack(nextT.id, audioQuality, nextT.title || '', nextT.artist || '', sanitizeNativeArt(nextT.art));
          } catch {}
        }
      } else if (window.AndroidAudio && typeof window.AndroidAudio.setNextTrack === 'function') {
        try { window.AndroidAudio.setNextTrack('', audioQuality, '', '', ''); } catch {}
      }
    };

    if (shouldLockQueue || preserveSession) {
      queueNextInNativeAndPrefetch(initialQueue);
    } else {
      // Fetch & Rank recommendations using the full SonicView Engine
      getSonicViewRecommendations({
        seedTrack: track,
        activeQueue: initialQueue,
        limit: 30
      }).then(sonicviewRecs => {
        if (recSessionRef.current !== myRecSeq || isLockedQueueRef.current) return;
        if (sonicviewRecs && sonicviewRecs.length > 0) {
          recommendationsRef.current = sonicviewRecs;
          setRecommendations(sonicviewRecs);
          setActiveQueue(prev => {
            let nextQueue;
            if (!prev || prev.length <= 1 || (prev.length === 1 && prev[0]?.id === track.id)) {
              nextQueue = [track, ...sonicviewRecs];
            } else {
              const existingIds = new Set(prev.map(t => t.id));
              const novelTracks = sonicviewRecs.filter(t => !existingIds.has(t.id));
              nextQueue = [...prev, ...novelTracks];
            }
            activeQueueRef.current = nextQueue;
            syncQueueToNativeAndroid(nextQueue, track.id);
            queueNextInNativeAndPrefetch(nextQueue);
            return nextQueue;
          });
        }
      }).catch(() => {});
    }

    // Immediately stop/pause any previously playing audio so old song never bleeds while loading the new one
    if (audioRef.current) {
      try {
        audioRef.current.pause();
      } catch (e) {}
    }
    if (ytPlayerRef.current && typeof ytPlayerRef.current.pauseVideo === 'function') {
      try { ytPlayerRef.current.pauseVideo(); } catch (e) {}
    }
    if (window.AndroidAudio && typeof window.AndroidAudio.pause === 'function') {
      try { window.AndroidAudio.pause(); } catch (e) {}
    }

    // 1. Only initialize WebAudio EQ in browser / HTML5 mode (Android native ExoPlayer uses native DSP EQ)
    if (audioRef.current && !window.AndroidAudio) {
      try {
        audioRef.current.volume = isMuted ? 0 : volume;
        initWebAudioEQ(audioRef.current);
      } catch (e) {}
    }
    setOfflineSaveState(track?.isOffline ? 'saved' : 'idle');
    setOfflineDownloadProgress(track?.isOffline ? 100 : 0);
    setStreamUrl(null);
    setPlaybackTime(0);
    setDuration(0);
    setCurrentPlayingTrack(track);
    setIsPlaying(true);
    setIsLoadingStream(!track.isOffline);

    // 2. Pre-fetch / queue next track in background for 0-second skip & screen-off continuation
    prefetchTimeoutRef.current = setTimeout(() => {
      if (playSessionRef.current !== myPlaySeq) return;
      let list = activeQueueRef.current.length > 0 ? activeQueueRef.current : recommendationsRef.current;
      if (!list || list.length === 0) list = regionalSongs;
      queueNextInNativeAndPrefetch(list);
    }, 800);
  };

  const handleClearHistory = () => {
    clearListeningHistory();
    const fresh = getUserTasteProfile();
    setUserTaste(fresh);
    setRecentHistory([]);
    setSimilarArtistSongs([]);
    setShowTasteModal(false);
    loadPersonalizedFeed(fresh);
  };

  const handlePlayAll = (trackList, options = null) => {
    if (!trackList || trackList.length === 0) return;
    const lock = Boolean(options?.lockQueue);
    setActiveQueue(trackList);
    setRecommendations(lock ? [] : trackList.slice(1));
    handlePlayTrack(trackList[0], trackList, options);
  };

  const handleStartDiscoveryStation = async (seedTrack = null) => {
    setIsDiscoveryLoading(true);
    try {
      const queue = await getDiscoveryStationQueue(seedTrack || currentPlayingTrack);
      if (queue && queue.length > 0) {
        setIsDiscoveryMode(true);
        handlePlayAll(queue);
      }
    } catch (e) {
      console.error('Error starting Discovery Station:', e);
    } finally {
      setIsDiscoveryLoading(false);
    }
  };

  const handleMoodClick = async (mood) => {
    if (homeMood === mood) {
      setHomeMood(null);
      fetchRegionalSongs(activeRegion === 'Indian' ? 'Hindi' : 'English');
      return;
    }
    setHomeMood(mood);
    setIsRegionalLoading(true);
    try {
      const songs = await searchYouTubeMusic(`${mood} music hits`);
      if (songs && songs.length > 0) {
        setRegionalSongs(songs);
        songs.slice(0, 3).forEach(s => prefetchTrackStream(s.id));
      }
    } catch (e) {
      console.error("Failed to load mood songs", e);
    } finally {
      setIsRegionalLoading(false);
    }
  };

  const handleMixClick = async (mix) => {
    setIsRegionalLoading(true);
    try {
      // If it's My Supermix or an Artist Mix and user has matching library/playlist tracks, prioritize them!
      if (userTaste?.topTracks && userTaste.topTracks.length > 0) {
        if (mix.id === 'supermix') {
          const libraryPicks = [...userTaste.topTracks].sort(() => Math.random() - 0.5).slice(0, 25);
          if (libraryPicks.length > 0) {
            setRecommendations(libraryPicks.slice(1));
            handlePlayTrack(libraryPicks[0], libraryPicks);
            setIsRegionalLoading(false);
            return;
          }
        } else if (mix.id?.startsWith('artist_mix')) {
          const artistName = mix.title.replace(' Mix', '').toLowerCase();
          const matchTracks = userTaste.topTracks.filter(t => (t.artist || '').toLowerCase().includes(artistName));
          if (matchTracks.length > 0) {
            setRecommendations(matchTracks.slice(1));
            handlePlayTrack(matchTracks[0], matchTracks);
            setIsRegionalLoading(false);
            return;
          }
        }
      }

      const songs = await searchYouTubeMusic(mix.query);
      if (songs && songs.length > 0) {
        setRecommendations(songs.slice(1));
        handlePlayTrack(songs[0], songs);
      }
    } catch (e) {
      console.error("Failed to load mix", e);
    } finally {
      setIsRegionalLoading(false);
    }
  };

  const handleArtistRadio = async (artistName) => {
    setIsRegionalLoading(true);
    try {
      const songs = await searchYouTubeMusic(`${artistName} songs`);
      if (songs && songs.length > 0) {
        setRecommendations(songs.slice(1));
        handlePlayTrack(songs[0], songs);
      }
    } catch (e) {
      console.error("Failed to load artist songs", e);
    } finally {
      setIsRegionalLoading(false);
    }
  };

  // Shared JS fallback resolver -> ExoPlayer (only drops to WebView IFrame if every direct source fails)
  const resolveJsAudioFallbackAndPlay = async (track, isStillActive = () => true) => {
    if (!track || !track.id) return;
    jsFallbackAttemptedRef.current = `${playSessionRef.current}:${track.id}`;
    setIsLoadingStream(true);
    let directStreamFound = false;

    try {
      const directUrl = await resolveDirectAudioUrlClient(track.id, audioQuality);
      if (isStillActive() && directUrl) {
        directStreamFound = true;
        if (ytPlayerRef.current && typeof ytPlayerRef.current.stopVideo === 'function') {
          try { ytPlayerRef.current.stopVideo(); } catch (e) {}
        }
        setStreamUrl(directUrl);
        setIsPlaying(true);
        setIsLoadingStream(false);
        if (window.AndroidAudio && typeof window.AndroidAudio.play === 'function') {
          window.AndroidAudio.play(
            directUrl,
            track.title,
            track.artist,
            sanitizeNativeArt(track.art)
          );
        }
        return;
      }
    } catch (err) {
      console.warn('On-device direct stream resolution error:', err);
    }

    // Secondary Optional Backend Fallback: Only if explicitly configured to a reachable non-localhost server
    const base = getApiBase();
    if (!directStreamFound && isStillActive() && isReachableBackend(base)) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);
      try {
        const streamEndpoint = `${base}/api/stream?video_id=${encodeURIComponent(track.id)}&title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}&quality=${encodeURIComponent(audioQuality)}&_t=${Date.now()}`;
        const res = await customFetch(streamEndpoint, { signal: controller.signal });
        if (res.ok) {
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            const data = await res.json();
            if (isStillActive() && (data.stream_url || data.proxy_url)) {
              directStreamFound = true;
              const proxyUrl = data.proxy_url
                ? (data.proxy_url.startsWith('http') ? data.proxy_url : (base || '') + data.proxy_url)
                : `${base || ''}/api/proxy_stream?url=${encodeURIComponent(data.stream_url)}`;
              const targetUrl = track.id.startsWith('jiosaavn:') ? (data.stream_url || proxyUrl) : (proxyUrl || data.stream_url);

              setStreamUrl(targetUrl);
              setIsPlaying(true);
              setIsLoadingStream(false);

              if (window.AndroidAudio && typeof window.AndroidAudio.play === 'function') {
                window.AndroidAudio.play(
                  targetUrl,
                  track.title,
                  track.artist,
                  sanitizeNativeArt(track.art)
                );
              }
              return;
            }
          }
        }
      } catch (err) {
      } finally {
        clearTimeout(timeoutId);
      }
    }

    // Final On-Device Fallback: If every direct stream failed, play via in-app YouTube player
    if (!directStreamFound && isStillActive()) {
      if (window.AndroidAudio && typeof window.AndroidAudio.stop === 'function') {
        try { window.AndroidAudio.stop(); } catch (e) {}
      }
      setStreamUrl(null);
      setIsLoadingStream(false);
      setIsPlaying(true);
      initOrUpdateYouTubePlayer(track.id);
    }
  };

  // Fetch Stream when current track changes
  useEffect(() => {
    if (!currentPlayingTrack) return;
    let active = true;

    if (skipNextNativePlayRef.current && skipNextNativePlayRef.current === currentPlayingTrack.id) {
      skipNextNativePlayRef.current = null;
      return () => { active = false; };
    }

    const fetchFullAudio = async () => {
      // 1. Check Offline Database First (Play directly through ExoPlayer / Web Audio for offline files)
      const hasNativeOfflineFile = Boolean(
        currentPlayingTrack?.id &&
        window.AndroidAudio?.hasOfflineTrack &&
        window.AndroidAudio?.playVideo &&
        window.AndroidAudio.hasOfflineTrack(currentPlayingTrack.id)
      );
      if (currentPlayingTrack.isOffline || currentPlayingTrack.nativeAudioUri || currentPlayingTrack.audioBlob || currentPlayingTrack.fileBlob || hasNativeOfflineFile) {
        let resolvedOfflineUrl = currentPlayingTrack.audioUrl || currentPlayingTrack.nativeAudioUri || '';
        const blobSource = currentPlayingTrack.fileBlob || currentPlayingTrack.audioBlob;
        if (!resolvedOfflineUrl && blobSource instanceof Blob) {
          const nextBlobUrl = URL.createObjectURL(blobSource);
          if (currentPlaybackBlobUrlRef.current && currentPlaybackBlobUrlRef.current !== nextBlobUrl) {
            try { URL.revokeObjectURL(currentPlaybackBlobUrlRef.current); } catch {}
          }
          currentPlaybackBlobUrlRef.current = nextBlobUrl;
          resolvedOfflineUrl = nextBlobUrl;
        }
        if (active && (resolvedOfflineUrl || hasNativeOfflineFile)) {
          setStreamUrl(resolvedOfflineUrl || `native://${currentPlayingTrack.id}`);
          setIsLoadingStream(false);
          const isNativePlayableUri = Boolean(resolvedOfflineUrl && !String(resolvedOfflineUrl).startsWith('blob:'));
          if (hasNativeOfflineFile) {
            try {
              window.AndroidAudio.playVideo(
                currentPlayingTrack.id,
                audioQuality,
                currentPlayingTrack.title,
                currentPlayingTrack.artist,
                sanitizeNativeArt(currentPlayingTrack.art)
              );
            } catch {}
            setIsPlaying(true);
            return;
          } else if (window.AndroidAudio && typeof window.AndroidAudio.play === 'function' && isNativePlayableUri) {
            try {
              window.AndroidAudio.play(
                resolvedOfflineUrl,
                currentPlayingTrack.title,
                currentPlayingTrack.artist,
                sanitizeNativeArt(currentPlayingTrack.art)
              );
            } catch {}
            setIsPlaying(true);
            return;
          } else if (audioRef.current && resolvedOfflineUrl) {
            audioRef.current.src = resolvedOfflineUrl;
            audioRef.current.load();
            audioRef.current.play().catch(() => {});
            setIsPlaying(true);
            return;
          }
        }
      }

      // 2. Web Browser Demo Mode: Replicates full UI, progress & controls without playing audio
      if (!window.AndroidAudio) {
        setStreamUrl(null);
        setIsLoadingStream(false);
        setDuration(parseDurationSeconds(currentPlayingTrack.duration));
        setPlaybackTime(0);
        setIsPlaying(true);
        return;
      }

      // 3. Native Android Mode (window.AndroidAudio):
      // Primary: Direct Native Java Resolver -> ExoPlayer Media3 Foreground Service (1M+ scalable, screen-off safe)
      if (
        typeof window.AndroidAudio.playVideo === 'function' &&
        !currentPlayingTrack.id.startsWith('jiosaavn:') &&
        !currentPlayingTrack.id.startsWith('local_')
      ) {
        destroyYouTubeFallbackPlayer();
        setStreamUrl(`native://${currentPlayingTrack.id}`);
        setIsPlaying(true);
        setIsLoadingStream(true);
        window.AndroidAudio.playVideo(
          currentPlayingTrack.id,
          audioQuality,
          currentPlayingTrack.title,
          currentPlayingTrack.artist,
          sanitizeNativeArt(currentPlayingTrack.art)
        );
        return;
      }

      await resolveJsAudioFallbackAndPlay(currentPlayingTrack, () => active);
    };

    fetchFullAudio();

    return () => {
      active = false;
    };
  }, [currentPlayingTrack, audioQuality]);

  // Handle Play/Pause uniformly across Native ExoPlayer, HTML5 <audio>, and YouTube IFrame fallback
  const togglePlay = (e) => {
    if (e) e.stopPropagation();
    manualToggleLockUntilRef.current = Date.now() + 900;
    const nextPlaying = !isPlaying;

    if (window.AndroidAudio && streamUrl && typeof window.AndroidAudio.pause === 'function') {
      if (isPlaying) {
        window.AndroidAudio.pause();
      } else {
        window.AndroidAudio.resume();
      }
      if (ytPlayerRef.current && typeof ytPlayerRef.current.pauseVideo === 'function') {
        try { ytPlayerRef.current.pauseVideo(); } catch (err) {}
      }
      setIsPlaying(nextPlaying);
      return;
    }
    if (streamUrl && audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        audioRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
      }
    } else if (ytPlayerRef.current) {
      try {
        if (isPlaying && typeof ytPlayerRef.current.pauseVideo === 'function') {
          ytPlayerRef.current.pauseVideo();
          setIsPlaying(false);
        } else if (!isPlaying && typeof ytPlayerRef.current.playVideo === 'function') {
          ytPlayerRef.current.playVideo();
          setIsPlaying(true);
        }
      } catch (err) {}
    } else {
      setIsPlaying(nextPlaying);
    }
  };

  const handleTimeUpdate = () => {
    if (!audioRef.current) return;
    const cur = audioRef.current.currentTime;
    setPlaybackTime(cur);
    trackDwellSecondsRef.current = cur;
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) setDuration(audioRef.current.duration);
  };

  const handleSeek = (val) => {
    setPlaybackTime(val);
    if (window.AndroidAudio && typeof window.AndroidAudio.seekTo === 'function') {
      window.AndroidAudio.seekTo(Math.floor(val * 1000));
      return;
    }
    if (streamUrl && audioRef.current) {
      audioRef.current.currentTime = val;
    } else if (ytPlayerRef.current && typeof ytPlayerRef.current.seekTo === 'function') {
      try {
        ytPlayerRef.current.seekTo(val, true);
      } catch (e) {}
    }
  };

  // Native Android & Browser MediaSession API (Lock screen, background playback, Bluetooth/notification controls)
  useEffect(() => {
    if (!currentPlayingTrack) return;

    // 1. Notify Android Native Background Audio Service (updates foreground notification)
    if (window.AndroidBackgroundAudio && typeof window.AndroidBackgroundAudio.updateTrack === 'function') {
      try {
        window.AndroidBackgroundAudio.updateTrack(currentPlayingTrack.title, currentPlayingTrack.artist);
      } catch (e) {}
    }

    if (window.AndroidAudio || !('mediaSession' in navigator)) return;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentPlayingTrack.title,
        artist: currentPlayingTrack.artist,
        album: 'SonicView',
        artwork: [
          { src: currentPlayingTrack.art || '/dna.png', sizes: '512x512', type: 'image/png' }
        ]
      });

      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';

      navigator.mediaSession.setActionHandler('play', () => {
        if (streamUrl && audioRef.current) {
          audioRef.current.play().catch(() => {});
        } else if (ytPlayerRef.current && typeof ytPlayerRef.current.playVideo === 'function') {
          ytPlayerRef.current.playVideo();
        }
        setIsPlaying(true);
      });

      navigator.mediaSession.setActionHandler('pause', () => {
        if (streamUrl && audioRef.current) {
          audioRef.current.pause();
        } else if (ytPlayerRef.current && typeof ytPlayerRef.current.pauseVideo === 'function') {
          ytPlayerRef.current.pauseVideo();
        }
        setIsPlaying(false);
      });

      navigator.mediaSession.setActionHandler('previoustrack', () => handlePrevTrackRef.current?.());
      navigator.mediaSession.setActionHandler('nexttrack', () => handleNextTrackRef.current?.());
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined) handleSeek(details.seekTime);
      });
    } catch (e) {
      console.warn("MediaSession registration error:", e);
    }
  }, [currentPlayingTrack, isPlaying, streamUrl]);

  // Restore currently playing native service track when SonicView re-opens after closing
  useEffect(() => {
    if (!window.AndroidAudio || typeof window.AndroidAudio.getActiveStateJson !== 'function') return;

    const restoreNativeState = () => {
      try {
        const raw = window.AndroidAudio.getActiveStateJson();
        if (!raw) return false;
        const st = JSON.parse(raw);
        if (st && st.id && st.activeEngine) {
          setCurrentPlayingTrack(prev => {
            if (prev && prev.id === st.id) return prev;
            skipNextNativePlayRef.current = st.id;
            return {
              id: st.id,
              title: st.title || 'SonicView',
              artist: st.artist || '',
              art: st.art || ''
            };
          });
          setStreamUrl(`native://${st.id}`);
          setIsPlaying(Boolean(st.isPlaying));
          setIsLoadingStream(Boolean(st.isBuffering));
          if (st.positionMs > 0) setPlaybackTime(st.positionMs / 1000);
          if (st.durationMs > 0) setDuration(st.durationMs / 1000);
          return true;
        }
      } catch {}
      return false;
    };

    if (!restoreNativeState()) {
      const retry = setTimeout(restoreNativeState, 400);
      return () => clearTimeout(retry);
    }
  }, []);

  // On-Device Listening Time Tracker (ticks every 5s strictly while actively playing)
  useEffect(() => {
    if (!isPlaying || !currentPlayingTrack?.id) return;
    const timer = setInterval(() => {
      recordListeningSeconds(currentPlayingTrack, 5);
    }, 5000);
    return () => clearInterval(timer);
  }, [isPlaying, currentPlayingTrack]);

  // Push initial dynamic InnerTube config to native layer & refresh in background
  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.AndroidAudio?.updateClientConfig === 'function') {
      try {
        window.AndroidAudio.updateClientConfig(JSON.stringify(getDynamicClientConfig()));
      } catch {}
    }
    syncRemoteClientConfig().catch(() => {});
  }, []);

  // Silent startup check for verified official SonicView app updates (native Android only)
  useEffect(() => {
    if (!window.AndroidAudio?.downloadAndInstallUpdateWithHash && !window.AndroidAudio?.downloadAndInstallUpdate) return;
    const onNativeUpdate = (e) => setInAppUpdateState(e.detail || null);
    window.addEventListener('sonicview_native_update', onNativeUpdate);
    const t = setTimeout(() => {
      checkOfficialUpdate()
        .then((res) => {
          if (res?.hasUpdate) setAvailableUpdate(res);
        })
        .catch(() => {});
    }, 2500);
    return () => {
      clearTimeout(t);
      window.removeEventListener('sonicview_native_update', onNativeUpdate);
    };
  }, []);

  // Keep native playback service aligned with repeat, shuffle, and sleep end-of-track flags
  useEffect(() => {
    if (!window.AndroidAudio) return;
    try {
      if (typeof window.AndroidAudio.setRepeatMode === 'function') {
        window.AndroidAudio.setRepeatMode(repeatMode);
      }
      if (typeof window.AndroidAudio.setPlaybackFlags === 'function') {
        window.AndroidAudio.setPlaybackFlags(Boolean(isShuffle), Boolean(sleepTimer?.endOfTrack));
      }
    } catch {}
  }, [repeatMode, isShuffle, sleepTimer?.endOfTrack]);

  // Native Android Media Service Synchronizer (Polls time & receives notification action events)
  useEffect(() => {
    if (!window.AndroidAudio) return;
    nativeBufferingSinceRef.current = 0;

    const interval = streamUrl && currentPlayingTrack?.id ? setInterval(() => {
      try {
        const posMs = window.AndroidAudio.getCurrentPosition();
        const durMs = window.AndroidAudio.getDuration();
        if (durMs > 0) {
          const durSec = durMs / 1000;
          if (Math.abs(durSec - lastReportedDurRef.current) >= 0.4) {
            lastReportedDurRef.current = durSec;
            setDuration(durSec);
          }
        }
        if (posMs >= 0) {
          const currentSec = posMs / 1000;
          if (Math.abs(currentSec - lastReportedTimeRef.current) >= 0.25) {
            lastReportedTimeRef.current = currentSec;
            setPlaybackTime(currentSec);
          }
          trackDwellSecondsRef.current = currentSec;
        }
        const nativePlaying = window.AndroidAudio.isPlaying();
        const nativeBuffering = Boolean(window.AndroidAudio.isBuffering && window.AndroidAudio.isBuffering());
        if (Date.now() > manualToggleLockUntilRef.current && !nativeBuffering && nativePlaying !== isPlayingRef.current) {
          setIsPlaying(nativePlaying);
        }
        if (nativeBuffering) {
          if (!nativeBufferingSinceRef.current) nativeBufferingSinceRef.current = Date.now();
          // Show loading immediately at track start, but debounce tiny mid-song stalls so cover/UI never flickers
          if (posMs < 500 || Date.now() - nativeBufferingSinceRef.current >= 700) {
            setIsLoadingStream(prev => (prev ? prev : true));
          }
        } else {
          nativeBufferingSinceRef.current = 0;
          if (nativePlaying) {
            setIsLoadingStream(prev => (prev ? false : prev));
          }
        }
        // Catch any native track advance (e.g. offline auto-next) if WebView missed the event
        if (typeof window.AndroidAudio.getActiveStateJson === 'function') {
          const rawState = window.AndroidAudio.getActiveStateJson();
          if (rawState) {
            const st = JSON.parse(rawState);
            if (st?.id && st.activeEngine && st.id !== currentTrackIdRef.current) {
              const queueList = activeQueueRef.current.length > 0 ? activeQueueRef.current : recommendationsRef.current;
              const matched = (queueList || []).find(t => t && t.id === st.id);
              const nextTrackObj = matched || {
                id: st.id,
                title: st.title || 'SonicView',
                artist: st.artist || '',
                art: st.art || ''
              };
              skipNextNativePlayRef.current = nextTrackObj.id;
              setCurrentPlayingTrack(nextTrackObj);
              setStreamUrl(`native://${nextTrackObj.id}`);
              setIsPlaying(Boolean(st.isPlaying));
              setIsLoadingStream(Boolean(st.isBuffering));
            }
          }
        }
        if (window.AndroidAudio.getDebugStatus) {
          const nextDbg = window.AndroidAudio.getDebugStatus() || '';
          setNativeDebugStatus(prev => (prev === nextDbg ? prev : nextDbg));
        }
        if (Date.now() > manualVolumeLockUntilRef.current && typeof window.AndroidAudio.getSystemVolume === 'function') {
          const sysVol = window.AndroidAudio.getSystemVolume();
          if (typeof sysVol === 'number' && !Number.isNaN(sysVol)) {
            if (sysVol > 0) lastPositiveVolumeRef.current = sysVol;
            setVolume(prev => (Math.abs(sysVol - prev) > 0.02 ? sysVol : prev));
            setIsMuted(sysVol === 0);
          }
        }
      } catch (e) {}
    }, 350) : null;

    window.onNativeAudioEvent = (event) => {
      if (typeof event === 'string' && (event.startsWith('auto_next:') || event.startsWith('track_changed:'))) {
        const prefixLen = event.startsWith('auto_next:') ? 'auto_next:'.length : 'track_changed:'.length;
        const nextId = event.slice(prefixLen);
        let list = activeQueueRef.current.length > 0 ? activeQueueRef.current : recommendationsRef.current;
        if (!list || list.length === 0) list = searchResultsRef.current.length > 0 ? searchResultsRef.current : regionalSongsRef.current;
        let found = (list || []).find(t => t.id === nextId);
        if (!found && nextId && typeof window.AndroidAudio?.getActiveStateJson === 'function') {
          try {
            const st = JSON.parse(window.AndroidAudio.getActiveStateJson() || '{}');
            if (st?.id === nextId) {
              found = {
                id: st.id,
                title: st.title || 'SonicView',
                artist: st.artist || '',
                art: st.art || ''
              };
            }
          } catch {}
        }
        if (found) {
          skipNextNativePlayRef.current = found.id;
          if (found._manualQueue && activeQueueRef.current.length > 0) {
            const consumed = activeQueueRef.current.map((t) => (t && t.id === found.id && t._manualQueue ? { ...t, _manualQueue: false } : t));
            activeQueueRef.current = consumed;
            setActiveQueue(consumed);
          }
          setCurrentPlayingTrack(found);
          setStreamUrl(`native://${found.id}`);
          setIsPlaying(true);
          const alreadyPlayingGapless = Boolean(
            window.AndroidAudio?.isPlaying?.() && !window.AndroidAudio?.isBuffering?.()
          );
          setIsLoadingStream(!alreadyPlayingGapless);
          const idx = (list || []).findIndex(t => t.id === found.id);
          if (idx !== -1 && idx + 1 < list.length && window.AndroidAudio?.setNextTrack) {
            const nxt = list[idx + 1];
            try { window.AndroidAudio.setNextTrack(nxt.id, audioQuality, nxt.title || '', nxt.artist || '', sanitizeNativeArt(nxt.art)); } catch {}
          }
          // Proactively top up upcoming queue while rolling precache stays ahead of the listener (only when not locked to a playlist/collection)
          if (
            !isLockedQueueRef.current &&
            isAutoplayEnabledRef.current &&
            idx !== -1 &&
            list.length - 1 - idx <= 3 &&
            !autoExtendQueueInFlightRef.current
          ) {
            autoExtendQueueInFlightRef.current = true;
            getSonicViewRecommendations({
              seedTrack: found,
              activeQueue: list,
              limit: 20
            }).then((moreRecs) => {
              if (moreRecs && moreRecs.length > 0) {
                setRecommendations(moreRecs);
                const base = activeQueueRef.current.length > 0 ? activeQueueRef.current : list;
                const seenIds = new Set(base.map(t => t?.id).filter(Boolean));
                const novel = moreRecs.filter(t => t?.id && !seenIds.has(t.id));
                if (novel.length > 0) {
                  const extended = [...base, ...novel];
                  activeQueueRef.current = extended;
                  setActiveQueue(extended);
                  syncQueueToNativeAndroid(extended, found.id);
                }
              }
            }).catch(() => {}).finally(() => {
              autoExtendQueueInFlightRef.current = false;
            });
          }
        }
      } else if (event === 'next') {
        handleNextTrackRef.current?.();
      } else if (event === 'ended') {
        if (!streamUrl || isLoadingStream) return;
        if (currentPlayingTrack) {
          triggerPlaybackFeedback(currentPlayingTrack, true, false);
        }
        handleNextTrackRef.current?.();
      } else if (event === 'prev') {
        handlePrevTrackRef.current?.();
      } else if (event === 'play') {
        setIsPlaying(true);
        setIsLoadingStream(false);
      } else if (event === 'pause') {
        setIsPlaying(false);
        setIsLoadingStream(false);
      } else if (event === 'error' && currentPlayingTrack?.id && !currentPlayingTrack.isOffline) {
        const failedTrack = currentPlayingTrack;
        const attemptKey = `${playSessionRef.current}:${failedTrack.id}`;
        clearCachedDirectStream(failedTrack.id);
        if (jsFallbackAttemptedRef.current === attemptKey) {
          if (window.AndroidAudio && typeof window.AndroidAudio.stop === 'function') {
            try { window.AndroidAudio.stop(); } catch (e) {}
          }
          setStreamUrl(null);
          setIsLoadingStream(false);
          initOrUpdateYouTubePlayer(failedTrack.id);
          return;
        }
        resolveJsAudioFallbackAndPlay(
          failedTrack,
          () => currentTrackIdRef.current === failedTrack.id
        );
      }
    };

    return () => {
      if (interval) clearInterval(interval);
      window.onNativeAudioEvent = null;
    };
  }, [streamUrl, currentPlayingTrack?.id]);

  // Lyrics fetch (IndexedDB Cache -> LRCLIB -> On-Device YTMusic Lyrics -> Optional Backend)
  useEffect(() => {
    if (!currentPlayingTrack) {
      setCurrentLyrics(null);
      return;
    }

    let active = true;
    const fetchLyrics = async () => {
      setIsLoadingLyrics(true);
      setCurrentLyrics(null);
      try {
        const clientLyrics = await fetchLyricsClient(currentPlayingTrack, getApiBase(), customFetch);
        if (active && clientLyrics) {
          setCurrentLyrics(clientLyrics);
        }
      } catch (err) {
        console.warn("Failed to fetch lyrics:", err);
      } finally {
        if (active) setIsLoadingLyrics(false);
      }
    };

    fetchLyrics();
    return () => { active = false; };
  }, [currentPlayingTrack?.id]);

  // Background prefetch lyrics & cover art for the next 2 tracks in Up Next (zero wait on skip)
  const _prefetchedUpNextRef = useRef(new Set());
  useEffect(() => {
    if (!currentPlayingTrack?.id) return;
    const pool = Array.isArray(activeQueue) && activeQueue.length > 0
      ? activeQueue
      : (Array.isArray(recommendations) ? recommendations : []);
    if (pool.length === 0) return;

    const curIdx = pool.findIndex((t) => t?.id === currentPlayingTrack.id);
    const nextTracks = curIdx >= 0
      ? pool.slice(curIdx + 1, curIdx + 3)
      : pool.filter((t) => t?.id && t.id !== currentPlayingTrack.id).slice(0, 2);
    if (nextTracks.length === 0) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      for (const nxt of nextTracks) {
        if (!nxt?.id || _prefetchedUpNextRef.current.has(nxt.id)) continue;
        _prefetchedUpNextRef.current.add(nxt.id);
        if (_prefetchedUpNextRef.current.size > 120) {
          _prefetchedUpNextRef.current.clear();
          _prefetchedUpNextRef.current.add(nxt.id);
        }
        // Pre-decode artwork into browser image cache
        try {
          const artUrl = getHighResArt(nxt.art, nxt.id) || getThumbArt(nxt.art, nxt.id);
          if (artUrl && /^https?:\/\//i.test(artUrl)) {
            const img = new Image();
            img.decoding = 'async';
            img.src = artUrl;
          }
        } catch {
          // Non-fatal art prefetch failure
        }
        // Quietly warm lyrics cache (memory + IndexedDB)
        try {
          fetchLyricsClient(nxt, getApiBase(), customFetch).catch(() => {});
        } catch {
          // Non-fatal lyrics prefetch failure
        }
      }
    }, 1500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [currentPlayingTrack?.id, activeQueue, recommendations]);

  // Track select handler
  const handleTrackSelect = async (track) => {
    handlePlayTrack(track);
    setSelectedTrack(track);
    setIsAnalyzing(true);
    setAnalysisResult(null);

    try {
      const dna = await synthesizeMusicDNA(track);
      setAnalysisResult(dna);
      
      // Radio recommendations via SonicView
      getSonicViewRecommendations({
        seedTrack: track,
        limit: 15
      }).then(recs => {
        if (recs && recs.length > 0 && currentTrackIdRef.current === track.id) {
          setRecommendations(recs);
        }
      });
    } catch (err) {
      console.error("Analysis synthesis error:", err);
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Real-time live search execution engine (aborts stale requests immediately)
  const executeLiveSearch = async (rawQuery) => {
    const trimmed = (rawQuery || '').trim();
    if (searchAbortRef.current) {
      try { searchAbortRef.current.abort(); } catch {}
    }
    if (!trimmed) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    const controller = new AbortController();
    searchAbortRef.current = controller;
    latestSearchQueryRef.current = trimmed;
    setIsSearching(true);
    try {
      const results = await searchYouTubeMusic(trimmed, { signal: controller.signal });
      // Strictly apply results only if not aborted & this is still the latest query
      if (!controller.signal.aborted && latestSearchQueryRef.current === trimmed) {
        const list = results || [];
        setSearchResults(list);
        if (list.some(t => !t.year)) {
          enrichSearchYearsClient(list, trimmed, { signal: controller.signal })
            .then(enriched => {
              if (!controller.signal.aborted && latestSearchQueryRef.current === trimmed && Array.isArray(enriched)) {
                setSearchResults(enriched);
              }
            })
            .catch(() => {});
        }
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        console.warn("Live search error:", err);
      }
    } finally {
      if (!controller.signal.aborted && latestSearchQueryRef.current === trimmed) {
        setIsSearching(false);
      }
    }
  };

  // Real-time keystroke input handler with instant abort + split suggest/search cadence
  const handleInputChange = (e) => {
    const val = e.target.value;
    setQuery(val);
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    if (suggestTimeout.current) clearTimeout(suggestTimeout.current);
    if (searchAbortRef.current) { try { searchAbortRef.current.abort(); } catch {} }
    if (suggestAbortRef.current) { try { suggestAbortRef.current.abort(); } catch {} }

    if (!val.trim()) {
      setSuggestions([]);
      setShowSuggestions(false);
      setSearchResults([]);
      setIsSearching(false);
      latestSearchQueryRef.current = '';
      return;
    }

    const trimmedVal = val.trim();
    latestSearchQueryRef.current = trimmedVal;

    const isWebClient = typeof window !== 'undefined' && !window.AndroidAudio && !window.Capacitor?.isNativePlatform?.();
    const suggestDelay = isWebClient ? 180 : 65;
    const searchDelay = isWebClient ? 320 : 180;

    // 1. Autocomplete suggestion chips (only when enabled in Settings)
    if (appSettings.searchSuggestions !== false) {
      suggestTimeout.current = setTimeout(() => {
        const sugCtrl = new AbortController();
        suggestAbortRef.current = sugCtrl;
        fetchSearchSuggestionsClient(trimmedVal, { signal: sugCtrl.signal }).then(directSuggestions => {
          if (!sugCtrl.signal.aborted && latestSearchQueryRef.current === trimmedVal) {
            if (directSuggestions && directSuggestions.length > 0) {
              setSuggestions(directSuggestions);
              setShowSuggestions(true);
            }
          }
        }).catch(() => {});
      }, suggestDelay);
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }

    // 2. Full catalog search (debounced so rapid typing jumps straight to final prefix)
    searchTimeout.current = setTimeout(() => {
      executeLiveSearch(val);
    }, searchDelay);
  };

  const handleSearchSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!query.trim()) return;
    
    setShowSuggestions(false);
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    if (suggestTimeout.current) clearTimeout(suggestTimeout.current);
    setRecentSearches(addRecentSearch(query.trim()));
    navigateTab('search');
    executeLiveSearch(query);
  };

  // Track Next & Prev Navigation
  const handleNextTrack = () => {
    if (!currentPlayingTrack) return;
    if (sleepTimer && sleepTimer.endOfTrack) {
      setSleepTimer(null);
      if (audioRef.current) audioRef.current.pause();
      if (window.AndroidAudio && typeof window.AndroidAudio.pause === 'function') {
        window.AndroidAudio.pause();
      }
      if (ytPlayerRef.current && typeof ytPlayerRef.current.pauseVideo === 'function') {
        ytPlayerRef.current.pauseVideo();
      }
      setIsPlaying(false);
      return;
    }
    let list = activeQueueRef.current.length > 0
      ? activeQueueRef.current
      : (activeQueue.length > 0 ? activeQueue : recommendations);
    if (!list || list.length === 0) {
      if (searchResults.length > 0) list = searchResults;
      else if (regionalSongs.length > 0) list = regionalSongs;
    }
    if (!list || list.length === 0) return;

    let idx = list.findIndex(t => t.id === currentPlayingTrack.id);

    // Always play explicitly queued ("Add to queue") track immediately next before Shuffle / Discovery
    const nextQueuedTrack = (idx !== -1 && idx + 1 < list.length && list[idx + 1]?._manualQueue)
      ? list[idx + 1]
      : null;
    if (nextQueuedTrack) {
      const consumedQueue = list.map((t, i) => (i === idx + 1 ? { ...t, _manualQueue: false } : t));
      handlePlayTrack(nextQueuedTrack, consumedQueue, { lockQueue: isLockedQueueRef.current, preserveSession: true });
      return;
    }

    if (isDiscoveryMode && !isLockedQueueRef.current) {
      const nextDisc = getNextContinuousDiscoveryTrack(currentPlayingTrack, activeQueue);
      if (nextDisc) {
        const updated = [...activeQueue, nextDisc];
        setActiveQueue(updated);
        handlePlayTrack(nextDisc, updated, { lockQueue: false, preserveSession: true });
        return;
      }
    }

    if (isShuffle && list.length > 1) {
      let randIdx;
      do {
        randIdx = Math.floor(Math.random() * list.length);
      } while (randIdx === idx && list.length > 1);
      handlePlayTrack(list[randIdx], list, { lockQueue: isLockedQueueRef.current, preserveSession: true });
      return;
    }

    if (idx !== -1 && idx < list.length - 1) {
      handlePlayTrack(list[idx + 1], list, { lockQueue: isLockedQueueRef.current, preserveSession: true });
    } else if (repeatMode === 'all' && list.length > 0) {
      handlePlayTrack(list[0], list, { lockQueue: isLockedQueueRef.current, preserveSession: true });
    } else if (isAutoplayEnabled && !isLockedQueueRef.current) {
      // Endless Radio: Fetch SonicView recommendations for current track
      getSonicViewRecommendations({
        seedTrack: currentPlayingTrack,
        activeQueue: list || [],
        limit: 20
      }).then(newRecs => {
        if (newRecs && newRecs.length > 0) {
          setRecommendations(newRecs);
          const updated = [...(list || []), ...newRecs];
          setActiveQueue(updated);
          syncQueueToNativeAndroid(updated, newRecs[0].id);
          handlePlayTrack(newRecs[0], updated);
        } else {
          const nextDiscTrack = getNextContinuousDiscoveryTrack(currentPlayingTrack, activeQueue);
          if (nextDiscTrack) {
            const updated = [...(list || []), nextDiscTrack];
            setActiveQueue(updated);
            syncQueueToNativeAndroid(updated, nextDiscTrack.id);
            handlePlayTrack(nextDiscTrack, updated);
          }
        }
      }).catch(() => {
        const nextDiscTrack = getNextContinuousDiscoveryTrack(currentPlayingTrack, activeQueue);
        if (nextDiscTrack) {
          const updated = [...(list || []), nextDiscTrack];
          setActiveQueue(updated);
          handlePlayTrack(nextDiscTrack, updated);
        }
      });
    } else {
      setIsPlaying(false);
    }
  };

  const handlePrevTrack = (forcePrev = false) => {
    if (!currentPlayingTrack) return;
    if (forcePrev !== true && getPlaybackTime() > 3) {
      handleSeek(0);
      return;
    }
    let list = activeQueueRef.current.length > 0
      ? activeQueueRef.current
      : (activeQueue.length > 0 ? activeQueue : recommendations);
    if (!list || list.length === 0) {
      if (searchResults.length > 0) list = searchResults;
      else if (regionalSongs.length > 0) list = regionalSongs;
    }
    if (!list || list.length === 0) return;

    let idx = list.findIndex(t => t.id === currentPlayingTrack.id);
    if (idx > 0) {
      handlePlayTrack(list[idx - 1], list, { lockQueue: isLockedQueueRef.current, preserveSession: true });
    } else {
      handleSeek(0);
    }
  };

  handleNextTrackRef.current = handleNextTrack;
  handlePrevTrackRef.current = handlePrevTrack;

  const triggerTrackSwipeTransition = (dir) => {
    const now = Date.now();
    if (now - lastSwipeTriggerAtRef.current < 380) return;
    lastSwipeTriggerAtRef.current = now;

    if (swipeAnimTimeoutRef.current) clearTimeout(swipeAnimTimeoutRef.current);
    if (swipeIdleTimeoutRef.current) clearTimeout(swipeIdleTimeoutRef.current);

    setIsPlayerSwiping(false);
    setPlayerSwipeDragX(0);
    setTrackTransition(prev => ({ key: prev.key, phase: 'exit', dir }));

    swipeAnimTimeoutRef.current = setTimeout(() => {
      if (dir === 'next') {
        handleNextTrackRef.current?.();
      } else {
        handlePrevTrackRef.current?.(true);
      }
      setTrackTransition(prev => ({ key: prev.key + 1, phase: 'enter', dir }));
      swipeIdleTimeoutRef.current = setTimeout(() => {
        setTrackTransition(prev => ({ key: prev.key, phase: 'idle', dir: null }));
      }, 350);
    }, 120);
  };

  const createSwipePointerHandler = (ignoreSelector = 'button') => (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (ignoreSelector && e.target?.closest?.(ignoreSelector)) return;

    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    let swiped = false;
    let cancelled = false;
    playerSwipeRef.current = { startX, startY, swiped: false, suppressClick: false };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };

    const onMove = (eMove) => {
      if (cancelled || eMove.pointerId !== pointerId) return;
      const dx = eMove.clientX - startX;
      const dy = eMove.clientY - startY;

      if (!swiped) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
          cancelled = true;
          cleanup();
          return;
        }
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
          swiped = true;
          playerSwipeRef.current.swiped = true;
          playerSwipeRef.current.suppressClick = true;
          setIsPlayerSwiping(true);
        }
      }

      if (swiped) {
        const clampedDx = Math.max(-130, Math.min(130, dx));
        setPlayerSwipeDragX(clampedDx);
      }
    };

    const finishSwipe = (shouldTrigger, endClientX) => {
      cleanup();
      if (!swiped) return;
      const dx = endClientX - startX;
      if (shouldTrigger && dx <= -48) {
        triggerTrackSwipeTransition('next');
      } else if (shouldTrigger && dx >= 48) {
        triggerTrackSwipeTransition('prev');
      } else {
        setIsPlayerSwiping(false);
        setPlayerSwipeDragX(0);
      }
      setTimeout(() => {
        playerSwipeRef.current.suppressClick = false;
      }, 100);
    };

    const onUp = (eUp) => {
      if (eUp.pointerId !== pointerId) return;
      finishSwipe(true, eUp.clientX);
    };
    const onCancel = (eCancel) => {
      if (eCancel.pointerId !== pointerId) return;
      finishSwipe(false, eCancel.clientX);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  const handleMiniPlayerPointerDown = createSwipePointerHandler('button');
  const handleFullPlayerPointerDown = createSwipePointerHandler(
    'button, input, select, a, .pill-wave-container, .sonic-queue-list, .full-player-lyrics-box, .sonicview-modal'
  );

  useEffect(() => {
    const attachWheelSwipe = (el, { ignoreSelector = null } = {}) => {
      if (!el) return () => {};
      const onWheel = (e) => {
        if (ignoreSelector && e.target?.closest?.(ignoreSelector)) return;
        const rawDx = e.deltaMode === 1 ? e.deltaX * 16 : e.deltaX;
        const rawDy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        const dx = rawDx !== 0 ? rawDx : (e.shiftKey ? rawDy : 0);
        const dy = rawDx === 0 && e.shiftKey ? 0 : rawDy;

        if (Math.abs(dx) < 0.25 && Math.abs(dy) < 0.25) return;
        if (Math.abs(dx) >= 0.5 && Math.abs(dx) >= Math.abs(dy) * 0.6) {
          e.preventDefault();
          e.stopPropagation();
        }

        const now = Date.now();
        const absDx = Math.abs(dx);
        const state = miniWheelRef.current;

        if (state.waitingForGestureEnd) {
          const hasQuietGap = (now - state.lastEventAt) >= 140;
          const isNewAccelerationSpike = now >= state.lockedUntil && absDx > Math.max(10, state.prevAbsDx * 2.2);
          if (now < state.lockedUntil || (!hasQuietGap && !isNewAccelerationSpike)) {
            state.lastEventAt = now;
            state.prevAbsDx = absDx;
            state.sumX = 0;
            state.sumY = 0;
            return;
          }
          state.waitingForGestureEnd = false;
        }

        state.lastEventAt = now;
        state.prevAbsDx = absDx;
        state.sumX += dx;
        state.sumY += dy;
        if (state.resetTimer) clearTimeout(state.resetTimer);
        state.resetTimer = setTimeout(() => {
          state.sumX = 0;
          state.sumY = 0;
        }, 200);

        if (Math.abs(state.sumX) >= 20 && Math.abs(state.sumX) > Math.abs(state.sumY) * 0.75) {
          const goNext = state.sumX > 0;
          state.sumX = 0;
          state.sumY = 0;
          state.waitingForGestureEnd = true;
          state.lockedUntil = now + 450;
          triggerTrackSwipeTransition(goNext ? 'next' : 'prev');
        }
      };

      el.addEventListener('wheel', onWheel, { passive: false });
      return () => el.removeEventListener('wheel', onWheel);
    };

    const detachMini = attachWheelSwipe(miniPlayerRef.current);
    const detachFull = attachWheelSwipe(fullPlayerRef.current, {
      ignoreSelector: 'input, button, select, .pill-wave-container, .sonic-queue-list, .full-player-lyrics-box'
    });
    return () => {
      detachMini();
      detachFull();
    };
  }, [currentPlayingTrack, showFullPlayer]);

  const trackStageEnterClass = trackTransition.phase === 'enter'
    ? (trackTransition.dir === 'next' ? 'track-enter-next' : 'track-enter-prev')
    : '';

  const trackStageStyle = (isPlayerSwiping || playerSwipeDragX !== 0)
    ? {
        transform: `translateX(${playerSwipeDragX}px)`,
        opacity: Math.max(0.4, 1 - Math.abs(playerSwipeDragX) / 220),
        transition: isPlayerSwiping ? 'none' : 'transform 0.2s ease, opacity 0.2s ease'
      }
    : trackTransition.phase === 'exit'
      ? {
          transform: `translateX(${trackTransition.dir === 'next' ? -80 : 80}px)`,
          opacity: 0,
          transition: 'transform 0.12s ease-in, opacity 0.12s ease-in'
        }
      : undefined;

  return (
    <div className={`sonicview-app${showFullPlayer ? ' has-full-player' : currentPlayingTrack ? ' has-mini-player' : ''}`}>
      {/* SonicView Sleek Top Bar */}
      <header className="sonicview-top-bar">
        {activeTab === 'home' && !selectedTrack ? (
          <div 
            className="sonicview-brand" 
            onClick={() => navigateTab('home')}
          >
            <img src="/dna.png" alt="SonicView Logo" className="sonicview-brand-logo" />
            <span className="sonicview-brand-name">SonicView</span>
          </div>
        ) : activeTab === 'search' && !selectedTrack ? (
          <h1 className="sonicview-greeting-title" style={{ margin: 0, paddingLeft: '0.35rem', flexShrink: 0, whiteSpace: 'nowrap' }}>
            Search
          </h1>
        ) : activeTab === 'library' && !selectedTrack && !isLibraryPlaylistOpen ? (
          <h1
            className="sonicview-greeting-title"
            style={{ margin: 0, paddingLeft: '0.35rem', flexShrink: 0, whiteSpace: 'nowrap', fontSize: 'clamp(1.6rem, 6vw, 2rem)' }}
          >
            Your Library
          </h1>
        ) : activeTab === 'settings' && !selectedTrack ? (
          <h1
            className="sonicview-greeting-title"
            style={{ margin: 0, paddingLeft: '0.35rem', flexShrink: 0, whiteSpace: 'nowrap', fontSize: 'clamp(1.6rem, 6vw, 2rem)' }}
          >
            Settings
          </h1>
        ) : (
          <div aria-hidden="true" />
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flexShrink: 1, justifyContent: 'flex-end' }}>
          {isWebDemoMode() ? (
            <>
              <a
                href="/#releases"
                className="sonicview-chip"
                style={{
                  background: 'rgba(168, 85, 247, 0.16)',
                  borderColor: 'rgba(168, 85, 247, 0.4)',
                  color: '#e9d5ff',
                  padding: '6px 12px',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  textDecoration: 'none'
                }}
                title="Download Android APK for full audio streaming"
              >
                <Download size={13} /> Get APK
              </a>
              <button
                type="button"
                onClick={() => {
                  if (typeof onCloseWeb === 'function') {
                    onCloseWeb();
                  } else {
                    window.location.href = '/';
                  }
                }}
                className="sonicview-chip"
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  borderColor: 'rgba(255, 255, 255, 0.16)',
                  color: '#fff',
                  padding: '6px 14px',
                  fontSize: '0.8rem',
                  fontWeight: 700
                }}
                title="Close Web Player"
              >
                <X size={14} /> Close Web
              </button>
            </>
          ) : (
            <>
              {availableUpdate?.hasUpdate && (
                <button
                  type="button"
                  onClick={() => {
                    if (availableUpdate.apkUrl) {
                      startNativeApkUpdate(availableUpdate.apkUrl, availableUpdate.sha256 || '');
                    }
                  }}
                  disabled={inAppUpdateState?.state === 'downloading' || inAppUpdateState?.state === 'verifying'}
                  className="sonicview-chip"
                  style={{
                    background: 'rgba(168, 85, 247, 0.22)',
                    borderColor: 'rgba(168, 85, 247, 0.55)',
                    color: '#f3e8ff',
                    padding: '6px 10px',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    maxWidth: (activeTab === 'search' || activeTab === 'settings' || (activeTab === 'library' && !isLibraryPlaylistOpen)) ? '104px' : '152px',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    flexShrink: 1
                  }}
                  title={`Tap to update directly to SonicView v${availableUpdate.latestVersion}`}
                >
                  <Download size={13} style={{ flexShrink: 0 }} />
                  {inAppUpdateState?.state === 'downloading'
                    ? `${inAppUpdateState.progress || 0}%`
                    : inAppUpdateState?.state === 'verifying'
                      ? 'Verifying...'
                      : (activeTab === 'search' || activeTab === 'settings' || (activeTab === 'library' && !isLibraryPlaylistOpen))
                        ? 'Update'
                        : `Update v${availableUpdate.latestVersion}`}
                </button>
              )}
              {/* User Profile Avatar / Music Taste Profile / Google Account (Home screen only) */}
              {activeTab === 'home' && !selectedTrack && (
                currentUser ? (
                  <button 
                    className="sonicview-avatar-btn" 
                    onClick={() => setShowTasteModal(true)}
                    title={`${currentUser.name} (${currentUser.email}) - View Profile`}
                    style={{ 
                      padding: 0, 
                      overflow: 'hidden', 
                      border: '2px solid #4285F4',
                      position: 'relative'
                    }}
                  >
                    <img 
                      src={currentUser.avatar} 
                      alt={currentUser.name} 
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                    />
                  </button>
                ) : (
                  <button 
                    className="sonicview-header-google-btn" 
                    onClick={() => setShowAuthModal(true)}
                    title="Sign in with Google"
                  >
                    <svg viewBox="0 0 24 24" width="15" height="15">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                    </svg>
                    <span>Sign in</span>
                  </button>
                )
              )}

              {/* Install PWA Button if available */}
              {deferredPrompt && (
                <button 
                  onClick={handleInstallClick}
                  className="sonicview-chip"
                  style={{ background: 'var(--accent-color)', color: 'var(--accent-contrast, #fff)', padding: '5px 12px' }}
                >
                  + Install
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* Main Tab Screens */}
      <main>
        {/* ========================================================
            TAB 1: HOME (SONICVIEW SPEED DIAL & ACOUSTIC DISCOVERY)
            ======================================================== */}
        {activeTab === 'home' && !selectedTrack && (
          <>
            {(pullDistance > 0 || isPullRefreshing) && (
              <div
                className="sonicview-ptr-indicator"
                aria-label="Refreshing Home feed"
                style={{
                  opacity: Math.min(1, pullDistance / 36),
                  transform: `translate(-50%, ${Math.round(Math.min(72, pullDistance) - 10)}px) scale(${(0.72 + Math.min(0.28, (pullDistance / 60) * 0.28)).toFixed(3)})`,
                  transition: isPullDragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease'
                }}
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  className={isPullRefreshing ? 'sonicview-ptr-spinner-active' : ''}
                  style={!isPullRefreshing ? { transform: `rotate(${Math.round(pullDistance * 4.8)}deg)` } : undefined}
                >
                  <circle
                    cx="12"
                    cy="12"
                    r="8.5"
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.14)"
                    strokeWidth="2.6"
                  />
                  <circle
                    cx="12"
                    cy="12"
                    r="8.5"
                    fill="none"
                    stroke={isPullRefreshing || pullDistance >= 60 ? '#ffffff' : 'var(--accent-color)'}
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeDasharray="53.4"
                    strokeDashoffset={isPullRefreshing ? '15' : String((53.4 * (1 - Math.min(0.78, Math.max(0.18, pullDistance / 75)))).toFixed(2))}
                  />
                </svg>
              </div>
            )}
            <div className="sonicview-screen-container">
              <div
                style={{
                  transform: pullDistance > 0 && (isPullDragging || (typeof window !== 'undefined' ? (window.scrollY || 0) <= 4 : true))
                    ? `translateY(${Math.round(pullDistance * 0.65)}px)`
                    : undefined,
                  transition: isPullDragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)'
                }}
              >
            {/* Contextual Greeting Header */}
            <div className="sonicview-header">
              <div>
                <h1 className="sonicview-greeting-title">
                  {homeMood ? `${homeMood} Music` : greetingText}
                </h1>
              </div>
            </div>

            {/* Quick Search Bar Pill (Tapping switches to Search Tab) */}
            <div 
              className="sonicview-search-bar-wrap" 
              onClick={() => navigateTab('search')}
              style={{ cursor: 'pointer' }}
            >
              <Search size={19} color="rgba(255, 255, 255, 0.45)" />
              <span style={{ color: 'rgba(255, 255, 255, 0.45)', fontSize: '0.95rem' }}>
                Search songs, albums, artists, or genres...
              </span>
            </div>

            {/* SonicView Mood & Activity Filter Capsules */}
            <div className="sonicview-chips-row">
              {SONICVIEW_MOODS.map(({ label, icon: IconComponent }) => {
                const isActive = homeMood === label;
                return (
                  <button
                    key={label}
                    className={`sonicview-chip ${isActive ? 'active' : ''}`}
                    onClick={() => handleMoodClick(label)}
                    style={isActive ? {
                      background: 'var(--accent-color)',
                      color: 'var(--accent-contrast, #ffffff)',
                      borderColor: 'var(--accent-color)',
                      boxShadow: '0 4px 14px var(--accent-glow)'
                    } : {}}
                  >
                    <IconComponent size={14} />
                    {label}
                  </button>
                );
              })}
            </div>

            {/* ----------------------------------------------------
                SHELF 1: SONICVIEW SPEED DIAL & QUICK PICKS (4-ROW COLUMN GRID)
                ---------------------------------------------------- */}
            <div className="sonicview-shelf-header">
              <div className="sonicview-shelf-title-wrap">
                <span className="sonicview-shelf-eyebrow">
                  {userTaste.hasHistory ? 'BASED ON YOUR LISTENING HISTORY' : 'START RADIO FROM A SONG'}
                </span>
                <h2 className="sonicview-shelf-title">
                  <Disc3 size={20} color="var(--accent-color)" /> Quick picks
                </h2>
              </div>
              <button 
                className="sonicview-shelf-action-btn"
                onClick={() => handlePlayAll(regionalSongs.length > 0 ? regionalSongs : initialFeed.quickPicks)}
              >
                <Play size={12} fill="currentColor" /> Play all
              </button>
            </div>

            {isRegionalLoading && regionalSongs.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2.5rem 0', color: 'rgba(255, 255, 255, 0.5)' }}>
                <div className="spinner" style={{ margin: '0 auto 1rem' }}></div>
                <p>Loading your personalized picks...</p>
              </div>
            ) : (
              <div className="sonicview-quick-picks-grid">
                {(regionalSongs.length > 0 ? regionalSongs.slice(0, 16) : initialFeed.quickPicks).map((track) => {
                  const isCurrent = currentPlayingTrack?.id === track.id;
                  return (
                    <div 
                      key={`qp-${track.id}`}
                      className={`sonicview-quick-pick-item ${isCurrent ? 'active' : ''}`}
                      onClick={() => handlePlayTrack(track)}
                    >
                      <div className="sonicview-quick-pick-art-wrap">
                        <img 
                          src={getThumbArt(track.art, track.id)} 
                          alt={track.title} 
                          className="sonicview-quick-pick-art" 
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onLoad={(e) => handleArtworkLoad(e, track.id)}
                          onError={(e) => handleArtworkError(e, track.id)}
                        />
                        <div className="sonicview-quick-pick-play-overlay">
                          <Play size={16} fill="white" />
                        </div>
                      </div>

                      <div className="sonicview-quick-pick-info">
                        <div className="sonicview-quick-pick-title">{track.title}</div>
                        <div className="sonicview-quick-pick-artist">
                          <span>{track.artist}</span>
                          {track.duration && (
                            <>
                              <span> • </span>
                              <span>{track.duration && track.duration !== '0:00' ? track.duration : '3:30'}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="sonicview-quick-pick-actions">
                        <button 
                          onClick={(e) => handleToggleFavorite(track, e)} 
                          className="sonicview-quick-pick-btn" 
                          style={{ color: isTrackFav(track.id) ? '#ff4081' : 'rgba(255,255,255,0.4)' }}
                          title={isTrackFav(track.id) ? "In Favorites" : "Add to Favorites"}
                        >
                          <Heart size={14} fill={isTrackFav(track.id) ? '#ff4081' : 'none'} />
                        </button>
                        {isCurrent && isPlaying ? (
                          <SoundBars />
                        ) : (
                          <button 
                            className="sonicview-quick-pick-btn" 
                            title="Play"
                            onClick={(e) => { e.stopPropagation(); handlePlayTrack(track); }}
                          >
                            <Play size={14} fill="currentColor" />
                          </button>
                        )}
                        <button 
                          onClick={(e) => openPlaylistPicker(track, e)}
                          className="sonicview-quick-pick-btn"
                          title="Add to Playlist"
                          aria-label="Add to Playlist"
                        >
                          <Plus size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* ----------------------------------------------------
                SHELF 2: LISTEN AGAIN (USER'S REAL RECENTLY PLAYED)
                ---------------------------------------------------- */}
            <div className="sonicview-shelf-header">
              <div className="sonicview-shelf-title-wrap">
                <span className="sonicview-shelf-eyebrow">KEEP LISTENING</span>
                <h2 className="sonicview-shelf-title">
                  <Repeat size={19} color="var(--accent-color)" /> Listen again
                </h2>
              </div>
            </div>

            <div className="sonicview-carousel">
              {((() => {
                const musicHistory = recentHistory.filter((t) => t && t.id && !isPodcastOrNonMusic(t, '', { checkDuration: true }));
                return musicHistory.length > 0 ? musicHistory : (regionalSongs.length > 4 ? regionalSongs.slice(4, 14) : initialFeed.timeOfDayPicks);
              })()).map((track) => (
                <div 
                  key={`listen-again-${track.id}`}
                  className="sonicview-card"
                  onClick={() => handlePlayTrack(track)}
                >
                  <div className="sonicview-card-art-box">
                    <img 
                      src={getThumbArt(track.art, track.id)} 
                      alt={track.title} 
                      className="sonicview-card-art" 
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onLoad={(e) => handleArtworkLoad(e, track.id)}
                      onError={(e) => handleArtworkError(e, track.id)}
                    />
                    <div className="sonicview-card-overlay">
                      <div className="sonicview-card-play-btn">
                        <Play size={18} fill="#000" style={{ marginLeft: '2px' }} />
                      </div>
                    </div>
                  </div>
                  <div className="sonicview-card-title">{track.title}</div>
                  <div className="sonicview-card-artist">{track.artist}</div>
                </div>
              ))}
            </div>

            {/* ----------------------------------------------------
                SHELF 2B: MUSIC WITH VIDEOS (INLINE PLAYABLE TRENDING VIDEOS)
                ---------------------------------------------------- */}
            <MusicVideosShelf
              videos={
                trendingMusicVideos.length > 0
                  ? trendingMusicVideos
                  : (() => {
                      if (isLoadingMusicVideos) return [];
                      // Resilient fallback so the shelf never disappears during transient YouTube search 403/rate-limits
                      const seenFallback = new Set();
                      return [
                        ...(recentHistory || []),
                        ...(regionalSongs || []),
                        ...(timeOfDaySongs || []),
                        ...(similarArtistSongs || [])
                      ]
                        .filter((t) => {
                          if (!t?.id || typeof t.id !== 'string') return false;
                          if (t.id.startsWith('local_') || t.id.startsWith('jiosaavn:')) return false;
                          if (seenFallback.has(t.id)) return false;
                          seenFallback.add(t.id);
                          return true;
                        })
                        .slice(0, 12)
                        .map((t) => ({
                          ...t,
                          thumb: `https://i.ytimg.com/vi/${t.id}/mqdefault.jpg`,
                          isMusicVideo: true
                        }));
                    })()
              }
              isLoading={isLoadingMusicVideos}
              videoQuality={appSettings.videoQuality || '720'}
              isHomeVisible={activeTab === 'home' && !showFullPlayer && !activeMusicVideo && !showAuthModal}
              onOpenModal={handleOpenMusicVideo}
              onPauseBackgroundAudio={pauseBackgroundAudioForVideo}
              onThumbError={handleArtworkError}
              onThumbLoad={handleArtworkLoad}
            />

            {/* ----------------------------------------------------
                DYNAMIC TIME-OF-DAY SHELF (MORNING / AFTERNOON / SUNSET / MIDNIGHT)
                ---------------------------------------------------- */}
            {timeOfDaySongs.length > 0 && (
              <>
                <div className="sonicview-shelf-header">
                  <div className="sonicview-shelf-title-wrap">
                    <span className="sonicview-shelf-eyebrow">CURATED FOR THIS HOUR</span>
                    <h2 className="sonicview-shelf-title">
                      <Sparkles size={19} color="var(--accent-color)" /> {timeContext.title}
                    </h2>
                  </div>
                  <button 
                    className="sonicview-shelf-action-btn"
                    onClick={() => handlePlayAll(timeOfDaySongs)}
                  >
                    <Play size={12} fill="currentColor" /> Play all
                  </button>
                </div>

                <div className="sonicview-carousel">
                  {timeOfDaySongs.map((track) => (
                    <div 
                      key={`tod-${track.id}`}
                      className="sonicview-card"
                      onClick={() => handlePlayTrack(track)}
                    >
                      <div className="sonicview-card-art-box">
                        <img 
                          src={getThumbArt(track.art, track.id)} 
                          alt={track.title} 
                          className="sonicview-card-art" 
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onLoad={(e) => handleArtworkLoad(e, track.id)}
                          onError={(e) => handleArtworkError(e, track.id)}
                        />
                        <div className="sonicview-card-overlay">
                          <div className="sonicview-card-play-btn">
                            <Play size={18} fill="#000" style={{ marginLeft: '2px' }} />
                          </div>
                        </div>
                      </div>
                      <div className="sonicview-card-title">{track.title}</div>
                      <div className="sonicview-card-artist">{track.artist}</div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* ----------------------------------------------------
                DYNAMIC PERSONALIZED SHELF: SIMILAR TO [USER'S #1 ARTIST]
                ---------------------------------------------------- */}
            {userTaste?.topArtists && userTaste.topArtists.length > 0 && userTaste.topArtists[0]?.name && similarArtistSongs.length > 0 && (
              <>
                <div className="sonicview-shelf-header">
                  <div className="sonicview-shelf-title-wrap">
                    <span className="sonicview-shelf-eyebrow">SIMILAR TO YOUR FAVORITE ARTIST</span>
                    <h2 className="sonicview-shelf-title">
                      <Radio size={19} color="var(--accent-color)" /> Similar to {userTaste.topArtists[0].name}
                    </h2>
                  </div>
                  <button 
                    className="sonicview-shelf-action-btn"
                    onClick={() => handlePlayAll(similarArtistSongs)}
                  >
                    <Play size={12} fill="currentColor" /> Play all
                  </button>
                </div>

                <div className="sonicview-carousel">
                  {similarArtistSongs.map((track) => (
                    <div 
                      key={`similar-${track.id}`}
                      className="sonicview-card"
                      onClick={() => handlePlayTrack(track)}
                    >
                      <div className="sonicview-card-art-box">
                        <img 
                          src={getThumbArt(track.art, track.id)} 
                          alt={track.title} 
                          className="sonicview-card-art" 
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onLoad={(e) => handleArtworkLoad(e, track.id)}
                          onError={(e) => handleArtworkError(e, track.id)}
                        />
                        <div className="sonicview-card-overlay">
                          <div className="sonicview-card-play-btn">
                            <Play size={18} fill="#000" style={{ marginLeft: '2px' }} />
                          </div>
                        </div>
                      </div>
                      <div className="sonicview-card-title">{track.title}</div>
                      <div className="sonicview-card-artist">{track.artist}</div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* ----------------------------------------------------
                SHELF 3: MIXED FOR YOU (PERSONALIZED SONICVIEW MIX BENTO)
                ---------------------------------------------------- */}
            <div className="sonicview-shelf-header">
              <div className="sonicview-shelf-title-wrap">
                <span className="sonicview-shelf-eyebrow">PERSONALIZED FOR YOU</span>
                <h2 className="sonicview-shelf-title">
                  <Sparkles size={19} color="var(--accent-color)" /> Mixed for you
                </h2>
              </div>
            </div>

            <div className="sonicview-carousel">
              {getDynamicMixes().map((mix) => (
                <div 
                  key={mix.id}
                  className="sonicview-mix-card"
                  onClick={() => handleMixClick(mix)}
                >
                  <div 
                    className="sonicview-mix-art-box"
                    style={{ background: mix.gradient }}
                  >
                    <CoverArtBackdrop covers={mix.covers} />
                    <div className="sonicview-mix-badge">
                      <Sparkles size={10} /> {mix.badgeText}
                    </div>
                    <div className="sonicview-mix-play-btn">
                      <Play size={18} fill="#000" style={{ marginLeft: '2px' }} />
                    </div>
                  </div>
                  <div className="sonicview-mix-title">{mix.title}</div>
                  <div className="sonicview-mix-sub">{mix.subtitle}</div>
                </div>
              ))}
            </div>

            {/* ----------------------------------------------------
                SHELF: GLOBAL SOUND RADARS (CITY SONIC LANDSCAPES)
                ---------------------------------------------------- */}
            <div className="sonicview-shelf-header">
              <div className="sonicview-shelf-title-wrap">
                <span className="sonicview-shelf-eyebrow">GLOBAL SONIC HUBS</span>
                <h2 className="sonicview-shelf-title">
                  <Compass size={19} color="var(--accent-color)" /> Global Sound Radars
                </h2>
              </div>
            </div>

            <div className="sonicview-carousel">
              {rotatedGlobalRadars.map((radar) => (
                <div 
                  key={radar.id}
                  className="sonicview-radar-card"
                  onClick={() => handlePlayAll(radar.tracks)}
                >
                  <div className="sonicview-radar-art-box" style={{ background: radar.gradient }}>
                    <CoverArtBackdrop covers={collectUniqueCovers(radar.tracks)} />
                    <div className="sonicview-radar-badge">{radar.badge}</div>
                    <div className="sonicview-radar-city">{radar.city}</div>
                    <div className="sonicview-radar-play-btn">
                      <Play size={18} fill="#000" style={{ marginLeft: '2px' }} />
                    </div>
                  </div>
                  <div className="sonicview-radar-title">{radar.title}</div>
                  <div className="sonicview-radar-sub">{radar.subtitle}</div>
                </div>
              ))}
            </div>

            {/* ----------------------------------------------------
                SHELF: TASTE DISCOVERY STATIONS (EDITORIAL ACOUSTIC CURATION)
                ---------------------------------------------------- */}
            <div className="sonicview-shelf-header">
              <div className="sonicview-shelf-title-wrap">
                <span className="sonicview-shelf-eyebrow">EDITORIAL ACOUSTIC CURATION</span>
                <h2 className="sonicview-shelf-title">
                  <Sparkles size={19} color="var(--accent-color)" /> Taste Discovery Stations
                </h2>
              </div>
            </div>

            <div className="sonicview-carousel">
              {rotatedDiscoveryStations.map((station) => (
                <div 
                  key={station.id}
                  className="sonicview-mix-card"
                  onClick={() => {
                    const tracks = GENRE_SOUNDBANKS[station.genreKey] || [];
                    if (tracks.length > 0) handlePlayAll(tracks);
                  }}
                >
                  <div 
                    className="sonicview-mix-art-box" 
                    style={{ background: station.gradient }}
                  >
                    <CoverArtBackdrop covers={collectUniqueCovers(GENRE_SOUNDBANKS[station.genreKey] || [])} />
                    <div className="sonicview-mix-badge">
                      <Sparkles size={10} /> {station.badge}
                    </div>
                    <div className="sonicview-mix-play-btn">
                      <Play size={18} fill="#000" style={{ marginLeft: '2px' }} />
                    </div>
                  </div>
                  <div className="sonicview-mix-title">{station.title}</div>
                  <div className="sonicview-mix-sub">{station.description}</div>
                </div>
              ))}
            </div>

            {/* ----------------------------------------------------
                SHELF 4: ARTIST RADIOS (USER'S TOP ARTISTS + DISCOVER)
                ---------------------------------------------------- */}
            <div className="sonicview-shelf-header">
              <div className="sonicview-shelf-title-wrap">
                <span className="sonicview-shelf-eyebrow">
                  {userTaste.hasHistory ? 'YOUR FAVORITE ARTISTS' : 'DISCOVER NEW SOUNDS'}
                </span>
                <h2 className="sonicview-shelf-title">
                  <Radio size={19} color="var(--accent-color)" /> Artist Radios
                </h2>
              </div>
            </div>

            <div className="sonicview-carousel">
              {dynamicArtists.map((artist) => (
                <div 
                  key={artist.name}
                  className="sonicview-artist-card"
                  onClick={() => handleArtistRadio(artist.name)}
                >
                  <div className="sonicview-artist-avatar-box">
                    <img 
                      src={artist.avatar} 
                      alt={artist.name} 
                      className="sonicview-artist-avatar" 
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.src = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=300&auto=format&fit=crop&q=80';
                      }}
                    />
                    <div className="sonicview-artist-badge">
                      <Radio size={13} />
                    </div>
                  </div>
                  <div className="sonicview-artist-name">{artist.name}</div>
                  <div className="sonicview-artist-sub">
                    {artist.isFavorite ? `${artist.count} ${artist.count === 1 ? 'play' : 'plays'}` : 'Radio'}
                  </div>
                </div>
              ))}
            </div>

            {/* ----------------------------------------------------
                SHELF 5: FORGOTTEN FAVORITES (FROM HISTORY OR TIMELESS)
                ---------------------------------------------------- */}
            <div className="sonicview-shelf-header">
              <div className="sonicview-shelf-title-wrap">
                <span className="sonicview-shelf-eyebrow">REDISCOVER</span>
                <h2 className="sonicview-shelf-title">
                  <Flame size={19} color="var(--accent-color)" /> Forgotten favorites
                </h2>
              </div>
            </div>

            <div className="sonicview-carousel">
              {(recentHistory.length >= 4 
                ? recentHistory.slice(3, 14) 
                : (timeOfDaySongs.length > 0 ? timeOfDaySongs : initialFeed.timeOfDayPicks)).map((track) => (
                <div 
                  key={`forgotten-${track.id}`}
                  className="sonicview-card"
                  onClick={() => handlePlayTrack(track)}
                >
                  <div className="sonicview-card-art-box">
                    <img 
                      src={getThumbArt(track.art, track.id)} 
                      alt={track.title} 
                      className="sonicview-card-art" 
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onLoad={(e) => handleArtworkLoad(e, track.id)}
                      onError={(e) => handleArtworkError(e, track.id)}
                    />
                    <div className="sonicview-card-overlay">
                      <div className="sonicview-card-play-btn">
                        <Play size={18} fill="#000" style={{ marginLeft: '2px' }} />
                      </div>
                    </div>
                  </div>
                  <div className="sonicview-card-title">{track.title}</div>
                  <div className="sonicview-card-artist">{track.artist}</div>
                </div>
              ))}
            </div>

            {/* ----------------------------------------------------
                SHELF 6: TRENDING SONGS FOR YOU (CHARTS & LOCAL EXPLORE)
                ---------------------------------------------------- */}
            <div className="sonicview-shelf-header">
              <div className="sonicview-shelf-title-wrap">
                <span className="sonicview-shelf-eyebrow">CHARTS</span>
                <h2 className="sonicview-shelf-title">
                  <TrendingUp size={19} color="var(--accent-color)" /> {activeRegion === 'Indian' ? 'Indian Top Charts' : 'Global Top Charts'}
                </h2>
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button 
                  className={`sonicview-chip ${activeRegion === 'Global' ? 'active' : ''}`}
                  onClick={() => { setActiveRegion('Global'); setActiveLanguage(null); }}
                  style={{ padding: '4px 12px', fontSize: '0.78rem' }}
                >
                  Global
                </button>
                <button 
                  className={`sonicview-chip ${activeRegion === 'Indian' ? 'active' : ''}`}
                  onClick={() => { setActiveRegion('Indian'); setActiveLanguage(null); }}
                  style={{ padding: '4px 12px', fontSize: '0.78rem' }}
                >
                  Indian
                </button>
              </div>
            </div>

            {/* Language filter pills */}
            <div className="sonicview-chips-row">
              {(activeRegion === 'Indian' ? INDIAN_LANGUAGES : GLOBAL_LANGUAGES).map(lang => (
                <button
                  key={lang}
                  className={`sonicview-chip ${activeLanguage === lang ? 'active' : ''}`}
                  onClick={() => setActiveLanguage(lang)}
                  style={{ padding: '5px 14px', fontSize: '0.8rem' }}
                >
                  {lang}
                </button>
              ))}
            </div>

            {/* Song List */}
            {isRegionalLoading ? (
              <div style={{ textAlign: 'center', padding: '3rem 0', color: 'rgba(255, 255, 255, 0.5)' }}>
                <div className="spinner" style={{ margin: '0 auto 1rem' }}></div>
                <p>Loading charts...</p>
              </div>
            ) : (
              <div className="sonicview-list-view">
                {regionalSongs.map((track, idx) => (
                  <div 
                    key={`chart-${track.id}-${idx}`}
                    onClick={() => handlePlayTrack(track)}
                    className={`sonicview-list-item ${currentPlayingTrack?.id === track.id ? 'active' : ''}`}
                  >
                    <div className="sonicview-list-art-box">
                      <img 
                        src={getThumbArt(track.art, track.id)} 
                        alt={track.title} 
                        className="sonicview-list-art" 
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onLoad={(e) => handleArtworkLoad(e, track.id)}
                        onError={(e) => handleArtworkError(e, track.id)}
                      />
                      <span className="sonicview-chart-rank">#{idx + 1}</span>
                      <div className="sonicview-list-play-overlay">
                        <Play size={16} fill="white" />
                      </div>
                    </div>
                    <div className="sonicview-list-info">
                      <div className="sonicview-list-title">{track.title}</div>
                      <div className="sonicview-list-artist">
                        <span>{track.artist}</span>
                        {track.duration && (
                          <>
                            <span>•</span>
                            <span>{track.duration && track.duration !== '0:00' ? track.duration : '3:30'}</span>
                          </>
                        )}
                      </div>
                    </div>
                    {currentPlayingTrack?.id === track.id && <SoundBars />}
                    <button 
                      onClick={(e) => handleToggleFavorite(track, e)}
                      style={{ background: 'none', border: 'none', color: isTrackFav(track.id) ? '#ff4081' : 'rgba(255,255,255,0.3)', cursor: 'pointer', padding: '6px' }}
                      title={isTrackFav(track.id) ? "In Favorites" : "Add to Favorites"}
                    >
                      <Heart size={16} fill={isTrackFav(track.id) ? '#ff4081' : 'none'} />
                    </button>
                    <button 
                      onClick={(e) => openPlaylistPicker(track, e)}
                      className="sonicview-add-playlist-btn"
                      title="Add to Playlist"
                      aria-label="Add to Playlist"
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* ----------------------------------------------------
                TASTE PROFILE & LISTENING HISTORY MODAL
                ---------------------------------------------------- */}
            {showTasteModal && (
              <div className="sonicview-modal-backdrop" onClick={() => setShowTasteModal(false)}>
                <div className="sonicview-modal" onClick={(e) => e.stopPropagation()}>
                  <div className="sonicview-modal-header">
                    <div>
                      <div className="sonicview-taste-badge" style={{ marginBottom: '6px' }}>
                        <Sparkles size={11} /> SonicView Acoustic Identity
                      </div>
                      <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#fff', margin: 0 }}>
                        Your Taste Profile
                      </h2>
                      <p style={{ fontSize: '0.82rem', color: 'rgba(255, 255, 255, 0.55)', margin: '4px 0 0' }}>
                        Your feed is 100% uniquely tailored to your listening habits on this device.
                      </p>
                    </div>
                    <button 
                      onClick={() => setShowTasteModal(false)}
                      style={{ background: 'transparent', border: 'none', color: 'rgba(255, 255, 255, 0.6)', cursor: 'pointer', padding: '4px' }}
                    >
                      <X size={20} />
                    </button>
                  </div>

                  {/* Google Account Profile & Security Status */}
                  <div style={{ marginBottom: '1.25rem' }}>
                    {currentUser ? (
                      <div className="sonicview-account-card">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <img 
                            src={currentUser.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80'} 
                            alt={currentUser.name}
                            style={{ width: '44px', height: '44px', borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--accent-color)' }}
                            onError={(e) => { e.currentTarget.src = '/dna.png'; }}
                          />
                          <div>
                            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              {currentUser.name}
                              <CheckCircle2 size={13} color="#10b981" />
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'rgba(255, 255, 255, 0.55)' }}>
                              {currentUser.email}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '3px' }}>
                              <span className="sonicview-security-pill" style={{ fontSize: '0.68rem', padding: '1px 7px' }}>
                                <Lock size={10} /> Google Verified OIDC
                              </span>
                            </div>
                          </div>
                        </div>

                        <button 
                          onClick={() => {
                            signOutGoogle();
                            setCurrentUser(null);
                          }}
                          className="sonicview-chip"
                          style={{ color: '#ff6b6b', borderColor: 'rgba(255,107,107,0.3)', background: 'rgba(255,107,107,0.08)', padding: '5px 12px', fontSize: '0.75rem' }}
                          title="Sign Out"
                        >
                          <LogOut size={12} /> Sign Out
                        </button>
                      </div>
                    ) : (
                      <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(255, 255, 255, 0.08)', borderRadius: '16px', padding: '14px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                          <div>
                            <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#fff' }}>Sync Your Music DNA</div>
                            <div style={{ fontSize: '0.75rem', color: 'rgba(255, 255, 255, 0.55)' }}>Sign in to save your taste across devices</div>
                          </div>
                          <span className="sonicview-security-pill" style={{ fontSize: '0.68rem' }}>
                            <ShieldCheck size={11} /> High Security
                          </span>
                        </div>

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button 
                            className="sonicview-google-btn"
                            onClick={() => {
                              setShowTasteModal(false);
                              setShowAuthModal(true);
                            }}
                            style={{ padding: '8px 18px', fontSize: '0.82rem' }}
                          >
                            <svg viewBox="0 0 24 24" width="16" height="16">
                              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                            </svg>
                            <span>Sign in with Google</span>
                          </button>
                        </div>

                        <div style={{ fontSize: '0.7rem', color: 'rgba(255, 255, 255, 0.45)', marginTop: '8px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <Lock size={10} color="#10b981" /> Zero passwords stored. 100% read-only identity scope.
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Listening Stats Summary */}
                  <div className="sonicview-stats-grid">
                    <div className="sonicview-stat-box">
                      <div className="sonicview-stat-num">{userTaste.totalPlays || 0}</div>
                      <div className="sonicview-stat-lbl">Plays</div>
                    </div>
                    <div className="sonicview-stat-box">
                      <div className="sonicview-stat-num">{userTaste.topArtists?.length || 0}</div>
                      <div className="sonicview-stat-lbl">Artists</div>
                    </div>
                    <div className="sonicview-stat-box">
                      <div className="sonicview-stat-num">{recentHistory.length}</div>
                      <div className="sonicview-stat-lbl">Recents</div>
                    </div>
                  </div>

                  {/* Top Artists Breakdown */}
                  {userTaste.topArtists && userTaste.topArtists.length > 0 ? (
                    <div style={{ marginBottom: '1.5rem' }}>
                      <h4 style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'rgba(255, 255, 255, 0.5)', marginBottom: '8px' }}>
                        Top Artists
                      </h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {userTaste.topArtists.slice(0, 5).map((a, idx) => (
                          <div key={a.name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', background: 'rgba(255, 255, 255, 0.04)', borderRadius: '12px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <span style={{ fontWeight: 800, fontSize: '0.85rem', color: idx === 0 ? 'var(--accent-color)' : 'rgba(255, 255, 255, 0.5)' }}>#{idx + 1}</span>
                              <span style={{ fontWeight: 600, fontSize: '0.9rem', color: '#fff' }}>{a.name}</span>
                            </div>
                            <span style={{ fontSize: '0.78rem', color: 'rgba(255, 255, 255, 0.5)', background: 'rgba(255, 255, 255, 0.08)', padding: '2px 8px', borderRadius: '999px' }}>
                              {a.count} {a.count === 1 ? 'play' : 'plays'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div style={{ textAlign: 'center', padding: '1.5rem 0', color: 'rgba(255, 255, 255, 0.45)', fontSize: '0.9rem' }}>
                      Play a few songs to start building your unique music profile!
                    </div>
                  )}

                  {/* Action: Clear & Reset Taste */}
                  <div style={{ display: 'flex', gap: '10px', marginTop: '1.5rem', paddingTop: '1.25rem', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
                    <button 
                      className="sonicview-primary-btn" 
                      onClick={() => setShowTasteModal(false)}
                      style={{ flex: 1, justifyContent: 'center' }}
                    >
                      Done
                    </button>
                    {userTaste.hasHistory && (
                      <button 
                        className="sonicview-chip" 
                        onClick={handleClearHistory}
                        style={{ color: '#ff5555', borderColor: 'rgba(255, 85, 85, 0.3)', background: 'rgba(255, 85, 85, 0.1)' }}
                        title="Clear history and start fresh"
                      >
                        <Trash2 size={15} /> Reset Taste
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
              </div>
            </div>
          </>
        )}

        {/* ========================================================
            TAB 2: SEARCH / EXPLORE
            ======================================================== */}
        {activeTab === 'search' && !selectedTrack && (
          <div className="sonicview-screen-container" style={{ paddingTop: '0.55rem' }}>
            <form onSubmit={handleSearchSubmit}>
              <div className="sonicview-search-bar-wrap">
                <Search size={20} color="rgba(255, 255, 255, 0.5)" />
                <input 
                  ref={searchInputRef}
                  type="text"
                  placeholder="Songs, artists, or lyrics..."
                  value={query}
                  onChange={handleInputChange}
                  className="sonicview-search-input"
                />
                {isSearching && (
                  <div
                    className="spinner"
                    style={{
                      width: '16px',
                      height: '16px',
                      borderWidth: '2px',
                      margin: 0,
                      boxSizing: 'border-box',
                      flexShrink: 0
                    }}
                  />
                )}
                {query && (
                  <button 
                    type="button" 
                    onClick={() => {
                      setQuery('');
                      setSuggestions([]);
                      setShowSuggestions(false);
                      setSearchResults([]);
                      setIsSearching(false);
                      latestSearchQueryRef.current = '';
                      if (searchTimeout.current) clearTimeout(searchTimeout.current);
                      if (suggestTimeout.current) clearTimeout(suggestTimeout.current);
                      if (searchAbortRef.current) { try { searchAbortRef.current.abort(); } catch {} }
                      if (suggestAbortRef.current) { try { suggestAbortRef.current.abort(); } catch {} }
                    }}
                    style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer' }}
                  >
                    <X size={18} />
                  </button>
                )}
              </div>
            </form>

            {/* Live Autocomplete Suggestion Chips (Spotify / YT Music Style) */}
            {showSuggestions && suggestions.length > 0 && query.trim() && (
              <div className="sonicview-chips-row" style={{ marginBottom: '0.85rem', paddingTop: 0 }}>
                {suggestions.slice(0, 6).map((suggestion, idx) => {
                  const text = typeof suggestion === 'string' ? suggestion : (suggestion?.title || suggestion?.query || '');
                  if (!text) return null;
                  return (
                    <button
                      key={`sug-${idx}`}
                      type="button"
                      className="sonicview-chip"
                      style={{ whiteSpace: 'nowrap', flexShrink: 0, fontSize: '0.82rem', padding: '6px 12px' }}
                      onClick={() => {
                        setQuery(text);
                        setShowSuggestions(false);
                        setRecentSearches(addRecentSearch(text));
                        executeLiveSearch(text);
                      }}
                    >
                      <Search size={12} style={{ opacity: 0.65 }} />
                      <span>{text}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Search Results */}
            {isSearching && searchResults.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3rem 0', color: 'rgba(255, 255, 255, 0.5)' }}>
                <div className="spinner" style={{ margin: '0 auto 1rem' }}></div>
                <p>Searching...</p>
              </div>
            ) : searchResults.length > 0 ? (
              <div className="sonicview-list-view">
                <div className="sonicview-section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h2 className="sonicview-section-title">Results ({searchResults.length})</h2>
                </div>
                {searchResults.map((track, idx) => {
                  const isTopHit = idx === 0 || track.isTopHit;
                  return (
                    <SwipeToQueueRow
                      key={track.id}
                      track={track}
                      onQueue={handleAddToQueue}
                      onClick={() => {
                        setRecentSearches(addRecentSearch({ query: track.title, track }));
                        handlePlayTrack(track);
                      }}
                      dragBackground={isTopHit ? '#171124' : '#12121a'}
                      className={`sonicview-list-item ${currentPlayingTrack?.id === track.id ? 'active' : ''}`}
                      style={isTopHit ? {
                        background: 'linear-gradient(90deg, rgba(255, 64, 129, 0.12) 0%, rgba(124, 77, 255, 0.08) 100%)',
                        borderLeft: '3px solid var(--accent-color)',
                        borderRadius: '8px',
                        marginBottom: '4px'
                      } : {}}
                    >
                      <div className="sonicview-list-art-box">
                        <img 
                          src={getThumbArt(track.art, track.id)} 
                          alt={track.title} 
                          className="sonicview-list-art" 
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onLoad={(e) => handleArtworkLoad(e, track.id)}
                          onError={(e) => handleArtworkError(e, track.id)}
                        />
                        <div className="sonicview-list-play-overlay">
                          <Play size={16} fill="white" />
                        </div>
                      </div>
                      <div className="sonicview-list-info">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span className="sonicview-list-title">{track.title}</span>
                        </div>
                        <div className="sonicview-list-artist">
                          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{track.artist}</span>
                          {track.year && (
                            <>
                              <span style={{ flexShrink: 0 }}>•</span>
                              <span style={{ flexShrink: 0, color: 'rgba(255, 255, 255, 0.65)' }}>{track.year}</span>
                            </>
                          )}
                          {track.duration && (
                            <>
                              <span style={{ flexShrink: 0 }}>•</span>
                              <span style={{ flexShrink: 0 }}>{track.duration && track.duration !== '0:00' ? track.duration : '3:30'}</span>
                            </>
                          )}
                        </div>
                      </div>
                      {currentPlayingTrack?.id === track.id && <SoundBars />}
                      <button 
                        onClick={(e) => handleToggleFavorite(track, e)}
                        style={{ background: 'none', border: 'none', color: isTrackFav(track.id) ? '#ff4081' : 'rgba(255,255,255,0.3)', cursor: 'pointer', padding: '4px', flexShrink: 0 }}
                        title={isTrackFav(track.id) ? "In Favorites" : "Add to Favorites"}
                      >
                        <Heart size={14} fill={isTrackFav(track.id) ? '#ff4081' : 'none'} />
                      </button>
                      <button 
                        onClick={(e) => openPlaylistPicker(track, e)}
                        className="sonicview-add-playlist-btn"
                        title="Add to Playlist"
                        aria-label="Add to Playlist"
                      >
                        <Plus size={14} />
                      </button>
                    </SwipeToQueueRow>
                  );
                })}
              </div>
            ) : !query.trim() && recentSearches.length > 0 ? (
              <div className="sonicview-list-view sonicview-recent-searches">
                <div className="sonicview-section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h2 className="sonicview-section-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <History size={18} color="var(--accent-color)" /> Recent Searches
                  </h2>
                  <button
                    type="button"
                    onClick={() => setRecentSearches(clearRecentSearches())}
                    className="sonicview-chip"
                    style={{ fontSize: '0.76rem', padding: '4px 12px' }}
                  >
                    Clear all
                  </button>
                </div>
                {recentSearches.map((item) => {
                  const rowBody = (
                    <>
                    {item.track ? (
                      <div className="sonicview-list-art-box">
                        <img
                          src={getThumbArt(item.track.art, item.track.id)}
                          alt={item.track.title}
                          className="sonicview-list-art"
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onLoad={(e) => handleArtworkLoad(e, item.track.id)}
                          onError={(e) => handleArtworkError(e, item.track.id)}
                        />
                        <div className="sonicview-list-play-overlay">
                          <Play size={16} fill="white" />
                        </div>
                      </div>
                    ) : (
                      <div
                        style={{
                          width: '48px',
                          height: '48px',
                          borderRadius: '10px',
                          background: 'rgba(255, 255, 255, 0.06)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}
                      >
                        <History size={18} color="rgba(255, 255, 255, 0.65)" />
                      </div>
                    )}
                    <div className="sonicview-list-info">
                      <div className="sonicview-list-title">
                        {item.track ? item.track.title : item.query}
                      </div>
                      <div className="sonicview-list-artist">
                        {item.track ? (
                          <>
                            <span>{item.track.artist}</span>
                            {item.track.duration && (
                              <>
                                <span>•</span>
                                <span>{item.track.duration}</span>
                              </>
                            )}
                          </>
                        ) : (
                          <span>Recent search</span>
                        )}
                      </div>
                    </div>
                    {item.track && currentPlayingTrack?.id === item.track.id && <SoundBars />}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRecentSearches(removeRecentSearch(item.id || item.query));
                      }}
                      style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.45)', cursor: 'pointer', padding: '6px' }}
                      title="Remove from recent searches"
                      aria-label="Remove from recent searches"
                    >
                      <X size={16} />
                    </button>
                    </>
                  );

                  const handleRecentClick = () => {
                    setShowSuggestions(false);
                    setRecentSearches(addRecentSearch(item));
                    if (item.track) {
                      handlePlayTrack(item.track);
                      return;
                    }
                    setQuery(item.query);
                    executeLiveSearch(item.query);
                  };

                  return item.track ? (
                    <SwipeToQueueRow
                      key={item.id || item.query}
                      track={item.track}
                      onQueue={handleAddToQueue}
                      onClick={handleRecentClick}
                      className={`sonicview-list-item ${currentPlayingTrack?.id === item.track.id ? 'active' : ''}`}
                    >
                      {rowBody}
                    </SwipeToQueueRow>
                  ) : (
                    <div
                      key={item.id || item.query}
                      onClick={handleRecentClick}
                      className="sonicview-list-item"
                    >
                      {rowBody}
                    </div>
                  );
                })}
              </div>
            ) : !query && (
              <div className="sonicview-empty-state">
                <div className="sonicview-empty-icon-box">
                  <Search size={36} color="var(--accent-color)" />
                </div>
                <h2 style={{ color: '#fff', fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  Search any song or artist
                </h2>
                <p style={{ color: 'rgba(255, 255, 255, 0.55)', fontSize: '0.9rem', maxWidth: '300px' }}>
                  Stream full catalog songs, view synced lyrics, and uncover the Music DNA behind your music.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ========================================================
            TAB 3: LIBRARY (SONICVIEW OFFLINE & SAVED)
            ======================================================== */}
        {activeTab === 'library' && !selectedTrack && (
          <Suspense fallback={null}>
            <Library 
              onPlayTrack={handlePlayTrack} 
              onGoHome={() => navigateTab('home')} 
              onPlayAll={handlePlayAll}
              apiBase={API_BASE}
              onTasteUpdated={() => {}}
              onPlaylistOpenChange={setIsLibraryPlaylistOpen}
              currentPlayingTrack={currentPlayingTrack}
              isPlaying={isPlaying}
            />
          </Suspense>
        )}

        {/* ========================================================
            TAB 4: SETTINGS (SONICVIEW PREFERENCES & ENGINE)
            ======================================================== */}
        {activeTab === 'settings' && !selectedTrack && (
          <Suspense fallback={null}>
            <Settings 
              settings={appSettings}
              onUpdateSetting={handleUpdateSetting}
              onOpenEqualizer={() => setShowEQModal(true)}
              onClearHistory={handleClearHistory}
              onRefreshData={() => {
                setFavorites(getFavorites() || []);
                setRecentHistory(getRecentHistory() || []);
                setUserPlaylistsList(getUserPlaylists() || []);
                setAppSettings(getAppSettings());
                const updatedTaste = getUserTasteProfile();
                setUserTaste(updatedTaste);
              }}
            />
          </Suspense>
        )}

        {/* ========================================================
            MUSIC DNA PROFILE VIEW (IF A TRACK WAS SELECTED)
            ======================================================== */}
        {selectedTrack && (
          <div className="sonicview-screen-container">
            <button 
              onClick={() => setSelectedTrack(null)}
              className="sonicview-chip"
              style={{ marginBottom: '1.5rem', gap: '8px' }}
            >
              <ArrowLeft size={16} /> Back to Music
            </button>

            <div className="sonicview-header">
              <div>
                <h1 className="sonicview-greeting-title">Music DNA Profile</h1>
                <p className="sonicview-greeting-sub">3D Acoustic double-helix & sonic analysis</p>
              </div>
            </div>

            {/* Interactive 3D Soundwave & DNA Helix */}
            <div style={{ borderRadius: '20px', overflow: 'hidden', background: 'rgba(0,0,0,0.4)', height: '320px', marginBottom: '1.5rem', border: '1px solid rgba(255,255,255,0.06)' }}>
              <SectionErrorBoundary
                fallback={(
                  <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.55)', fontSize: '0.88rem' }}>
                    3D Visualizer unavailable on this device.
                  </div>
                )}
              >
                <Suspense fallback={null}>
                  <DNACanvas accentColor={appSettings.accentColor} visualizerStyle={appSettings.visualizerStyle || 'dna'} />
                </Suspense>
              </SectionErrorBoundary>
            </div>

            <div className="sonicview-list-item" style={{ padding: '1.25rem', borderRadius: '20px', background: 'rgba(255,255,255,0.05)', marginBottom: '2rem' }}>
              <img 
                src={getHighResArt(selectedTrack.art)} 
                alt={selectedTrack.title} 
                style={{ width: '88px', height: '88px', borderRadius: '16px', objectFit: 'cover' }} 
              />
              <div className="sonicview-list-info" style={{ marginLeft: '8px' }}>
                <h2 style={{ color: '#fff', fontSize: '1.35rem', fontWeight: 800 }}>{selectedTrack.title}</h2>
                <p style={{ color: 'rgba(255, 255, 255, 0.6)', fontSize: '0.95rem', marginTop: '4px' }}>{selectedTrack.artist}</p>
                <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                  <button 
                    onClick={() => handlePlayTrack(selectedTrack)}
                    className="sonicview-primary-btn"
                    style={{ padding: '6px 18px', fontSize: '0.85rem' }}
                  >
                    <Play size={14} fill="#000" /> Play Track
                  </button>
                  <button 
                    onClick={(e) => handleToggleFavorite(selectedTrack, e)}
                    className="sonicview-chip"
                    style={{ padding: '6px 14px', fontSize: '0.85rem', color: isTrackFav(selectedTrack.id) ? '#ff4081' : 'rgba(255,255,255,0.7)' }}
                  >
                    <Heart size={14} fill={isTrackFav(selectedTrack.id) ? '#ff4081' : 'none'} /> {isTrackFav(selectedTrack.id) ? 'Liked' : 'Like'}
                  </button>
                </div>
              </div>
            </div>

            {/* Analysis Metrics */}
            {isAnalyzing ? (
              <div style={{ textAlign: 'center', padding: '3rem 0' }}>
                <div className="spinner" style={{ margin: '0 auto 1rem' }}></div>
                <p style={{ color: 'var(--accent-color)', fontWeight: 600 }}>Unlocking Sound Architecture...</p>
              </div>
            ) : analysisResult ? (
              <div>
                <div className="sonicview-chips-row" style={{ flexWrap: 'wrap' }}>
                  <span className="sonicview-chip active">{analysisResult.mood}</span>
                  <span className="sonicview-chip">{analysisResult.language || 'Global'}</span>
                  <span className="sonicview-chip">{analysisResult.era || 'Modern'}</span>
                  <span className="sonicview-chip">Tempo: {analysisResult.stats?.tempo} BPM</span>
                </div>

                <p style={{ color: 'rgba(255, 255, 255, 0.7)', lineHeight: 1.6, margin: '1rem 0 2rem' }}>
                  {analysisResult.description}
                </p>

                {/* Energy & Emotion Meters */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', background: 'rgba(255,255,255,0.03)', padding: '1.25rem', borderRadius: '16px' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: '4px' }}>
                      <span>Energy</span>
                      <span>{Math.round(analysisResult.stats.energy * 100)}%</span>
                    </div>
                    <div style={{ height: '6px', background: 'rgba(255,255,255,0.1)', borderRadius: '3px', overflow: 'hidden' }}>
                      <div style={{ width: `${Math.min(100, analysisResult.stats.energy * 100)}%`, height: '100%', background: 'var(--accent-color)' }} />
                    </div>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: '4px' }}>
                      <span>Danceability</span>
                      <span>{Math.round(analysisResult.stats.danceability * 100)}%</span>
                    </div>
                    <div style={{ height: '6px', background: 'rgba(255,255,255,0.1)', borderRadius: '3px', overflow: 'hidden' }}>
                      <div style={{ width: `${analysisResult.stats.danceability * 100}%`, height: '100%', background: '#ff4081' }} />
                    </div>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: '4px' }}>
                      <span>Valence (Positivity)</span>
                      <span>{Math.round(analysisResult.stats.valence * 100)}%</span>
                    </div>
                    <div style={{ height: '6px', background: 'rgba(255,255,255,0.1)', borderRadius: '3px', overflow: 'hidden' }}>
                      <div style={{ width: `${analysisResult.stats.valence * 100}%`, height: '100%', background: '#ffeb3b' }} />
                    </div>
                  </div>
                </div>

                {/* Recommendations */}
                {recommendations.length > 0 && (
                  <div style={{ marginTop: '2.5rem' }}>
                    <h3 className="sonicview-section-title" style={{ marginBottom: '1rem' }}>
                      Sonic Similarities & Up Next
                    </h3>
                    <div className="sonicview-list-view">
                      {recommendations.slice(0, 10).map((recTrack) => (
                        <div 
                          key={recTrack.id}
                          className="sonicview-list-item"
                          onClick={() => handlePlayTrack(recTrack)}
                        >
                          <img src={recTrack.art || '/dna.png'} alt={recTrack.title} className="sonicview-list-art" />
                          <div className="sonicview-list-info">
                            <div className="sonicview-list-title">{recTrack.title}</div>
                            <div className="sonicview-list-artist">{recTrack.artist}</div>
                          </div>
                          <TrackPlayButton track={recTrack} onPlay={handlePlayTrack} />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
      </main>

      {/* ========================================================
          AUDIO ENGINE (HIDDEN)
          ======================================================== */}
      <div style={{ display: 'none' }}>
        <audio 
          ref={audioRef} 
          playsInline
          preload="auto"
          onTimeUpdate={handleTimeUpdate} 
          onLoadedMetadata={handleLoadedMetadata}
          onCanPlay={() => setIsLoadingStream(false)}
          onPlaying={() => {
            setIsLoadingStream(false);
            setIsPlaying(true);
          }}
          onWaiting={() => setIsLoadingStream(true)}
          onEnded={() => {
            // Guard: Ignore if stream is not loaded, is dummy sound, or track didn't actually play
            if (!streamUrl || isLoadingStream || audioRef.current?.src?.startsWith('data:')) {
              return;
            }
            if (audioRef.current && audioRef.current.duration > 0 && audioRef.current.currentTime < audioRef.current.duration - 2) {
              return;
            }
            if (currentPlayingTrack) {
              triggerPlaybackFeedback(currentPlayingTrack, true, false);
            }
            if (sleepTimer && sleepTimer.endOfTrack) {
              setSleepTimer(null);
              setIsPlaying(false);
              return;
            }
            if (repeatMode === 'one') {
              if (audioRef.current) {
                audioRef.current.currentTime = 0;
                audioRef.current.play().catch(() => {});
              }
            } else {
              setIsPlaying(false);
              handleNextTrack();
            }
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onError={(e) => {
            if (!streamUrl || audioRef.current?.src?.startsWith('data:')) return;
            const api = getApiBase();
            if (isReachableBackend(api) && streamUrl && !streamUrl.includes('/api/proxy_stream') && !streamUrl.startsWith('blob:')) {
              console.warn("Audio element playback error, falling back to proxy stream:", e);
              const proxied = `${api || ''}/api/proxy_stream?url=${encodeURIComponent(streamUrl)}`;
              setStreamUrl(proxied);
              if (audioRef.current) {
                audioRef.current.src = proxied;
                audioRef.current.load();
                audioRef.current.play().catch(() => {});
              }
            }
          }}
        />
      </div>

      <div style={{ position: 'fixed', bottom: -9999, left: -9999, width: '1px', height: '1px', opacity: 0, pointerEvents: 'none' }}>
        <div id="yt-player-container" />
      </div>

      {/* ========================================================
          SONICVIEW DOCKED FLOATING MINI PLAYER
          ======================================================== */}
      {currentPlayingTrack && !showFullPlayer && (
        <div
          ref={miniPlayerRef}
          className="sonicview-mini-player"
          onPointerDown={handleMiniPlayerPointerDown}
          onClick={() => {
            if (playerSwipeRef.current.suppressClick) {
              playerSwipeRef.current.suppressClick = false;
              return;
            }
            // Pull exact native position synchronously before mounting Full Player so lyrics open matched immediately
            try {
              if (window.AndroidAudio && typeof window.AndroidAudio.getCurrentPosition === 'function') {
                const posMs = window.AndroidAudio.getCurrentPosition();
                if (typeof posMs === 'number' && posMs >= 0) {
                  const sec = posMs / 1000;
                  lastReportedTimeRef.current = sec;
                  setPlaybackTime(sec);
                }
              }
            } catch {}
            setShowFullPlayer(true);
          }}
        >
          {/* Progress bar line at bottom */}
          <div className="sonicview-mini-progress-track">
            <MiniProgressBar duration={duration} isLoadingStream={isLoadingStream} />
            {isLoadingStream && <div className="sonicview-mini-glow-beam" aria-hidden="true" />}
          </div>

          <div
            key={`mini-${trackTransition.key}`}
            className={`sonicview-mini-track-stage ${trackStageEnterClass}`}
            style={trackStageStyle}
          >
            <img 
              src={getThumbArt(currentPlayingTrack.art, currentPlayingTrack.id)} 
              alt={currentPlayingTrack.title} 
              draggable={false}
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={(e) => handleArtworkLoad(e, currentPlayingTrack.id)}
              onError={(e) => handleArtworkError(e, currentPlayingTrack.id)}
              className={`sonicview-mini-art ${isPlaying ? 'rotating' : 'paused'}`} 
            />

            <div className="sonicview-mini-info">
              <span className="sonicview-mini-title">{currentPlayingTrack.title}</span>
              <span className="sonicview-mini-artist">
                {currentPlayingTrack.artist}
              </span>
            </div>
          </div>

          <div className="sonicview-mini-controls" onClick={(e) => e.stopPropagation()}>
            <button 
              onClick={(e) => handleToggleFavorite(currentPlayingTrack, e)} 
              className="sonicview-mini-icon-btn" 
              title={isTrackFav(currentPlayingTrack.id) ? "Unlike" : "Like"}
              style={{ color: isTrackFav(currentPlayingTrack.id) ? '#ff4081' : 'rgba(255,255,255,0.6)' }}
            >
              <Heart size={16} fill={isTrackFav(currentPlayingTrack.id) ? '#ff4081' : 'none'} />
            </button>
            <button onClick={handlePrevTrack} className="sonicview-mini-icon-btn" title="Previous">
              <SkipBack size={18} fill="currentColor" />
            </button>
            <button onClick={togglePlay} className="sonicview-mini-play-btn" title={isPlaying ? "Pause" : "Play"}>
              {isLoadingStream ? (
                <div style={{ width: 14, height: 14, border: '2px solid rgba(0,0,0,0.25)', borderTop: '2px solid #000', borderRadius: '50%', animation: 'spin 0.6s linear infinite' }} />
              ) : isPlaying ? (
                <Pause size={18} fill="#000" />
              ) : (
                <Play size={18} fill="#000" style={{ marginLeft: '2px' }} />
              )}
            </button>
            <button onClick={handleNextTrack} className="sonicview-mini-icon-btn" title="Next">
              <SkipForward size={18} fill="currentColor" />
            </button>
            <button onClick={handleClosePlayer} className="sonicview-mini-icon-btn" title="Close">
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================
          SONICVIEW FULL-SCREEN NOW PLAYING MODAL
          ======================================================== */}
      {showFullPlayer && currentPlayingTrack && (
        <div
          ref={fullPlayerRef}
          className="full-player-modal"
          onPointerDown={handleFullPlayerPointerDown}
          style={{
            backgroundColor: appSettings.theme === 'light' ? 'var(--bg-color)' : (appSettings.pureAmoledPlayer ? '#000000' : '#070709'),
            transform: fullPlayerDragY > 0 ? `translate3d(0, ${fullPlayerDragY}px, 0)` : undefined,
            transition: fullPlayerDragY > 0 ? 'none' : 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)'
          }}
        >
          {/* SonicView Fluid Liquid Glow Background */}
          <div className="canvas-video-container">
            <div className="sonic-fluid-canvas">
              {(() => {
                const blobModeClass = ambientBlob.preblurred ? 'fluid-blob--preblurred' : 'fluid-blob--fallback';
                return (
                  <>
                    <div className={`fluid-blob ${blobModeClass} fluid-blob-1`} style={fluidBlobStyle}></div>
                    <div className={`fluid-blob ${blobModeClass} fluid-blob-2`} style={fluidBlobStyle}></div>
                    <div className={`fluid-blob ${blobModeClass} fluid-blob-3`} style={fluidBlobStyle}></div>
                  </>
                );
              })()}
            </div>
          </div>
          <div className="canvas-overlay"></div>

          {/* Responsive Top Header Bar (Zero overlap on narrow mobile screens) */}
          <div
            className="full-player-topbar"
            onTouchStart={(e) => {
              const t = e.touches?.[0];
              if (!t) return;
              fullPlayerDismissRef.current = { startX: t.clientX, startY: t.clientY, active: true };
            }}
            onTouchMove={(e) => {
              const st = fullPlayerDismissRef.current;
              if (!st.active) return;
              const t = e.touches?.[0];
              if (!t) return;
              const dy = t.clientY - st.startY;
              const dx = Math.abs(t.clientX - st.startX);
              if (dy > 8 && dy > dx * 1.2) {
                setFullPlayerDragY(Math.min(180, dy));
              }
            }}
            onTouchEnd={() => {
              const st = fullPlayerDismissRef.current;
              st.active = false;
              if (fullPlayerDragY >= 64) {
                setFullPlayerDragY(0);
                setShowFullPlayer(false);
              } else if (fullPlayerDragY !== 0) {
                setFullPlayerDragY(0);
              }
            }}
            onTouchCancel={() => {
              fullPlayerDismissRef.current.active = false;
              setFullPlayerDragY(0);
            }}
          >
            <button 
              className="full-player-close" 
              onClick={() => setShowFullPlayer(false)} 
              style={{ position: 'static', margin: 0, flexShrink: 0 }}
              title="Minimize"
            >
              <ChevronDown size={28} />
            </button>

            <span className="sonicview-badge-mini full-player-hq-badge">
              {appSettings.audioQuality === 'low' ? 'DATA SAVER' : appSettings.audioQuality === 'normal' ? 'GOOD' : 'HIGH QUALITY'}
            </span>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
              <button 
                onClick={() => setShowSleepModal(true)}
                className="sonicview-chip"
                style={{ 
                  padding: '4px 10px', 
                  fontSize: '0.75rem', 
                  color: sleepTimer ? 'var(--accent-color)' : 'rgba(255,255,255,0.7)',
                  borderColor: sleepTimer ? 'var(--accent-color)' : 'rgba(255,255,255,0.15)',
                  gap: '4px'
                }}
                title="Sleep Timer"
              >
                <Moon size={14} />
                {sleepTimer ? (
                  sleepTimer.endOfTrack ? 'End of song' : `${Math.ceil(sleepRemaining / 60)}m`
                ) : ''}
              </button>
            </div>
          </div>

          {/* Sleep Timer Modal */}
          {showSleepModal && (
            <div className="sonicview-modal-backdrop" onClick={() => setShowSleepModal(false)} style={{ zIndex: 100 }}>
              <div className="sonicview-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '320px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Moon size={18} color="var(--accent-color)" />
                    <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#fff' }}>Sleep Timer</h3>
                  </div>
                  <button onClick={() => setShowSleepModal(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                    <X size={18} />
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {[
                    { label: '15 Minutes', val: 15 },
                    { label: '30 Minutes', val: 30 },
                    { label: '45 Minutes', val: 45 },
                    { label: '60 Minutes', val: 60 },
                    { label: 'End of Track', val: 'end' },
                    ...(sleepTimer ? [{ label: 'Turn Off Timer', val: 0, danger: true }] : [])
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      onClick={() => handleSetSleepTimer(opt.val)}
                      className="sonicview-chip"
                      style={{ 
                        justifyContent: 'center', 
                        padding: '10px 16px', 
                        fontSize: '0.9rem',
                        color: opt.danger ? '#ff5555' : '#fff',
                        borderColor: opt.danger ? 'rgba(255,85,85,0.3)' : 'rgba(255,255,255,0.1)'
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Equalizer & Audio Effects Modal */}
          {/* (Rendered at app root below so Open EQ works from Settings even when Full Player is closed) */}

          <div className="full-player-content" style={{ zIndex: 10, position: 'relative' }}>
            {/* Left: Album Art, Metadata, Controls & Volume */}
            <div className="full-player-left">
              <div
                key={`full-${trackTransition.key}`}
                className={`full-player-track-stage ${trackStageEnterClass}`}
                style={trackStageStyle}
              >
                <div className={`full-player-art-wrapper ${isPlaying ? 'rotating' : 'paused'}`}>
                  <img
                    src={getHighResArt(currentPlayingTrack.art)}
                    alt={currentPlayingTrack.title}
                    draggable={false}
                    loading="eager"
                    decoding="sync"
                    referrerPolicy="no-referrer"
                    onLoad={handleArtworkLoad}
                    onError={(e) => handleArtworkError(e, currentPlayingTrack.id)}
                    className="full-player-art-image"
                  />
                </div>

                {/* Title, Artist & Like/Favorite Button */}
                <div style={{ marginTop: 'min(1.25rem, 2vh)', width: '100%', padding: '0 1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h2 className="full-player-title-large">{currentPlayingTrack.title}</h2>
                    <p className="full-player-artist-large">{currentPlayingTrack.artist}</p>
                  </div>
                  <button 
                    onClick={(e) => handleToggleFavorite(currentPlayingTrack, e)}
                    style={{ 
                      marginLeft: '12px', 
                      color: isTrackFav(currentPlayingTrack.id) ? '#ff4081' : 'rgba(255,255,255,0.4)', 
                      background: 'rgba(255,255,255,0.06)', 
                      borderRadius: '50%', 
                      width: '42px', 
                      height: '42px', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      border: 'none', 
                      cursor: 'pointer', 
                      flexShrink: 0 
                    }}
                    title={isTrackFav(currentPlayingTrack.id) ? "In Favorites" : "Add to Favorites"}
                  >
                    <Heart size={22} fill={isTrackFav(currentPlayingTrack.id) ? '#ff4081' : 'none'} />
                  </button>
                </div>
              </div>

              {/* Scrubber Progress Bar */}
              <div className="full-player-controls-container" style={{ width: '100%', padding: '0 1.25rem', marginTop: '0.85rem' }}>
                <PlayerSeekBar
                  duration={duration}
                  onSeek={handleSeek}
                  isPlaying={isPlaying}
                  isLoadingStream={isLoadingStream}
                />

                {/* Transport Buttons with Shuffle & Repeat */}
                <div className="full-player-buttons" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '1.25rem', marginTop: '1.25rem' }}>
                  <button 
                    className="control-btn" 
                    onClick={toggleShuffle} 
                    title={isShuffle ? "Shuffle On" : "Shuffle Off"}
                    style={{ color: isShuffle ? 'var(--accent-color)' : 'rgba(255,255,255,0.4)', position: 'relative' }}
                  >
                    <Shuffle size={20} />
                    {isShuffle && <span style={{ position: 'absolute', bottom: -6, left: '50%', transform: 'translateX(-50%)', width: 4, height: 4, borderRadius: '50%', background: 'var(--accent-color)' }} />}
                  </button>

                  <button className="control-btn" onClick={handlePrevTrack} title="Previous">
                    <SkipBack size={24} fill="currentColor" />
                  </button>

                  <button onClick={togglePlay} className="full-play-btn" title={isPlaying ? "Pause" : "Play"}>
                    {isPlaying ? <Pause size={28} fill="#000" /> : <Play size={28} fill="#000" style={{ marginLeft: '4px' }} />}
                  </button>

                  <button className="control-btn" onClick={handleNextTrack} title="Next">
                    <SkipForward size={24} fill="currentColor" />
                  </button>

                  <button 
                    className="control-btn" 
                    onClick={toggleRepeat} 
                    title={`Repeat: ${repeatMode}`}
                    style={{ color: repeatMode !== 'off' ? 'var(--accent-color)' : 'rgba(255,255,255,0.4)', position: 'relative' }}
                  >
                    <Repeat size={20} />
                    {repeatMode === 'one' && (
                      <span style={{ position: 'absolute', top: -4, right: -6, fontSize: '0.62rem', fontWeight: 800, background: 'var(--accent-color)', color: '#000', borderRadius: '50%', width: 14, height: 14, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>1</span>
                    )}
                    {repeatMode === 'all' && (
                      <span style={{ position: 'absolute', bottom: -6, left: '50%', transform: 'translateX(-50%)', width: 4, height: 4, borderRadius: '50%', background: 'var(--accent-color)' }} />
                    )}
                  </button>
                </div>

                {/* Volume Slider Control */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', maxWidth: '280px', margin: '1.25rem auto 0', padding: '0 0.5rem' }}>
                  <button onClick={toggleMute} style={{ background: 'none', border: 'none', color: isMuted ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.7)', cursor: 'pointer', padding: 0 }}>
                    {isMuted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
                  </button>
                  <input 
                    type="range" 
                    min="0" 
                    max="1" 
                    step="0.01" 
                    value={isMuted ? 0 : volume} 
                    onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                    style={{ flex: 1, accentColor: 'var(--accent-color)', height: '4px', cursor: 'pointer' }}
                  />
                </div>

                {/* Action Buttons: Download & DNA */}
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px', alignItems: 'center', marginTop: '1.1rem', width: '100%', padding: '0 0.5rem' }}>
                  <button 
                    disabled={offlineSaveState === 'saving'}
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (offlineSaveState === 'saving' || offlineSaveState === 'saved' || !currentPlayingTrack?.id) return;
                      const netCheck = canDownloadOnCurrentNetwork();
                      if (!netCheck.allowed) {
                        showPlaylistFeedback(netCheck.reason);
                        return;
                      }
                      const trackSnapshot = currentPlayingTrack;
                      setOfflineSaveState('saving');
                      setOfflineDownloadProgress(4);

                      let pollTimer = null;
                      const finishWithSingleClockwiseSweep = async () => {
                        setOfflineDownloadProgress(100);
                        await new Promise((r) => setTimeout(r, 240));
                        setOfflineSaveState('saved');
                      };

                      try {
                        pollTimer = setInterval(() => {
                          setOfflineDownloadProgress((prev) => {
                            if (typeof window !== 'undefined' && typeof window.AndroidAudio?.getOfflineDownloadProgress === 'function') {
                              const nativePct = Number(window.AndroidAudio.getOfflineDownloadProgress(trackSnapshot.id));
                              if (Number.isFinite(nativePct) && nativePct >= 0) {
                                // While stream resolution connects (<12%), gently advance visual arc instead of freezing
                                if (nativePct < 12 && prev < 16) {
                                  return Math.max(prev + 1, nativePct);
                                }
                                return Math.max(prev, Math.min(99, nativePct));
                              }
                            }
                            return Math.min(20, prev + 1);
                          });
                        }, 50);

                        if (typeof window !== 'undefined' && typeof window.AndroidAudio?.downloadOfflineTrackAsync === 'function') {
                          const nativeRes = await callNativeAsync(
                            'downloadOfflineTrackAsync',
                            [
                              trackSnapshot.id,
                              audioQuality,
                              trackSnapshot.title || 'SonicView',
                              trackSnapshot.artist || '',
                              trackSnapshot.art || ''
                            ],
                            180000
                          );
                          if (!nativeRes?.ok || !nativeRes?.audioUri) {
                            throw new Error(nativeRes?.error || 'Audio stream unavailable for offline download');
                          }
                          await saveTrackToDB(trackSnapshot, null, null, {
                            audioUri: nativeRes.audioUri,
                            artDataUrl: nativeRes.artDataUrl || trackSnapshot.art || ''
                          });
                          clearInterval(pollTimer);
                          pollTimer = null;
                          await finishWithSingleClockwiseSweep();
                          return;
                        }

                        let resolvedUrl = (streamUrl && !streamUrl.startsWith('native://')) ? streamUrl : null;
                        if (!resolvedUrl && trackSnapshot?.id) {
                          resolvedUrl = await resolveDirectAudioUrlClient(trackSnapshot.id, audioQuality);
                        }
                        let blob = null;
                        if (resolvedUrl) {
                          try {
                            const directRes = await fetch(resolvedUrl);
                            if (directRes.ok) blob = await directRes.blob();
                          } catch {}
                        }
                        const base = getApiBase();
                        if (!blob && resolvedUrl && isReachableBackend(base)) {
                          const targetStream = resolvedUrl.startsWith('http') && !resolvedUrl.includes('/api/proxy')
                            ? `${base}/api/proxy_stream?url=${encodeURIComponent(resolvedUrl)}`
                            : resolvedUrl;
                          const res = await customFetch(targetStream);
                          if (res.ok) blob = await res.blob();
                        }
                        if (!blob) throw new Error('Audio stream unavailable for offline download');
                        let imgRes = await fetch(trackSnapshot.art).catch(() => null);
                        if ((!imgRes || !imgRes.ok) && isReachableBackend(base)) {
                          imgRes = await customFetch(`${base}/api/proxy_stream?url=${encodeURIComponent(trackSnapshot.art)}`);
                        }
                        const imgBlob = imgRes && imgRes.ok ? await imgRes.blob() : null;
                        await saveTrackToDB(trackSnapshot, blob, imgBlob);
                        clearInterval(pollTimer);
                        pollTimer = null;
                        await finishWithSingleClockwiseSweep();
                      } catch {
                        if (pollTimer) clearInterval(pollTimer);
                        setOfflineDownloadProgress(0);
                        setOfflineSaveState('error');
                        setTimeout(() => setOfflineSaveState('idle'), 2000);
                      }
                    }}
                    className="sonicview-chip"
                    style={{
                      gap: '8px',
                      fontSize: '0.82rem',
                      ...(offlineSaveState === 'saved' ? {
                        borderColor: 'rgba(74, 222, 128, 0.4)',
                        background: 'rgba(74, 222, 128, 0.12)',
                        color: '#86efac'
                      } : {})
                    }}
                  >
                    {offlineSaveState === 'saving' ? (
                      <>
                        <AppStoreDownloadRing progress={offlineDownloadProgress} />
                        <span>Downloading...</span>
                      </>
                    ) : offlineSaveState === 'saved' ? (
                      <>
                        <CheckCircle2 size={15} color="#4ade80" />
                        <span>Downloaded</span>
                      </>
                    ) : offlineSaveState === 'error' ? (
                      'Failed — Retry'
                    ) : (
                      <>
                        <Download size={14} /> Download Offline
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Multi-Tab Experience (Lyrics | Up Next Queue | Optional Advanced) */}
            <div className="full-player-right">
              <div
                className={`full-player-tab-bar${appSettings.advancedRecommendationEngine ? ' has-three-tabs' : ''}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: appSettings.advancedRecommendationEngine ? '6px' : '12px',
                  width: '100%',
                  marginBottom: '1rem',
                  paddingBottom: '0.85rem',
                  borderBottom: '1px solid rgba(255,255,255,0.08)'
                }}
              >
                <button 
                  className={`sonicview-chip ${fullPlayerTab === 'lyrics' ? 'active' : ''}`}
                  onClick={() => setFullPlayerTab('lyrics')}
                  style={{
                    flex: 1,
                    justifyContent: 'center',
                    gap: appSettings.advancedRecommendationEngine ? '5px' : '8px',
                    fontSize: appSettings.advancedRecommendationEngine ? '0.78rem' : '0.96rem',
                    fontWeight: 700,
                    padding: appSettings.advancedRecommendationEngine ? '9px 8px' : '10px 16px'
                  }}
                >
                  <Mic2 size={appSettings.advancedRecommendationEngine ? 14 : 17} /> Lyrics
                </button>
                <button 
                  className={`sonicview-chip ${fullPlayerTab === 'queue' ? 'active' : ''}`}
                  onClick={() => setFullPlayerTab('queue')}
                  style={{
                    flex: 1,
                    justifyContent: 'center',
                    gap: appSettings.advancedRecommendationEngine ? '5px' : '8px',
                    fontSize: appSettings.advancedRecommendationEngine ? '0.78rem' : '0.96rem',
                    fontWeight: 700,
                    padding: appSettings.advancedRecommendationEngine ? '9px 8px' : '10px 16px'
                  }}
                >
                  <ListMusic size={appSettings.advancedRecommendationEngine ? 14 : 17} /> Up Next {(() => {
                    const qList = activeQueue.length > 0 ? activeQueue : [];
                    if (qList.length === 0) return '';
                    const curI = qList.findIndex(t => t.id === currentPlayingTrack?.id);
                    const rem = curI !== -1 ? Math.max(0, qList.length - 1 - curI) : Math.max(0, qList.length - 1);
                    return `(${rem})`;
                  })()}
                </button>
                {appSettings.advancedRecommendationEngine && (
                  <button
                    className={`sonicview-chip ${fullPlayerTab === 'advanced' ? 'active' : ''}`}
                    onClick={() => setFullPlayerTab('advanced')}
                    style={{
                      flex: 1,
                      justifyContent: 'center',
                      gap: '5px',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      padding: '9px 8px'
                    }}
                    title="Advanced Recommendation"
                  >
                    Advanced
                  </button>
                )}
              </div>

              {fullPlayerTab === 'lyrics' && (
                <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                  {isLoadingLyrics ? (
                    <div className="lyrics-loading-text" style={{ margin: '2rem 0', color: 'rgba(255, 255, 255, 0.55)', fontSize: '1.1rem', fontWeight: '500' }}>
                      Syncing real-time lyrics<span className="blinking-dots">...</span>
                    </div>
                  ) : (
                    <SyncedLyricsWithClock
                      lyricsData={currentLyrics}
                      isPlaying={isPlaying}
                      onSeek={handleSeek}
                      autoScroll={appSettings.autoScrollLyrics !== false}
                      romanize={Boolean(appSettings.romanizeLyrics)}
                    />
                  )}
                </div>
              )}

              {fullPlayerTab === 'queue' && (() => {
                const rawQueue = activeQueue.length > 0 ? activeQueue : (currentPlayingTrack ? [currentPlayingTrack, ...recommendations] : recommendations);
                const currentIdx = rawQueue.findIndex(t => t.id === currentPlayingTrack?.id);
                const upcomingTracks = currentIdx !== -1 
                  ? rawQueue.slice(currentIdx + 1)
                  : rawQueue.filter(t => t.id !== currentPlayingTrack?.id);

                return (
                  <div className="full-player-queue-container" style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', paddingRight: '4px' }}>
                    {/* NOW PLAYING CARD */}
                    {currentPlayingTrack && (
                      <div className="sonic-queue-now-playing-card">
                        <div className="sonic-queue-now-playing-tag">
                          <SoundBars />
                          <span>Now Playing</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <img 
                            src={getHighResArt(currentPlayingTrack.art, currentPlayingTrack.id)} 
                            alt={currentPlayingTrack.title} 
                            className="sonic-queue-now-playing-art"
                            referrerPolicy="no-referrer"
                            onLoad={(e) => handleArtworkLoad(e, currentPlayingTrack.id)}
                            onError={(e) => handleArtworkError(e, currentPlayingTrack.id)}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="sonic-queue-now-playing-title">{currentPlayingTrack.title}</div>
                            <div className="sonic-queue-now-playing-artist">{currentPlayingTrack.artist}</div>
                          </div>
                          <button 
                            onClick={(e) => handleToggleFavorite(currentPlayingTrack, e)} 
                            style={{ background: 'none', border: 'none', color: isTrackFav(currentPlayingTrack.id) ? '#ff4081' : 'rgba(255,255,255,0.4)', cursor: 'pointer', padding: '6px' }}
                            title={isTrackFav(currentPlayingTrack.id) ? "In Favorites" : "Add to Favorites"}
                          >
                            <Heart size={16} fill={isTrackFav(currentPlayingTrack.id) ? '#ff4081' : 'none'} />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* AUTOPLAY OR LOCKED COLLECTION HEADER */}
                    <div className="sonic-queue-section-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {isLockedQueue ? (
                          <ListMusic size={18} color="var(--accent-color)" />
                        ) : (
                          <Infinity size={18} color="var(--accent-color)" />
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <span style={{ fontSize: '0.82rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#ffffff' }}>
                            {isLockedQueue ? (lockedQueueLabel || 'Playlist Queue') : 'Autoplay'}
                          </span>
                          <span style={{ fontSize: '0.72rem', color: 'rgba(255, 255, 255, 0.5)' }}>
                            {isLockedQueue ? 'Playing in list order' : 'Similar music will continue playing'}
                          </span>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {!isLockedQueue && (
                          <button 
                            onClick={() => handleUpdateSetting('continuousAutoplay', !isAutoplayEnabled)} 
                            className={`sonicview-chip ${isAutoplayEnabled ? 'active' : ''}`}
                            style={{ fontSize: '0.75rem', padding: '3px 10px', gap: '5px' }}
                            title="Toggle Autoplay Similar Songs"
                          >
                            <Infinity size={13} /> {isAutoplayEnabled ? 'On' : 'Off'}
                          </button>
                        )}
                        {upcomingTracks.length > 1 && (
                          <button 
                            onClick={toggleShuffle} 
                            className={`sonicview-chip ${isShuffle ? 'active' : ''}`} 
                            style={{ fontSize: '0.75rem', padding: '3px 8px' }}
                            title="Shuffle Queue"
                          >
                            <Shuffle size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* UPCOMING SONGS LIST */}
                    {upcomingTracks.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {upcomingTracks.map((qTrack, qIdx) => (
                          <div 
                            key={`queue-${qTrack.id}-${qIdx}`}
                            onClick={() => handlePlayTrack(qTrack, rawQueue, { lockQueue: isLockedQueue, preserveSession: true })}
                            className="sonic-queue-item"
                          >
                            <span className="sonic-queue-index">{qIdx + 1}</span>
                            <div className="sonic-queue-art-box">
                              <img 
                                src={getThumbArt(qTrack.art, qTrack.id)} 
                                alt={qTrack.title} 
                                className="sonic-queue-art" 
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onLoad={(e) => handleArtworkLoad(e, qTrack.id)} 
                                onError={(e) => handleArtworkError(e, qTrack.id)} 
                              />
                              <div className="sonic-queue-play-overlay">
                                <Play size={14} fill="white" />
                              </div>
                            </div>
                            <div className="sonic-queue-info">
                              <div className="sonic-queue-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{qTrack.title}</span>
                                {qTrack._manualQueue && (
                                  <span style={{ fontSize: '0.62rem', fontWeight: 700, padding: '1px 6px', borderRadius: '999px', background: 'rgba(29, 185, 84, 0.18)', color: '#4ade80', border: '1px solid rgba(74, 222, 128, 0.35)', flexShrink: 0 }}>
                                    Queued
                                  </span>
                                )}
                              </div>
                              <div className="sonic-queue-artist">{qTrack.artist}</div>
                            </div>
                            <span className="sonic-queue-duration">
                              {qTrack.duration && qTrack.duration !== '0:00' ? qTrack.duration : '3:30'}
                            </span>
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleFavorite(qTrack, e);
                              }} 
                              style={{ background: 'none', border: 'none', color: isTrackFav(qTrack.id) ? '#ff4081' : 'rgba(255,255,255,0.3)', cursor: 'pointer', padding: '6px' }}
                              title={isTrackFav(qTrack.id) ? "In Favorites" : "Add to Favorites"}
                            >
                              <Heart size={15} fill={isTrackFav(qTrack.id) ? '#ff4081' : 'none'} />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={{ textAlign: 'center', padding: '2.5rem 0', color: 'rgba(255, 255, 255, 0.45)', fontSize: '0.85rem' }}>
                        {isLockedQueue ? 'End of list — no more tracks in queue' : 'Finding matching recommendations...'}
                      </div>
                    )}
                  </div>
                );
              })()}

              {fullPlayerTab === 'advanced' && appSettings.advancedRecommendationEngine && (
                <Suspense fallback={null}>
                  <AdvancedRecPanel
                    currentTrack={currentPlayingTrack}
                    seedTrack={sessionSeedTrack || currentPlayingTrack}
                    activeQueue={activeQueue}
                    onPlayTrack={handlePlayTrack}
                    onAddToQueue={handleAddToQueue}
                    getThumbArt={getThumbArt}
                    onArtworkLoad={handleArtworkLoad}
                    onArtworkError={handleArtworkError}
                  />
                </Suspense>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Equalizer & Audio Effects Modal (global root so Open EQ works from Settings & Full Player) */}
      {showEQModal && (
        <div className="sonicview-modal-backdrop" onClick={() => setShowEQModal(false)} style={{ zIndex: 2500 }}>
          <div className="sonicview-modal sonicview-eq-modal" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Sliders size={20} color="var(--accent-color)" />
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', color: '#fff', fontWeight: 700 }}>Equalizer & DSP</h3>
                  <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>10-Band Studio Audio Processing</span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <button 
                  onClick={handleEQToggle}
                  className="sonicview-chip"
                  style={{ 
                    fontSize: '0.75rem', 
                    padding: '4px 10px',
                    background: eqConfig.enabled ? 'rgba(0, 229, 255, 0.15)' : 'rgba(255,255,255,0.05)',
                    color: eqConfig.enabled ? '#00e5ff' : 'rgba(255,255,255,0.4)',
                    borderColor: eqConfig.enabled ? '#00e5ff' : 'rgba(255,255,255,0.15)'
                  }}
                >
                  {eqConfig.enabled ? 'DSP ON' : 'DSP OFF'}
                </button>
                <button onClick={() => setShowEQModal(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Presets Row */}
            <div style={{ marginBottom: '1.25rem' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Acoustic Presets
              </span>
              <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', padding: '8px 0', scrollbarWidth: 'none' }}>
                {Object.keys(EQ_PRESETS).map(presetName => (
                  <button 
                    key={presetName}
                    onClick={() => handlePresetSelect(presetName)}
                    className={`sonicview-chip ${eqConfig.preset === presetName ? 'active' : ''}`}
                    style={{ fontSize: '0.75rem', padding: '4px 12px', whiteSpace: 'nowrap' }}
                  >
                    {presetName}
                  </button>
                ))}
              </div>
            </div>

            {/* 10-Band Sliders Grid */}
            <div className="sonicview-eq-grid">
              {EQ_FREQUENCIES.map((freq, idx) => {
                const gain = eqConfig.gains?.[idx] || 0;
                const freqLabel = freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
                return (
                  <div key={freq} className="eq-band-col">
                    <span className="eq-band-db">{gain > 0 ? `+${gain}` : gain}</span>
                    <input 
                      type="range"
                      min="-12"
                      max="12"
                      step="1"
                      value={gain}
                      onChange={(e) => handleBandGainChange(idx, e.target.value)}
                      className="eq-vertical-slider"
                      disabled={!eqConfig.enabled}
                      title={`${freq}Hz: ${gain}dB`}
                    />
                    <span className="eq-band-freq">{freqLabel}</span>
                  </div>
                );
              })}
            </div>

            {/* Sound Effects: Bass Boost & 3D Spatializer */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div className="sonicview-fx-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#fff' }}>🔊 Bass Boost</span>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-color)' }}>{eqConfig.bassBoost || 0}%</span>
                </div>
                <input 
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={eqConfig.bassBoost || 0}
                  onChange={(e) => handleBassBoostChange(e.target.value)}
                  disabled={!eqConfig.enabled}
                  style={{ accentColor: 'var(--accent-color)', width: '100%', cursor: 'pointer' }}
                />
              </div>

              <div className="sonicview-fx-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#fff' }}>🌐 3D Spatializer</span>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#00e5ff' }}>{eqConfig.virtualizer || 0}%</span>
                </div>
                <input 
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={eqConfig.virtualizer || 0}
                  onChange={(e) => handleVirtualizerChange(e.target.value)}
                  disabled={!eqConfig.enabled}
                  style={{ accentColor: '#00e5ff', width: '100%', cursor: 'pointer' }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {backExitToast && (
        <div className="sonicview-toast sonicview-toast--subtle">
          <span className="sonicview-toast-text">Press back again to exit</span>
        </div>
      )}

      {/* ========================================================
          SONICVIEW FLOATING BOTTOM NAVIGATION BAR
          ======================================================== */}
      <nav className="sonicview-bottom-nav">
        <button 
          className={`sonicview-nav-item ${activeTab === 'home' && !selectedTrack ? 'active' : ''}`}
          onClick={() => navigateTab('home')}
        >
          <Home size={22} className="sonicview-nav-icon" />
          <span>Home</span>
        </button>

        <button 
          className={`sonicview-nav-item ${activeTab === 'search' && !selectedTrack ? 'active' : ''}`}
          onClick={() => navigateTab('search')}
        >
          <Search size={22} className="sonicview-nav-icon" />
          <span>Search</span>
        </button>

        <button 
          className={`sonicview-nav-item ${activeTab === 'library' && !selectedTrack ? 'active' : ''}`}
          onClick={() => navigateTab('library')}
        >
          <LibraryIcon size={22} className="sonicview-nav-icon" />
          <span>Library</span>
        </button>

        <button 
          className={`sonicview-nav-item ${activeTab === 'settings' && !selectedTrack ? 'active' : ''}`}
          onClick={() => navigateTab('settings')}
        >
          <SettingsIcon size={22} className="sonicview-nav-icon" />
          <span>Settings</span>
        </button>
      </nav>
      {/* Web Demo Mode Pop-out Modal */}
      {demoDownloadTrack && (
        <div
          className="sonicview-modal-backdrop"
          style={{ zIndex: 2600 }}
          onClick={() => setDemoDownloadTrack(null)}
        >
          <div
            className="sonicview-modal sonicview-demo-modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '410px', textAlign: 'center' }}
          >
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '4px' }}>
              <button
                type="button"
                onClick={() => setDemoDownloadTrack(null)}
                style={{ background: 'rgba(255,255,255,0.08)', border: 'none', color: '#fff', width: '32px', height: '32px', borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                title="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 12px', borderRadius: '999px', background: 'rgba(168, 85, 247, 0.16)', border: '1px solid rgba(168, 85, 247, 0.35)', color: '#d8b4fe', fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '14px' }}>
              <Sparkles size={12} /> Demo Application
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '14px', padding: '10px 12px', textAlign: 'left', marginBottom: '16px' }}>
              <img
                src={demoDownloadTrack.art || '/dna.png'}
                alt={demoDownloadTrack.title}
                style={{ width: '48px', height: '48px', borderRadius: '10px', objectFit: 'cover', flexShrink: 0 }}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {demoDownloadTrack.title}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.55)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {demoDownloadTrack.artist}
                </div>
              </div>
            </div>

            <h3 style={{ margin: '0 0 8px', fontSize: '1.2rem', fontWeight: 800, color: '#fff' }}>
              Install the Original SonicView App
            </h3>
            <p style={{ margin: '0 0 20px', fontSize: '0.86rem', lineHeight: 1.55, color: 'rgba(255,255,255,0.68)' }}>
              This is a demo application to preview SonicView&apos;s interface and features. Please install the original Android app to stream full music, pre-cache songs, and play in the background.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <a
                href="/#releases"
                className="sonicview-primary-btn"
                style={{ justifyContent: 'center', padding: '12px 18px', fontSize: '0.92rem', textDecoration: 'none', borderRadius: '999px' }}
              >
                <Download size={16} /> Install Original App (APK)
              </a>
              <button
                type="button"
                onClick={() => setDemoDownloadTrack(null)}
                className="sonicview-chip"
                style={{ justifyContent: 'center', padding: '10px 16px', fontSize: '0.84rem' }}
              >
                Continue Exploring Demo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add to Playlist Modal */}
      {playlistPickerTrack && (
        <div
          className="sonicview-modal-backdrop"
          style={{ zIndex: 2500 }}
          onClick={() => setPlaylistPickerTrack(null)}
        >
          <div
            className="sonicview-modal sonicview-playlist-picker-modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '420px' }}
          >
            <div className="sonicview-modal-header" style={{ marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                <img
                  src={playlistPickerTrack.art || '/dna.png'}
                  alt={playlistPickerTrack.title}
                  style={{ width: '44px', height: '44px', borderRadius: '10px', objectFit: 'cover', flexShrink: 0 }}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--accent-color)', fontWeight: 700 }}>
                    Add to Library Playlist
                  </div>
                  <h3 style={{ margin: '2px 0 0', fontSize: '1rem', fontWeight: 700, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {playlistPickerTrack.title}
                  </h3>
                  <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.55)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {playlistPickerTrack.artist}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setPlaylistPickerTrack(null)}
                style={{ background: 'rgba(255,255,255,0.08)', border: 'none', color: '#fff', width: '32px', height: '32px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0, marginLeft: '10px' }}
                title="Close"
              >
                <X size={16} />
              </button>
            </div>

            {/* Existing Library Playlists */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '240px', overflowY: 'auto', marginBottom: '1rem' }}>
              {userPlaylistsList.length > 0 ? (
                userPlaylistsList.map((pl) => {
                  const isAdded = (pl.tracks || []).some(t => t.id === playlistPickerTrack.id);
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => handleAddTrackToPlaylist(pl)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        width: '100%',
                        padding: '10px 12px',
                        borderRadius: '14px',
                        background: isAdded ? 'rgba(16, 185, 129, 0.12)' : 'rgba(255, 255, 255, 0.05)',
                        border: isAdded ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(255, 255, 255, 0.08)',
                        color: '#fff',
                        cursor: 'pointer',
                        textAlign: 'left'
                      }}
                    >
                      <img
                        src={pl.art || pl.tracks?.[0]?.art || '/music_placeholder.svg'}
                        alt={pl.title}
                        style={{ width: '40px', height: '40px', borderRadius: '10px', objectFit: 'cover', flexShrink: 0 }}
                        onError={(e) => { e.currentTarget.src = '/music_placeholder.svg'; }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '0.9rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {pl.title}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>
                          {(pl.tracks || []).length} {(pl.tracks || []).length === 1 ? 'song' : 'songs'}
                        </div>
                      </div>
                      {isAdded ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem', fontWeight: 700, color: '#10b981' }}>
                          <CheckCircle2 size={15} /> Added
                        </span>
                      ) : (
                        <Plus size={18} color="rgba(255,255,255,0.7)" />
                      )}
                    </button>
                  );
                })
              ) : (
                <div style={{ textAlign: 'center', padding: '1rem', borderRadius: '14px', background: 'rgba(255,255,255,0.03)', color: 'rgba(255,255,255,0.55)', fontSize: '0.84rem' }}>
                  No playlists in your Library yet. Create one below to add this song.
                </div>
              )}
            </div>

            {/* Quick Create New Playlist */}
            <form onSubmit={handleCreateAndAddPlaylist} style={{ display: 'flex', gap: '8px', paddingTop: '0.75rem', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
              <input
                type="text"
                placeholder="New playlist name..."
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '9px 12px',
                  borderRadius: '12px',
                  border: '1px solid rgba(255,255,255,0.14)',
                  background: 'rgba(255,255,255,0.06)',
                  color: '#fff',
                  fontSize: '0.86rem',
                  outline: 'none'
                }}
              />
              <button
                type="submit"
                disabled={!newPlaylistName.trim()}
                className="sonicview-primary-btn"
                style={{ padding: '9px 14px', borderRadius: '12px', fontSize: '0.84rem', whiteSpace: 'nowrap', opacity: newPlaylistName.trim() ? 1 : 0.5 }}
              >
                <Plus size={14} /> Create
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add to Queue Toast */}
      {queueToast && (
        <div className="sonicview-toast">
          <ListPlus size={15} color="var(--accent-color)" />
          <span className="sonicview-toast-text">{queueToast}</span>
        </div>
      )}

      {/* Playlist Action Toast */}
      {playlistToast && (
        <div className="sonicview-toast">
          <CheckCircle2 size={15} color="#10b981" />
          <span className="sonicview-toast-text">{playlistToast}</span>
        </div>
      )}

      {/* In-App Trending Music Video Player Modal (Native H.264 + Synced Audio) */}
      {activeMusicVideo && (
        <MusicVideoModal
          video={activeMusicVideo}
          initialStreamData={activeMusicVideoStream}
          videoQuality={appSettings.videoQuality || '720'}
          onClose={() => {
            setActiveMusicVideo(null);
            setActiveMusicVideoStream(null);
          }}
          onPlayAudioOnly={(chosen) => {
            setActiveMusicVideo(null);
            setActiveMusicVideoStream(null);
            handlePlayTrack(chosen);
          }}
        />
      )}

      {/* Google Authentication & Real Account Modal */}
      {showAuthModal && (
        <Suspense fallback={null}>
          <GoogleAuthModal 
            isOpen={showAuthModal}
            onClose={() => setShowAuthModal(false)}
            onSuccess={(user) => {
              setCurrentUser(user);
            }}
          />
        </Suspense>
      )}

      {/* Global Import YouTube Playlist Modal (works directly from Settings & Library) */}
      {showGlobalImportModal && (
        <Suspense fallback={null}>
          <ImportPlaylistModal
            isOpen={showGlobalImportModal}
            onClose={() => setShowGlobalImportModal(false)}
            apiBase={API_BASE}
            onTasteUpdated={() => {}}
            onNotify={showPlaylistFeedback}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
