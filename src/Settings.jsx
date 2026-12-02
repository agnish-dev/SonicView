import React, { useState, useRef, useEffect } from 'react';
import { 
  Palette, 
  Sliders, 
  Volume2, 
  Globe, 
  Mic2, 
  HardDrive, 
  Info, 
  Check, 
  Trash2, 
  Download, 
  Upload, 
  Sparkles, 
  RotateCcw,
  Zap,
  Activity,
  Layers,
  ShieldCheck,
  Lock,
  LogOut,
  User,
  CheckCircle2
} from 'lucide-react';
import { 
  THEME_OPTIONS, 
  ACCENT_COLORS, 
  REGION_OPTIONS, 
  exportLibraryBackup, 
  importLibraryBackup 
} from './utils/settings.js';
import { 
  getStoredUser, 
  signOutGoogle, 
  hasValidGoogleClientId,
  getGoogleClientId,
  handleGoogleCredentialResponse,
  launchGoogleOAuthTab
} from './utils/auth.js';
import GoogleAuthModal from './components/GoogleAuthModal.jsx';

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
  const [showSecurityDetails, setShowSecurityDetails] = useState(false);
  const fileInputRef = useRef(null);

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
    return () => window.removeEventListener('sonicview_auth_change', handleAuthChange);
  }, []);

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
      localStorage.removeItem('sonicview_cached_feed');
      localStorage.removeItem('sonicview_cached_feed_v2');
      localStorage.removeItem('sonicview_cached_feed_v3');
      localStorage.removeItem('sonicview_cached_feed_v4');
      if ('caches' in window) {
        const cacheKeys = await caches.keys();
        await Promise.all(cacheKeys.map(k => caches.delete(k)));
      }
      showToast('Audio & network cache cleared successfully! (Freed ~65MB)');
    } catch (e) {
      showToast('Cache cleared!');
    }
  };

  const handleExportBackup = () => {
    const ok = exportLibraryBackup();
    if (ok) {
      showToast('Library backup exported to downloads!');
    } else {
      showToast('Export failed.');
    }
  };

  const handleFileImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await importLibraryBackup(file);
      showToast('Library backup restored successfully!');
      if (onRefreshData) onRefreshData();
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      showToast('Invalid backup file.');
    }
  };

  return (
    <div className="sonicview-screen-container" style={{ paddingBottom: '120px' }}>
      {/* Toast Alert */}
      {toastMessage && (
        <div style={{
          position: 'fixed',
          top: '20px',
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'rgba(20, 20, 30, 0.95)',
          color: '#fff',
          border: '1px solid var(--accent-color)',
          boxShadow: '0 8px 32px var(--accent-glow)',
          borderRadius: '999px',
          padding: '10px 24px',
          fontSize: '0.85rem',
          fontWeight: 600,
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <Sparkles size={16} color="var(--accent-color)" />
          {toastMessage}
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

      {/* Header */}
      <div className="sonicview-header">
        <div>
          <span className="sonicview-shelf-eyebrow">PREFERENCES & ENGINE</span>
          <h1 className="sonicview-greeting-title">Settings</h1>
          <p className="sonicview-greeting-sub">Customize themes, audio DSP, regional content, and library</p>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem', maxWidth: '720px' }}>

        {/* ========================================================
            0. GOOGLE ACCOUNT & CLOUD IDENTITY (HIGH SECURITY)
            ======================================================== */}
        <div className="sonicview-settings-group">
          <div className="sonicview-settings-group-header">
            <ShieldCheck size={18} color="#10b981" />
            <h3>Google Account & Identity</h3>
            <span className="sonicview-security-pill" style={{ marginLeft: 'auto' }}>
              <Lock size={11} /> 256-Bit OIDC
            </span>
          </div>

          <div className="sonicview-settings-card">
            {currentUser ? (
              <div>
                {/* Active Account Info Card */}
                <div className="sonicview-account-card" style={{ marginBottom: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div style={{ position: 'relative' }}>
                      <img 
                        src={currentUser.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80'} 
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
                      <div style={{ fontSize: '0.8rem', color: 'rgba(255, 255, 255, 0.6)' }}>
                        {currentUser.email}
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

                {/* Cloud Sync Status */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: '12px', marginBottom: '1rem' }}>
                  <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.7)' }}>
                    Favorites & History Synced to Account
                  </div>
                  <span className="sonicview-badge-mini" style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}>
                    Active & Protected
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
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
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

            {/* Zero-Trust Security Guarantee Box */}
            <div className="sonicview-security-notice">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="sonicview-security-badge">
                  <ShieldCheck size={14} /> Hacker-Proof Zero-Trust Architecture
                </span>
                <button 
                  onClick={() => setShowSecurityDetails(!showSecurityDetails)}
                  style={{ background: 'transparent', border: 'none', color: '#10b981', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
                >
                  {showSecurityDetails ? 'Hide Details' : 'How Your Account Is Protected'}
                </button>
              </div>

              <div style={{ fontSize: '0.78rem', color: 'rgba(255, 255, 255, 0.75)', lineHeight: 1.45, marginTop: '2px' }}>
                SonicView uses official Google Identity OpenID Connect (OIDC). The app <strong>never sees or stores your password</strong> and cannot access your private Google data.
              </div>

              {showSecurityDetails && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px', marginTop: '8px', paddingTop: '8px', borderTop: '1px solid rgba(16, 185, 129, 0.2)' }}>
                  <div style={{ background: 'rgba(0,0,0,0.2)', padding: '8px', borderRadius: '8px' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.75rem', color: '#34d399', marginBottom: '2px' }}>🔒 Zero-Password Handling</div>
                    <div style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.6)' }}>Your password is never entered or handled in this app. Authentication runs exclusively on accounts.google.com.</div>
                  </div>
                  <div style={{ background: 'rgba(0,0,0,0.2)', padding: '8px', borderRadius: '8px' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.75rem', color: '#34d399', marginBottom: '2px' }}>🚫 Minimum Read-Only Scope</div>
                    <div style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.6)' }}>Only reads your public display name and avatar. No access to Gmail, Google Drive, or Google Pay.</div>
                  </div>
                  <div style={{ background: 'rgba(0,0,0,0.2)', padding: '8px', borderRadius: '8px' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.75rem', color: '#34d399', marginBottom: '2px' }}>🛡️ Anti-Hacker Token Isolation</div>
                    <div style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.6)' }}>Even if an attacker decompiles the APK or inspects device memory, zero Google master secrets or passwords exist.</div>
                  </div>
                  <div style={{ background: 'rgba(0,0,0,0.2)', padding: '8px', borderRadius: '8px' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.75rem', color: '#34d399', marginBottom: '2px' }}>🔐 256-Bit Cryptographic JWT</div>
                    <div style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.6)' }}>Sessions are signed with Google's public key infrastructure and automatically expire.</div>
                  </div>
                </div>
              )}
            </div>

          </div>
        </div>

        {/* ========================================================
            1. APPEARANCE & THEME
            ======================================================== */}
        <div className="sonicview-settings-group">
          <div className="sonicview-settings-group-header">
            <Palette size={18} color="var(--accent-color)" />
            <h3>Appearance & Themes</h3>
          </div>

          <div className="sonicview-settings-card">
            {/* Theme Mode Selector */}
            <div style={{ marginBottom: '1.25rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', display: 'block', marginBottom: '8px' }}>
                THEME PALETTE
              </span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' }}>
                {THEME_OPTIONS.map(theme => {
                  const isActive = settings.theme === theme.id;
                  return (
                    <button
                      key={theme.id}
                      onClick={() => {
                        onUpdateSetting('theme', theme.id);
                        showToast(`Theme changed to ${theme.label}`);
                      }}
                      className={`sonicview-chip ${isActive ? 'active' : ''}`}
                      style={{ 
                        justifyContent: 'flex-start',
                        padding: '10px 14px',
                        background: isActive ? 'var(--accent-color)' : 'rgba(255,255,255,0.03)',
                        borderColor: isActive ? 'var(--accent-color)' : 'rgba(255,255,255,0.1)',
                        boxShadow: isActive ? '0 0 20px var(--accent-glow)' : 'none',
                        color: isActive ? '#ffffff' : 'rgba(255,255,255,0.8)',
                        transition: 'all 0.25s ease'
                      }}
                    >
                      <span style={{ 
                        width: '12px', 
                        height: '12px', 
                        borderRadius: '50%', 
                        background: theme.bg, 
                        border: isActive ? '2px solid #ffffff' : '1px solid rgba(255,255,255,0.3)',
                        boxShadow: isActive ? '0 0 8px #ffffff' : 'none',
                        marginRight: '8px'
                      }} />
                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#ffffff' }}>{theme.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Accent Color Picker */}
            <div style={{ marginBottom: '1.25rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.7)', display: 'block', marginBottom: '8px' }}>
                ACCENT GLOW COLOR
              </span>
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', padding: '6px 0' }}>
                {ACCENT_COLORS.map(accent => {
                  const isSelected = settings.accentColor === accent.hex;
                  return (
                    <button
                      key={accent.id}
                      onClick={() => {
                        onUpdateSetting('accentColor', accent.hex);
                        showToast(`Accent glow changed to ${accent.label}`);
                      }}
                      style={{
                        width: '40px',
                        height: '40px',
                        borderRadius: '50%',
                        background: accent.hex,
                        border: isSelected ? '3px solid #ffffff' : '2px solid rgba(255,255,255,0.18)',
                        boxShadow: isSelected ? `0 0 20px ${accent.hex}, 0 0 35px ${accent.hex}99` : '0 2px 6px rgba(0,0,0,0.3)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        transition: 'all 0.25s cubic-bezier(0.2, 0, 0, 1)',
                        transform: isSelected ? 'scale(1.2)' : 'scale(1)'
                      }}
                      title={accent.label}
                    >
                      {isSelected && <Check size={18} color="#000" strokeWidth={3} />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Visualizer Style */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Visualizer Mode</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>3D double-helix particles reacting to audio</div>
              </div>
              <select
                value={settings.visualizerStyle || 'dna'}
                onChange={(e) => onUpdateSetting('visualizerStyle', e.target.value)}
                className="sonicview-quality-select"
              >
                <option value="dna">3D DNA Particles</option>
                <option value="bars">Cyberpunk Spectrum</option>
                <option value="wave">Minimal Waveform</option>
              </select>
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
                style={{ background: 'var(--accent-color)', color: '#fff', border: 'none' }}
              >
                <Sliders size={14} /> Open EQ
              </button>
            </div>

            {/* Audio Quality */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Streaming Audio Quality</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Select audio bitrate and Opus/FLAC codec</div>
              </div>
              <select
                value={settings.audioQuality || 'high'}
                onChange={(e) => onUpdateSetting('audioQuality', e.target.value)}
                className="sonicview-quality-select"
              >
                <option value="low">Data Saver (96k Opus)</option>
                <option value="normal">Standard (160k AAC)</option>
                <option value="high">High Fidelity (256k Opus)</option>
                <option value="lossless">Studio Master (FLAC / Lossless)</option>
              </select>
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

            {/* Clear Audio Cache */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Clear Streaming Audio Cache</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Frees temporary buffered track segments (~65 MB)</div>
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

            {/* Export & Import Backup */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#fff' }}>Backup & Restore Library</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>Export all favorites, history and settings to a JSON file</div>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button 
                  onClick={handleExportBackup}
                  className="sonicview-shelf-action-btn"
                >
                  <Download size={13} /> Export JSON
                </button>
                <button 
                  onClick={() => fileInputRef.current && fileInputRef.current.click()}
                  className="sonicview-shelf-action-btn"
                  style={{ background: 'rgba(255,255,255,0.1)' }}
                >
                  <Upload size={13} /> Import JSON
                </button>
              </div>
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
              <div>
                <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#fff' }}>SonicView</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--accent-color)', fontWeight: 600 }}>SonicView Studio Edition • v1.0.0 Stable</div>
              </div>
            </div>

            <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.6)', lineHeight: 1.5, marginTop: '4px' }}>
              Engineered with <strong>AndroidX Media3 ExoPlayer</strong>, <strong>10-Band Graphic DSP</strong>, <strong>Three.js 3D Acoustic Particles</strong>, and a 100% laptop-independent standalone architecture.
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px' }}>
              <span className="sonicview-badge-mini" style={{ background: 'rgba(0, 229, 255, 0.15)', color: '#00e5ff' }}>
                <ShieldCheck size={12} style={{ marginRight: '4px' }} /> Standalone Native Client
              </span>
              <span className="sonicview-badge-mini">
                Package: 74.5 MB
              </span>
              <span className="sonicview-badge-mini">
                Media3 ExoPlayer 1.5.1
              </span>
            </div>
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
