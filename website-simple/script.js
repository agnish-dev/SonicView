// Generate lightweight hero waveform bars
const waveWrap = document.getElementById('heroWave');
if (waveWrap) {
  for (let i = 0; i < 32; i++) {
    const bar = document.createElement('span');
    bar.className = 'wave-bar';
    const dist = Math.abs(i - 15.5) / 15.5;
    const h = Math.round(14 + (1 - dist * 0.7) * 34 + ((i * 11) % 10));
    bar.style.height = `${h}px`;
    bar.style.setProperty('--dur', `${0.9 + (i % 5) * 0.18}s`);
    bar.style.setProperty('--delay', `${(i % 6) * 0.08}s`);
    waveWrap.appendChild(bar);
  }
}

// Smooth scroll-triggered reveal
const reveals = document.querySelectorAll('.reveal, .reveal-left, .reveal-right');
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
reveals.forEach((el) => observer.observe(el));

// Showcase screen switcher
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

const phoneScreen = document.getElementById('phoneScreen');
const tabsWrap = document.getElementById('previewTabs');

function renderScreen(key) {
  const data = SCREENS[key];
  if (!data || !phoneScreen) return;
  phoneScreen.innerHTML = `
    <div class="mock-banner">
      <div class="eyebrow" style="margin-bottom:4px;">${data.eyebrow}</div>
      <div class="mock-title">${data.title}</div>
      <div class="mock-sub" style="margin-top:4px;color:#e2e8f0;">${data.desc}</div>
    </div>
    <div class="mock-list">
      ${data.rows
        .map(
          ([left, right]) => `
        <div class="mock-row">
          <span>${left}</span>
          <span>${right}</span>
        </div>`
        )
        .join('')}
    </div>
  `;
}

if (tabsWrap) {
  renderScreen('home');
  tabsWrap.addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (!btn) return;
    tabsWrap.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    renderScreen(btn.dataset.screen);
  });
}

// Mobile menu toggle
const menuBtn = document.getElementById('menuBtn');
const navLinks = document.getElementById('navLinks');
if (menuBtn && navLinks) {
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = navLinks.classList.toggle('open');
    menuBtn.classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  navLinks.querySelectorAll('a').forEach((a) =>
    a.addEventListener('click', () => {
      navLinks.classList.remove('open');
      menuBtn.classList.remove('open');
      menuBtn.setAttribute('aria-expanded', 'false');
    })
  );
  document.addEventListener('click', (e) => {
    if (!navLinks.contains(e.target) && !menuBtn.contains(e.target)) {
      navLinks.classList.remove('open');
      menuBtn.classList.remove('open');
      menuBtn.setAttribute('aria-expanded', 'false');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      navLinks.classList.remove('open');
      menuBtn.classList.remove('open');
      menuBtn.setAttribute('aria-expanded', 'false');
    }
  });
}

// Dynamic copyright year
const yearEl = document.getElementById('year');
if (yearEl) {
  yearEl.textContent = String(new Date().getFullYear());
}
