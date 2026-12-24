import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  getAllSavedTracks, 
  deleteTrackFromDB, 
  getFavorites, 
  removeFavorite, 
  addFavorite,
  isFavorite,
  getRecentHistory, 
  getListeningStatsSummary,
  clearListeningHistory,
  saveLocalFileTrack,
  getAllLocalTracks,
  deleteLocalTrack,
  getUserPlaylists,
  saveUserPlaylist,
  deleteUserPlaylist,
  addMultipleFavorites,
  syncPlaylistWithTasteProfile
} from './utils/db.js';
import { fetchPlaylistClient } from './utils/ytClient.js';
import { 
  getStoredAccessToken, 
  getStoredUser, 
  hasGoogleAuthSession,
  requestGoogleSignIn, 
  fetchUserGooglePlaylists, 
  fetchGooglePlaylistTracks 
} from './utils/auth.js';
import {
  importLibraryBackup,
  pickAndImportNativeBackup,
  isNativeBackupOpenAvailable,
  formatBackupSummary
} from './utils/settings.js';
import {
  startPlaylistDownload,
  cancelPlaylistDownload,
  getPlaylistDownloadState,
  subscribePlaylistDownload
} from './utils/playlistDownloader.js';
import { 
  Play, 
  Trash2, 
  DownloadCloud,
  Download,
  Music2, 
  ArrowRight, 
  Heart, 
  History, 
  Search, 
  X,
  Sparkles,
  Shuffle,
  FolderOpen,
  Plus,
  ListMusic,
  ArrowLeft,
  Loader2,
  Check,
  CheckCircle2,
  Share2,
  Globe,
  RefreshCw,
  ExternalLink,
  BarChart3,
  Clock,
  Flame,
  Award,
  Headphones,
  Upload
} from 'lucide-react';

function BlobTrackArt({ track }) {
  const [blobUrl, setBlobUrl] = useState(null);

  useEffect(() => {
    if (!track?.imageBlob) {
      setBlobUrl(null);
      return;
    }
    let created = null;
    try {
      created = URL.createObjectURL(track.imageBlob);
      setBlobUrl(created);
    } catch {
      setBlobUrl(null);
    }
    return () => {
      if (created) {
        try { URL.revokeObjectURL(created); } catch {}
      }
    };
  }, [track?.id, track?.imageBlob]);

  const imgUrl = blobUrl || track?.art;
  if (!imgUrl) {
    return (
      <div className="sonicview-list-art-placeholder">
        <Music2 size={22} color="var(--accent-color)" />
      </div>
    );
  }
  return (
    <img
      src={imgUrl}
      alt={track.title}
      className="sonicview-list-art"
      onError={(e) => { e.currentTarget.src = '/music_placeholder.svg'; }}
    />
  );
}

export default function Library({ 
  onPlayTrack, 
  onGoHome, 
  onPlayAll, 
  apiBase = '', 
  onTasteUpdated,
  onPlaylistOpenChange,
  currentPlayingTrack = null,
  isPlaying = false
}) {
  const [activeFilter, setActiveFilter] = useState(() => (
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'downloaded' : 'playlists'
  )); // 'playlists' | 'downloaded' | 'favorites' | 'local' | 'recent' | 'stats'
  const [savedTracks, setSavedTracks] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [recentTracks, setRecentTracks] = useState([]);
  const [localTracks, setLocalTracks] = useState([]);
  const [userPlaylists, setUserPlaylists] = useState([]);
  const [statsSummary, setStatsSummary] = useState(() => getListeningStatsSummary());
  const [selectedPlaylist, setSelectedPlaylist] = useState(null);
  const [isDownloadedMusicOpen, setIsDownloadedMusicOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMessage, setToastMessage] = useState(null);

  // Create Playlist Modal States
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistDesc, setNewPlaylistDesc] = useState('');

  // Live sequential playlist downloader state
  const [plDownloadState, setPlDownloadState] = useState(() => getPlaylistDownloadState());

  useEffect(() => {
    const unsubscribe = subscribePlaylistDownload(setPlDownloadState);
    return unsubscribe;
  }, []);

  const savedTrackIds = useMemo(() => new Set((savedTracks || []).map((t) => t.id)), [savedTracks]);

  const getPlaylistOfflineStats = (pl) => {
    const eligible = (pl?.tracks || []).filter((t) => t && t.id && !t.id.startsWith('local_'));
    const total = eligible.length;
    let downloaded = 0;
    for (const t of eligible) {
      if (savedTrackIds.has(t.id)) downloaded++;
    }
    const isActive = Boolean(plDownloadState.isDownloading && plDownloadState.activePlaylistId === pl?.id);
    const isComplete = total > 0 && downloaded === total;
    return { total, downloaded, isComplete, isActive };
  };

  const downloadedPlaylists = useMemo(() => {
    return (userPlaylists || []).filter((pl) => {
      const stats = getPlaylistOfflineStats(pl);
      return stats.isComplete || stats.isActive;
    });
  }, [userPlaylists, savedTrackIds, plDownloadState.isDownloading, plDownloadState.activePlaylistId]);

  const handleDownloadPlaylist = async (e, pl) => {
    if (e && e.stopPropagation) e.stopPropagation();
    if (!pl) return;
    if (plDownloadState.isDownloading) {
      if (plDownloadState.activePlaylistId === pl.id) {
        cancelPlaylistDownload();
        showToast('Stopping playlist download...');
      } else {
        showToast(`Already downloading "${plDownloadState.activePlaylistTitle}"`);
      }
      return;
    }
    const stats = getPlaylistOfflineStats(pl);
    if (stats.total === 0) {
      showToast('No downloadable songs in this playlist');
      return;
    }
    if (stats.isComplete) {
      showToast(`"${pl.title}" is already downloaded offline`);
      return;
    }
    showToast(`Downloading "${pl.title}" (${stats.total - stats.downloaded} songs)...`);
    const result = await startPlaylistDownload(pl, savedTrackIds);
    const offline = await getAllSavedTracks();
    setSavedTracks(offline || []);
    if (result?.cancelled) {
      showToast(`Download cancelled (${result.completed} saved)`);
    } else if (result?.started) {
      if (result.failed > 0) {
        showToast(`Downloaded ${result.completed} songs (${result.failed} failed)`);
      } else {
        showToast(`Downloaded "${pl.title}" offline!`);
      }
    }
  };

  // Import Playlist Modal States
  const [showImportModal, setShowImportModal] = useState(false);
  const [importTab, setImportTab] = useState('google'); // 'google' | 'link'
  const [importUrl, setImportUrl] = useState('');
  const [isFetchingPlaylist, setIsFetchingPlaylist] = useState(false);
  const [importError, setImportError] = useState(null);
  const [fetchedPreview, setFetchedPreview] = useState(null);
  const [syncTasteOption, setSyncTasteOption] = useState(true);
  const [addToFavsOption, setAddToFavsOption] = useState(false);

  // Google Playlists States
  const [googlePlaylists, setGooglePlaylists] = useState([]);
  const [isLoadingGooglePlaylists, setIsLoadingGooglePlaylists] = useState(false);
  const [googlePlaylistsError, setGooglePlaylistsError] = useState(null);
  const [googleSearchFilter, setGoogleSearchFilter] = useState('');
  const [currentUser, setCurrentUser] = useState(() => getStoredUser());

  useEffect(() => {
    window.__sonicviewChildBack = window.__sonicviewChildBack || {};
    window.__sonicviewChildBack.libraryModal = () => {
      if (showCreateModal) {
        setShowCreateModal(false);
        return true;
      }
      if (showImportModal) {
        setShowImportModal(false);
        return true;
      }
      return false;
    };
    window.__sonicviewChildBack.libraryPlaylist = () => {
      if (selectedPlaylist) {
        setSelectedPlaylist(null);
        return true;
      }
      if (isDownloadedMusicOpen) {
        setIsDownloadedMusicOpen(false);
        return true;
      }
      return false;
    };
    window.__sonicviewChildBack.hasLibraryOpen = () => Boolean(showCreateModal || showImportModal || selectedPlaylist || isDownloadedMusicOpen);
    if (showCreateModal || showImportModal || selectedPlaylist || isDownloadedMusicOpen) {
      window.dispatchEvent(new CustomEvent('sonicview_nav_state'));
    }
    return () => {
      if (window.__sonicviewChildBack) {
        delete window.__sonicviewChildBack.libraryModal;
        delete window.__sonicviewChildBack.libraryPlaylist;
        delete window.__sonicviewChildBack.hasLibraryOpen;
      }
    };
  }, [showCreateModal, showImportModal, selectedPlaylist, isDownloadedMusicOpen]);

  useEffect(() => {
    if (typeof onPlaylistOpenChange !== 'function') return;
    onPlaylistOpenChange(Boolean(selectedPlaylist || isDownloadedMusicOpen));
    return () => {
      onPlaylistOpenChange(false);
    };
  }, [selectedPlaylist, isDownloadedMusicOpen, onPlaylistOpenChange]);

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
    setIsFetchingPlaylist(true);
    setImportError(null);
    setFetchedPreview(null);
    try {
      // 1. Try OAuth token for direct personal access (supports private playlists)
      let tracks = [];
      try {
        tracks = await fetchGooglePlaylistTracks(pl.id);
      } catch (e) {
        console.warn('OAuth track fetch fallback to public/unlisted client:', e);
      }

      // 2. Fallback to backend client parser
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
    }
  };

  const fileInputRef = useRef(null);
  const backupFileInputRef = useRef(null);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3200);
  };

  const handleRestoreBackupClick = async () => {
    if (isNativeBackupOpenAvailable()) {
      try {
        const result = await pickAndImportNativeBackup();
        if (result?.cancelled) return;
        if (result?.ok) {
          await loadAllData();
          if (onTasteUpdated) onTasteUpdated();
          showToast(`Restored ${formatBackupSummary(result.summary)}!`);
        } else {
          showToast(result?.error || 'Could not restore backup file.');
        }
      } catch (err) {
        showToast(err?.message || 'Invalid backup file.');
      }
      return;
    }
    if (backupFileInputRef.current) backupFileInputRef.current.click();
  };

  const handleBackupFileSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const restored = await importLibraryBackup(file);
      await loadAllData();
      if (onTasteUpdated) onTasteUpdated();
      showToast(`Restored ${formatBackupSummary(restored?.summary)}!`);
    } catch (err) {
      showToast(err?.message || 'Invalid backup file.');
    } finally {
      if (backupFileInputRef.current) backupFileInputRef.current.value = '';
    }
  };

  const loadAllData = async () => {
    try {
      const offline = await getAllSavedTracks();
      setSavedTracks(offline || []);
    } catch (err) {
      console.error('Failed to load saved tracks', err);
    }
    setFavorites(getFavorites() || []);
    setRecentTracks(getRecentHistory() || []);
    setUserPlaylists(getUserPlaylists() || []);
    setStatsSummary(getListeningStatsSummary());
    try {
      const local = await getAllLocalTracks();
      setLocalTracks(local || []);
    } catch (err) {
      console.error('Failed to load local tracks', err);
    }
  };

  useEffect(() => {
    loadAllData();
  }, [activeFilter]);

  useEffect(() => {
    const handlePlaylistsUpdated = () => {
      const updated = getUserPlaylists() || [];
      setUserPlaylists(updated);
      setSelectedPlaylist(prev => (prev ? updated.find(p => p.id === prev.id) || prev : null));
    };
    window.addEventListener('sonicview_playlists_updated', handlePlaylistsUpdated);
    const handleFavoritesUpdated = () => setFavorites(getFavorites() || []);
    window.addEventListener('sonicview_favorites_updated', handleFavoritesUpdated);
    const handleBackupRestored = () => { loadAllData(); };
    window.addEventListener('sonicview_backup_restored', handleBackupRestored);
    const handleStatsUpdated = () => setStatsSummary(getListeningStatsSummary());
    window.addEventListener('sonicview_stats_updated', handleStatsUpdated);
    const handleDownloadsUpdated = async () => {
      try {
        const offline = await getAllSavedTracks();
        setSavedTracks(offline || []);
      } catch {}
    };
    window.addEventListener('sonicview_downloads_updated', handleDownloadsUpdated);
    const handleForceDownloaded = async () => {
      setSelectedPlaylist(null);
      setIsDownloadedMusicOpen(false);
      setShowImportModal(false);
      setActiveFilter('downloaded');
      try {
        const offline = await getAllSavedTracks();
        setSavedTracks(offline || []);
      } catch {}
    };
    window.addEventListener('sonicview_force_downloaded_tab', handleForceDownloaded);
    return () => {
      window.removeEventListener('sonicview_playlists_updated', handlePlaylistsUpdated);
      window.removeEventListener('sonicview_favorites_updated', handleFavoritesUpdated);
      window.removeEventListener('sonicview_backup_restored', handleBackupRestored);
      window.removeEventListener('sonicview_stats_updated', handleStatsUpdated);
      window.removeEventListener('sonicview_downloads_updated', handleDownloadsUpdated);
      window.removeEventListener('sonicview_force_downloaded_tab', handleForceDownloaded);
    };
  }, []);

  useEffect(() => {
    const handleOpenImport = () => {
      setShowImportModal(true);
    };
    window.addEventListener('sonicview_open_import_playlist', handleOpenImport);
    return () => window.removeEventListener('sonicview_open_import_playlist', handleOpenImport);
  }, []);

  useEffect(() => {
    if (showImportModal) {
      const token = getStoredAccessToken();
      if ((token || hasGoogleAuthSession()) && googlePlaylists.length === 0) {
        loadGooglePlaylists(token);
      }
    }
  }, [showImportModal]);

  useEffect(() => {
    const handleAuthChange = (e) => {
      setCurrentUser(e.detail || null);
      if (e.detail) {
        const token = getStoredAccessToken();
        if (token || hasGoogleAuthSession()) loadGooglePlaylists(token);
      } else {
        setGooglePlaylists([]);
      }
    };
    window.addEventListener('sonicview_auth_change', handleAuthChange);
    return () => window.removeEventListener('sonicview_auth_change', handleAuthChange);
  }, []);

  const handleFileUpload = async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    for (let i = 0; i < files.length; i++) {
      await saveLocalFileTrack(files[i]);
    }
    const updated = await getAllLocalTracks();
    setLocalTracks(updated || []);
    if (fileInputRef.current) fileInputRef.current.value = '';
    showToast(`Imported ${files.length} device audio file(s)`);
  };

  const handleDeleteLocal = async (e, id) => {
    e.stopPropagation();
    await deleteLocalTrack(id);
    const updated = await getAllLocalTracks();
    setLocalTracks(updated || []);
  };

  const handleDeleteOffline = async (e, id) => {
    e.stopPropagation();
    await deleteTrackFromDB(id);
    const offline = await getAllSavedTracks();
    setSavedTracks(offline || []);
  };

  const handleRemoveFavorite = (e, id) => {
    e.stopPropagation();
    const updated = removeFavorite(id);
    setFavorites(updated);
  };

  const handleClearHistory = (e) => {
    e.stopPropagation();
    clearListeningHistory();
    setRecentTracks([]);
    setStatsSummary(getListeningStatsSummary());
    showToast('Listening history & stats cleared');
  };

  const handleDeletePlaylist = (e, playlistId) => {
    e.stopPropagation();
    const updated = deleteUserPlaylist(playlistId);
    setUserPlaylists(updated);
    if (selectedPlaylist && selectedPlaylist.id === playlistId) {
      setSelectedPlaylist(null);
    }
    showToast('Playlist deleted');
  };

  // Fetch playlist preview from backend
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

  // Confirm and save imported playlist
  const handleConfirmImport = () => {
    if (!fetchedPreview || !fetchedPreview.tracks || fetchedPreview.tracks.length === 0) return;
    
    // 1. Save playlist to local playlists store
    const updatedLists = saveUserPlaylist({
      id: `yt_${fetchedPreview.id || Date.now()}`,
      title: fetchedPreview.title || 'YouTube Playlist',
      description: fetchedPreview.description || '',
      art: fetchedPreview.art || (fetchedPreview.tracks[0]?.art || ''),
      author: fetchedPreview.author || 'YouTube Music',
      tracks: fetchedPreview.tracks
    });
    setUserPlaylists(updatedLists);

    // 2. Optionally sync with taste profile & music DNA
    if (syncTasteOption) {
      syncPlaylistWithTasteProfile(fetchedPreview.tracks);
      if (onTasteUpdated) {
        onTasteUpdated();
      }
    }

    // 3. Optionally add to favorites
    if (addToFavsOption) {
      const updatedFavs = addMultipleFavorites(fetchedPreview.tracks);
      setFavorites(updatedFavs);
    }

    const importedPl = updatedLists.find(p => p.id === `yt_${fetchedPreview.id || Date.now()}`) || updatedLists[0];
    showToast(`Imported "${fetchedPreview.title}" (${fetchedPreview.tracks.length} songs)!`);

    // Reset modal and switch view to this playlist
    setShowImportModal(false);
    setImportUrl('');
    setFetchedPreview(null);
    setActiveFilter('playlists');
    setSelectedPlaylist(importedPl);
  };

  const handleCreatePlaylist = (e) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const title = newPlaylistName.trim();
    if (!title) return;
    const description = newPlaylistDesc.trim();
    const updatedLists = saveUserPlaylist({
      title,
      description,
      author: 'My Library',
      tracks: []
    });
    setUserPlaylists(updatedLists);
    setNewPlaylistName('');
    setNewPlaylistDesc('');
    setShowCreateModal(false);
    setActiveFilter('playlists');
    showToast(`Created playlist "${title}"!`);
  };

  // Determine current active list
  const currentList = useMemo(() => {
    if (selectedPlaylist) return selectedPlaylist.tracks || [];
    if (activeFilter === 'downloaded') return savedTracks;
    if (activeFilter === 'favorites') return favorites;
    if (activeFilter === 'recent') return recentTracks;
    if (activeFilter === 'local') return localTracks;
    return [];
  }, [activeFilter, selectedPlaylist, savedTracks, favorites, recentTracks, localTracks]);

  // Apply in-library search
  const filteredList = useMemo(() => {
    if (!searchQuery.trim()) return currentList;
    const q = searchQuery.toLowerCase().trim();
    return currentList.filter(t => 
      (t.title && t.title.toLowerCase().includes(q)) || 
      (t.artist && t.artist.toLowerCase().includes(q))
    );
  }, [currentList, searchQuery]);

  const savedTracksById = useMemo(() => {
    const map = new Map();
    for (const st of savedTracks || []) {
      if (st?.id) map.set(st.id, st);
    }
    return map;
  }, [savedTracks]);

  const prepareQueueTrack = (track) => {
    if (!track) return track;
    const offlineCopy = savedTracksById.get(track.id);
    const merged = offlineCopy ? { ...track, ...offlineCopy } : track;
    if (merged.nativeAudioUri) {
      return {
        ...merged,
        isOffline: true,
        audioUrl: merged.nativeAudioUri
      };
    }
    if ((merged.isLocal && merged.fileBlob) || merged.audioBlob) {
      return {
        ...merged,
        isOffline: true
      };
    }
    return merged;
  };

  const shouldLockCollectionQueue = Boolean(
    selectedPlaylist ||
    activeFilter === 'downloaded' ||
    activeFilter === 'favorites' ||
    activeFilter === 'local'
  );

  const getCollectionQueueLabel = () => {
    if (selectedPlaylist) return selectedPlaylist.title || 'Playlist';
    if (activeFilter === 'downloaded') return 'Downloaded';
    if (activeFilter === 'favorites') return 'Favorites';
    if (activeFilter === 'local') return 'Device Files';
    if (activeFilter === 'recent') return 'History';
    return 'Playlist Queue';
  };

  const handlePlayCurrentAll = () => {
    if (filteredList.length === 0) return;
    const prepared = filteredList.map(prepareQueueTrack);
    const playOpts = { lockQueue: shouldLockCollectionQueue, queueLabel: getCollectionQueueLabel() };
    if (onPlayAll) {
      onPlayAll(prepared, playOpts);
    } else {
      onPlayTrack(prepared[0], prepared, playOpts);
    }
  };

  const handleShufflePlayCurrent = () => {
    if (filteredList.length === 0) return;
    const shuffled = [...filteredList].sort(() => Math.random() - 0.5).map(prepareQueueTrack);
    const playOpts = { lockQueue: shouldLockCollectionQueue, queueLabel: getCollectionQueueLabel() };
    if (onPlayAll) {
      onPlayAll(shuffled, playOpts);
    } else {
      onPlayTrack(shuffled[0], shuffled, playOpts);
    }
  };

  return (
    <div className="sonicview-screen-container" style={!selectedPlaylist ? { paddingTop: '0.35rem' } : undefined}>
      {/* Toast Notification */}
      {toastMessage && (
        <div style={{
          position: 'fixed',
          top: '20px',
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'rgba(20, 20, 30, 0.95)',
          border: '1px solid var(--accent-color)',
          color: '#fff',
          padding: '10px 20px',
          borderRadius: '30px',
          boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
          zIndex: 3000,
          fontSize: '0.88rem',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          backdropFilter: 'blur(12px)',
          animation: 'fadeIn 0.2s ease-out'
        }}>
          <Sparkles size={16} color="var(--accent-color)" />
          {toastMessage}
        </div>
      )}

      {/* Hidden File Input for Device Audio Scanning */}
      <input 
        ref={fileInputRef} 
        type="file" 
        multiple 
        accept="audio/*,.mp3,.flac,.m4a,.wav,.ogg" 
        style={{ display: 'none' }} 
        onChange={handleFileUpload} 
      />

      {/* Hidden File Input for JSON Backup Restore (web fallback) */}
      <input
        ref={backupFileInputRef}
        type="file"
        accept=".json"
        style={{ display: 'none' }}
        onChange={handleBackupFileSelected}
      />

      {/* Header View: If viewing a single playlist OR Downloaded "Music" subfolder */}
      {selectedPlaylist ? (
        <div style={{ marginBottom: '1.5rem' }}>
          <button 
            onClick={() => setSelectedPlaylist(null)}
            className="sonicview-chip"
            style={{ marginBottom: '1rem', background: 'rgba(255,255,255,0.06)' }}
          >
            <ArrowLeft size={14} /> {activeFilter === 'downloaded' ? 'Back to Downloaded' : 'Back to Playlists'}
          </button>

          <div style={{ display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
            <img 
              src={selectedPlaylist.art || '/music_placeholder.svg'} 
              alt={selectedPlaylist.title}
              style={{
                width: '100px',
                height: '100px',
                borderRadius: '16px',
                objectFit: 'cover',
                boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
                border: '1px solid rgba(255,255,255,0.1)'
              }}
              onError={(e) => { e.currentTarget.src = '/music_placeholder.svg'; }}
            />
            <div style={{ flex: 1, minWidth: '200px' }}>
              <span className="sonicview-shelf-eyebrow" style={{ color: 'var(--accent-color)' }}>PLAYLIST</span>
              <h1 className="sonicview-greeting-title" style={{ fontSize: '1.6rem', margin: '4px 0 0' }}>
                {selectedPlaylist.title}
              </h1>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', marginTop: '1.25rem', flexWrap: 'wrap' }}>
            <button 
              className="sonicview-primary-btn"
              onClick={handlePlayCurrentAll}
              style={{ padding: '8px 18px', fontSize: '0.88rem' }}
            >
              <Play size={15} fill="currentColor" /> Play All
            </button>
            <button 
              className="sonicview-shelf-action-btn"
              onClick={handleShufflePlayCurrent}
              style={{ padding: '8px 16px', fontSize: '0.88rem' }}
            >
              <Shuffle size={14} /> Shuffle
            </button>
            {(() => {
              const st = getPlaylistOfflineStats(selectedPlaylist);
              if (st.total === 0) return null;
              return (
                <button
                  type="button"
                  className="sonicview-shelf-action-btn"
                  onClick={(e) => handleDownloadPlaylist(e, selectedPlaylist)}
                  style={{
                    padding: '8px 16px',
                    fontSize: '0.88rem',
                    ...(st.isComplete ? {
                      borderColor: 'rgba(74, 222, 128, 0.45)',
                      background: 'rgba(74, 222, 128, 0.14)',
                      color: '#86efac'
                    } : st.isActive ? {
                      borderColor: 'var(--accent-color)',
                      background: 'var(--accent-glow-subtle, rgba(255,255,255,0.1))',
                      color: '#fff'
                    } : {})
                  }}
                  title={st.isActive ? 'Cancel download' : st.isComplete ? 'Downloaded offline' : 'Download Playlist'}
                >
                  {st.isActive ? (
                    <>
                      <Loader2 size={14} className="sonicview-spin" />
                      {plDownloadState.isCancelling
                        ? 'Stopping...'
                        : `Downloading ${plDownloadState.completedCount}/${plDownloadState.totalCount}`}
                    </>
                  ) : st.isComplete ? (
                    <>
                      <CheckCircle2 size={14} /> Downloaded
                    </>
                  ) : (
                    <>
                      <DownloadCloud size={14} />
                      {st.downloaded > 0 ? `Download (${st.downloaded}/${st.total})` : 'Download Playlist'}
                    </>
                  )}
                </button>
              );
            })()}
            <button 
              className="sonicview-shelf-action-btn"
              onClick={() => {
                syncPlaylistWithTasteProfile(selectedPlaylist.tracks || []);
                if (onTasteUpdated) onTasteUpdated();
                showToast('Boosted your Music DNA with this playlist!');
              }}
              style={{ padding: '8px 16px', fontSize: '0.88rem', borderColor: 'rgba(255,255,255,0.15)' }}
              title="Teach algorithm your tastes"
            >
              <Sparkles size={14} color="var(--accent-color)" /> Sync DNA
            </button>
            <button 
              className="sonicview-icon-btn-danger"
              onClick={(e) => handleDeletePlaylist(e, selectedPlaylist.id)}
              style={{ marginLeft: 'auto', padding: '8px' }}
              title="Delete Playlist"
            >
              <Trash2 size={16} />
            </button>
          </div>

          {plDownloadState.isDownloading && plDownloadState.activePlaylistId === selectedPlaylist.id && (
            <div style={{ marginTop: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'rgba(255,255,255,0.7)', marginBottom: '5px' }}>
                <span>Downloading song by song ({plDownloadState.completedCount}/{plDownloadState.totalCount})</span>
                <span>{Math.round(plDownloadState.activeTrackProgress || 0)}%</span>
              </div>
              <div style={{ width: '100%', height: '4px', borderRadius: '999px', background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                <div
                  style={{
                    height: '100%',
                    width: `${Math.min(100, Math.round(((plDownloadState.completedCount + (plDownloadState.activeTrackProgress || 0) / 100) / Math.max(1, plDownloadState.totalCount)) * 100))}%`,
                    background: 'var(--accent-color)',
                    transition: 'width 0.25s ease'
                  }}
                />
              </div>
            </div>
          )}
        </div>
      ) : activeFilter === 'downloaded' && isDownloadedMusicOpen ? (
        <div style={{ marginBottom: '1.25rem' }}>
          <button
            onClick={() => setIsDownloadedMusicOpen(false)}
            className="sonicview-chip"
            style={{ marginBottom: '1rem', background: 'rgba(255,255,255,0.06)' }}
          >
            <ArrowLeft size={14} /> Back to Downloaded
          </button>

          <div style={{ display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
            <div
              style={{
                width: '84px',
                height: '84px',
                borderRadius: '18px',
                background: 'linear-gradient(135deg, rgba(255,255,255,0.12), rgba(255,255,255,0.03))',
                border: '1px solid var(--accent-color)',
                boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <FolderOpen size={34} color="var(--accent-color)" />
            </div>
            <div style={{ flex: 1, minWidth: '180px' }}>
              <span className="sonicview-shelf-eyebrow" style={{ color: 'var(--accent-color)' }}>DOWNLOADED FOLDER</span>
              <h1 className="sonicview-greeting-title" style={{ fontSize: '1.6rem', margin: '4px 0 2px' }}>
                Music
              </h1>
              <div style={{ fontSize: '0.82rem', color: 'rgba(255,255,255,0.55)' }}>
                {savedTracks.length} {savedTracks.length === 1 ? 'song' : 'songs'} available offline
              </div>
            </div>
          </div>

          {filteredList.length > 0 && (
            <div style={{ display: 'flex', gap: '10px', marginTop: '1.15rem', flexWrap: 'wrap' }}>
              <button
                className="sonicview-primary-btn"
                onClick={handlePlayCurrentAll}
                style={{ padding: '8px 18px', fontSize: '0.88rem' }}
              >
                <Play size={15} fill="currentColor" /> Play All
              </button>
              <button
                className="sonicview-shelf-action-btn"
                onClick={handleShufflePlayCurrent}
                style={{ padding: '8px 16px', fontSize: '0.88rem' }}
              >
                <Shuffle size={14} /> Shuffle
              </button>
            </div>
          )}
        </div>
      ) : (
        /* Standard SonicView Library Header (title lives in top bar) */
        <div
          className="sonicview-header"
          style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '10px', margin: '0 0 0.75rem' }}
        >
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {activeFilter === 'playlists' && (
              <button
                className="sonicview-shelf-action-btn"
                onClick={() => {
                  setNewPlaylistName('');
                  setNewPlaylistDesc('');
                  setShowCreateModal(true);
                }}
                style={{ background: 'var(--accent-color)', borderColor: 'var(--accent-color)', color: 'var(--accent-contrast, #ffffff)' }}
              >
                <Plus size={14} /> Create Playlist
              </button>
            )}

            <button 
              className="sonicview-shelf-action-btn"
              onClick={() => setShowImportModal(true)}
              style={{ background: 'rgba(255, 255, 255, 0.10)', borderColor: 'rgba(255, 255, 255, 0.65)', color: '#ffffff' }}
            >
              <Plus size={14} /> Import YouTube
            </button>

            {activeFilter === 'local' && (
              <button 
                className="sonicview-shelf-action-btn"
                onClick={() => fileInputRef.current && fileInputRef.current.click()}
                style={{ background: 'var(--accent-color)', color: 'var(--accent-contrast, #fff)', border: 'none' }}
              >
                <Plus size={14} /> Import Music
              </button>
            )}
          </div>
        </div>
      )}

      {/* SonicView Filter Chips (Hidden when viewing inside a specific playlist or Music subfolder) */}
      {!selectedPlaylist && !(activeFilter === 'downloaded' && isDownloadedMusicOpen) && (
        <div className="sonicview-chips-row">
          <button 
            className={`sonicview-chip ${activeFilter === 'playlists' ? 'active' : ''}`}
            onClick={() => { setIsDownloadedMusicOpen(false); setActiveFilter('playlists'); }}
          >
            <ListMusic size={14} /> Playlists ({userPlaylists.length})
          </button>
          <button 
            className={`sonicview-chip ${activeFilter === 'downloaded' ? 'active' : ''}`}
            onClick={() => { setIsDownloadedMusicOpen(false); setActiveFilter('downloaded'); }}
          >
            <DownloadCloud size={14} /> Downloaded ({savedTracks.length})
          </button>
          <button 
            className={`sonicview-chip ${activeFilter === 'favorites' ? 'active' : ''}`}
            onClick={() => { setIsDownloadedMusicOpen(false); setActiveFilter('favorites'); }}
          >
            <Heart size={14} fill={activeFilter === 'favorites' ? 'currentColor' : 'none'} /> Favorites ({favorites.length})
          </button>
          <button 
            className={`sonicview-chip ${activeFilter === 'local' ? 'active' : ''}`}
            onClick={() => { setIsDownloadedMusicOpen(false); setActiveFilter('local'); }}
          >
            <FolderOpen size={14} /> Device Files ({localTracks.length})
          </button>
          <button 
            className={`sonicview-chip ${activeFilter === 'recent' ? 'active' : ''}`}
            onClick={() => { setIsDownloadedMusicOpen(false); setActiveFilter('recent'); }}
          >
            <History size={14} /> History ({recentTracks.length})
          </button>
          <button 
            className={`sonicview-chip ${activeFilter === 'stats' ? 'active' : ''}`}
            onClick={() => { setIsDownloadedMusicOpen(false); setActiveFilter('stats'); }}
          >
            <BarChart3 size={14} /> Stats
          </button>
        </div>
      )}

      {/* In-Library Search Filter */}
      {currentList.length > 3 && !(activeFilter === 'downloaded' && !isDownloadedMusicOpen && !selectedPlaylist) && (
        <div className="sonicview-search-bar-wrap" style={{ marginBottom: '1.25rem', padding: '8px 14px' }}>
          <Search size={16} color="rgba(255, 255, 255, 0.45)" />
          <input 
            type="text"
            placeholder={selectedPlaylist ? `Search in ${selectedPlaylist.title}...` : (activeFilter === 'downloaded' && isDownloadedMusicOpen) ? 'Search in downloaded Music...' : `Filter ${activeFilter}...`}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="sonicview-search-input"
            style={{ fontSize: '0.9rem' }}
          />
          {searchQuery && (
            <button 
              type="button" 
              onClick={() => setSearchQuery('')}
              style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer' }}
            >
              <X size={15} />
            </button>
          )}
        </div>
      )}

      {/* In-Section Play All Row (Favorites only; Playlist & Music subfolder render their own Play All) */}
      {!selectedPlaylist && activeFilter === 'favorites' && filteredList.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '0.85rem' }}>
          <button 
            className="sonicview-primary-btn"
            onClick={handlePlayCurrentAll}
            style={{ padding: '8px 18px', fontSize: '0.88rem' }}
          >
            <Play size={15} fill="currentColor" /> Play All
          </button>
        </div>
      )}

      {/* History Action Row */}
      {activeFilter === 'recent' && !selectedPlaylist && recentTracks.length > 0 && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.75rem' }}>
          <button 
            onClick={handleClearHistory}
            className="sonicview-chip"
            style={{ fontSize: '0.75rem', padding: '4px 10px', color: '#ff6b6b', borderColor: 'rgba(255,107,107,0.3)' }}
          >
            <Trash2 size={12} /> Clear History
          </button>
        </div>
      )}

      {/* PLAYLISTS TAB VIEW: List of Saved Playlists */}
      {activeFilter === 'playlists' && !selectedPlaylist && (
        <div>
          {userPlaylists.length === 0 ? (
            <div className="sonicview-empty-state">
              <div className="sonicview-empty-icon-box">
                <ListMusic size={40} color="var(--accent-color)" />
              </div>
              <h2 style={{ color: '#fff', fontSize: '1.3rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                No Playlists Yet
              </h2>
              <p style={{ color: 'rgba(255, 255, 255, 0.55)', fontSize: '0.95rem', maxWidth: '340px', margin: '0 auto 1.5rem' }}>
                Import your YouTube Music Liked Songs, mixes, or public playlists to stream anytime and teach your SonicView algorithm!
              </p>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  className="sonicview-primary-btn"
                  onClick={() => {
                    setNewPlaylistName('');
                    setNewPlaylistDesc('');
                    setShowCreateModal(true);
                  }}
                >
                  <Plus size={18} /> Create Playlist
                </button>
                <button 
                  className="sonicview-shelf-action-btn" 
                  onClick={() => setShowImportModal(true)}
                  style={{ background: 'rgba(255, 255, 255, 0.10)', borderColor: 'rgba(255, 255, 255, 0.65)', color: '#ffffff', padding: '10px 18px' }}
                >
                  <Plus size={16} /> Import YouTube Playlist
                </button>
                <button
                  className="sonicview-shelf-action-btn"
                  onClick={handleRestoreBackupClick}
                  style={{ background: 'rgba(16, 185, 129, 0.14)', borderColor: 'rgba(16, 185, 129, 0.4)', color: '#34d399', padding: '10px 18px' }}
                >
                  <Upload size={16} /> Restore Backup (.json)
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '14px' }}>
              {userPlaylists.map((pl) => (
                <div 
                  key={pl.id}
                  onClick={() => setSelectedPlaylist(pl)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '14px',
                    padding: '12px',
                    borderRadius: '16px',
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.06)',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.07)';
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.14)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.03)';
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.06)';
                  }}
                >
                  <img 
                    src={pl.art || '/music_placeholder.svg'} 
                    alt={pl.title}
                    style={{
                      width: '64px',
                      height: '64px',
                      borderRadius: '12px',
                      objectFit: 'cover'
                    }}
                    onError={(e) => { e.currentTarget.src = '/music_placeholder.svg'; }}
                  />
                  <div style={{ flex: 1, overflow: 'hidden' }}>
                    <div style={{ fontWeight: 700, color: '#fff', fontSize: '0.95rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {pl.title}
                    </div>
                    {(() => {
                      const st = getPlaylistOfflineStats(pl);
                      return (
                        <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.5)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                          <span>{pl.tracks?.length || pl.trackCount || 0} songs • {pl.author || 'YouTube'}</span>
                          {st.isActive && (
                            <span style={{ color: 'var(--accent-color)', fontWeight: 700 }}>
                              • {plDownloadState.completedCount}/{plDownloadState.totalCount}
                            </span>
                          )}
                          {!st.isActive && st.isComplete && (
                            <span style={{ color: '#4ade80', fontWeight: 700 }}>
                              • Downloaded
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  {(() => {
                    const st = getPlaylistOfflineStats(pl);
                    if (st.total === 0) return null;
                    return (
                      <button
                        type="button"
                        onClick={(e) => handleDownloadPlaylist(e, pl)}
                        title={st.isActive ? 'Cancel download' : st.isComplete ? 'Downloaded offline' : 'Download Playlist'}
                        style={{
                          width: '34px',
                          height: '34px',
                          borderRadius: '50%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          cursor: 'pointer',
                          border: st.isComplete
                            ? '1px solid rgba(74, 222, 128, 0.45)'
                            : st.isActive
                              ? '1px solid var(--accent-color)'
                              : '1px solid rgba(255, 255, 255, 0.14)',
                          background: st.isComplete
                            ? 'rgba(74, 222, 128, 0.14)'
                            : 'rgba(255, 255, 255, 0.06)',
                          color: st.isComplete ? '#4ade80' : '#ffffff'
                        }}
                      >
                        {st.isActive ? (
                          <Loader2 size={15} className="sonicview-spin" />
                        ) : st.isComplete ? (
                          <CheckCircle2 size={15} />
                        ) : (
                          <Download size={15} />
                        )}
                      </button>
                    );
                  })()}
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      if (pl.tracks && pl.tracks.length > 0) {
                        const preparedPl = pl.tracks.map(prepareQueueTrack);
                        const plOpts = { lockQueue: true, queueLabel: pl.title || 'Playlist' };
                        if (onPlayAll) onPlayAll(preparedPl, plOpts);
                        else onPlayTrack(preparedPl[0], preparedPl, plOpts);
                      }
                    }}
                    className="sonicview-mini-play-btn"
                    title="Play Playlist"
                  >
                    <Play size={14} fill="currentColor" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ON-DEVICE LISTENING STATS DASHBOARD */}
      {activeFilter === 'stats' && !selectedPlaylist && (() => {
        const formatListeningDuration = (secs) => {
          const s = Math.max(0, Math.round(secs || 0));
          const hrs = Math.floor(s / 3600);
          const mins = Math.floor((s % 3600) / 60);
          if (hrs > 0) return `${hrs}h ${mins}m`;
          if (mins > 0) return `${mins}m`;
          return `${s}s`;
        };
        const maxDaySec = Math.max(60, ...statsSummary.last7Days.map(d => d.seconds || 0));

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', paddingBottom: '2rem' }}>
            {/* Summary KPI Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '12px' }}>
              <div style={{ padding: '16px', borderRadius: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent-color)', fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <Clock size={14} /> Listen Time
                </div>
                <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#fff', marginTop: '6px' }}>
                  {formatListeningDuration(statsSummary.totalSeconds)}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.5)', marginTop: '2px' }}>
                  Today: {formatListeningDuration(statsSummary.todaySeconds)}
                </div>
              </div>

              <div style={{ padding: '16px', borderRadius: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#38bdf8', fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <Headphones size={14} /> Plays
                </div>
                <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#fff', marginTop: '6px' }}>
                  {statsSummary.totalPlays}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.5)', marginTop: '2px' }}>
                  {statsSummary.completionRate !== null ? `${statsSummary.completionRate}% completion rate` : `${statsSummary.completions} completed`}
                </div>
              </div>

              <div style={{ padding: '16px', borderRadius: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#fb923c', fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <Flame size={14} /> Streak
                </div>
                <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#fff', marginTop: '6px' }}>
                  {statsSummary.streakDays} {statsSummary.streakDays === 1 ? 'day' : 'days'}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.5)', marginTop: '2px' }}>
                  Peak: {statsSummary.peakHourLabel}
                </div>
              </div>

              <div style={{ padding: '16px', borderRadius: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#c084fc', fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <Award size={14} /> Vibe
                </div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#fff', marginTop: '10px' }}>
                  {statsSummary.listenerVibe}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.5)', marginTop: '4px' }}>
                  {statsSummary.topArtists.length} artists tracked
                </div>
              </div>
            </div>

            {/* 7-Day Activity Chart */}
            <div style={{ padding: '18px', borderRadius: '18px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <span style={{ fontSize: '0.92rem', fontWeight: 700, color: '#fff' }}>Last 7 Days Activity</span>
                <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Minutes per day</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '10px', height: '110px', paddingTop: '12px' }}>
                {statsSummary.last7Days.map((day) => {
                  const pct = day.seconds > 0 ? Math.max(10, Math.round((day.seconds / maxDaySec) * 100)) : 4;
                  const minsLabel = day.seconds >= 60 ? `${Math.round(day.seconds / 60)}m` : (day.seconds > 0 ? `${day.seconds}s` : '');
                  return (
                    <div key={day.key} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: '6px' }}>
                      <span style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.55)', minHeight: '14px' }}>{minsLabel}</span>
                      <div
                        title={`${day.label}: ${formatListeningDuration(day.seconds)}`}
                        style={{
                          width: '100%',
                          maxWidth: '34px',
                          height: `${pct}%`,
                          borderRadius: '8px 8px 4px 4px',
                          background: day.seconds > 0 ? 'var(--accent-color)' : 'rgba(255,255,255,0.08)',
                          opacity: day.seconds > 0 ? 0.92 : 0.6,
                          transition: 'height 0.35s ease'
                        }}
                      />
                      <span style={{ fontSize: '0.72rem', color: day.label === 'Today' ? '#fff' : 'rgba(255,255,255,0.5)', fontWeight: day.label === 'Today' ? 700 : 500 }}>
                        {day.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Top Artists */}
            {statsSummary.topArtists.length > 0 && (
              <div style={{ padding: '18px', borderRadius: '18px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#fff', marginBottom: '12px' }}>Top Artists</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '10px' }}>
                  {statsSummary.topArtists.map((artist, idx) => (
                    <div key={artist.name} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)' }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'rgba(255,255,255,0.45)', width: '18px' }}>#{idx + 1}</span>
                      <img
                        src={artist.art || '/music_placeholder.svg'}
                        alt={artist.name}
                        style={{ width: '42px', height: '42px', borderRadius: '50%', objectFit: 'cover' }}
                        onError={(e) => { e.currentTarget.src = '/music_placeholder.svg'; }}
                      />
                      <div style={{ flex: 1, overflow: 'hidden' }}>
                        <div style={{ fontWeight: 700, color: '#fff', fontSize: '0.88rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{artist.name}</div>
                        <div style={{ fontSize: '0.74rem', color: 'rgba(255,255,255,0.5)' }}>
                          {artist.count} {artist.count === 1 ? 'play' : 'plays'}{artist.completions > 0 ? ` • ${artist.completions} full` : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Most Played Songs */}
            {statsSummary.topTracks.length > 0 && (
              <div style={{ padding: '18px', borderRadius: '18px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#fff', marginBottom: '12px' }}>Most Played Songs</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {statsSummary.topTracks.map((track, idx) => (
                    <div
                      key={track.id}
                      onClick={() => onPlayTrack(track)}
                      style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '8px 10px', borderRadius: '12px', background: 'rgba(255,255,255,0.025)', cursor: 'pointer' }}
                    >
                      <span style={{ fontSize: '0.8rem', fontWeight: 800, color: idx === 0 ? 'var(--accent-color)' : 'rgba(255,255,255,0.45)', width: '22px' }}>#{idx + 1}</span>
                      <img
                        src={track.art || '/music_placeholder.svg'}
                        alt={track.title}
                        style={{ width: '44px', height: '44px', borderRadius: '10px', objectFit: 'cover' }}
                        onError={(e) => { e.currentTarget.src = '/music_placeholder.svg'; }}
                      />
                      <div style={{ flex: 1, overflow: 'hidden' }}>
                        <div style={{ fontWeight: 600, color: '#fff', fontSize: '0.9rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{track.title}</div>
                        <div style={{ fontSize: '0.76rem', color: 'rgba(255,255,255,0.5)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {track.artist} • {track.playCount || 1} {(track.playCount || 1) === 1 ? 'play' : 'plays'}{track.seconds > 0 ? ` • ${formatListeningDuration(track.seconds)}` : ''}
                        </div>
                      </div>
                      <Play size={15} fill="currentColor" color="rgba(255,255,255,0.75)" />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                onClick={handleClearHistory}
                className="sonicview-chip"
                style={{ fontSize: '0.75rem', padding: '5px 12px', color: '#ff6b6b', borderColor: 'rgba(255,107,107,0.3)' }}
              >
                <Trash2 size={12} /> Reset On-Device Stats
              </button>
            </div>
          </div>
        );
      })()}

      {/* DOWNLOADED ROOT OVERVIEW: "Music" Folder + Downloaded Playlists */}
      {activeFilter === 'downloaded' && !selectedPlaylist && !isDownloadedMusicOpen && (
        (savedTracks.length === 0 && downloadedPlaylists.length === 0) ? (
          <div className="sonicview-empty-state">
            <div className="sonicview-empty-icon-box">
              <DownloadCloud size={40} color="var(--accent-color)" />
            </div>
            <h2 style={{ color: '#fff', fontSize: '1.3rem', fontWeight: 700, marginBottom: '0.5rem' }}>
              No Offline Music Yet
            </h2>
            <p style={{ color: 'rgba(255, 255, 255, 0.55)', fontSize: '0.95rem', maxWidth: '320px', margin: '0 auto 1.5rem' }}>
              Tap the download icon on any song or playlist to save it for offline listening without internet.
            </p>
            {onGoHome && (
              <button className="sonicview-primary-btn" onClick={onGoHome}>
                Explore Music <ArrowRight size={18} />
              </button>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* "Music" Subfolder for all single/downloaded tracks */}
            <div>
              <div style={{ fontSize: '0.74rem', fontWeight: 800, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.5)', marginBottom: '10px', textTransform: 'uppercase' }}>
                Folders
              </div>
              <div
                onClick={() => setIsDownloadedMusicOpen(true)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  padding: '12px 14px',
                  borderRadius: '16px',
                  background: 'rgba(255, 255, 255, 0.045)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  cursor: 'pointer'
                }}
              >
                <div
                  style={{
                    width: '54px',
                    height: '54px',
                    borderRadius: '14px',
                    background: 'rgba(255, 255, 255, 0.06)',
                    border: '1px solid var(--accent-color)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}
                >
                  <FolderOpen size={24} color="var(--accent-color)" />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: '#fff', fontSize: '1rem' }}>
                    Music
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.55)', marginTop: '2px' }}>
                    {savedTracks.length} {savedTracks.length === 1 ? 'song' : 'songs'} • Downloaded Audio
                  </div>
                </div>
                {savedTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePlayCurrentAll();
                    }}
                    className="sonicview-mini-play-btn"
                    title="Play all downloaded music"
                  >
                    <Play size={14} fill="currentColor" />
                  </button>
                )}
              </div>
            </div>

            {/* Downloaded Playlists alongside Music subfolder */}
            {downloadedPlaylists.length > 0 && (
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.5)', marginBottom: '10px', textTransform: 'uppercase' }}>
                  Downloaded Playlists
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px' }}>
                  {downloadedPlaylists.map((pl) => {
                    const st = getPlaylistOfflineStats(pl);
                    return (
                      <div
                        key={`dl-pl-${pl.id}`}
                        onClick={() => setSelectedPlaylist(pl)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '12px',
                          padding: '10px 12px',
                          borderRadius: '14px',
                          background: 'rgba(255, 255, 255, 0.04)',
                          border: st.isActive ? '1px solid var(--accent-color)' : '1px solid rgba(74, 222, 128, 0.28)',
                          cursor: 'pointer'
                        }}
                      >
                        <img
                          src={pl.art || '/music_placeholder.svg'}
                          alt={pl.title}
                          style={{ width: '50px', height: '50px', borderRadius: '10px', objectFit: 'cover', flexShrink: 0 }}
                          onError={(e) => { e.currentTarget.src = '/music_placeholder.svg'; }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, color: '#fff', fontSize: '0.9rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {pl.title}
                          </div>
                          <div style={{ fontSize: '0.74rem', color: st.isActive ? 'var(--accent-color)' : '#4ade80', fontWeight: 600, marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            {st.isActive ? (
                              <>
                                <Loader2 size={11} className="sonicview-spin" />
                                Downloading {plDownloadState.completedCount}/{plDownloadState.totalCount}
                              </>
                            ) : (
                              <>
                                <CheckCircle2 size={11} />
                                Offline • {st.downloaded} songs
                              </>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (pl.tracks && pl.tracks.length > 0) {
                              const preparedPl = pl.tracks.map(prepareQueueTrack);
                              const plOpts = { lockQueue: true, queueLabel: pl.title || 'Playlist' };
                              if (onPlayAll) onPlayAll(preparedPl, plOpts);
                              else onPlayTrack(preparedPl[0], preparedPl, plOpts);
                            }
                          }}
                          className="sonicview-mini-play-btn"
                          title="Play Downloaded Playlist"
                        >
                          <Play size={14} fill="currentColor" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )
      )}

      {/* TRACKS LIST VIEW (For Downloaded "Music" subfolder, Favorites, Local, Recent, or Active Playlist) */}
      {(((activeFilter !== 'playlists' && activeFilter !== 'stats' && activeFilter !== 'downloaded') || (activeFilter === 'downloaded' && isDownloadedMusicOpen)) || selectedPlaylist) && (
        filteredList.length === 0 ? (
          <div className="sonicview-empty-state">
            {activeFilter === 'downloaded' && (
              <>
                <div className="sonicview-empty-icon-box">
                  <DownloadCloud size={40} color="var(--accent-color)" />
                </div>
                <h2 style={{ color: '#fff', fontSize: '1.3rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  No Offline Music Yet
                </h2>
                <p style={{ color: 'rgba(255, 255, 255, 0.55)', fontSize: '0.95rem', maxWidth: '320px', margin: '0 auto 1.5rem' }}>
                  Tap the download icon on any song to save it for offline listening without internet.
                </p>
              </>
            )}

            {activeFilter === 'favorites' && (
              <>
                <div className="sonicview-empty-icon-box">
                  <Heart size={40} color="#ff4081" />
                </div>
                <h2 style={{ color: '#fff', fontSize: '1.3rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  No Liked Songs Yet
                </h2>
                <p style={{ color: 'rgba(255, 255, 255, 0.55)', fontSize: '0.95rem', maxWidth: '320px', margin: '0 auto 1.5rem' }}>
                  Tap the heart icon on any song you love to add it to your favorite collection.
                </p>
              </>
            )}

            {activeFilter === 'recent' && (
              <>
                <div className="sonicview-empty-icon-box">
                  <History size={40} color="var(--accent-color)" />
                </div>
                <h2 style={{ color: '#fff', fontSize: '1.3rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  No Listening History
                </h2>
                <p style={{ color: 'rgba(255, 255, 255, 0.55)', fontSize: '0.95rem', maxWidth: '320px', margin: '0 auto 1.5rem' }}>
                  Songs you stream will automatically appear here so you can easily replay your favorites.
                </p>
              </>
            )}

            {activeFilter === 'local' && (
              <>
                <div className="sonicview-empty-icon-box">
                  <FolderOpen size={40} color="var(--accent-color)" />
                </div>
                <h2 style={{ color: '#fff', fontSize: '1.3rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  No Local Audio Files
                </h2>
                <p style={{ color: 'rgba(255, 255, 255, 0.55)', fontSize: '0.95rem', maxWidth: '320px', margin: '0 auto 1.5rem' }}>
                  Import your MP3, FLAC, WAV, and M4A audio files from device storage to play them directly.
                </p>
                <button 
                  className="sonicview-primary-btn" 
                  onClick={() => fileInputRef.current && fileInputRef.current.click()}
                >
                  <Plus size={18} /> Select Files from Device
                </button>
              </>
            )}

            {selectedPlaylist && (
              <>
                <div className="sonicview-empty-icon-box">
                  <ListMusic size={40} color="var(--accent-color)" />
                </div>
                <h2 style={{ color: '#fff', fontSize: '1.3rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  No Songs in This Playlist
                </h2>
              </>
            )}

            {onGoHome && (
              <button className="sonicview-primary-btn" onClick={onGoHome}>
                Explore Music <ArrowRight size={18} />
              </button>
            )}
          </div>
        ) : (
          <div className="sonicview-list-view">
            {filteredList.map((track, idx) => {
              const isFav = isFavorite(track.id);
              const isActive = Boolean(currentPlayingTrack?.id && currentPlayingTrack.id === track.id);

              return (
                <div 
                  key={track.id || idx}
                  onClick={() => {
                    if (shouldLockCollectionQueue) {
                      const preparedQueue = filteredList.map(prepareQueueTrack);
                      const clickedTrack = preparedQueue[idx] || prepareQueueTrack(track);
                      onPlayTrack(clickedTrack, preparedQueue, {
                        lockQueue: true,
                        queueLabel: getCollectionQueueLabel()
                      });
                    } else {
                      onPlayTrack(prepareQueueTrack(track));
                    }
                  }}
                  className={`sonicview-list-item ${isActive ? 'active' : ''}`}
                >
                  <div className="sonicview-list-art-box">
                    <BlobTrackArt track={track} />
                    <div className="sonicview-list-play-overlay">
                      <Play size={16} fill="white" />
                    </div>
                  </div>

                  <div className="sonicview-list-info">
                    <div className="sonicview-list-title">{track.title}</div>
                    <div className="sonicview-list-artist">
                      <span>{track.artist}</span>
                      {activeFilter === 'downloaded' && !selectedPlaylist && (
                        <CheckCircle2 size={13} color="#4ade80" style={{ flexShrink: 0 }} title="Downloaded" />
                      )}
                      {selectedPlaylist && (() => {
                        const isPlDlActive = plDownloadState.isDownloading && plDownloadState.activePlaylistId === selectedPlaylist.id;
                        const isThisDownloading = isPlDlActive && plDownloadState.activeTrackId === track.id;
                        const isThisQueued = isPlDlActive && plDownloadState.queuedTrackIds.includes(track.id);
                        const isThisFailed = isPlDlActive && plDownloadState.failedTrackIds.includes(track.id);
                        const isSavedOffline = savedTrackIds.has(track.id);
                        if (isThisDownloading) {
                          return (
                            <span className="sonicview-badge-mini" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'var(--accent-glow-subtle, rgba(255,255,255,0.12))', color: '#fff' }}>
                              <Loader2 size={10} className="sonicview-spin" /> {Math.round(plDownloadState.activeTrackProgress || 0)}%
                            </span>
                          );
                        }
                        if (isThisQueued) {
                          return <span className="sonicview-badge-mini" style={{ opacity: 0.7 }}>QUEUED</span>;
                        }
                        if (isThisFailed) {
                          return <span className="sonicview-badge-mini" style={{ background: 'rgba(239,68,68,0.18)', color: '#f87171' }}>FAILED</span>;
                        }
                        if (isSavedOffline) {
                          return (
                            <CheckCircle2 size={13} color="#4ade80" style={{ flexShrink: 0 }} title="Downloaded" />
                          );
                        }
                        return null;
                      })()}
                      {activeFilter === 'local' && (
                        <span className="sonicview-badge-mini" style={{ background: 'rgba(56, 189, 248, 0.2)', color: '#38bdf8' }}>DEVICE</span>
                      )}
                      {activeFilter === 'recent' && track.playCount > 1 && (
                        <span className="sonicview-badge-mini">{track.playCount} plays</span>
                      )}
                      {track.duration && (
                        <>
                          <span>•</span>
                          <span>{track.duration}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {isActive && isPlaying && (
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: '16px', padding: '0 4px', flexShrink: 0 }} aria-label="Playing">
                      <span className="sound-bar" style={{ width: '3px' }} />
                      <span className="sound-bar" style={{ width: '3px' }} />
                      <span className="sound-bar" style={{ width: '3px' }} />
                    </div>
                  )}

                  {activeFilter === 'downloaded' && (
                    <button 
                      onClick={(e) => handleDeleteOffline(e, track.id)}
                      className="sonicview-icon-btn-danger"
                      title="Delete offline copy"
                    >
                      <Trash2 size={17} />
                    </button>
                  )}

                  {activeFilter === 'local' && (
                    <button 
                      onClick={(e) => handleDeleteLocal(e, track.id)}
                      className="sonicview-icon-btn-danger"
                      title="Remove local file"
                    >
                      <Trash2 size={17} />
                    </button>
                  )}

                  {activeFilter === 'favorites' && (
                    <button 
                      onClick={(e) => handleRemoveFavorite(e, track.id)}
                      className="sonicview-icon-btn-danger"
                      title="Remove from Favorites"
                      style={{ color: '#ff4081' }}
                    >
                      <Heart size={17} fill="#ff4081" />
                    </button>
                  )}

                  {(selectedPlaylist || activeFilter === 'recent') && (
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isFav) {
                          removeFavorite(track.id);
                          setFavorites(getFavorites());
                        } else {
                          addFavorite(track);
                          setFavorites(getFavorites());
                          showToast('Added to Favorites');
                        }
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: isFav ? '#ff4081' : 'rgba(255,255,255,0.4)',
                        cursor: 'pointer',
                        padding: '6px'
                      }}
                      title={isFav ? 'Liked' : 'Like Song'}
                    >
                      <Heart size={16} fill={isFav ? '#ff4081' : 'none'} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {/* ========================================================
          IMPORT YOUTUBE PLAYLIST & LIKED MUSIC MODAL
          ======================================================== */}
      {showImportModal && (
        <div className="sonicview-modal-backdrop" onClick={() => setShowImportModal(false)}>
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
                onClick={() => setShowImportModal(false)}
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
                    {/* Account Header */}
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

                    {/* Loading State */}
                    {isLoadingGooglePlaylists && (
                      <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'rgba(255,255,255,0.6)', fontSize: '0.85rem' }}>
                        <Loader2 size={24} className="spin-animate" style={{ margin: '0 auto 10px', color: 'var(--accent-color)' }} />
                        <div>Loading playlists from your Google account...</div>
                      </div>
                    )}

                    {/* Error State */}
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

                    {/* Loaded Playlists List */}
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

                        <div style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                          maxHeight: '260px',
                          overflowY: 'auto',
                          paddingRight: '4px'
                        }}>
                          {googlePlaylists
                            .filter(pl => !googleSearchFilter.trim() || pl.title.toLowerCase().includes(googleSearchFilter.toLowerCase()))
                            .map(pl => (
                              <div
                                key={pl.id}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '12px',
                                  padding: '8px 10px',
                                  borderRadius: '12px',
                                  background: 'rgba(255,255,255,0.03)',
                                  border: '1px solid rgba(255,255,255,0.06)',
                                  transition: 'background 0.2s ease'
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
                                <button
                                  type="button"
                                  onClick={() => handleSelectGooglePlaylist(pl)}
                                  disabled={isFetchingPlaylist}
                                  className="sonicview-primary-btn"
                                  style={{ padding: '6px 12px', fontSize: '0.78rem', borderRadius: '10px', whiteSpace: 'nowrap' }}
                                >
                                  {isFetchingPlaylist ? <Loader2 size={12} className="spin-animate" /> : 'Import'}
                                </button>
                              </div>
                            ))}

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

                {/* Option Toggles */}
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

                {/* Confirm Import Button */}
                <button 
                  onClick={handleConfirmImport}
                  className="sonicview-primary-btn"
                  style={{ width: '100%', marginTop: '14px', padding: '12px', justifyContent: 'center' }}
                >
                  <Check size={16} /> Import {fetchedPreview.tracks?.length} Songs to SonicView
                </button>
              </div>
            )}

            {/* Tip / Guidance */}
            <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.45)', lineHeight: 1.45, background: 'rgba(255,255,255,0.02)', padding: '10px 12px', borderRadius: '10px' }}>
              <strong>💡 Direct Google Account & Link Sync:</strong>
              <br />
              Connected Google accounts load your personal & private playlists automatically. Any public or unlisted YouTube Music playlist link can also be pasted directly.
            </div>
          </div>
        </div>
      )}

      {/* CREATE PLAYLIST MODAL */}
      {showCreateModal && (
        <div
          onClick={() => setShowCreateModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.72)',
            backdropFilter: 'blur(10px)',
            zIndex: 4000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '400px',
              background: '#14141e',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              borderRadius: '20px',
              padding: '1.25rem',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.7)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: '#fff' }}>
                  Create Playlist
                </h2>
                <p style={{ margin: '3px 0 0', fontSize: '0.78rem', color: 'rgba(255,255,255,0.55)' }}>
                  Start a new custom playlist in your Library
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  border: 'none',
                  color: '#fff',
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
                title="Close"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreatePlaylist} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 600, color: 'rgba(255,255,255,0.75)', marginBottom: '6px' }}>
                  Playlist Name
                </label>
                <input
                  type="text"
                  autoFocus
                  maxLength={80}
                  placeholder="e.g. Late Night Drives"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: '1px solid rgba(255,255,255,0.16)',
                    background: 'rgba(255,255,255,0.06)',
                    color: '#fff',
                    fontSize: '0.9rem',
                    outline: 'none'
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 600, color: 'rgba(255,255,255,0.75)', marginBottom: '6px' }}>
                  Description (optional)
                </label>
                <input
                  type="text"
                  maxLength={160}
                  placeholder="Add a short note..."
                  value={newPlaylistDesc}
                  onChange={(e) => setNewPlaylistDesc(e.target.value)}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: '1px solid rgba(255,255,255,0.12)',
                    background: 'rgba(255,255,255,0.04)',
                    color: '#fff',
                    fontSize: '0.86rem',
                    outline: 'none'
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '4px' }}>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="sonicview-chip"
                  style={{ padding: '8px 14px', fontSize: '0.84rem' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newPlaylistName.trim()}
                  className="sonicview-primary-btn"
                  style={{
                    padding: '8px 16px',
                    fontSize: '0.84rem',
                    borderRadius: '999px',
                    opacity: newPlaylistName.trim() ? 1 : 0.5
                  }}
                >
                  <Plus size={15} /> Create
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
