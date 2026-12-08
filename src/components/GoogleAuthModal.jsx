import React, { useState, useEffect } from 'react';
import { 
  X, 
  Lock,
  CheckCircle2,
  LogOut,
  ExternalLink
} from 'lucide-react';
import { 
  getStoredUser,
  signOutGoogle,
  getGoogleClientId,
  isNativeGoogleAuthAvailable,
  requestGoogleSignIn
} from '../utils/auth.js';

export default function GoogleAuthModal({ isOpen, onClose, onSuccess }) {
  const [currentUser, setCurrentUser] = useState(() => getStoredUser());

  useEffect(() => {
    if (isOpen) {
      setCurrentUser(getStoredUser());
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleLaunchGoogle = () => {
    if (isNativeGoogleAuthAvailable()) {
      requestGoogleSignIn({
        onSuccess: (user) => {
          setCurrentUser(user);
          if (onSuccess) onSuccess(user);
          if (onClose) onClose();
        },
        onError: () => {}
      });
      return;
    }

    const clientId = getGoogleClientId();
    if (!clientId || !clientId.trim()) {
      alert('Google Client ID is not configured. Add VITE_GOOGLE_CLIENT_ID to .env or configure it in Settings.');
      return;
    }
    const redirectUri = window.location.origin;
    const scopes = encodeURIComponent('openid profile email');
    
    // Direct browser redirect to Google OAuth account chooser
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=token&scope=${scopes}&prompt=select_account&include_granted_scopes=true`;

    window.location.href = authUrl;
  };

  const handleSignOut = () => {
    signOutGoogle();
    setCurrentUser(null);
    if (onSuccess) onSuccess(null);
  };

  return (
    <div className="sonicview-modal-backdrop" onClick={onClose} style={{ zIndex: 10000 }}>
      <div 
        className="sonicview-modal" 
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '420px', width: '92%', maxHeight: '90vh', overflowY: 'auto' }}
      >
        {/* Header */}
        <div className="sonicview-modal-header" style={{ marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '42px',
              height: '42px',
              borderRadius: '50%',
              background: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
              flexShrink: 0
            }}>
              <svg viewBox="0 0 24 24" width="22" height="22">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
              </svg>
            </div>
            <div>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#fff', margin: 0 }}>
                Sign in with Google
              </h2>
              <p style={{ fontSize: '0.78rem', color: 'rgba(255, 255, 255, 0.6)', margin: '2px 0 0' }}>
                {isNativeGoogleAuthAvailable() ? 'On-device YouTube Music session' : 'Direct browser authentication'}
              </p>
            </div>
          </div>

          <button 
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: 'rgba(255, 255, 255, 0.6)', cursor: 'pointer', padding: '4px' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* If already signed in */}
        {currentUser ? (
          <div style={{ marginBottom: '1.5rem' }}>
            <div className="sonicview-account-card" style={{ marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <img 
                  src={currentUser.avatar} 
                  alt={currentUser.name}
                  style={{ width: '48px', height: '48px', borderRadius: '50%', objectFit: 'cover', border: '2px solid #4285F4' }}
                  onError={(e) => { e.currentTarget.src = '/dna.png'; }}
                />
                <div>
                  <div style={{ fontSize: '1rem', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {currentUser.name}
                    <CheckCircle2 size={15} color="#10b981" />
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'rgba(255, 255, 255, 0.65)' }}>
                    {currentUser.email}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                    <span className="sonicview-security-pill" style={{ fontSize: '0.68rem', padding: '2px 8px' }}>
                      <Lock size={10} /> Google Identity Active
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <button
              onClick={handleSignOut}
              className="sonicview-chip"
              style={{
                width: '100%',
                justifyContent: 'center',
                padding: '10px',
                color: '#ff6b6b',
                borderColor: 'rgba(255,107,107,0.3)',
                background: 'rgba(255,107,107,0.08)',
                fontSize: '0.88rem'
              }}
            >
              <LogOut size={15} /> Sign Out of Account
            </button>
          </div>
        ) : (
          <div style={{ marginBottom: '1.5rem' }}>
            {/* Direct Google Action */}
            <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
              <p style={{ fontSize: '0.88rem', color: 'rgba(255, 255, 255, 0.8)', lineHeight: 1.5, margin: '0 0 1.25rem' }}>
                {isNativeGoogleAuthAvailable()
                  ? 'Sign in inside the secure YouTube Music window to sync your profile and private/liked playlists directly on device.'
                  : 'Click below to select your Google Account in your browser and grant access to your name & avatar.'}
              </p>

              {/* One-Click Direct Google Redirect Button */}
              <button
                type="button"
                onClick={handleLaunchGoogle}
                className="sonicview-google-btn"
                style={{ 
                  width: '100%', 
                  justifyContent: 'center',
                  padding: '14px 20px',
                  fontSize: '1rem',
                  fontWeight: 700,
                  boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
                  cursor: 'pointer'
                }}
              >
                <svg viewBox="0 0 24 24" width="22" height="22">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                </svg>
                <span>Continue with Google</span>
                <ExternalLink size={16} />
              </button>
            </div>
          </div>
        )}

        {/* Action finished */}
      </div>
    </div>
  );
}
