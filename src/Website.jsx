import { useState, useEffect } from 'react';
import {
  Download,
  Play,
  Sparkles,
  Smartphone,
  ShieldCheck,
  Sliders,
  ListMusic,
  Zap,
  ExternalLink,
  CheckCircle2,
  Clock,
  ArrowRight
} from 'lucide-react';

const GITHUB_RELEASES_API = 'https://api.github.com/repos/agnish-dev/SonicView/releases';
const GITHUB_RELEASES_PAGE = 'https://github.com/agnish-dev/SonicView/releases';

const DEFAULT_RELEASE_SUMMARY =
  'Security-hardened release signed with a verified private key, strict HTTPS-only transport, and bundled FFmpeg native audio decoding.\n' +
  'Includes Word-by-Word Karaoke Lyrics, On-Device Listening Stats, 250 MB pre-caching, 2-way Android volume sync, and 120Hz AMOLED UI.';

const FALLBACK_RELEASES = [
  {
    id: 'v1.2.1-latest',
    tag_name: 'v1.2.1',
    name: 'SonicView v1.2.1',
    published_at: '2026-12-08T00:00:00Z',
    body: DEFAULT_RELEASE_SUMMARY,
    apkUrl: GITHUB_RELEASES_PAGE,
    apkSizeMb: '9.9 MB',
    isFallback: true
  }
];

function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  } catch {
    return '';
  }
}

export default function Website({ onLaunchApp }) {
  const [releases, setReleases] = useState(FALLBACK_RELEASES);
  const [loadingReleases, setLoadingReleases] = useState(true);

  useEffect(() => {
    let active = true;
    fetch(GITHUB_RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !Array.isArray(data) || data.length === 0) return;
        const mapped = data.map((rel) => {
          const apkAsset = (rel.assets || []).find((a) =>
            a.name?.toLowerCase().endsWith('.apk')
          );
          return {
            id: rel.id || rel.tag_name,
            tag_name: rel.tag_name || 'Release',
            name: rel.name || rel.tag_name || 'SonicView Release',
            published_at: rel.published_at || rel.created_at,
            body: DEFAULT_RELEASE_SUMMARY,
            apkUrl: apkAsset?.browser_download_url || rel.html_url || GITHUB_RELEASES_PAGE,
            apkSizeMb: apkAsset?.size
              ? `${(apkAsset.size / (1024 * 1024)).toFixed(1)} MB`
              : null,
            htmlUrl: rel.html_url || GITHUB_RELEASES_PAGE,
            isFallback: false
          };
        });
        setReleases(mapped);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingReleases(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const latest = releases[0] || FALLBACK_RELEASES[0];

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#000000',
        backgroundImage:
          'radial-gradient(circle at 50% 0%, rgba(168, 85, 247, 0.18) 0%, transparent 55%)',
        color: '#ffffff',
        fontFamily: 'var(--font-family, Outfit, system-ui, sans-serif)',
        overflowX: 'clip'
      }}
    >
      {/* Top Navbar */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 50,
          background: 'rgba(0, 0, 0, 0.85)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)'
        }}
      >
        <div
          style={{
            maxWidth: '1120px',
            margin: '0 auto',
            padding: '14px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <img
              src="/dna.png"
              alt="SonicView Logo"
              style={{ width: '34px', height: '34px', borderRadius: '10px' }}
            />
            <span style={{ fontSize: '1.2rem', fontWeight: 800, letterSpacing: '-0.02em' }}>
              SonicView
            </span>
          </div>

          <nav style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <a
              href="#features"
              style={{ color: 'rgba(255,255,255,0.72)', textDecoration: 'none', fontSize: '0.88rem', fontWeight: 600, padding: '6px 10px' }}
            >
              Features
            </a>
            <a
              href="#install"
              style={{ color: 'rgba(255,255,255,0.72)', textDecoration: 'none', fontSize: '0.88rem', fontWeight: 600, padding: '6px 10px' }}
            >
              How to Install
            </a>
            <a
              href="#releases"
              style={{ color: 'rgba(255,255,255,0.72)', textDecoration: 'none', fontSize: '0.88rem', fontWeight: 600, padding: '6px 10px' }}
            >
              Versions
            </a>
            <button
              type="button"
              onClick={onLaunchApp}
              style={{
                background: 'rgba(255,255,255,0.08)',
                border: '1px solid rgba(255,255,255,0.16)',
                color: '#fff',
                padding: '8px 14px',
                borderRadius: '999px',
                fontSize: '0.84rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Play size={13} fill="currentColor" /> Try Demo
            </button>
            <a
              href={latest.apkUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                background: '#a855f7',
                color: '#fff',
                padding: '8px 16px',
                borderRadius: '999px',
                fontSize: '0.84rem',
                fontWeight: 700,
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 4px 18px rgba(168, 85, 247, 0.45)'
              }}
            >
              <Download size={14} /> Download APK
            </a>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section
        style={{
          maxWidth: '1120px',
          margin: '0 auto',
          padding: '64px 20px 48px',
          textAlign: 'center'
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 14px',
            borderRadius: '999px',
            background: 'rgba(168, 85, 247, 0.14)',
            border: '1px solid rgba(168, 85, 247, 0.35)',
            color: '#d8b4fe',
            fontSize: '0.78rem',
            fontWeight: 700,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            marginBottom: '20px'
          }}
        >
          <Sparkles size={13} /> {latest.tag_name} • AMOLED Pure Black • Android & Web
        </div>

        <h1
          style={{
            fontSize: 'clamp(2.2rem, 6vw, 4rem)',
            fontWeight: 800,
            lineHeight: 1.08,
            letterSpacing: '-0.03em',
            margin: '0 auto 18px',
            maxWidth: '820px'
          }}
        >
          Music Streaming Meets{' '}
          <span
            style={{
              background: 'linear-gradient(135deg, #c084fc 0%, #38bdf8 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent'
            }}
          >
            Acoustic DNA
          </span>
        </h1>

        <p
          style={{
            fontSize: '1.05rem',
            lineHeight: 1.6,
            color: 'rgba(255, 255, 255, 0.68)',
            maxWidth: '640px',
            margin: '0 auto 32px'
          }}
        >
          Stream music with zero interruptions, background pre-caching for weak networks,
          10-band studio DSP, 3D DNA visuals, and a 120Hz AMOLED Pure Black interface.
        </p>

        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '14px',
            flexWrap: 'wrap',
            marginBottom: '18px'
          }}
        >
          <a
            href={latest.apkUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              background: '#a855f7',
              color: '#fff',
              padding: '14px 26px',
              borderRadius: '999px',
              fontSize: '0.98rem',
              fontWeight: 700,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: '0 8px 28px rgba(168, 85, 247, 0.45)'
            }}
          >
            <Download size={18} /> Download Android APK ({latest.tag_name})
          </a>

          <button
            type="button"
            onClick={onLaunchApp}
            style={{
              background: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              color: '#fff',
              padding: '14px 24px',
              borderRadius: '999px',
              fontSize: '0.98rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px'
            }}
          >
            <Play size={16} fill="currentColor" /> Try Interactive Demo <ArrowRight size={16} />
          </button>
        </div>

        <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.45)' }}>
          {latest.apkSizeMb ? `APK Size: ${latest.apkSizeMb} • ` : ''}
          Updated {formatDate(latest.published_at)} • Android 8.0+
        </div>
      </section>

      {/* Features Grid */}
      <section
        id="features"
        style={{
          maxWidth: '1120px',
          margin: '0 auto',
          padding: '32px 20px 56px'
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: '16px'
          }}
        >
          {[
            {
              icon: Zap,
              title: 'Background Pre-Caching',
              desc: 'Automatically caches upcoming tracks (up to 250 MB) so playback stays smooth even on weak mobile data.'
            },
            {
              icon: Smartphone,
              title: '120Hz Fluent Gestures',
              desc: 'Swipe left or right on the playback bar and full player with smooth directional slide transitions.'
            },
            {
              icon: Sliders,
              title: '10-Band Studio DSP',
              desc: 'Built-in equalizer, Bass Boost, 3D Spatializer, and 2-way Android hardware volume sync.'
            },
            {
              icon: ListMusic,
              title: 'Playlists & Recent Searches',
              desc: 'Add any song to your Library playlists with one tap and keep recent searches cached on-device.'
            }
          ].map(({ icon: Icon, title, desc }) => (
            <div
              key={title}
              style={{
                background: 'rgba(14, 14, 18, 0.92)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '20px',
                padding: '22px'
              }}
            >
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '12px',
                  background: 'rgba(168, 85, 247, 0.16)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '14px',
                  color: '#c084fc'
                }}
              >
                <Icon size={20} />
              </div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: '0 0 8px' }}>{title}</h3>
              <p style={{ fontSize: '0.86rem', color: 'rgba(255,255,255,0.6)', lineHeight: 1.55, margin: 0 }}>
                {desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* How to Install Section */}
      <section
        id="install"
        style={{
          maxWidth: '920px',
          margin: '0 auto',
          padding: '16px 20px 48px'
        }}
      >
        <div style={{ marginBottom: '20px' }}>
          <span
            style={{
              fontSize: '0.74rem',
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: '#c084fc'
            }}
          >
            INSTALLATION GUIDE
          </span>
          <h2 style={{ fontSize: '1.7rem', fontWeight: 800, margin: '4px 0 6px' }}>
            How to Install SonicView on Android
          </h2>
          <p style={{ fontSize: '0.88rem', color: 'rgba(255,255,255,0.6)', margin: 0 }}>
            Follow these quick steps to install or update SonicView ({latest.tag_name}) on any Android 8.0+ phone.
          </p>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: '14px'
          }}
        >
          {[
            {
              step: '01',
              title: 'Download SonicView.apk',
              desc: 'Tap the Download Android APK button above (or pick any version from Version History below) to save the APK file to your phone.'
            },
            {
              step: '02',
              title: 'Allow Unknown Apps',
              desc: 'Open the downloaded APK. If Android asks for permission, tap Settings → Allow from this source (for Chrome/Files) and return back.'
            },
            {
              step: '03',
              title: 'Install or Update in Place',
              desc: 'Tap Install (or Update if you already have SonicView). Your saved playlists, favorites, and recent searches stay intact.'
            }
          ].map(({ step, title, desc }) => (
            <div
              key={step}
              style={{
                background: 'rgba(14, 14, 18, 0.94)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '20px',
                padding: '20px'
              }}
            >
              <div
                style={{
                  display: 'inline-block',
                  fontSize: '0.75rem',
                  fontWeight: 800,
                  color: '#c084fc',
                  background: 'rgba(168, 85, 247, 0.14)',
                  border: '1px solid rgba(168, 85, 247, 0.3)',
                  padding: '3px 10px',
                  borderRadius: '999px',
                  marginBottom: '12px'
                }}
              >
                STEP {step}
              </div>
              <h3 style={{ fontSize: '1.02rem', fontWeight: 700, margin: '0 0 8px' }}>{title}</h3>
              <p style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.62)', lineHeight: 1.55, margin: 0 }}>
                {desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Recent App Versions / Releases */}
      <section
        id="releases"
        style={{
          maxWidth: '920px',
          margin: '0 auto',
          padding: '24px 20px 80px'
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            marginBottom: '20px'
          }}
        >
          <div>
            <span
              style={{
                fontSize: '0.74rem',
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: '#c084fc'
              }}
            >
              VERSION HISTORY
            </span>
            <h2 style={{ fontSize: '1.7rem', fontWeight: 800, margin: '4px 0 0' }}>
              All Recent App Versions
            </h2>
          </div>

          <a
            href={GITHUB_RELEASES_PAGE}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: 'rgba(255,255,255,0.75)',
              fontSize: '0.85rem',
              fontWeight: 600,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '999px',
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.12)'
            }}
          >
            GitHub Releases <ExternalLink size={13} />
          </a>
        </div>

        {loadingReleases && (
          <div style={{ fontSize: '0.84rem', color: 'rgba(255,255,255,0.5)', marginBottom: '14px' }}>
            Checking GitHub Releases for updates...
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {releases.map((rel, idx) => (
            <div
              key={rel.id}
              style={{
                background: 'rgba(14, 14, 18, 0.94)',
                border: idx === 0
                  ? '1px solid rgba(168, 85, 247, 0.45)'
                  : '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '20px',
                padding: '20px 22px'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                  flexWrap: 'wrap',
                  marginBottom: '12px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '1.1rem', fontWeight: 800 }}>{rel.name}</span>
                  <span
                    style={{
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      padding: '3px 10px',
                      borderRadius: '999px',
                      background: idx === 0 ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255,255,255,0.08)',
                      color: idx === 0 ? '#34d399' : 'rgba(255,255,255,0.75)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    {idx === 0 ? <CheckCircle2 size={12} /> : <Clock size={12} />}
                    {idx === 0 ? `Latest • ${rel.tag_name}` : rel.tag_name}
                  </span>
                  {rel.published_at && (
                    <span style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.5)' }}>
                      {formatDate(rel.published_at)}
                    </span>
                  )}
                </div>

                <a
                  href={rel.apkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    background: idx === 0 ? '#a855f7' : 'rgba(255,255,255,0.09)',
                    color: '#fff',
                    padding: '8px 16px',
                    borderRadius: '999px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <Download size={14} />
                  {rel.apkSizeMb ? `Download APK (${rel.apkSizeMb})` : 'Download APK'}
                </a>
              </div>

              <pre
                style={{
                  margin: 0,
                  whiteSpace: 'pre-wrap',
                  fontFamily: 'inherit',
                  fontSize: '0.86rem',
                  lineHeight: 1.6,
                  color: 'rgba(255, 255, 255, 0.72)'
                }}
              >
                {rel.body}
              </pre>
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer
        style={{
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
          padding: '32px 20px 40px',
          textAlign: 'center',
          color: 'rgba(255, 255, 255, 0.5)',
          fontSize: '0.8rem',
          lineHeight: 1.65
        }}
      >
        <div style={{ maxWidth: '820px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'center' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'rgba(255,255,255,0.75)', fontWeight: 600 }}>
            <ShieldCheck size={14} color="#a855f7" /> SonicView • Official Website &amp; Releases
          </div>
          <p style={{ margin: 0 }}>
            SonicView is an independent project and is not connected with, sponsored by, or affiliated with YouTube or Google. Please use this service at your own risk.
          </p>
          <p style={{ margin: 0 }}>
            All album artwork, music titles, and artist information displayed on this website are sourced from SonicView&apos;s own music interface and are presented solely for informational and visual purposes. All rights remain with their respective owners, artists, record labels, and copyright holders. SonicView is completely open-source software and welcomes contributions from everyone to help make it a big success.
          </p>
          <p style={{ margin: 0, color: 'rgba(255,255,255,0.72)', fontWeight: 600 }}>
            Developed and maintained by Agnish Mondal.
          </p>
        </div>
      </footer>
    </div>
  );
}
