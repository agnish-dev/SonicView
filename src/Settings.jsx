import { useState, useRef, useEffect } from 'react';
import { 
  Bell,
  Moon,
  Sun,
  Palette,
  Sliders, 
  Globe, 
  Mic2, 
  HardDrive, 
  Info, 
  Check,
  Trash2, 
  Download, 
  Upload, 
  Share2,
  Sparkles, 
  RotateCcw,
  ShieldCheck,
  LogOut,
  CheckCircle2
} from 'lucide-react';
import { 
  ACCENT_COLORS,
  DOWNLOAD_NETWORK_OPTIONS,
  normalizeDownloadNetwork,
  VIDEO_QUALITY_OPTIONS,
  normalizeVideoQuality,
  REGION_OPTIONS, 
  DEFAULT_STREAM_CACHE_MB,
  clampStreamCacheLimitMb,
  formatCacheMb,
  formatBytesCompact,
  buildBackupPayload,
  restoreBackupPayloadAsync,
  exportLibraryBackup, 
  importLibraryBackup,
  pickAndImportNativeBackup,
  isNativeBackupOpenAvailable,
  isNativeBackupShareAvailable,
  shareLibraryBackup,
  formatBackupSummary
} from './utils/settings.js';
import { 
  getStoredUser, 
  signOutGoogle, 
  canUseGoogleDriveBackup,
  backupToGoogleDrive,
  restoreFromGoogleDrive
} from './utils/auth.js';
import {
  getAdaptiveStatsSummary,
  resetAdaptiveEngineData,
} from './advancedRec/engine.js';
import GoogleAuthModal from './components/GoogleAuthModal.jsx';
import {
  getInstalledAppInfo,
  checkOfficialUpdate,
  startNativeApkUpdate
} from './utils/updater.js';

export default function Settings({ 
  settings, 
  onUpdateSetting, 
  onOpenEqualizer, 
  onClearHistory, 
  onRefreshData 
}) {
  const [toastMessage, setToastMessage] = useState(null);
  const [currentUser, setCurrentUser] = useState(() => getStoredUser());
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [installedInfo] = useState(() => getInstalledAppInfo());
  const [updateCheckState, setUpdateCheckState] = useState({ status: 'idle', info: null, error: null });
  const [nativeUpdateStatus, setNativeUpdateStatus] = useState(null);
  const [driveSyncBusy, setDriveSyncBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [lastBackupStatus, setLastBackupStatus] = useState(null);
  const [advRecStats, setAdvRecStats] = useState(null);
  const [advRecBusy, setAdvRecBusy] = useState(false);
  const [notifStatus, setNotifStatus] = useState(() => {
    try {
      if (typeof window !== 'undefined' && typeof window.AndroidAudio?.getNotificationStatus === 'function') {
        return JSON.parse(window.AndroidAudio.getNotificationStatus());
      }
    } catch {
      // Ignore bridge read failures
    }
    return { permissionGranted: true, systemEnabled: true };
  });

  useEffect(() => {
    const refreshNotifStatus = () => {
      try {
        if (typeof window !== 'undefined' && typeof window.AndroidAudio?.getNotificationStatus === 'function') {
          setNotifStatus(JSON.parse(window.AndroidAudio.getNotificationStatus()));
        }
      } catch {
        // Ignore bridge read failures
      }
    };
    window.addEventListener('focus', refreshNotifStatus);
    document.addEventListener('visibilitychange', refreshNotifStatus);
    return () => {
      window.removeEventListener('focus', refreshNotifStatus);
      document.removeEventListener('visibilitychange', refreshNotifStatus);
    };
  }, []);

  const handleToggleNotifications = () => {
    const next = !settings.notificationsEnabled;
    onUpdateSetting('notificationsEnabled', next);
    if (next) {
      if (typeof window !== 'undefined' && typeof window.AndroidAudio?.requestNotificationPermission === 'function') {
        try {
          window.AndroidAudio.requestNotificationPermission();
        } catch {
          // Ignore permission request failure
        }
        setTimeout(() => {
          try {
            if (typeof window.AndroidAudio?.getNotificationStatus === 'function') {
              setNotifStatus(JSON.parse(window.AndroidAudio.getNotificationStatus()));
            }
          } catch {
            // Ignore bridge read failure
          }
        }, 600);
      }
      showToast('Notifications enabled');
    } else {
      showToast('Notifications turned off');
    }
  };

  const handleSendTestNotification = () => {
    if (typeof window !== 'undefined' && typeof window.AndroidAudio?.sendTestNotification === 'function') {
      try {
        const res = JSON.parse(window.AndroidAudio.sendTestNotification());
        if (res?.ok) {
          showToast('Test notification sent');
        } else if (res?.reason === 'permission_denied' || res?.reason === 'system_disabled') {
          showToast('Allow notifications in Android Settings');
          setNotifStatus((prev) => ({ ...prev, permissionGranted: res.reason !== 'permission_denied', systemEnabled: res.reason !== 'system_disabled' }));
        } else {
          showToast('Could not send notification');
        }
      } catch {
        showToast('Could not send notification');
      }
    } else {
      showToast('Local notifications work in the Android app');
    }
  };
  const [cacheUsageBytes, setCacheUsageBytes] = useState(() => {
    try {
      if (window.AndroidAudio && typeof window.AndroidAudio.getStreamCacheUsageBytes === 'function') {
        const bytes = Number(window.AndroidAudio.getStreamCacheUsageBytes());
        return Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
      }
    } catch {
      // Ignore unavailable native bridge
    }
    return null;
  });
  const [cacheLimitDraftMb, setCacheLimitDraftMb] = useState(() => {
    try {
      if (window.AndroidAudio && typeof window.AndroidAudio.getStreamCacheLimitMb === 'function') {
        return clampStreamCacheLimitMb(window.AndroidAudio.getStreamCacheLimitMb());
      }
    } catch {
      // Ignore unavailable native bridge
    }
    return clampStreamCacheLimitMb(settings.streamCacheLimitMb ?? DEFAULT_STREAM_CACHE_MB);
  });
  const lastCommittedCacheMbRef = useRef(cacheLimitDraftMb);
  const fileInputRef = useRef(null);

  const hasNativeCacheApi = () => {
    try {
      return Boolean(window.AndroidAudio && typeof window.AndroidAudio.setStreamCacheLimitMb === 'function');
    } catch {
      return false;
    }
  };

  useEffect(() => {
    let active = true;
    if (!settings.advancedRecommendationEngine) {
      return () => { active = false; };
    }
    getAdaptiveStatsSummary()
      .then((s) => {
        if (active) setAdvRecStats(s);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [settings.advancedRecommendationEngine]);

  // Piecewise-linear mapping (0..100 slider -> 100 MB .. 10 GB) so both small MB and large GB values are easy to pick.
  const cacheMbToSlider = (mb) => {
    const v = clampStreamCacheLimitMb(mb);
    if (v <= 500) return ((v - 100) / (500 - 100)) * 25;
    if (v <= 1024) return 25 + ((v - 500) / (1024 - 500)) * 25;
    if (v <= 4096) return 50 + ((v - 1024) / (4096 - 1024)) * 25;
    return 75 + ((v - 4096) / (10240 - 4096)) * 25;
  };

  const sliderToCacheMb = (pos) => {
    const p = Math.max(0, Math.min(100, Number(pos) || 0));
    if (p <= 25) {
      const raw = 100 + (p / 25) * (500 - 100);
      return clampStreamCacheLimitMb(Math.round(raw / 25) * 25);
    }
    if (p <= 50) {
      const raw = 500 + ((p - 25) / 25) * (1024 - 500);
      return raw >= 990 ? 1024 : clampStreamCacheLimitMb(Math.round(raw / 50) * 50);
    }
    if (p <= 75) {
      const raw = 1024 + ((p - 50) / 25) * (4096 - 1024);
      return clampStreamCacheLimitMb(Math.round(raw / 256) * 256);
    }
    const raw = 4096 + ((p - 75) / 25) * (10240 - 4096);
    return clampStreamCacheLimitMb(Math.round(raw / 512) * 512);
  };

  const refreshCacheStats = () => {
    try {
      if (window.AndroidAudio && typeof window.AndroidAudio.getStreamCacheUsageBytes === 'function') {
        const bytes = Number(window.AndroidAudio.getStreamCacheUsageBytes());
        setCacheUsageBytes(Number.isFinite(bytes) ? Math.max(0, bytes) : 0);
      }
      if (window.AndroidAudio && typeof window.AndroidAudio.getStreamCacheLimitMb === 'function') {
        const nativeLimit = clampStreamCacheLimitMb(window.AndroidAudio.getStreamCacheLimitMb());
        setCacheLimitDraftMb(nativeLimit);
        lastCommittedCacheMbRef.current = nativeLimit;
      }
    } catch {
      // Ignore unavailable native bridge
    }
  };

  const commitCacheLimit = (mb) => {
    const clamped = clampStreamCacheLimitMb(mb);
    setCacheLimitDraftMb(clamped);
    if (lastCommittedCacheMbRef.current === clamped) return;
    lastCommittedCacheMbRef.current = clamped;
    onUpdateSetting('streamCacheLimitMb', clamped);
    showToast(`Streaming cache limit set to ${formatCacheMb(clamped)}`);
    setTimeout(refreshCacheStats, 450);
  };

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  useEffect(() => {
    window.__sonicviewChildBack = window.__sonicviewChildBack || {};
    window.__sonicviewChildBack.settingsAuth = () => {
      if (showAuthModal) {
        setShowAuthModal(false);
        return true;
      }
      return false;
    };
    window.__sonicviewChildBack.hasSettingsOpen = () => Boolean(showAuthModal);
    if (showAuthModal) {
      window.dispatchEvent(new CustomEvent('sonicview_nav_state'));
    }
    return () => {
      if (window.__sonicviewChildBack) {
        delete window.__sonicviewChildBack.settingsAuth;
        delete window.__sonicviewChildBack.hasSettingsOpen;
      }
    };
  }, [showAuthModal]);

  useEffect(() => {
    const handleAuthChange = (e) => {
      setCurrentUser(e.detail);
    };
    window.addEventListener('sonicview_auth_change', handleAuthChange);
    const handleNativeUpdate = (e) => {
      setNativeUpdateStatus(e.detail || null);
    };
    window.addEventListener('sonicview_native_update', handleNativeUpdate);
    return () => {
      window.removeEventListener('sonicview_auth_change', handleAuthChange);
      window.removeEventListener('sonicview_native_update', handleNativeUpdate);
    };
  }, []);

  const handleCheckUpdates = async () => {
    setUpdateCheckState({ status: 'checking', info: null, error: null });
    try {
      const info = await checkOfficialUpdate({ force: true });
      setUpdateCheckState({ status: info.hasUpdate ? 'available' : 'latest', info, error: null });
      if (!info.hasUpdate) {
        showToast(`You're on the latest version (v${info.currentVersion})`);
      }
    } catch (err) {
      setUpdateCheckState({ status: 'error', info: null, error: err?.message || 'Could not reach GitHub.' });
      showToast('Could not check for updates right now.');
    }
  };

  const handleInstallOfficialUpdate = () => {
    const apkUrl = updateCheckState.info?.apkUrl;
    if (!apkUrl) return;
    const sha256 = updateCheckState.info?.sha256 || '';
    if (!startNativeApkUpdate(apkUrl, sha256)) {
      window.open(apkUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleSignOut = () => {
    signOutGoogle();
    setCurrentUser(null);
    showToast('Signed out of Google account.');
    if (onRefreshData) onRefreshData();
  };

  const handleGoogleSignInClick = () => {
    setShowAuthModal(true);
  };

  const handleClearCache = async () => {
    try {
      const freedBytes = typeof cacheUsageBytes === 'number' ? cacheUsageBytes : null;
      if (window.AndroidAudio && typeof window.AndroidAudio.clearStreamCache === 'function') {
        window.AndroidAudio.clearStreamCache();
      }
      localStorage.removeItem('sonicview_cached_feed');
      localStorage.removeItem('sonicview_cached_feed_v2');
      localStorage.removeItem('sonicview_cached_feed_v3');
      localStorage.removeItem('sonicview_cached_feed_v4');
      if ('caches' in window) {
        const cacheKeys = await caches.keys();
        await Promise.all(cacheKeys.map(k => caches.delete(k)));
      }
      setTimeout(refreshCacheStats, 500);
      showToast(
        freedBytes !== null
          ? `Streaming audio cache cleared! (${formatBytesCompact(freedBytes)} freed)`
          : 'Audio & network cache cleared!'
      );
    } catch {
      showToast('Cache cleared!');
    }
  };

  const handleExportBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      const result = await exportLibraryBackup();
      if (result?.cancelled) {
        return;
      }
      if (result?.ok) {
        const summary = formatBackupSummary(result.counts);
        setLastBackupStatus({
          type: 'export',
          fileName: result.fileName,
          location: result.location,
          counts: result.counts,
          jsonString: result.jsonString,
          message: `Saved ${summary} to ${result.location}`
        });
        showToast(`Backup saved: ${result.location}`);
      } else {
        setLastBackupStatus({
          type: 'error',
          message: result?.error || 'Export failed. Please try again.'
        });
        showToast(result?.error || 'Export failed.');
      }
    } catch (err) {
      const msg = err?.message || 'Export failed.';
      setLastBackupStatus({ type: 'error', message: msg });
      showToast(msg);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportButtonClick = async () => {
    if (backupBusy) return;
    if (isNativeBackupOpenAvailable()) {
      setBackupBusy(true);
      try {
        const result = await pickAndImportNativeBackup();
        if (result?.cancelled) return;
        if (result?.ok) {
          const summary = formatBackupSummary(result.summary);
          setLastBackupStatus({
            type: 'import',
            fileName: result.fileName,
            message: `Restored ${summary}`
          });
          showToast(`Restored ${summary}!`);
          if (onRefreshData) onRefreshData();
        } else {
          setLastBackupStatus({
            type: 'error',
            message: result?.error || 'Could not import backup file.'
          });
          showToast(result?.error || 'Import failed.');
        }
      } catch (err) {
        const msg = err?.message || 'Invalid backup file.';
        setLastBackupStatus({ type: 'error', message: msg });
        showToast(msg);
      } finally {
        setBackupBusy(false);
      }
      return;
    }
    if (fileInputRef.current) fileInputRef.current.click();
  };

  const handleFileImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupBusy(true);
    try {
      const restored = await importLibraryBackup(file);
      const summary = formatBackupSummary(restored?.summary);
      setLastBackupStatus({
        type: 'import',
        fileName: file.name,
        message: `Restored ${summary}`
      });
      showToast(`Restored ${summary}!`);
      if (onRefreshData) onRefreshData();
    } catch (err) {
      const msg = err?.message || 'Invalid backup file.';
      setLastBackupStatus({ type: 'error', message: msg });
      showToast(msg);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
      setBackupBusy(false);
    }
  };

  const handleDriveBackup = async () => {
    if (driveSyncBusy) return;
    setDriveSyncBusy(true);
    try {
      await backupToGoogleDrive(buildBackupPayload());
      showToast('Backed up library & Music DNA to Google Drive!');
    } catch (err) {
      showToast(err?.message || 'Google Drive backup failed.');
    } finally {
      setDriveSyncBusy(false);
    }
  };

  const handleDriveRestore = async () => {
    if (driveSyncBusy) return;
    setDriveSyncBusy(true);
    try {
      const payload = await restoreFromGoogleDrive();
      const restored = await restoreBackupPayloadAsync(payload);
      showToast(`Restored ${formatBackupSummary(restored?.summary)} from Google Drive!`);
      if (onRefreshData) onRefreshData();
    } catch (err) {
      showToast(err?.message || 'Google Drive restore failed.');
    } finally {
      setDriveSyncBusy(false);
    }
  };

  return (
    <div className="sonicview-screen-container" style={{ paddingTop: '0.55rem', paddingBottom: '24px' }}>
      {/* Toast Alert */}
      {toastMessage && (
        <div className="sonicview-toast">
          <span className="sonicview-toast-text">{toastMessage}</span>
        </div>
      )}

      {/* Hidden File Input for Backup Import */}
      <input 
        ref={fileInputRef} 
        type="file" 
        accept=".json" 
        style={{ display: 'none' }} 
        onChange={handleFileImport} 
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem', maxWidth: '720px' }}>

        {/* ========================================================
            0. GOOGLE ACCOUNT & CLOUD IDENTITY (HIGH SECURITY)
            ======================================================== */}
        <div className="sonicview-settings-group">
          <div className="sonicview-settings-group-header">
            <ShieldCheck size={18} color="#10b981" />
            <h3>Google Account & Identity</h3>
          </div>

          <div className="sonicview-settings-card">
            {currentUser ? (
              <div>
                {/* Active Account Info Card */}
                <div className="sonicview-account-card" style={{ marginBottom: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div style={{ position: 'relative' }}>
                      <img 
                        src={currentUser.avatar || '/dna.png'} 
                        alt={currentUser.name} 
                        style={{ width: '48px', height: '48px', borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--accent-color)' }}
                        onError={(e) => { e.currentTarget.src = '/dna.png'; }}
                      />
                      <span style={{ 
                        position: 'absolute', 
                        bottom: 0, 
                        right: 0, 
                        width: '13px', 
                        height: '13px', 
                        borderRadius: '50%', 
                        background: '#10b981', 
                        border: '2px solid #14141e' 
                      }} />
                    </div>
                    <div>
                      <div style={{ fontSize: '1rem', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {currentUser.name}
                        <CheckCircle2 size={14} color="#10b981" />
                      </div>
                    </div>
                  </div>

                  <button 
                    onClick={handleSignOut}
                    className="sonicview-chip"
                    style={{ color: '#ff6b6b', borderColor: 'rgba(255,107,107,0.3)', background: 'rgba(255,107,107,0.08)', padding: '6px 14px' }}
                    title="Sign Out of Google"
                  >
                    <LogOut size={13} /> Sign Out
                  </button>
                </div>

                {/* Storage & Sync Status */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: '12px', marginBottom: '1rem' }}>
                  <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.7)' }}>
                    {currentUser.authProvider === 'ytmusic_native'
                      ? 'YouTube Music'
                      : 'Google identity active (use Drive or JSON backup below to sync devices)'}
                  </div>
                  <span className="sonicview-badge-mini" style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}>
                    Connected
                  </span>
                </div>
              </div>
            ) : (
              <div>
                {/* Guest State & Call to Action */}
                <div style={{ marginBottom: '1.25rem' }}>
                  <div style={{ fontSize: '0.95rem', fontWeight: 600, color: '#fff', marginBottom: '4px' }}>
                    Sign in to SonicView
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'rgba(255, 255, 255, 0.6)', lineHeight: 1.5 }}>
                    Connect with your Google account to sync your playlists, favorites, and listening DNA across all devices.
                  </div>
                </div>

                {/* Sign-in Buttons */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <button 
                    className="sonicview-google-btn"
                    onClick={handleGoogleSignInClick}
                    title="Sign in with Google Account"
                  >
                    <svg viewBox="0 0 24 24" width="18" height="18">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                    </svg>
                    <span>Sign in to Google</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ========================================================
            1. APPEARANCE (ACCENT GLOW COLOR & VISUALIZER)
            ======================================================== */}
        <div className="sonicview-settings-group">
          <div className="sonicview-settings-group-header">
            <Palette size={18} color="var(--accent-color)" />
            <h3>Appearance</h3>
          </div>

          <div className="sonicview-settings-card">
            {/* Dark Mode / Light Mode Toggle */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                paddingBottom: '14px',
                marginBottom: '14px',
                borderBottom: '1px solid var(--border-color)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                <span
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '50%',
                    background: settings.theme === 'light' ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.10)',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {settings.theme === 'light' ? (
                    <Sun size={16} color="var(--accent-color)" />
                  ) : (
                    <Moon size={16} color="var(--accent-color)" />
                  )}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-main)', lineHeight: 1.25 }}>
                    Dark Mode
                  </div>
                  <div
                    style={{
                      fontSize: '0.74rem',
                      color: 'var(--text-muted)',
                      lineHeight: 1.35,
                      marginTop: '2px',
                    }}
                  >
                    {settings.theme === 'light'
                      ? 'Light mode is active — toggle on for AMOLED dark mode'
                      : 'AMOLED dark mode is active — toggle off for light mode'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={settings.theme !== 'light'}
                aria-label="Toggle Dark Mode"
                onClick={() => {
                  const nextTheme = settings.theme === 'light' ? 'amoled' : 'light';
                  onUpdateSetting('theme', nextTheme);
                  showToast(nextTheme === 'light' ? 'Switched to Light Mode' : 'Switched to Dark Mode');
                }}
                style={{
                  position: 'relative',
                  width: '44px',
                  height: '24px',
                  borderRadius: '999px',
                  background: settings.theme !== 'light' ? 'var(--accent-color)' : 'rgba(15, 23, 42, 0.18)',
                  border: settings.theme !== 'light'
                    ? '1px solid var(--accent-color)'
                    : '1px solid rgba(15, 23, 42, 0.22)',
                  padding: 0,
                  cursor: 'pointer',
                  flexShrink: 0,
                  transition: 'all 0.22s ease',
                  boxShadow: settings.theme !== 'light' ? '0 0 12px var(--accent-glow)' : 'none',
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    top: '2px',
                    left: settings.theme !== 'light' ? '22px' : '2px',
                    width: '18px',
                    height: '18px',
                    borderRadius: '50%',
                    background: settings.theme !== 'light' ? 'var(--accent-contrast, #000000)' : '#ffffff',
                    boxShadow: '0 1px 4px rgba(0,0,0,0.35)',
                    transition: 'left 0.22s cubic-bezier(0.2, 0, 0, 1)',
                  }}
                />
              </button>
            </div>

            {/* Accent Color Picker */}
            <div>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--text-muted)', display: 'block', marginBottom: '12px' }}>
                ACCENT GLOW COLOR
              </span>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {ACCENT_COLORS.map((accent, idx) => {
                  const isSelected = (settings.accentColor || '').toLowerCase() === accent.hex.toLowerCase();
                  const isWhiteSwatch = accent.hex.toLowerCase() === '#ffffff';
                  const isLast = idx === ACCENT_COLORS.length - 1;
                  const activateColor = () => {
                    onUpdateSetting('accentColor', accent.hex);
                    showToast(`Accent glow changed to ${accent.label}`);
                  };
                  return (
                    <div
                      key={accent.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        paddingBottom: isLast ? 0 : '12px',
                        marginBottom: isLast ? 0 : '12px',
                        borderBottom: isLast ? 'none' : '1px solid rgba(255,255,255,0.06)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                        <span
                          style={{
                            width: '34px',
                            height: '34px',
                            borderRadius: '50%',
                            background: accent.hex,
                            border: isSelected
                              ? (isWhiteSwatch ? '2px solid #27272a' : '2px solid #ffffff')
                              : (settings.theme === 'light' ? '1.5px solid rgba(15,23,42,0.22)' : '1.5px solid rgba(255,255,255,0.22)'),
                            boxShadow: isSelected
                              ? (isWhiteSwatch
                                  ? (settings.theme === 'light'
                                      ? '0 0 0 1.5px rgba(15,23,42,0.18), 0 0 12px rgba(15,23,42,0.18)'
                                      : '0 0 0 1.5px #ffffff, 0 0 16px rgba(255,255,255,0.6)')
                                  : `0 0 16px ${accent.hex}aa`)
                              : '0 2px 6px rgba(0,0,0,0.35)',
                            flexShrink: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            transition: 'all 0.2s ease',
                          }}
                        >
                          {isSelected && (
                            <Check
                              size={15}
                              color={accent.contrast || (isWhiteSwatch ? '#000000' : '#ffffff')}
                              strokeWidth={3}
                            />
                          )}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff', lineHeight: 1.25 }}>
                            {accent.label}
                          </div>
                          <div
                            style={{
                              fontSize: '0.74rem',
                              color: 'rgba(255,255,255,0.52)',
                              lineHeight: 1.35,
                              marginTop: '2px',
                            }}
                          >
                            {accent.desc}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={isSelected}
                        aria-label={`Activate ${accent.label}`}
                        onClick={activateColor}
                        style={{
                          position: 'relative',
                          width: '44px',
                          height: '24px',
                          borderRadius: '999px',
                          background: isSelected
                            ? (isWhiteSwatch && settings.theme === 'light' ? '#111827' : accent.hex)
                            : 'rgba(255,255,255,0.14)',
                          border: isSelected
                            ? (isWhiteSwatch
                                ? (settings.theme === 'light' ? '1px solid #111827' : '1px solid rgba(255,255,255,0.9)')
                                : `1px solid ${accent.hex}`)
                            : '1px solid rgba(255,255,255,0.16)',
                          padding: 0,
                          cursor: 'pointer',
                          flexShrink: 0,
                          transition: 'all 0.22s ease',
                          boxShadow: isSelected
                            ? (isWhiteSwatch && settings.theme === 'light'
                                ? '0 0 12px rgba(15,23,42,0.25)'
                                : `0 0 12px ${accent.glow || 'rgba(255,255,255,0.35)'}`)
                            : 'none',
                        }}
                      >
                        <span
                          style={{
                            position: 'absolute',
                            top: '2px',
                            left: isSelected ? '22px' : '2px',
                            width: '18px',
                            height: '18px',
                            borderRadius: '50%',
                            background: isSelected && isWhiteSwatch && settings.theme !== 'light' ? '#111114' : '#ffffff',
                            boxShadow: '0 1px 4px rgba(0,0,0,0.4)',
                            transition: 'left 0.22s cubic-bezier(0.2, 0, 0, 1)',
                          }}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================
            2. AUDIO ENGINE & DSP
            ======================================================== */}
        <div className="sonicview-settings-group">
          <div className="sonicview-settings-group-header">
            <Sliders size={18} color="var(--accent-color)" />
            <h3>Audio Engine & DSP</h3>
          </div>

          <div className="sonicview-settings-card">
            {/* Equalizer Quick Launch */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>10-Band Studio Equalizer</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Adjust frequency bands, Bass Boost & 3D Spatializer</div>
              </div>
              <button 
                onClick={onOpenEqualizer}
                className="sonicview-shelf-action-btn"
                style={{ background: 'var(--accent-color)', color: 'var(--accent-contrast, #fff)', border: 'none' }}
              >
                <Sliders size={14} /> Open EQ
              </button>
            </div>

            {/* Audio Quality */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Streaming Audio Quality</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Select streaming bitrate (Data Saver, Good, or High)</div>
              </div>
              <select
                value={settings.audioQuality === 'lossless' ? 'high' : (settings.audioQuality || 'high')}
                onChange={(e) => onUpdateSetting('audioQuality', e.target.value)}
                className="sonicview-quality-select"
              >
                <option value="low">Data Saver (96k)</option>
                <option value="normal">Good (160k AAC)</option>
                <option value="high">High (Up to 320k)</option>
              </select>
            </div>

            {/* Download Network (Mobile Android App Only — Hidden on Desktop & Mobile Browsers) */}
            {typeof window !== 'undefined' && Boolean(window.AndroidAudio) && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                <div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Download Network</div>
                  <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>
                    {(DOWNLOAD_NETWORK_OPTIONS.find(o => o.id === normalizeDownloadNetwork(settings.downloadNetwork)) || DOWNLOAD_NETWORK_OPTIONS[0]).desc}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  {DOWNLOAD_NETWORK_OPTIONS.map(opt => {
                    const active = normalizeDownloadNetwork(settings.downloadNetwork) === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onUpdateSetting('downloadNetwork', opt.id);
                          showToast(`Downloads set to ${opt.label}`);
                        }}
                        className={`sonicview-chip ${active ? 'active' : ''}`}
                        style={{ fontSize: '0.76rem', padding: '5px 12px', fontWeight: 700 }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Video Playback Quality */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Video Playback Quality</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>
                  {(VIDEO_QUALITY_OPTIONS.find(o => o.id === normalizeVideoQuality(settings.videoQuality)) || VIDEO_QUALITY_OPTIONS[1]).desc}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                {VIDEO_QUALITY_OPTIONS.map(opt => {
                  const active = normalizeVideoQuality(settings.videoQuality) === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onUpdateSetting('videoQuality', opt.id);
                        showToast(`Video quality set to ${opt.label}`);
                      }}
                      className={`sonicview-chip ${active ? 'active' : ''}`}
                      style={{ fontSize: '0.76rem', padding: '5px 12px', fontWeight: 700 }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Crossfade */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Audio Crossfade</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Smooth volume fade between consecutive songs</div>
              </div>
              <select
                value={settings.crossfade ?? 4}
                onChange={(e) => onUpdateSetting('crossfade', Number(e.target.value))}
                className="sonicview-quality-select"
              >
                <option value="0">Off (Instant Cut)</option>
                <option value="2">2 Seconds</option>
                <option value="4">4 Seconds (Smooth)</option>
                <option value="6">6 Seconds</option>
                <option value="8">8 Seconds</option>
                <option value="12">12 Seconds (DJ Mix)</option>
              </select>
            </div>

            {/* Loudness Normalization */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Loudness Normalization</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Prevents volume spikes across different tracks (-14 LUFS)</div>
              </div>
              <button
                onClick={() => onUpdateSetting('loudnessNormalization', !settings.loudnessNormalization)}
                className={`sonicview-chip ${settings.loudnessNormalization ? 'active' : ''}`}
                style={{ fontSize: '0.75rem', padding: '4px 12px' }}
              >
                {settings.loudnessNormalization ? 'ENABLED' : 'OFF'}
              </button>
            </div>
          </div>
        </div>

        {/* ========================================================
            3. REGION & CURATION
            ======================================================== */}
        <div className="sonicview-settings-group">
          <div className="sonicview-settings-group-header">
            <Globe size={18} color="var(--accent-color)" />
            <h3>Content & Region</h3>
          </div>

          <div className="sonicview-settings-card">
            {/* Region / Country */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Charts & Regional Music</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Affects Home feed and trending songs</div>
              </div>
              <select
                value={settings.region || 'English'}
                onChange={(e) => onUpdateSetting('region', e.target.value)}
                className="sonicview-quality-select"
              >
                {REGION_OPTIONS.map(opt => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>

            {/* Continuous Autoplay */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Continuous Radio Autoplay</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Automatically queues similar songs when your queue ends</div>
              </div>
              <button
                onClick={() => onUpdateSetting('continuousAutoplay', !settings.continuousAutoplay)}
                className={`sonicview-chip ${settings.continuousAutoplay ? 'active' : ''}`}
                style={{ fontSize: '0.75rem', padding: '4px 12px' }}
              >
                {settings.continuousAutoplay ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* Search Suggestions */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Instant Search Suggestions</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Shows live query suggestions while typing in Search</div>
              </div>
              <button
                onClick={() => onUpdateSetting('searchSuggestions', !settings.searchSuggestions)}
                className={`sonicview-chip ${settings.searchSuggestions ? 'active' : ''}`}
                style={{ fontSize: '0.75rem', padding: '4px 12px' }}
              >
                {settings.searchSuggestions ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        </div>

        {/* ========================================================
            3B. ADVANCED RECOMMENDATION ENGINE (ISOLATED MODULE)
            ======================================================== */}
        <div className="sonicview-settings-group">
          <div className="sonicview-settings-group-header">
            <Sparkles size={18} color="var(--accent-color)" />
            <h3>Advanced Recommendation Engine</h3>
          </div>

          <div className="sonicview-settings-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Enable Advanced Recommendation Engine</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>
                  Unlocks a separate on-device multi-seed tab beside Up Next on the playback screen. Keeps existing queue &amp; autoplay untouched.
                </div>
              </div>
              <button
                onClick={() => onUpdateSetting('advancedRecommendationEngine', !settings.advancedRecommendationEngine)}
                className={`sonicview-chip ${settings.advancedRecommendationEngine ? 'active' : ''}`}
                style={{ fontSize: '0.75rem', padding: '4px 12px', flexShrink: 0 }}
              >
                {settings.advancedRecommendationEngine ? 'ON' : 'OFF'}
              </button>
            </div>

            {settings.advancedRecommendationEngine && (
              <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ fontSize: '0.74rem', color: 'rgba(255,255,255,0.62)' }}>
                  {advRecStats
                    ? `${advRecStats.maturity?.label || 'Cold start'} (${advRecStats.maturity?.progressPct ?? 0}%) • ${advRecStats.cachedSeeds} cached graphs • ${advRecStats.events} signals${advRecStats.hiddenItems > 0 ? ` • ${advRecStats.hiddenItems} hidden` : ''}`
                    : 'Initializing local adaptive graph...'}
                </div>
                <button
                  type="button"
                  disabled={advRecBusy}
                  onClick={async () => {
                    setAdvRecBusy(true);
                    try {
                      await resetAdaptiveEngineData();
                      const fresh = await getAdaptiveStatsSummary();
                      setAdvRecStats(fresh);
                      showToast('Advanced engine learning data cleared.');
                    } catch {
                      showToast('Could not clear learning data.');
                    } finally {
                      setAdvRecBusy(false);
                    }
                  }}
                  className="sonicview-chip"
                  style={{ fontSize: '0.72rem', padding: '4px 10px', gap: '4px' }}
                >
                  <RotateCcw size={12} /> {advRecBusy ? 'Clearing...' : 'Reset Data'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* ========================================================
            3C. NOTIFICATIONS (ON-DEVICE LOCAL ALERTS)
            ======================================================== */}
        <div className="sonicview-settings-group">
          <div className="sonicview-settings-group-header">
            <Bell size={18} color="var(--accent-color)" />
            <h3>Notifications</h3>
          </div>

          <div className="sonicview-settings-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Push Notifications</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>
                  On-device alerts for updates, offline downloads &amp; reminders. Does not affect media playback controls.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(settings.notificationsEnabled)}
                aria-label="Toggle Push Notifications"
                onClick={handleToggleNotifications}
                style={{
                  position: 'relative',
                  width: '44px',
                  height: '24px',
                  borderRadius: '999px',
                  border: settings.notificationsEnabled
                    ? '1px solid var(--accent-color)'
                    : '1px solid rgba(255,255,255,0.2)',
                  background: settings.notificationsEnabled
                    ? 'var(--accent-color)'
                    : 'rgba(255,255,255,0.12)',
                  cursor: 'pointer',
                  flexShrink: 0,
                  padding: 0,
                  transition: 'background 0.2s ease, border-color 0.2s ease'
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    top: '2px',
                    left: settings.notificationsEnabled ? '22px' : '2px',
                    width: '18px',
                    height: '18px',
                    borderRadius: '50%',
                    background: settings.notificationsEnabled ? 'var(--accent-contrast, #000)' : '#fff',
                    transition: 'left 0.2s ease'
                  }}
                />
              </button>
            </div>

            {settings.notificationsEnabled && (
              <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {(!notifStatus?.permissionGranted || !notifStatus?.systemEnabled) && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', borderRadius: '10px', background: 'rgba(251, 191, 36, 0.1)', border: '1px solid rgba(251, 191, 36, 0.28)' }}>
                    <span style={{ fontSize: '0.73rem', color: '#fcd34d' }}>
                      Notifications are blocked in Android Settings.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          window.AndroidAudio?.openNotificationSettings?.();
                        } catch {
                          // Ignore settings redirect failure
                        }
                      }}
                      className="sonicview-chip"
                      style={{ fontSize: '0.7rem', padding: '3px 9px', flexShrink: 0 }}
                    >
                      Allow
                    </button>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                  <div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#fff' }}>App Updates</div>
                    <div style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.5)' }}>Checks for new versions every 12h in background</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUpdateSetting('notifUpdates', !(settings.notifUpdates !== false))}
                    className={`sonicview-chip ${settings.notifUpdates !== false ? 'active' : ''}`}
                    style={{ fontSize: '0.72rem', padding: '4px 12px', flexShrink: 0 }}
                  >
                    {settings.notifUpdates !== false ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                  <div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#fff' }}>Offline Downloads</div>
                    <div style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.5)' }}>Alerts when a track finishes saving offline</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUpdateSetting('notifDownloads', !(settings.notifDownloads !== false))}
                    className={`sonicview-chip ${settings.notifDownloads !== false ? 'active' : ''}`}
                    style={{ fontSize: '0.72rem', padding: '4px 12px', flexShrink: 0 }}
                  >
                    {settings.notifDownloads !== false ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                  <div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#fff' }}>Daily Reminder</div>
                    <div style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.5)' }}>Gentle daily prompt to resume listening</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUpdateSetting('notifDailyReminder', !settings.notifDailyReminder)}
                    className={`sonicview-chip ${settings.notifDailyReminder ? 'active' : ''}`}
                    style={{ fontSize: '0.72rem', padding: '4px 12px', flexShrink: 0 }}
                  >
                    {settings.notifDailyReminder ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '2px' }}>
                  <button
                    type="button"
                    onClick={handleSendTestNotification}
                    className="sonicview-chip"
                    style={{ fontSize: '0.72rem', padding: '4px 11px', gap: '5px' }}
                  >
                    <Bell size={12} /> Send Test
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ========================================================
            4. LYRICS
            ======================================================== */}
        <div className="sonicview-settings-group">
          <div className="sonicview-settings-group-header">
            <Mic2 size={18} color="var(--accent-color)" />
            <h3>Lyrics & Display</h3>
          </div>

          <div className="sonicview-settings-card">
            {/* Auto-scroll Lyrics */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Auto-Scroll Synced Lyrics</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Keeps current line centered during playback</div>
              </div>
              <button
                onClick={() => onUpdateSetting('autoScrollLyrics', !settings.autoScrollLyrics)}
                className={`sonicview-chip ${settings.autoScrollLyrics ? 'active' : ''}`}
                style={{ fontSize: '0.75rem', padding: '4px 12px' }}
              >
                {settings.autoScrollLyrics ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* Romanized Lyrics */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Romanize Non-English Lyrics</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Provide Latin phonetic pronunciations for Asian / Slavic languages</div>
              </div>
              <button
                onClick={() => onUpdateSetting('romanizeLyrics', !settings.romanizeLyrics)}
                className={`sonicview-chip ${settings.romanizeLyrics ? 'active' : ''}`}
                style={{ fontSize: '0.75rem', padding: '4px 12px' }}
              >
                {settings.romanizeLyrics ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        </div>

        {/* ========================================================
            5. DATA, STORAGE & BACKUP
            ======================================================== */}
        <div className="sonicview-settings-group">
          <div className="sonicview-settings-group-header">
            <HardDrive size={18} color="var(--accent-color)" />
            <h3>Storage, Cache & Library Backup</h3>
          </div>

          <div className="sonicview-settings-card">
            {/* Import YouTube Music Playlist */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>YouTube Music Playlist & Liked Import</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Import playlists to Library and train your SonicView taste profile</div>
              </div>
              <button 
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('sonicview_open_import_playlist'));
                }}
                className="sonicview-chip"
                style={{ fontSize: '0.75rem', padding: '6px 14px', color: '#ff4b72', borderColor: 'rgba(255,75,114,0.3)' }}
              >
                <Upload size={13} /> Import Playlist
              </button>
            </div>

            {/* Streaming Audio Cache Limit Slider (100 MB - 10 GB) */}
            <div style={{ marginBottom: '1rem', paddingBottom: '14px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Streaming Audio Cache</div>
                  <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>
                    {cacheUsageBytes !== null
                      ? `${formatBytesCompact(cacheUsageBytes)} used of ${formatCacheMb(cacheLimitDraftMb)}`
                      : hasNativeCacheApi()
                        ? 'Auto-evicts oldest cached songs when full'
                        : 'Set max cache size for streamed audio (100 MB – 10 GB)'}
                  </div>
                </div>
                <span
                  className="sonicview-badge-mini"
                  style={{
                    background: 'rgba(255, 255, 255, 0.08)',
                    border: '1px solid var(--accent-color)',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    padding: '4px 10px',
                    flexShrink: 0,
                    whiteSpace: 'nowrap'
                  }}
                >
                  {formatCacheMb(cacheLimitDraftMb)}
                </span>
              </div>

              {(() => {
                const sliderPct = cacheMbToSlider(cacheLimitDraftMb);
                return (
                  <>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={0.5}
                      value={sliderPct}
                      aria-label="Streaming audio cache size limit"
                      className="sonicview-cache-slider"
                      style={{
                        background: `linear-gradient(to right, var(--accent-color) 0%, var(--accent-color) ${sliderPct}%, rgba(255,255,255,0.14) ${sliderPct}%, rgba(255,255,255,0.14) 100%)`
                      }}
                      onChange={(e) => {
                        setCacheLimitDraftMb(sliderToCacheMb(e.target.value));
                      }}
                      onPointerUp={(e) => {
                        commitCacheLimit(sliderToCacheMb(e.currentTarget.value));
                      }}
                      onMouseUp={(e) => {
                        commitCacheLimit(sliderToCacheMb(e.currentTarget.value));
                      }}
                      onTouchEnd={(e) => {
                        commitCacheLimit(sliderToCacheMb(e.currentTarget.value));
                      }}
                      onKeyUp={(e) => {
                        commitCacheLimit(sliderToCacheMb(e.currentTarget.value));
                      }}
                    />
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '0.68rem',
                        color: 'rgba(255,255,255,0.45)',
                        marginTop: '6px',
                        fontWeight: 600
                      }}
                    >
                      <span>100 MB</span>
                      <span>500 MB</span>
                      <span>1 GB</span>
                      <span>4 GB</span>
                      <span>10 GB</span>
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Clear Audio Cache */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Clear Streaming Audio Cache</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>
                  {cacheUsageBytes !== null
                    ? `Frees temporary buffered track segments (${formatBytesCompact(cacheUsageBytes)} used)`
                    : 'Frees temporary buffered track segments'}
                </div>
              </div>
              <button 
                onClick={handleClearCache}
                className="sonicview-chip"
                style={{ fontSize: '0.75rem', padding: '6px 14px' }}
              >
                <Trash2 size={13} /> Clear Cache
              </button>
            </div>

            {/* Clear History */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Clear Listening History</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Reset your recent played tracks list</div>
              </div>
              <button 
                onClick={() => {
                  if (onClearHistory) onClearHistory();
                  showToast('Listening history cleared.');
                }}
                className="sonicview-chip"
                style={{ fontSize: '0.75rem', padding: '6px 14px', color: '#ff6b6b', borderColor: 'rgba(255,107,107,0.3)' }}
              >
                <RotateCcw size={13} /> Reset History
              </button>
            </div>

            {/* Export & Import Backup + Optional Google Drive Sync */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Backup & Restore Library</div>
                  <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Saves all playlists (every song), favorites, history, stats &amp; settings to phone storage</div>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button 
                    type="button"
                    onClick={handleExportBackup}
                    disabled={backupBusy}
                    className="sonicview-shelf-action-btn"
                  >
                    <Download size={13} /> {backupBusy ? 'Working...' : 'Export JSON'}
                  </button>
                  <button 
                    type="button"
                    onClick={handleImportButtonClick}
                    disabled={backupBusy}
                    className="sonicview-shelf-action-btn"
                    style={{ background: 'rgba(255,255,255,0.1)' }}
                  >
                    <Upload size={13} /> Import JSON
                  </button>
                  {canUseGoogleDriveBackup() && (
                    <>
                      <button
                        type="button"
                        onClick={handleDriveBackup}
                        disabled={driveSyncBusy}
                        className="sonicview-shelf-action-btn"
                      >
                        <Upload size={13} /> {driveSyncBusy ? 'Syncing...' : 'Drive Backup'}
                      </button>
                      <button
                        type="button"
                        onClick={handleDriveRestore}
                        disabled={driveSyncBusy}
                        className="sonicview-shelf-action-btn"
                      >
                        <Download size={13} /> Drive Restore
                      </button>
                    </>
                  )}
                </div>
              </div>

              {lastBackupStatus && (
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    fontSize: '0.78rem',
                    lineHeight: 1.4,
                    background:
                      lastBackupStatus.type === 'error'
                        ? 'rgba(255, 85, 85, 0.12)'
                        : 'rgba(16, 185, 129, 0.12)',
                    border:
                      lastBackupStatus.type === 'error'
                        ? '1px solid rgba(255, 85, 85, 0.35)'
                        : '1px solid rgba(16, 185, 129, 0.35)',
                    color: lastBackupStatus.type === 'error' ? '#ff9b9b' : '#a7f3d0'
                  }}
                >
                  <span style={{ flex: 1, minWidth: '180px' }}>{lastBackupStatus.message}</span>
                  {lastBackupStatus.type === 'export' &&
                    lastBackupStatus.jsonString &&
                    isNativeBackupShareAvailable() && (
                      <button
                        type="button"
                        onClick={() => {
                          const ok = shareLibraryBackup(lastBackupStatus.fileName, lastBackupStatus.jsonString);
                          if (!ok) showToast('Could not open share sheet.');
                        }}
                        className="sonicview-chip"
                        style={{
                          fontSize: '0.74rem',
                          padding: '5px 12px',
                          background: 'rgba(16, 185, 129, 0.2)',
                          borderColor: 'rgba(16, 185, 129, 0.45)',
                          color: '#fff'
                        }}
                      >
                        <Share2 size={12} /> Share JSON
                      </button>
                    )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ========================================================
            6. ABOUT & ENGINE
            ======================================================== */}
        <div className="sonicview-settings-group">
          <div className="sonicview-settings-group-header">
            <Info size={18} color="var(--accent-color)" />
            <h3>About SonicView</h3>
          </div>

          <div className="sonicview-settings-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <img src="/dna.png" alt="SonicView Logo" style={{ width: '42px', height: '42px', borderRadius: '10px' }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#fff' }}>SonicView</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--accent-color)', fontWeight: 600 }}>
                  v{installedInfo.versionName} (Build {installedInfo.versionCode}) • Signed Release
                </div>
              </div>
              {installedInfo.isNative && (
                <button
                  type="button"
                  onClick={handleCheckUpdates}
                  disabled={updateCheckState.status === 'checking' || nativeUpdateStatus?.state === 'downloading'}
                  className="sonicview-shelf-action-btn"
                  style={{ fontSize: '0.78rem', padding: '7px 14px' }}
                >
                  <Download size={13} />
                  {updateCheckState.status === 'checking' ? 'Checking...' : 'Check Updates'}
                </button>
              )}
            </div>

            {updateCheckState.status === 'available' && updateCheckState.info && (
              <div style={{
                padding: '12px 14px',
                borderRadius: '12px',
                background: 'rgba(168, 85, 247, 0.14)',
                border: '1px solid rgba(168, 85, 247, 0.38)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#fff' }}>
                      Update Ready: v{updateCheckState.info.latestVersion}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'rgba(255,255,255,0.68)' }}>
                      Verified against your official signing key • Updates in-place without uninstalling
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleInstallOfficialUpdate}
                    disabled={nativeUpdateStatus?.state === 'downloading' || nativeUpdateStatus?.state === 'verifying'}
                    className="sonicview-primary-btn"
                    style={{ fontSize: '0.78rem', padding: '7px 14px' }}
                  >
                    <Download size={13} /> Update Now
                  </button>
                </div>
              </div>
            )}

            {nativeUpdateStatus && (
              <div style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: nativeUpdateStatus.state === 'error' ? 'rgba(255, 85, 85, 0.14)' : 'rgba(255, 255, 255, 0.05)',
                border: nativeUpdateStatus.state === 'error' ? '1px solid rgba(255, 85, 85, 0.35)' : '1px solid rgba(255,255,255,0.1)',
                fontSize: '0.78rem',
                color: nativeUpdateStatus.state === 'error' ? '#ff9b9b' : 'rgba(255,255,255,0.85)'
              }}>
                <div>{nativeUpdateStatus.message}</div>
                {nativeUpdateStatus.state === 'downloading' && typeof nativeUpdateStatus.progress === 'number' && (
                  <div style={{ marginTop: '6px', height: '5px', borderRadius: '999px', background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
                    <div style={{ width: `${nativeUpdateStatus.progress}%`, height: '100%', background: 'var(--accent-color)', transition: 'width 0.2s ease' }} />
                  </div>
                )}
              </div>
            )}

            <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.6)', lineHeight: 1.5, marginTop: '4px' }}>
              Engineered with <strong>AndroidX Media3 + FFmpeg</strong>, <strong>10-Band Graphic DSP</strong>, <strong>Three.js 3D Acoustic Particles</strong>, and verified RSA release-signed updates.
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px' }}>
              <span className="sonicview-badge-mini" style={{ background: 'rgba(0, 229, 255, 0.15)', color: '#00e5ff' }}>
                <ShieldCheck size={12} style={{ marginRight: '4px' }} /> Signature-Locked Updates
              </span>
              {updateCheckState.info?.apkSizeMb && (
                <span className="sonicview-badge-mini">
                  Release: {updateCheckState.info.apkSizeMb}
                </span>
              )}
              <span className="sonicview-badge-mini">
                Media3 + FFmpeg
              </span>
            </div>
          </div>
        </div>

        <div
          className="sonicview-about-footer"
          style={{
            textAlign: 'center',
            fontSize: '0.78rem',
            fontWeight: 500,
            lineHeight: 1.55,
            letterSpacing: '0.01em',
            maxWidth: '520px',
            margin: '0 auto',
            padding: '18px 16px 10px'
          }}
        >
          SonicView is an open-source music experience developed and managed by <strong>Agnish</strong>, built with a passion for music, innovation, and community-driven development. Developers are warmly encouraged to contribute, collaborate, and help shape the future of SonicView.
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px',
            marginTop: '2.75rem',
            padding: '8px 16px 6px'
          }}
        >
          <span
            className="sonicview-follow-label"
            style={{
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase'
            }}
          >
            Follow me
          </span>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px' }}>
            {[
              {
                name: 'X',
                url: 'https://x.com/hey_agnish',
                icon: (
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                  </svg>
                )
              },
              {
                name: 'GitHub',
                url: 'https://github.com/agnish-dev',
                icon: (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2z" />
                  </svg>
                )
              },
              {
                name: 'Instagram',
                url: 'https://www.instagram.com/hey_agnish/',
                icon: (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                  </svg>
                )
              },
              {
                name: 'LinkedIn',
                url: 'https://www.linkedin.com/in/mondalagnish05/',
                icon: (
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
                  </svg>
                )
              }
            ].map((item) => (
              <a
                key={item.name}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Follow on ${item.name}`}
                title={item.name}
                className="sonicview-follow-link"
                onClick={(e) => {
                  if (typeof window !== 'undefined' && typeof window.AndroidAudio?.openExternalUrl === 'function') {
                    e.preventDefault();
                    window.AndroidAudio.openExternalUrl(item.url);
                  }
                }}
              >
                {item.icon}
              </a>
            ))}
          </div>
        </div>

      </div>

      {/* Google Authentication & Real Account Modal */}
      <GoogleAuthModal 
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onSuccess={(user) => {
          setCurrentUser(user);
          showToast(`Welcome, ${user.name}!`);
          if (onRefreshData) onRefreshData();
        }}
      />
    </div>
  );
}
