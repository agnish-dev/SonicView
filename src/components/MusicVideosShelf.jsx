import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Video,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  X,
  Headphones,
  ExternalLink,
  Loader2
} from 'lucide-react';
import { callNativeAsync, isNativeAndroidBridge } from '../utils/nativeBridge.js';

// Shared in-memory stream cache across inline shelf & modal (TTL 40 min)
const _resolvedVideoCache = new Map();
const _inflightResolves = new Map();
const CACHE_TTL_MS = 40 * 60 * 1000;

function normalizeQual(q) {
  const n = parseInt(q, 10);
  return n === 480 || n === 720 || n === 1080 ? n : 720;
}

function getCachedVideoStream(videoId, preferredHeight = 720) {
  const key = `${videoId}@${normalizeQual(preferredHeight)}`;
  const hit = _resolvedVideoCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > CACHE_TTL_MS) {
    _resolvedVideoCache.delete(key);
    return null;
  }
  return hit.data;
}

async function resolveVideoStream(videoId, preferredHeight = 720) {
  if (!videoId) return { ok: false };
  const safeQ = normalizeQual(preferredHeight);
  const key = `${videoId}@${safeQ}`;
  const cached = getCachedVideoStream(videoId, safeQ);
  if (cached) return cached;

  if (_inflightResolves.has(key)) {
    return _inflightResolves.get(key);
  }

  const hasQualityMethod =
    isNativeAndroidBridge() && typeof window.AndroidAudio?.resolveVideoStreamWithQualityAsync === 'function';
  const hasLegacyMethod =
    isNativeAndroidBridge() && typeof window.AndroidAudio?.resolveVideoStreamAsync === 'function';
  if (!hasQualityMethod && !hasLegacyMethod) {
    return { ok: false, fallbackEmbed: true };
  }

  const promise = (
    hasQualityMethod
      ? callNativeAsync('resolveVideoStreamWithQualityAsync', [videoId, safeQ], 15000)
      : callNativeAsync('resolveVideoStreamAsync', [videoId], 15000)
  )
    .then((res) => {
      if (res && res.ok && (res.muxedUrl || res.previewUrl || res.videoUrl)) {
        _resolvedVideoCache.set(key, { ts: Date.now(), data: res });
        if (_resolvedVideoCache.size > 40) {
          const oldest = _resolvedVideoCache.keys().next().value;
          if (oldest) _resolvedVideoCache.delete(oldest);
        }
        return res;
      }
      return { ok: false, fallbackEmbed: true };
    })
    .catch(() => ({ ok: false, fallbackEmbed: true }))
    .finally(() => {
      _inflightResolves.delete(key);
    });

  _inflightResolves.set(key, promise);
  return promise;
}

function formatTime(secs) {
  if (!Number.isFinite(secs) || secs < 0) return '0:00';
  const total = Math.floor(secs);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/**
 * Single playable video card in the Home "Music with videos" shelf.
 * Only the currently active visible card mounts a live <video> element.
 */
function InlineVideoCard({
  vid,
  isActive,
  canAutoPlay,
  isMuted,
  videoQuality = '720',
  onToggleMute,
  onOpenModal,
  onPauseBackgroundAudio,
  onThumbError,
  onThumbLoad
}) {
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const [streamData, setStreamData] = useState(() => getCachedVideoStream(vid.id, videoQuality));
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [isVideoFailed, setIsVideoFailed] = useState(false);

  const shouldLoadInline = isActive && canAutoPlay && !isVideoFailed;

  useEffect(() => {
    if (!shouldLoadInline) {
      setIsVideoReady(false);
      return;
    }
    let cancelled = false;
    const cached = getCachedVideoStream(vid.id, videoQuality);
    if (cached) {
      setStreamData(cached);
      return;
    }
    resolveVideoStream(vid.id, videoQuality).then((res) => {
      if (cancelled) return;
      if (res?.ok && (res.muxedUrl || res.previewUrl || res.videoUrl)) {
        setStreamData(res);
      } else {
        setIsVideoFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [shouldLoadInline, vid.id, videoQuality]);

  const inlineVideoUrl = streamData?.muxedUrl || streamData?.previewUrl || streamData?.videoUrl || '';
  const inlineAudioUrl = !streamData?.muxedUrl ? (streamData?.audioUrl || '') : '';
  const playWithSound = !isMuted && isActive && canAutoPlay;

  // Keep inline video & optional audio synced
  useEffect(() => {
    const v = videoRef.current;
    const a = audioRef.current;
    if (!shouldLoadInline || !v || !inlineVideoUrl) {
      if (a) {
        try { a.pause(); } catch {}
      }
      return;
    }

    v.muted = Boolean(inlineAudioUrl) ? true : isMuted;
    const startPlay = () => {
      const p = v.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    };
    startPlay();

    if (a && inlineAudioUrl) {
      if (playWithSound) {
        onPauseBackgroundAudio?.();
        try {
          if (Math.abs((a.currentTime || 0) - (v.currentTime || 0)) > 0.35) {
            a.currentTime = v.currentTime || 0;
          }
          a.muted = false;
          const ap = a.play();
          if (ap && typeof ap.catch === 'function') ap.catch(() => {});
        } catch {}
      } else {
        try {
          a.pause();
          a.muted = true;
        } catch {}
      }
    }

    return () => {
      if (a) {
        try { a.pause(); } catch {}
      }
    };
  }, [shouldLoadInline, inlineVideoUrl, inlineAudioUrl, isMuted, playWithSound, onPauseBackgroundAudio]);

  const posterUrl = vid?.thumb || vid?.art || (vid?.id ? `https://i.ytimg.com/vi/${vid.id}/mqdefault.jpg` : '');

  return (
    <div
      className={`sonicview-video-card${isActive && isVideoReady ? ' is-playing' : ''}`}
      data-video-id={vid.id}
      onClick={() => onOpenModal(vid, streamData)}
    >
      <div className="sonicview-video-thumb-box">
        <img
          src={posterUrl}
          alt={vid.title}
          loading="lazy"
          decoding="async"
          className="sonicview-video-thumb"
          referrerPolicy="no-referrer"
          onLoad={(e) => onThumbLoad?.(e, vid.id)}
          onError={(e) => {
            if (onThumbError) {
              onThumbError(e, vid.id);
            } else if (vid.art && e.currentTarget.src !== vid.art) {
              e.currentTarget.src = vid.art;
            }
          }}
        />

        {shouldLoadInline && inlineVideoUrl && (
          <video
            ref={videoRef}
            src={inlineVideoUrl}
            className={`sonicview-video-inline-player${isVideoReady ? ' is-ready' : ''}`}
            playsInline
            autoPlay
            loop
            muted={Boolean(inlineAudioUrl) ? true : isMuted}
            preload="auto"
            onPlaying={() => setIsVideoReady(true)}
            onWaiting={() => {
              if (audioRef.current) {
                try { audioRef.current.pause(); } catch {}
              }
            }}
            onTimeUpdate={() => {
              const v = videoRef.current;
              const a = audioRef.current;
              if (!v || !a || !playWithSound || !inlineAudioUrl) return;
              if (a.paused && !v.paused) {
                try {
                  a.currentTime = v.currentTime || 0;
                  const ap = a.play();
                  if (ap && typeof ap.catch === 'function') ap.catch(() => {});
                } catch {}
              } else if (Math.abs((a.currentTime || 0) - (v.currentTime || 0)) > 0.35) {
                try { a.currentTime = v.currentTime || 0; } catch {}
              }
            }}
            onError={() => {
              setIsVideoReady(false);
              setIsVideoFailed(true);
            }}
          />
        )}

        {shouldLoadInline && inlineAudioUrl && playWithSound && (
          <audio ref={audioRef} src={inlineAudioUrl} preload="auto" loop />
        )}

        <div className={`sonicview-video-badge${isActive && isVideoReady ? ' is-live' : ''}`}>
          {isActive && isVideoReady ? (
            <>
              <span className="sonicview-video-live-dot" />
              {playWithSound ? 'PLAYING' : 'PREVIEW'}
            </>
          ) : (
            <>
              <Video size={11} /> VIDEO
            </>
          )}
        </div>

        {/* Inline Mute/Unmute button on active card */}
        {isActive && isVideoReady && (
          <button
            type="button"
            className="sonicview-video-mute-btn"
            aria-label={isMuted ? 'Unmute video preview' : 'Mute video preview'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleMute(vid.id);
            }}
          >
            {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
        )}

        {vid.duration && (
          <span className="sonicview-video-duration">{vid.duration}</span>
        )}

        {!(isActive && isVideoReady) && (
          <div className="sonicview-video-play-center">
            <Play size={20} fill="currentColor" style={{ marginLeft: '2px' }} />
          </div>
        )}

        {isActive && isVideoReady && (
          <div className="sonicview-video-expand-hint" aria-hidden="true">
            <Maximize2 size={12} />
          </div>
        )}
      </div>
      <div className="sonicview-video-title">{vid.title}</div>
      <div className="sonicview-video-artist">{vid.artist}</div>
    </div>
  );
}

/**
 * Horizontal "Music with videos" shelf with automatic single-card inline playback.
 */
export function MusicVideosShelf({
  videos,
  isLoading = false,
  videoQuality = '720',
  isHomeVisible,
  onOpenModal,
  onPauseBackgroundAudio,
  onThumbError,
  onThumbLoad
}) {
  const shelfRef = useRef(null);
  const carouselRef = useRef(null);
  const scrollRafRef = useRef(null);
  const [isShelfInView, setIsShelfInView] = useState(false);
  const [isPageVisible, setIsPageVisible] = useState(() =>
    typeof document !== 'undefined' ? !document.hidden : true
  );
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(true);

  useEffect(() => {
    const onVis = () => setIsPageVisible(!document.hidden);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const el = shelfRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsShelfInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        setIsShelfInView(Boolean(entry && entry.isIntersecting && entry.intersectionRatio >= 0.2));
      },
      { threshold: [0, 0.2, 0.5] }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Re-mute whenever shelf leaves view or Home pauses
  useEffect(() => {
    if (!isShelfInView || !isHomeVisible || !isPageVisible) {
      setIsMuted(true);
    }
  }, [isShelfInView, isHomeVisible, isPageVisible]);

  // Reset activeIndex when list changes
  useEffect(() => {
    setActiveIndex(0);
    setIsMuted(true);
  }, [videos?.[0]?.id]);

  const handleCarouselScroll = useCallback(() => {
    if (scrollRafRef.current) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = carouselRef.current;
      if (!container) return;
      const children = container.children;
      const leftEdge = container.scrollLeft + 24;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        const dist = Math.abs(child.offsetLeft - leftEdge);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      setActiveIndex((prev) => {
        if (prev !== bestIdx) {
          setIsMuted(true);
          return bestIdx;
        }
        return prev;
      });
    });
  }, []);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (!next) {
        onPauseBackgroundAudio?.();
      }
      return next;
    });
  }, [onPauseBackgroundAudio]);

  if ((!videos || videos.length === 0) && !isLoading) return null;

  if (!videos || videos.length === 0) {
    return (
      <div ref={shelfRef}>
        <div className="sonicview-shelf-header">
          <div className="sonicview-shelf-title-wrap">
            <span className="sonicview-shelf-eyebrow">TRENDING NOW</span>
            <h2 className="sonicview-shelf-title">
              <Video size={19} color="var(--accent-color)" /> Music with videos
            </h2>
          </div>
        </div>
        <div className="sonicview-carousel sonicview-video-carousel">
          {[0, 1].map((idx) => (
            <div key={`video-skel-${idx}`} className="sonicview-video-card">
              <div className="sonicview-video-thumb-box sonicview-video-skeleton" />
              <div className="sonicview-video-skeleton-line" />
              <div className="sonicview-video-skeleton-line is-short" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const canAutoPlay = isHomeVisible && isShelfInView && isPageVisible && isOnline;

  return (
    <div ref={shelfRef}>
      <div className="sonicview-shelf-header">
        <div className="sonicview-shelf-title-wrap">
          <span className="sonicview-shelf-eyebrow">TRENDING NOW</span>
          <h2 className="sonicview-shelf-title">
            <Video size={19} color="var(--accent-color)" /> Music with videos
          </h2>
        </div>
      </div>

      <div
        ref={carouselRef}
        className="sonicview-carousel sonicview-video-carousel"
        onScroll={handleCarouselScroll}
      >
        {videos.map((vid, idx) => (
          <InlineVideoCard
            key={`music-video-${vid.id}`}
            vid={vid}
            isActive={idx === activeIndex}
            canAutoPlay={canAutoPlay}
            isMuted={isMuted}
            videoQuality={videoQuality}
            onToggleMute={handleToggleMute}
            onOpenModal={onOpenModal}
            onPauseBackgroundAudio={onPauseBackgroundAudio}
            onThumbError={onThumbError}
            onThumbLoad={onThumbLoad}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * In-app native video player modal (H.264 MP4 + synced AAC/Opus audio).
 * Falls back cleanly to YouTube embed iframe only if direct stream resolution fails.
 */
export function MusicVideoModal({ video, initialStreamData, videoQuality = '720', onClose, onPlayAudioOnly }) {
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const wrapRef = useRef(null);

  const [streamData, setStreamData] = useState(
    () => (initialStreamData?.ok && Number(initialStreamData.height) === normalizeQual(videoQuality))
      ? initialStreamData
      : getCachedVideoStream(video?.id, videoQuality)
  );
  const [isLoading, setIsLoading] = useState(
    () => !(
      (initialStreamData?.ok && Number(initialStreamData.height) === normalizeQual(videoQuality)) ||
      getCachedVideoStream(video?.id, videoQuality)?.ok
    )
  );
  const [useEmbedFallback, setUseEmbedFallback] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isBuffering, setIsBuffering] = useState(true);

  useEffect(() => {
    if (!video?.id) return;
    let cancelled = false;

    const existing = getCachedVideoStream(video.id, videoQuality);

    if (existing) {
      setStreamData(existing);
      setIsLoading(false);
      setUseEmbedFallback(false);
      return;
    }

    setIsLoading(true);
    setUseEmbedFallback(false);
    resolveVideoStream(video.id, videoQuality).then((res) => {
      if (cancelled) return;
      setIsLoading(false);
      if (res?.ok && (res.muxedUrl || res.videoUrl || res.previewUrl)) {
        setStreamData(res);
      } else {
        setUseEmbedFallback(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [video?.id, videoQuality]);

  const videoUrl = streamData?.muxedUrl || streamData?.videoUrl || streamData?.previewUrl || '';
  const audioUrl = !streamData?.muxedUrl ? (streamData?.audioUrl || '') : '';

  const syncAudioToVideo = useCallback((forceSeek = false) => {
    const v = videoRef.current;
    const a = audioRef.current;
    if (!v || !a || !audioUrl) return;
    if (forceSeek || Math.abs((a.currentTime || 0) - (v.currentTime || 0)) > 0.25) {
      try { a.currentTime = v.currentTime || 0; } catch {}
    }
    a.muted = isMuted;
    if (!v.paused && !v.ended) {
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else {
      try { a.pause(); } catch {}
    }
  }, [audioUrl, isMuted]);

  const togglePlayPause = useCallback(() => {
    const v = videoRef.current;
    const a = audioRef.current;
    if (!v) return;
    if (v.paused) {
      const p = v.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
      if (a && audioUrl) {
        try { a.currentTime = v.currentTime || 0; } catch {}
        const ap = a.play();
        if (ap && typeof ap.catch === 'function') ap.catch(() => {});
      }
      setIsPlaying(true);
    } else {
      v.pause();
      if (a) {
        try { a.pause(); } catch {}
      }
      setIsPlaying(false);
    }
  }, [audioUrl]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (audioRef.current) audioRef.current.muted = next;
      else if (videoRef.current) videoRef.current.muted = next;
      return next;
    });
  }, []);

  const handleSeek = useCallback((e) => {
    const val = parseFloat(e.target.value);
    if (!Number.isFinite(val)) return;
    setCurrentTime(val);
    if (videoRef.current) videoRef.current.currentTime = val;
    if (audioRef.current) audioRef.current.currentTime = val;
  }, []);

  const handleFullscreen = useCallback(() => {
    const el = videoRef.current || wrapRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen?.();
      } else if (el.requestFullscreen) {
        el.requestFullscreen();
      } else if (el.webkitEnterFullscreen) {
        el.webkitEnterFullscreen();
      }
    } catch {}
  }, []);

  if (!video) return null;

  return (
    <div className="sonicview-video-modal-backdrop" onClick={onClose}>
      <div className="sonicview-video-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sonicview-video-modal-header">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="sonicview-video-modal-title">{video.title}</div>
            <div className="sonicview-video-modal-artist">
              {video.artist}
              {streamData?.height ? ` • ${streamData.height}p` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="sonicview-mini-icon-btn"
            title="Close video"
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '50%',
              background: 'rgba(255,255,255,0.08)',
              color: '#fff',
              flexShrink: 0
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="sonicview-video-embed-wrap" ref={wrapRef}>
          {isLoading ? (
            <div className="sonicview-video-loader">
              <Loader2 size={28} className="sonicview-spin" />
              <span>Loading video...</span>
            </div>
          ) : !useEmbedFallback && videoUrl ? (
            <>
              <video
                ref={videoRef}
                src={videoUrl}
                poster={video?.id ? `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg` : (video.thumb || video.art)}
                className="sonicview-video-native-player"
                playsInline
                autoPlay
                muted={Boolean(audioUrl) ? true : isMuted}
                onClick={togglePlayPause}
                onLoadedMetadata={(e) => {
                  setDuration(e.currentTarget.duration || 0);
                  setIsBuffering(false);
                }}
                onCanPlay={() => {
                  setIsBuffering(false);
                  const p = videoRef.current?.play();
                  if (p && typeof p.catch === 'function') p.catch(() => {});
                  syncAudioToVideo(true);
                }}
                onPlay={() => {
                  setIsPlaying(true);
                  syncAudioToVideo(true);
                }}
                onPlaying={() => {
                  setIsBuffering(false);
                  syncAudioToVideo(false);
                }}
                onPause={() => {
                  setIsPlaying(false);
                  if (audioRef.current) {
                    try { audioRef.current.pause(); } catch {}
                  }
                }}
                onWaiting={() => {
                  setIsBuffering(true);
                  if (audioRef.current) {
                    try { audioRef.current.pause(); } catch {}
                  }
                }}
                onSeeked={() => syncAudioToVideo(true)}
                onTimeUpdate={(e) => {
                  setCurrentTime(e.currentTarget.currentTime || 0);
                  syncAudioToVideo(false);
                }}
                onEnded={() => {
                  setIsPlaying(false);
                  if (audioRef.current) {
                    try { audioRef.current.pause(); } catch {}
                  }
                }}
                onError={() => {
                  setUseEmbedFallback(true);
                }}
              />

              {audioUrl && (
                <audio ref={audioRef} src={audioUrl} muted={isMuted} preload="auto" />
              )}

              {isBuffering && (
                <div className="sonicview-video-buffer-overlay">
                  <Loader2 size={26} className="sonicview-spin" />
                </div>
              )}

              <div className="sonicview-video-controls-bar" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className="sonicview-video-ctrl-btn"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                </button>
                <span className="sonicview-video-time">{formatTime(currentTime)}</span>
                <input
                  type="range"
                  min="0"
                  max={duration > 0 ? duration : 1}
                  step="0.1"
                  value={Math.min(currentTime, duration || 1)}
                  onChange={handleSeek}
                  className="sonicview-video-seek"
                  aria-label="Seek video"
                />
                <span className="sonicview-video-time">{formatTime(duration)}</span>
                <button
                  type="button"
                  className="sonicview-video-ctrl-btn"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
                <button
                  type="button"
                  className="sonicview-video-ctrl-btn"
                  onClick={handleFullscreen}
                  aria-label="Fullscreen"
                >
                  <Maximize2 size={15} />
                </button>
              </div>
            </>
          ) : (
            <iframe
              key={video.id}
              src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.id)}?autoplay=1&playsinline=1&rel=0&modestbranding=1`}
              title={video.title}
              className="sonicview-video-iframe"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          )}
        </div>

        <div className="sonicview-video-modal-actions">
          <button
            type="button"
            className="sonicview-chip active"
            onClick={() => onPlayAudioOnly(video)}
            style={{ fontSize: '0.8rem', padding: '7px 14px' }}
          >
            <Headphones size={14} /> Play Audio Only
          </button>
          <a
            href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="sonicview-chip"
            style={{ fontSize: '0.8rem', padding: '7px 14px', textDecoration: 'none' }}
          >
            <ExternalLink size={14} /> Open on YouTube
          </a>
        </div>
      </div>
    </div>
  );
}
