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

    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      observer.disconnect();
      document.removeEventListener('keydown', onKeyDown);
      document.title = prevTitle;
    };
  }, []);

  const currentScreen = SCREENS[activeScreen] || SCREENS.home;
  const year = new Date().getFullYear();

  return (
    <div className="sv-site" onClick={(e) => {
      if (menuOpen && !e.target.closest('.sv-nav-inner')) setMenuOpen(false);
    }}>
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

          <div className="sv-nav-right">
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
              className={`sv-menu-btn ${menuOpen ? 'open' : ''}`}
              aria-label="Toggle menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <span />
              <span />
            </button>
          </div>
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
          <div className="sv-footer-top">
            <a href="#hero" className="sv-brand">
              <img src="/dna.png" alt="SonicView" className="sv-brand-icon" />
              <span>SonicView</span>
            </a>

            <a
              href="https://github.com/agnish-dev/SonicView/releases"
              target="_blank"
              rel="noopener noreferrer"
              className="sv-release-link"
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2z" />
              </svg>
              <span>SonicView GitHub Releases</span>
            </a>
          </div>

          <p className="sv-footer-about">
            SonicView is an open-source music experience developed and managed by <strong>Agnish</strong>, built with a passion for music, innovation, and community-driven development. Developers are warmly encouraged to contribute, collaborate, and help shape the future of SonicView.
          </p>

          <div className="sv-follow">
            <span className="sv-follow-label">Follow me</span>
            <div className="sv-social-links">
              <a href="https://x.com/hey_agnish" target="_blank" rel="noopener noreferrer" aria-label="X" className="sv-social-btn">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                </svg>
              </a>
              <a href="https://github.com/agnish-dev" target="_blank" rel="noopener noreferrer" aria-label="GitHub" className="sv-social-btn">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2z" />
                </svg>
              </a>
              <a href="https://www.instagram.com/hey_agnish/" target="_blank" rel="noopener noreferrer" aria-label="Instagram" className="sv-social-btn">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                  <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                  <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                </svg>
              </a>
              <a href="https://www.linkedin.com/in/mondalagnish05/" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn" className="sv-social-btn">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
                </svg>
              </a>
            </div>
          </div>

          <div className="sv-copyright">
            © {year} SonicView. Open-source &amp; built for music lovers.
          </div>
        </div>
      </footer>
    </div>
  );
}
