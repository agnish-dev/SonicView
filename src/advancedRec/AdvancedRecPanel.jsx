import { useEffect, useState, useCallback, useRef } from 'react';
import {
  Sparkles,
  RefreshCw,
  Play,
  ListPlus,
  ThumbsDown,
  UserX,
} from 'lucide-react';
import {
  getAdvancedRecommendations,
  recordSuggestLess,
} from './engine.js';

export default function AdvancedRecPanel({
  currentTrack,
  activeQueue,
  onPlayTrack,
  onAddToQueue,
  getThumbArt,
  onArtworkLoad,
  onArtworkError,
}) {
  const [tracks, setTracks] = useState([]);
  const [tracksSeedId, setTracksSeedId] = useState('');
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [lastHiddenArtist, setLastHiddenArtist] = useState(null);
  const reqIdRef = useRef(0);
  const noticeTimerRef = useRef(null);

  const showNotice = useCallback((text, artistCandidate = null) => {
    setNotice(text);
    setLastHiddenArtist(artistCandidate);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setNotice('');
      setLastHiddenArtist(null);
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const loadRecommendations = useCallback(async (forceRefresh = false) => {
    if (!currentTrack?.id) {
      setTracks([]);
      setMeta(null);
      return;
    }
    const myReq = ++reqIdRef.current;
    setLoading(true);
    try {
      const res = await getAdvancedRecommendations({
        seedTrack: currentTrack,
        activeQueue,
        limit: 20,
        forceRefresh,
      });
      if (myReq !== reqIdRef.current) return;
      setTracks(Array.isArray(res?.tracks) ? res.tracks : []);
      setTracksSeedId(currentTrack.id);
      setMeta(res?.meta || null);
    } catch {
      if (myReq !== reqIdRef.current) return;
      setTracks([]);
    } finally {
      if (myReq === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [currentTrack, activeQueue]);

  const seedId = currentTrack?.id || '';
  useEffect(() => {
    if (!seedId) return undefined;
    let active = true;
    const myReq = ++reqIdRef.current;
    getAdvancedRecommendations({
      seedTrack: currentTrack,
      activeQueue,
      limit: 20,
      forceRefresh: false,
    })
      .then((res) => {
        if (!active || myReq !== reqIdRef.current) return;
        setTracks(Array.isArray(res?.tracks) ? res.tracks : []);
        setTracksSeedId(seedId);
        setMeta(res?.meta || null);
        setLoading(false);
      })
      .catch(() => {
        if (!active || myReq !== reqIdRef.current) return;
        setTracks([]);
        setTracksSeedId(seedId);
        setLoading(false);
      });
    return () => {
      active = false;
    };
    // Recompute when active track changes; avoid refetch churn on minor queue edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedId]);

  const handleSuggestLessTrack = async (track, e) => {
    e.stopPropagation();
    await recordSuggestLess(track, 'track');
    setTracks((prev) => prev.filter((t) => t.id !== track.id));
    showNotice(`Hidden "${track.title}"`, track);
  };

  const handleSuggestLessArtist = async (track) => {
    if (!track?.artist) return;
    await recordSuggestLess(track, 'artist');
    showNotice(`Muted suggestions from ${track.artist}`, null);
    loadRecommendations(false);
  };

  const handleQueueAdd = (track, e) => {
    e.stopPropagation();
    if (typeof onAddToQueue === 'function') {
      onAddToQueue(track);
      showNotice(`Added "${track.title}" to Up Next`, null);
    }
  };

  const isWaitingForNewSeed = Boolean(seedId) && tracksSeedId !== seedId;
  const visibleTracks = isWaitingForNewSeed ? [] : tracks;
  const visibleMeta = isWaitingForNewSeed ? null : meta;
  const isBusy = loading || isWaitingForNewSeed;
  const maturity = visibleMeta?.maturity;
  const maturityPct = maturity?.progressPct ?? 0;

  return (
    <div
      className="full-player-queue-container"
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        paddingRight: '4px',
        overscrollBehaviorY: 'contain',
      }}
    >
      {/* Header Status Card */}
      <div
        className="sonic-queue-now-playing-card"
        style={{ padding: '10px 12px', gap: '8px', display: 'flex', flexDirection: 'column' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
            <Sparkles size={15} color="var(--accent-color)" style={{ flexShrink: 0 }} />
            <span
              style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
                color: '#ffffff',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              Advanced Recommendation
            </span>
          </div>

          <button
            type="button"
            onClick={() => loadRecommendations(true)}
            disabled={isBusy || !currentTrack?.id}
            className="sonicview-chip"
            style={{
              fontSize: '0.7rem',
              padding: '3px 9px',
              gap: '4px',
              flexShrink: 0,
            }}
            title="Refresh advanced recommendations"
          >
            <RefreshCw size={12} style={isBusy ? { animation: 'spin 0.9s linear infinite' } : undefined} />
            Refresh
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '6px',
            fontSize: '0.72rem',
            color: 'rgba(255, 255, 255, 0.58)',
          }}
        >
          <span>
            {visibleMeta
              ? `${visibleMeta.activeClusterLabel || 'Personal mix'} • ${visibleMeta.sourceCount || 0} graph${visibleMeta.sourceCount === 1 ? '' : 's'}${visibleMeta.consensusHits > 0 ? ` • ${visibleMeta.consensusHits} shared` : ''}`
              : (isWaitingForNewSeed ? 'Matching track category...' : 'On-device multi-seed engine')}
          </span>
          {maturity && (
            <span
              style={{
                fontSize: '0.66rem',
                fontWeight: 700,
                padding: '1px 7px',
                borderRadius: '999px',
                background: 'rgba(255,255,255,0.08)',
                border: '1px solid rgba(255,255,255,0.12)',
                color: 'var(--accent-color)',
                whiteSpace: 'nowrap',
              }}
            >
              {maturity.label} · {maturityPct}%
            </span>
          )}
        </div>

        {/* Thin learning progress bar */}
        <div
          style={{
            width: '100%',
            height: '3px',
            borderRadius: '999px',
            background: 'rgba(255,255,255,0.08)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${Math.max(4, Math.min(100, maturityPct))}%`,
              height: '100%',
              background: 'var(--accent-color)',
              transition: 'width 0.35s ease',
            }}
          />
        </div>

        {visibleMeta?.sessionPivotActive && (
          <div
            style={{
              fontSize: '0.68rem',
              color: '#fbbf24',
              background: 'rgba(251, 191, 36, 0.1)',
              border: '1px solid rgba(251, 191, 36, 0.25)',
              borderRadius: '8px',
              padding: '4px 8px',
            }}
          >
            Shifted away from recently skipped tracks
          </div>
        )}

        {notice && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              fontSize: '0.7rem',
              color: '#fff',
              background: 'rgba(255,255,255,0.07)',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: '8px',
              padding: '5px 8px',
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {notice}
            </span>
            {lastHiddenArtist && (
              <button
                type="button"
                onClick={() => handleSuggestLessArtist(lastHiddenArtist)}
                style={{
                  background: 'rgba(239, 68, 68, 0.16)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  color: '#fca5a5',
                  borderRadius: '6px',
                  fontSize: '0.65rem',
                  fontWeight: 700,
                  padding: '2px 7px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  flexShrink: 0,
                }}
              >
                <UserX size={11} /> Mute artist
              </button>
            )}
          </div>
        )}
      </div>

      {/* Track List */}
      {isBusy && visibleTracks.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '2.2rem 0.5rem',
            color: 'rgba(255, 255, 255, 0.5)',
            fontSize: '0.84rem',
          }}
        >
          Building multi-seed recommendations...
        </div>
      ) : visibleTracks.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {visibleTracks.map((recTrack, idx) => (
            <div
              key={`adv-${recTrack.id}-${idx}`}
              onClick={() => onPlayTrack && onPlayTrack(recTrack, visibleTracks, { lockQueue: false })}
              className="sonic-queue-item"
              style={{ gap: '9px' }}
            >
              <span className="sonic-queue-index">{idx + 1}</span>
              <div className="sonic-queue-art-box">
                <img
                  src={getThumbArt ? getThumbArt(recTrack.art, recTrack.id) : recTrack.art}
                  alt={recTrack.title}
                  className="sonic-queue-art"
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onLoad={(e) => onArtworkLoad && onArtworkLoad(e, recTrack.id)}
                  onError={(e) => onArtworkError && onArtworkError(e, recTrack.id)}
                />
                <div className="sonic-queue-play-overlay">
                  <Play size={14} fill="white" />
                </div>
              </div>
              <div className="sonic-queue-info" style={{ minWidth: 0 }}>
                <div className="sonic-queue-title" style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {recTrack.title}
                  </span>
                </div>
                <div
                  className="sonic-queue-artist"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {recTrack.artist}
                  </span>
                  {recTrack._advReason && (
                    <span
                      style={{
                        fontSize: '0.58rem',
                        fontWeight: 700,
                        padding: '1px 5px',
                        borderRadius: '999px',
                        background: recTrack._advConsensus
                          ? 'rgba(16, 185, 129, 0.16)'
                          : 'rgba(255, 255, 255, 0.08)',
                        color: recTrack._advConsensus ? '#6ee7b7' : 'rgba(255,255,255,0.68)',
                        border: recTrack._advConsensus
                          ? '1px solid rgba(52, 211, 153, 0.35)'
                          : '1px solid rgba(255,255,255,0.1)',
                        flexShrink: 0,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {recTrack._advReason}
                    </span>
                  )}
                </div>
              </div>
              <span className="sonic-queue-duration" style={{ flexShrink: 0 }}>
                {recTrack.duration && recTrack.duration !== '0:00' ? recTrack.duration : '3:30'}
              </span>
              <button
                type="button"
                onClick={(e) => handleQueueAdd(recTrack, e)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'rgba(255,255,255,0.52)',
                  cursor: 'pointer',
                  padding: '5px',
                  flexShrink: 0,
                }}
                title="Add to Up Next"
              >
                <ListPlus size={15} />
              </button>
              <button
                type="button"
                onClick={(e) => handleSuggestLessTrack(recTrack, e)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'rgba(255,255,255,0.34)',
                  cursor: 'pointer',
                  padding: '5px',
                  flexShrink: 0,
                }}
                title="Suggest less like this"
              >
                <ThumbsDown size={14} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div
          style={{
            textAlign: 'center',
            padding: '2.4rem 1rem',
            color: 'rgba(255, 255, 255, 0.45)',
            fontSize: '0.84rem',
          }}
        >
          {currentTrack?.id
            ? 'No adaptive matches yet — play a few songs or tap Refresh.'
            : 'Play a track to unlock personalized upcoming recommendations.'}
        </div>
      )}
    </div>
  );
}
