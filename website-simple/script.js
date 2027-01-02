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
  phoneScreen.replaceChildren();

  const banner = document.createElement('div');
  banner.className = 'mock-banner';
  const eyebrow = document.createElement('div');
  eyebrow.className = 'eyebrow';
  eyebrow.style.marginBottom = '4px';
  eyebrow.textContent = data.eyebrow;
  const title = document.createElement('div');
  title.className = 'mock-title';
  title.textContent = data.title;
  const sub = document.createElement('div');
  sub.className = 'mock-sub';
  sub.style.marginTop = '4px';
  sub.textContent = data.desc;
  banner.append(eyebrow, title, sub);

  const list = document.createElement('div');
  list.className = 'mock-list';
  for (const [left, right] of data.rows) {
    const row = document.createElement('div');
    row.className = 'mock-row';
    const lSpan = document.createElement('span');
    lSpan.textContent = left;
    const rSpan = document.createElement('span');
    rSpan.textContent = right;
    row.append(lSpan, rSpan);
    list.appendChild(row);
  }
  phoneScreen.append(banner, list);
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
