import React, { useState, useEffect, useRef } from 'react';
import {
  getUserPlaylists,
  saveUserPlaylist,
  addMultipleFavorites,
  syncPlaylistWithTasteProfile
} from '../utils/db.js';
import { fetchPlaylistClient } from '../utils/ytClient.js';
import {
  getStoredAccessToken,
  getStoredUser,
  hasGoogleAuthSession,
  requestGoogleSignIn,
  fetchUserGooglePlaylists,
  fetchGooglePlaylistTracks
} from '../utils/auth.js';
import {
  X,
  Globe,
  Share2,
  RefreshCw,
  Loader2,
  Check
} from 'lucide-react';

export default function ImportPlaylistModal({
  isOpen,
  onClose,
  apiBase,
  onTasteUpdated,
  onNotify
}) {
  const [importTab, setImportTab] = useState('google'); // 'google' | 'link'
  const [importUrl, setImportUrl] = useState('');
  const [isFetchingPlaylist, setIsFetchingPlaylist] = useState(false);
  const [fetchingPlaylistId, setFetchingPlaylistId] = useState(null);
  const [importError, setImportError] = useState(null);
  const [fetchedPreview, setFetchedPreview] = useState(null);
  const [justImportedId, setJustImportedId] = useState(null);
  const [syncTasteOption, setSyncTasteOption] = useState(true);
  const [addToFavsOption, setAddToFavsOption] = useState(false);

  const googleListRef = useRef(null);
  const savedScrollTopRef = useRef(0);
  const rowRefs = useRef(new Map());
  const wasPreviewOpenRef = useRef(false);

  const [googlePlaylists, setGooglePlaylists] = useState([]);
  const [isLoadingGooglePlaylists, setIsLoadingGooglePlaylists] = useState(false);
  const [googlePlaylistsError, setGooglePlaylistsError] = useState(null);
  const [googleSearchFilter, setGoogleSearchFilter] = useState('');
  const [currentUser, setCurrentUser] = useState(() => getStoredUser());
  const [localPlaylists, setLocalPlaylists] = useState(() => getUserPlaylists() || []);

  const isPlaylistImported = (pl) => {
    if (!pl) return false;
    const rawId = pl.id ? String(pl.id).replace(/^VL/, '') : '';
    const normTitle = (pl.title || '').trim().toLowerCase();
    return localPlaylists.some((lp) => {
      const lpRaw = String(lp.id || '').replace(/^yt_/, '').replace(/^VL/, '');
      if (pl.id && (lp.id === `yt_${pl.id}` || lp.id === pl.id || (rawId && lpRaw === rawId))) {
        return true;
      }
      return Boolean(normTitle && String(lp.id || '').startsWith('yt_') && (lp.title || '').trim().toLowerCase() === normTitle);
    });
  };

  const loadGooglePlaylists = async (token = null) => {
    const t = token || getStoredAccessToken();
    if (!t && !hasGoogleAuthSession()) return;
    setIsLoadingGooglePlaylists(true);
    setGooglePlaylistsError(null);
    try {
      const lists = await fetchUserGooglePlaylists(t);
      setGooglePlaylists(lists || []);
    } catch (err) {
      console.error('Failed to load Google playlists:', err);
      setGooglePlaylistsError(err.message || 'Could not load playlists from your Google Account.');
    } finally {
      setIsLoadingGooglePlaylists(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setCurrentUser(getStoredUser());
      setLocalPlaylists(getUserPlaylists() || []);
      const token = getStoredAccessToken();
      if ((token || hasGoogleAuthSession()) && googlePlaylists.length === 0) {
        loadGooglePlaylists(token);
      }
    }
  }, [isOpen]);

  useEffect(() => {
    const onPlaylistsUpdated = () => setLocalPlaylists(getUserPlaylists() || []);
    window.addEventListener('sonicview_playlists_updated', onPlaylistsUpdated);
    return () => window.removeEventListener('sonicview_playlists_updated', onPlaylistsUpdated);
  }, []);

  useEffect(() => {
    const onAuth = (e) => setCurrentUser(e?.detail || getStoredUser());
    window.addEventListener('sonicview_auth_change', onAuth);
    return () => window.removeEventListener('sonicview_auth_change', onAuth);
  }, []);

  useEffect(() => {
    const wasOpen = wasPreviewOpenRef.current;
    wasPreviewOpenRef.current = Boolean(fetchedPreview);
    if (!isOpen || importTab !== 'google' || fetchedPreview || !wasOpen) return;
    const restore = () => {
      if (googleListRef.current && savedScrollTopRef.current > 0) {
        googleListRef.current.scrollTop = savedScrollTopRef.current;
      }
      if (justImportedId) {
        const el = rowRefs.current.get(justImportedId);
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      }
    };
    const raf = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(raf);
  }, [isOpen, importTab, fetchedPreview, justImportedId]);

  if (!isOpen) return null;

  const handleConnectGoogle = () => {
    try {
      requestGoogleSignIn({
        scope: 'openid profile email https://www.googleapis.com/auth/youtube.readonly',
        onSuccess: (user, token) => {
          setCurrentUser(user);
          loadGooglePlaylists(token);
        },
        onError: (err) => {
          console.error('Google Auth Error:', err);
          setGooglePlaylistsError('Google connection failed or was cancelled.');
        }
      });
    } catch (e) {
      console.error(e);
      setGooglePlaylistsError(e.message || 'Error initiating Google login.');
    }
  };

  const handleSelectGooglePlaylist = async (pl) => {
    if (googleListRef.current) {
      savedScrollTopRef.current = googleListRef.current.scrollTop;
    }
    setIsFetchingPlaylist(true);
    setFetchingPlaylistId(pl.id);
    setImportError(null);
    setFetchedPreview(null);
    try {
      let tracks = [];
      try {
        tracks = await fetchGooglePlaylistTracks(pl.id);
      } catch (e) {
        console.warn('OAuth track fetch fallback to public/unlisted client:', e);
      }

      if (!tracks || tracks.length === 0) {
        const res = await fetchPlaylistClient(pl.id, apiBase);
        if (res && res.tracks) tracks = res.tracks;
      }

      if (!tracks || tracks.length === 0) {
        throw new Error(`No tracks found in "${pl.title}". Verify playlist has videos.`);
      }

      setFetchedPreview({
        id: pl.id,
        title: pl.title,
        description: pl.description || '',
        art: pl.art || tracks[0]?.art || '',
        author: pl.author || 'My Google Account',
        tracks,
        item_count: tracks.length
      });
    } catch (err) {
      console.error('Playlist selection failed:', err);
      setImportError(err.message || 'Failed to load tracks for this playlist.');
    } finally {
      setIsFetchingPlaylist(false);
      setFetchingPlaylistId(null);
    }
  };

  const handleInspectPlaylist = async (e) => {
    if (e) e.preventDefault();
    if (!importUrl || !importUrl.trim()) {
      setImportError('Please enter a YouTube playlist URL or ID');
      return;
    }
    setIsFetchingPlaylist(true);
    setImportError(null);
    setFetchedPreview(null);

    try {
      const result = await fetchPlaylistClient(importUrl.trim(), apiBase);
      if (!result || !result.tracks || result.tracks.length === 0) {
        throw new Error('No tracks found. Please verify the playlist is public or unlisted.');
      }
      setFetchedPreview(result);
    } catch (err) {
      console.error('Playlist fetch failed', err);
      setImportError(err.message || 'Could not fetch playlist. Please check the URL.');
    } finally {
      setIsFetchingPlaylist(false);
    }
  };

  const handleConfirmImport = () => {
    if (!fetchedPreview || !fetchedPreview.tracks || fetchedPreview.tracks.length === 0) return;

    const playlistId = `yt_${fetchedPreview.id || Date.now()}`;
    const updatedLists = saveUserPlaylist({
      id: playlistId,
      title: fetchedPreview.title || 'YouTube Playlist',
      description: fetchedPreview.description || '',
      art: fetchedPreview.art || (fetchedPreview.tracks[0]?.art || ''),
      author: fetchedPreview.author || 'YouTube Music',
      tracks: fetchedPreview.tracks
    });

    if (syncTasteOption) {
      syncPlaylistWithTasteProfile(fetchedPreview.tracks);
      if (onTasteUpdated) onTasteUpdated();
    }

    if (addToFavsOption) {
      addMultipleFavorites(fetchedPreview.tracks);
      window.dispatchEvent(new CustomEvent('sonicview_favorites_updated'));
    }

    const justId = fetchedPreview.id;
    setLocalPlaylists(updatedLists);
    setJustImportedId(justId);
    setTimeout(() => {
      setJustImportedId((cur) => (cur === justId ? null : cur));
    }, 1800);
    window.dispatchEvent(new CustomEvent('sonicview_playlists_updated'));
    const importedPl = updatedLists.find((p) => p.id === playlistId) || updatedLists[0];
    window.dispatchEvent(new CustomEvent('sonicview_playlist_imported', { detail: importedPl }));

    if (onNotify) {
      onNotify(`Imported "${fetchedPreview.title}" (${fetchedPreview.tracks.length} songs)!`);
    }

    setImportUrl('');
    setFetchedPreview(null);
    setImportError(null);
  };

  return (
    <div className="sonicview-modal-backdrop" onClick={onClose}>
      <div className="sonicview-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '520px' }}>
        {/* Modal Header */}
        <div className="sonicview-modal-header">
          <div>
            <span className="sonicview-shelf-eyebrow" style={{ color: '#ff4b72' }}>LIBRARY SYNC</span>
            <h2 style={{ color: '#fff', fontSize: '1.25rem', fontWeight: 700, margin: '2px 0 0' }}>
              Import YouTube Playlist
            </h2>
            <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.82rem', margin: '4px 0 0' }}>
              Import YouTube Music or YouTube playlists, Liked Songs, or albums into SonicView.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', padding: '4px' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div style={{ display: 'flex', gap: '6px', marginBottom: '1.25rem', background: 'rgba(255,255,255,0.05)', padding: '4px', borderRadius: '12px' }}>
          <button
            type="button"
            onClick={() => {
              setImportTab('google');
              if (!googlePlaylists.length) loadGooglePlaylists();
            }}
            style={{
              flex: 1,
              padding: '9px 12px',
              borderRadius: '9px',
              border: 'none',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              background: importTab === 'google' ? 'var(--accent-color)' : 'transparent',
              color: importTab === 'google' ? '#000' : 'rgba(255,255,255,0.7)',
              transition: 'all 0.2s ease'
            }}
          >
            <Globe size={15} /> My Google Playlists
          </button>
          <button
            type="button"
            onClick={() => setImportTab('link')}
            style={{
              flex: 1,
              padding: '9px 12px',
              borderRadius: '9px',
              border: 'none',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              background: importTab === 'link' ? 'var(--accent-color)' : 'transparent',
              color: importTab === 'link' ? '#000' : 'rgba(255,255,255,0.7)',
              transition: 'all 0.2s ease'
            }}
          >
            <Share2 size={15} /> Paste Playlist Link
          </button>
        </div>

        {/* TAB 1: FROM MY GOOGLE ACCOUNT */}
        {importTab === 'google' && !fetchedPreview && (
          <div style={{ marginBottom: '1.25rem' }}>
            {!hasGoogleAuthSession() ? (
              <div style={{
                background: 'rgba(255,255,255,0.03)',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: '16px',
                padding: '1.5rem 1rem',
                textAlign: 'center'
              }}>
                <div style={{
                  width: '46px',
                  height: '46px',
                  borderRadius: '50%',
                  background: 'rgba(255, 75, 114, 0.12)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 12px',
                  color: 'var(--accent-color)'
                }}>
                  <Globe size={24} />
                </div>
                <h3 style={{ color: '#fff', fontSize: '1.05rem', fontWeight: 700, margin: '0 0 6px' }}>
                  Connect Your Google Account
                </h3>
                <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.82rem', maxWidth: '340px', margin: '0 auto 16px', lineHeight: 1.45 }}>
                  Sign in to view and 1-tap import all your YouTube Music playlists directly into SonicView.
                </p>
                <button
                  type="button"
                  onClick={handleConnectGoogle}
                  className="sonicview-primary-btn"
                  style={{ margin: '0 auto', padding: '10px 22px', borderRadius: '12px' }}
                >
                  <Globe size={16} /> Connect Google Account & Load Playlists
                </button>
              </div>
            ) : (
              <div>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '10px',
                  background: 'rgba(255,255,255,0.04)',
                  padding: '8px 12px',
                  borderRadius: '12px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                    {currentUser?.avatar ? (
                      <img
                        src={currentUser.avatar}
                        alt={currentUser.name}
                        style={{ width: '28px', height: '28px', borderRadius: '50%', objectFit: 'cover' }}
                      />
                    ) : (
                      <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: 'var(--accent-color)', color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.78rem', fontWeight: 700 }}>
                        {currentUser?.name?.[0] || 'G'}
                      </div>
                    )}
                    <div style={{ fontSize: '0.82rem', fontWeight: 600, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {currentUser?.name || currentUser?.email || 'Google Account'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadGooglePlaylists()}
                    disabled={isLoadingGooglePlaylists}
                    className="sonicview-chip"
                    style={{ padding: '4px 8px', fontSize: '0.75rem', gap: '4px' }}
                    title="Refresh Playlists"
                  >
                    <RefreshCw size={12} className={isLoadingGooglePlaylists ? 'spin-animate' : ''} /> Refresh
                  </button>
                </div>

                {isLoadingGooglePlaylists && (
                  <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'rgba(255,255,255,0.6)', fontSize: '0.85rem' }}>
                    <Loader2 size={24} className="spin-animate" style={{ margin: '0 auto 10px', color: 'var(--accent-color)' }} />
                    <div>Loading playlists from your Google account...</div>
                  </div>
                )}

                {!isLoadingGooglePlaylists && googlePlaylistsError && (
                  <div style={{
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    borderRadius: '12px',
                    padding: '12px',
                    marginBottom: '1rem',
                    fontSize: '0.82rem',
                    color: '#f87171'
                  }}>
                    <div style={{ marginBottom: '6px' }}>{googlePlaylistsError}</div>
                    <button
                      type="button"
                      onClick={handleConnectGoogle}
                      style={{ background: 'none', border: 'none', color: '#fff', textDecoration: 'underline', cursor: 'pointer', padding: 0, fontSize: '0.78rem' }}
                    >
                      Reconnect Google Account
                    </button>
                  </div>
                )}

                {!isLoadingGooglePlaylists && !googlePlaylistsError && (
                  <div>
                    {googlePlaylists.length > 3 && (
                      <div style={{ marginBottom: '8px' }}>
                        <input
                          type="text"
                          placeholder="Filter your playlists..."
                          value={googleSearchFilter}
                          onChange={(e) => setGoogleSearchFilter(e.target.value)}
                          className="sonicview-search-input"
                          style={{
                            width: '100%',
                            background: 'rgba(255,255,255,0.05)',
                            border: '1px solid rgba(255,255,255,0.1)',
                            borderRadius: '10px',
                            padding: '8px 12px',
                            fontSize: '0.82rem',
                            color: '#fff'
                          }}
                        />
                      </div>
                    )}

                    <div
                      ref={googleListRef}
                      onScroll={(e) => {
                        if (!fetchedPreview) savedScrollTopRef.current = e.currentTarget.scrollTop;
                      }}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        maxHeight: '260px',
                        overflowY: 'auto',
                        paddingRight: '4px'
                      }}
                    >
                      {googlePlaylists
                        .filter((pl) => !googleSearchFilter.trim() || pl.title.toLowerCase().includes(googleSearchFilter.toLowerCase()))
                        .map((pl) => {
                          const alreadyImported = isPlaylistImported(pl);
                          const isThisFetching = fetchingPlaylistId === pl.id;
                          const isJustImported = justImportedId === pl.id;
                          return (
                            <div
                              key={pl.id}
                              ref={(el) => {
                                if (el) rowRefs.current.set(pl.id, el);
                                else rowRefs.current.delete(pl.id);
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '12px',
                                padding: '8px 10px',
                                borderRadius: '12px',
                                background: isJustImported ? 'rgba(74, 222, 128, 0.10)' : 'rgba(255,255,255,0.03)',
                                border: isJustImported ? '1px solid rgba(74, 222, 128, 0.55)' : '1px solid rgba(255,255,255,0.06)',
                                transition: 'background 0.3s ease, border-color 0.3s ease'
                              }}
                            >
                              <img
                                src={pl.art || '/music_placeholder.svg'}
                                alt={pl.title}
                                style={{ width: '44px', height: '44px', borderRadius: '8px', objectFit: 'cover' }}
                                onError={(e) => { e.currentTarget.src = '/music_placeholder.svg'; }}
                              />
                              <div style={{ flex: 1, overflow: 'hidden' }}>
                                <div style={{ fontWeight: 600, color: '#fff', fontSize: '0.88rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {pl.title}
                                </div>
                                <div style={{ fontSize: '0.74rem', color: 'rgba(255,255,255,0.5)', marginTop: '2px' }}>
                                  {pl.itemCount} {pl.itemCount === 1 ? 'song' : 'songs'} • {pl.author}
                                </div>
                              </div>
                              {alreadyImported ? (
                                <button
                                  type="button"
                                  disabled
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '6px 12px',
                                    fontSize: '0.78rem',
                                    fontWeight: 600,
                                    borderRadius: '10px',
                                    whiteSpace: 'nowrap',
                                    border: '1px solid rgba(74, 222, 128, 0.4)',
                                    background: 'rgba(74, 222, 128, 0.14)',
                                    color: '#86efac',
                                    cursor: 'default'
                                  }}
                                >
                                  <Check size={12} /> Imported
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleSelectGooglePlaylist(pl)}
                                  disabled={isFetchingPlaylist}
                                  className="sonicview-primary-btn"
                                  style={{ padding: '6px 12px', fontSize: '0.78rem', borderRadius: '10px', whiteSpace: 'nowrap' }}
                                >
                                  {isThisFetching ? <Loader2 size={12} className="spin-animate" /> : 'Import'}
                                </button>
                              )}
                            </div>
                          );
                        })}

                      {googlePlaylists.length === 0 && (
                        <div style={{ padding: '1.5rem', textAlign: 'center', color: 'rgba(255,255,255,0.5)', fontSize: '0.82rem' }}>
                          No playlists found on this Google account. Create a playlist in YouTube Music or paste a link below.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: PASTE PLAYLIST LINK */}
        {importTab === 'link' && !fetchedPreview && (
          <form onSubmit={handleInspectPlaylist} style={{ marginBottom: '1.25rem' }}>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', marginBottom: '6px', textTransform: 'uppercase' }}>
              Playlist URL or ID
            </label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                placeholder="e.g. https://music.youtube.com/playlist?list=PL... or PL..."
                value={importUrl}
                onChange={(e) => {
                  setImportUrl(e.target.value);
                  if (importError) setImportError(null);
                }}
                className="sonicview-search-input"
                style={{
                  flex: 1,
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: '12px',
                  padding: '10px 14px',
                  fontSize: '0.88rem',
                  color: '#fff'
                }}
              />
              <button
                type="submit"
                disabled={isFetchingPlaylist}
                className="sonicview-primary-btn"
                style={{ padding: '10px 18px', borderRadius: '12px', whiteSpace: 'nowrap' }}
              >
                {isFetchingPlaylist ? (
                  <><Loader2 size={16} className="spin-animate" /> Fetching...</>
                ) : (
                  'Inspect'
                )}
              </button>
            </div>
          </form>
        )}

        {/* Error Message */}
        {importError && (
          <div style={{
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            borderRadius: '12px',
            padding: '10px 14px',
            color: '#f87171',
            fontSize: '0.82rem',
            marginBottom: '1rem',
            lineHeight: 1.4
          }}>
            {importError}
          </div>
        )}

        {/* Fetched Preview */}
        {fetchedPreview && (
          <div style={{
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: '16px',
            padding: '14px',
            marginBottom: '1.25rem'
          }}>
            <div style={{ display: 'flex', gap: '14px', alignItems: 'center', marginBottom: '12px' }}>
              <img
                src={fetchedPreview.art || '/music_placeholder.svg'}
                alt={fetchedPreview.title}
                style={{ width: '64px', height: '64px', borderRadius: '10px', objectFit: 'cover' }}
                onError={(e) => { e.currentTarget.src = '/music_placeholder.svg'; }}
              />
              <div style={{ flex: 1, overflow: 'hidden' }}>
                <div style={{ fontWeight: 700, color: '#fff', fontSize: '1rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {fetchedPreview.title}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.6)', marginTop: '2px' }}>
                  {fetchedPreview.item_count || fetchedPreview.tracks?.length} tracks • By {fetchedPreview.author}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFetchedPreview(null)}
                style={{ background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.5)', cursor: 'pointer', padding: '4px' }}
                title="Change Playlist"
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '10px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '0.82rem', color: 'rgba(255,255,255,0.85)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={syncTasteOption}
                  onChange={(e) => setSyncTasteOption(e.target.checked)}
                  style={{ accentColor: 'var(--accent-color)', width: '16px', height: '16px' }}
                />
                <span>⚡ Boost Music DNA & Personalization with these artists</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '0.82rem', color: 'rgba(255,255,255,0.85)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={addToFavsOption}
                  onChange={(e) => setAddToFavsOption(e.target.checked)}
                  style={{ accentColor: '#ff4081', width: '16px', height: '16px' }}
                />
                <span>❤️ Also add all songs to Favorites</span>
              </label>
            </div>

            {isPlaylistImported(fetchedPreview) ? (
              <button
                type="button"
                disabled
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  width: '100%',
                  marginTop: '14px',
                  padding: '12px',
                  borderRadius: '999px',
                  border: '1px solid rgba(74, 222, 128, 0.4)',
                  background: 'rgba(74, 222, 128, 0.14)',
                  color: '#86efac',
                  fontWeight: 700,
                  cursor: 'default'
                }}
              >
                <Check size={16} /> Imported
              </button>
            ) : (
              <button
                type="button"
                onClick={handleConfirmImport}
                className="sonicview-primary-btn"
                style={{ width: '100%', marginTop: '14px', padding: '12px', justifyContent: 'center' }}
              >
                <Check size={16} /> Import {fetchedPreview.tracks?.length} Songs to SonicView
              </button>
            )}
          </div>
        )}

        <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.45)', lineHeight: 1.45, background: 'rgba(255,255,255,0.02)', padding: '10px 12px', borderRadius: '10px' }}>
          <strong>💡 Direct Google Account & Link Sync:</strong>
          <br />
          Connected Google accounts load your personal & private playlists automatically. Any public or unlisted YouTube Music playlist link can also be pasted directly.
        </div>
      </div>
    </div>
  );
}
