import { useEffect, useState } from 'react';
import './sonicview-site.css';

const SCREENS = {
  home: {
    eyebrow: 'Daily Mix',
    title: 'Home Screen',
    desc: 'Time-aware picks, quick mixes, and your recent tracks.',
    rows: [
      ['Starlight Circuit', 'Aether Pulse'],
      ['Liquid Horizon', 'Vesper'],
      ['Golden Echo', 'Solara'],
    ],
  },
  discovery: {
    eyebrow: 'Sonic Radar',
    title: 'Music Discovery',
    desc: 'Fresh artists and mood orbits matched to your taste.',
    rows: [
      ['Synthwave Drift', '124 BPM'],
      ['Dream Pop', '96 BPM'],
      ['Late Night Lo-Fi', '84 BPM'],
    ],
  },
  playlist: {
    eyebrow: 'Smart Collection',
    title: 'Playlist View',
    desc: 'Ambient artwork colors with smooth track sequencing.',
    rows: [
      ['01 • Electric Dusk', '3:42'],
      ['02 • Pulse Mirage', '4:08'],
      ['03 • Afterglow', '4:51'],
    ],
  },
  library: {
    eyebrow: 'Offline Ready',
    title: 'Music Library',
    desc: 'Saved playlists, favorites, and local device audio.',
    rows: [
      ['Offline Vault', '64 tracks'],
      ['Favorites', '128 tracks'],
      ['Device Files', 'FLAC / MP3'],
    ],
  },
  profile: {
    eyebrow: 'Listening Identity',
    title: 'User Profile',
    desc: 'Your top genres, daily streaks, and listening time.',
    rows: [
      ['Monthly Listen', '42h 18m'],
      ['Rhythm Streak', '16 Days'],
      ['Top Vibe', 'Electronic'],
    ],
  },
};

const FEATURES = [
  {
    num: '01',
    title: 'Dual Recommendation Engines',
    desc: 'Enjoy a fast standard Up Next queue, or unlock the on-device Advanced Recommendation Engine for deep, mood-matched multi-seed discovery.',
  },
  {
    num: '02',
    title: '10-Band Studio EQ & 3D Audio',
    desc: 'Sculpt every frequency from 32 Hz to 16 kHz with clean low-shelf Bass Boost, 3D Spatializer stereo depth, and 10 tuned acoustic presets.',
  },
  {
    num: '03',
    title: 'Offline Vault & Wi-Fi Saver',
    desc: 'Download single tracks or entire playlists for zero-internet playback, with a smart Wi-Fi Only mode that protects your mobile data.',
  },
  {
    num: '04',
    title: 'Real-Time Synced Lyrics',
    desc: 'Follow every beat with live synced word and line highlights, smooth auto-scroll, and one-tap romanization right inside the player.',
  },
  {
    num: '05',
    title: '100% Music-Only Focus',
    desc: 'Built-in strict filtering keeps podcasts, web-series episodes, talks, and clutter out of your Home feed, search, and queues.',
  },
  {
    num: '06',
    title: 'Dark, Light & Accent Glow',
    desc: 'Switch effortlessly between pure AMOLED Dark and crisp Light Mode, styled with custom Accent Glow colors across every screen.',
  },
  {
    num: '07',
    title: 'Crossfade & Background Play',
    desc: 'Smooth track-to-track crossfade, loudness normalization, lock-screen media controls, and a built-in Sleep Timer for late-night sessions.',
  },
  {
    num: '08',
    title: 'On-Device Listening Stats',
    desc: 'Explore your listen time, daily streaks, peak listening hour, top artists, and 7-day activity — calculated 100% privately on your device.',
  },
  {
    num: '09',
    title: 'Playlists, Local Audio & Backups',
    desc: 'Build custom playlists, play local MP3, FLAC, and WAV files, and export or restore your entire library anytime with one JSON tap.',
  },
];

const WAVE_BARS = Array.from({ length: 32 }, (_, i) => {
  const dist = Math.abs(i - 15.5) / 15.5;
  return {
    height: Math.round(14 + (1 - dist * 0.7) * 34 + ((i * 11) % 10)),
    dur: `${0.9 + (i % 5) * 0.18}s`,
    delay: `${(i % 6) * 0.08}s`,
  };
});

export default function SonicViewSite() {
  const [activeScreen, setActiveScreen] = useState('home');
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'SonicView — Your Music. Your Rhythm.';

    const els = document.querySelectorAll('.sv-reveal, .sv-reveal-left, .sv-reveal-right');
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
          } else {
            entry.target.classList.remove('visible');
          }
        });
      },
      { threshold: 0.12 }
    );
    els.forEach((el) => observer.observe(el));

    return () => {
      observer.disconnect();
      document.title = prevTitle;
    };
  }, []);

  const currentScreen = SCREENS[activeScreen] || SCREENS.home;
  const year = new Date().getFullYear();

  return (
    <div className="sv-site">
      <div className="sv-ambient-bg" aria-hidden="true">
        <div className="sv-orb sv-orb-purple" />
        <div className="sv-orb sv-orb-blue" />
      </div>

      {/* Navbar */}
      <header className="sv-navbar">
        <div className="sv-nav-inner">
          <a href="#hero" className="sv-brand">
            <img src="/dna.png" alt="SonicView" className="sv-brand-icon" />
            <span>SonicView</span>
          </a>

          <nav className={`sv-nav-links ${menuOpen ? 'open' : ''}`}>
            <a href="#about" onClick={() => setMenuOpen(false)}>About</a>
            <a href="#features" onClick={() => setMenuOpen(false)}>Features</a>
            <a href="#preview" onClick={() => setMenuOpen(false)}>Showcase</a>
            <a href="#cta" onClick={() => setMenuOpen(false)}>Explore</a>
          </nav>

          <a href="/SonicView.apk" download="SonicView.apk" className="sv-btn sv-btn-sm sv-btn-primary sv-nav-cta">
            <svg viewBox="3 5 18 11" width="30" height="19" fill="currentColor" aria-hidden="true">
              <path d="M17.6 9.48l1.84-3.18c.16-.31.04-.69-.26-.85-.29-.15-.65-.06-.83.22l-1.88 3.24a11.463 11.463 0 0 0-8.94 0L5.65 5.67c-.19-.29-.55-.38-.84-.22-.3.16-.42.54-.26.85l1.84 3.18C4.88 10.77 3.84 12.66 3.55 14.8h16.9c-.29-2.14-1.33-4.03-2.85-5.32zM8.5 12.5a.85.85 0 1 1 0-1.7.85.85 0 0 1 0 1.7zm7 0a.85.85 0 1 1 0-1.7.85.85 0 0 1 0 1.7z" />
            </svg>
            <span className="sv-nav-cta-text">
              <span className="sv-nav-cta-sub">Android</span>
              <span className="sv-nav-cta-main">Download</span>
            </span>
          </a>

          <button
            type="button"
            className="sv-menu-btn"
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <span />
            <span />
          </button>
        </div>
      </header>

      <main className="sv-main">
        {/* Hero */}
        <section id="hero" className="sv-hero sv-container">
          <h1 className="sv-hero-title">
            <span className="sv-hero-line-main sv-reveal-left">MUSIC THAT</span>
            <span className="sv-gradient-text sv-block sv-hero-line-sub sv-reveal-right">MOVES WITH YOUR MOOD.</span>
          </h1>
          <p className="sv-hero-sub sv-reveal">
            Discover a smarter way to experience music. SonicView brings personalized music
            recommendations, mood-based discovery, and a seamless streaming experience together —
            helping you find the perfect soundtrack for every moment.
          </p>

          <div className="sv-hero-actions sv-reveal">
            <a href="#preview" className="sv-btn sv-btn-primary">
              Explore SonicView
            </a>
            <a href="#features" className="sv-btn sv-btn-ghost">
              Discover Features
            </a>
          </div>

          <div className="sv-wave-card sv-reveal" aria-hidden="true">
            <div className="sv-wave-bars">
              {WAVE_BARS.map((bar, idx) => (
                <span
                  key={idx}
                  className="sv-wave-bar"
                  style={{
                    height: `${bar.height}px`,
                    '--dur': bar.dur,
                    '--delay': bar.delay,
                  }}
                />
              ))}
            </div>
          </div>
        </section>

        {/* About */}
        <section id="about" className="sv-section sv-container">
          <div className="sv-about-grid">
            <div className="sv-reveal">
              <span className="sv-eyebrow">About SonicView</span>
              <h2 className="sv-section-title">
                BEYOND JUST <span className="sv-gradient-text">STREAMING MUSIC.</span>
              </h2>
              <p className="sv-body-text">
                Music is more than sound. It&apos;s an emotion, a feeling, and a reflection of every
                moment.
              </p>
              <p className="sv-body-text" style={{ marginTop: '12px' }}>
                SonicView is a free and open-source music streaming platform built to make music
                discovery more personal and meaningful.
              </p>
              <p className="sv-body-text" style={{ marginTop: '12px' }}>
                With a strong focus on intelligent recommendations and mood-based discovery,
                SonicView helps you explore music that resonates with how you feel.
              </p>
              <p className="sv-body-text" style={{ marginTop: '12px' }}>
                Whether you&apos;re feeling energetic, relaxed, focused, nostalgic, or somewhere in
                between, there&apos;s always a sound waiting to match your vibe.
              </p>
              <p
                className="sv-body-text"
                style={{ marginTop: '14px', color: '#ffffff', fontWeight: 700 }}
              >
                Discover music differently. Experience every mood with SonicView.
              </p>
              <div className="sv-stats-row">
                <div className="sv-stat-pill">
                  <strong>10-Band</strong>
                  <span>Studio EQ &amp; DSP</span>
                </div>
                <div className="sv-stat-pill">
                  <strong>Offline</strong>
                  <span>Saved Playlists</span>
                </div>
                <div className="sv-stat-pill">
                  <strong>Music Only</strong>
                  <span>Zero Distractions</span>
                </div>
              </div>
            </div>

            <div className="sv-about-card sv-glass sv-reveal">
              <div className="sv-about-card-head">
                <span className="sv-dot sv-dot-purple" />
                <span className="sv-dot sv-dot-blue" />
                <span className="sv-about-label">Now Resonating</span>
              </div>
              <div className="sv-track-preview">
                <div className="sv-album-art" />
                <div>
                  <div className="sv-track-name">Midnight Horizon</div>
                  <div className="sv-track-artist">Aether Pulse • Spatial Audio</div>
                </div>
                <span className="sv-match-tag">98% DNA</span>
              </div>
              <div className="sv-mini-progress">
                <div className="sv-mini-progress-fill" />
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="sv-section sv-container">
          <div className="sv-section-head sv-reveal">
            <span className="sv-eyebrow">Core Capabilities</span>
            <h2 className="sv-section-title">
              Built For Pure <span className="sv-gradient-text">Listening.</span>
            </h2>
          </div>

          <div className="sv-features-grid">
            {FEATURES.map((f, idx) => {
              const fromLeft = idx < 2 || idx === 3 || idx === 4 || idx === 6;
              return (
                <article
                  key={f.num}
                  className={`sv-feature-card sv-glass ${fromLeft ? 'sv-reveal-left' : 'sv-reveal-right'}`}
                  style={{ transitionDelay: `${(idx % 3) * 75}ms` }}
                >
                  <h3>{f.title}</h3>
                  <p>{f.desc}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* App Preview */}
        <section id="preview" className="sv-section sv-container">
          <div className="sv-section-head sv-reveal">
            <span className="sv-eyebrow">Application Showcase</span>
            <h2 className="sv-section-title">
              DESIGNED FOR <span className="sv-gradient-text">YOUR RHYTHM.</span>
            </h2>
          </div>

          <div className="sv-preview-tabs sv-reveal">
            {Object.keys(SCREENS).map((key) => (
              <button
                key={key}
                type="button"
                className={`sv-tab-btn ${activeScreen === key ? 'active' : ''}`}
                onClick={() => setActiveScreen(key)}
              >
                {key === 'home'
                  ? 'Home'
                  : key === 'discovery'
                    ? 'Discovery'
                    : key === 'playlist'
                      ? 'Playlist'
                      : key === 'library'
                        ? 'Library'
                        : 'Profile'}
              </button>
            ))}
          </div>

          <div className="sv-phone-wrap sv-reveal">
            <div className="sv-phone-frame">
              <div className="sv-phone-notch" />
              <div className="sv-phone-screen">
                <div className="sv-mock-banner">
                  <div className="sv-eyebrow" style={{ marginBottom: '4px' }}>
                    {currentScreen.eyebrow}
                  </div>
                  <div className="sv-mock-title">{currentScreen.title}</div>
                  <div className="sv-mock-sub">{currentScreen.desc}</div>
                </div>
                <div className="sv-mock-list">
                  {currentScreen.rows.map(([left, right]) => (
                    <div key={left} className="sv-mock-row">
                      <span>{left}</span>
                      <span>{right}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section id="cta" className="sv-section sv-container">
          <div className="sv-cta-box sv-glass sv-reveal">
            <span className="sv-eyebrow">Ready When You Are</span>
            <h2 className="sv-section-title">
              YOUR NEXT MUSICAL OBSESSION <span className="sv-gradient-text">STARTS HERE.</span>
            </h2>
            <p className="sv-body-text sv-cta-sub">
              Discover a new dimension of music with SonicView.
            </p>
            <a href="#hero" className="sv-btn sv-btn-primary">
              Explore SonicView
            </a>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="sv-footer sv-container">
        <div className="sv-footer-inner">
          <div className="sv-brand">
            <img src="/dna.png" alt="SonicView" className="sv-brand-icon" />
            <span>SonicView</span>
          </div>
          <div className="sv-footer-links">
            <a href="#cta">Contact</a>
          </div>
          <div className="sv-copyright">
            © {year} SonicView. Open-source &amp; built for music lovers.
          </div>
        </div>
      </footer>
    </div>
  );
}
