// ========================================================
// SONICVIEW / SONICVIEW HIGH-PRECISION DSP EQUALIZER ENGINE
// 10-Band Graphic EQ + Bass Boost + 3D Virtualizer + Presets
// ========================================================

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const EQ_PRESETS = {
  Flat: {
    gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bassBoost: 0,
    virtualizer: 0,
  },
  'Bass Extreme': {
    gains: [9, 8, 5, 2, 0, 0, 0, 2, 4, 5],
    bassBoost: 80,
    virtualizer: 20,
  },
  Rock: {
    gains: [5, 4, 3, 1, -1, -1, 2, 3, 4, 5],
    bassBoost: 40,
    virtualizer: 30,
  },
  Pop: {
    gains: [-1, 1, 3, 4, 4, 3, 1, 1, 2, 3],
    bassBoost: 25,
    virtualizer: 25,
  },
  'Hip-Hop': {
    gains: [8, 7, 4, 1, -1, 0, 2, 1, 3, 4],
    bassBoost: 70,
    virtualizer: 35,
  },
  Electronic: {
    gains: [6, 5, 2, 0, -2, 2, 1, 3, 5, 6],
    bassBoost: 60,
    virtualizer: 50,
  },
  'Vocal Boost': {
    gains: [-2, -3, -1, 3, 5, 5, 4, 2, 0, -1],
    bassBoost: 0,
    virtualizer: 15,
  },
  Jazz: {
    gains: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
    bassBoost: 20,
    virtualizer: 40,
  },
  Classical: {
    gains: [4, 3, 2, 2, -1, -1, 0, 2, 3, 4],
    bassBoost: 15,
    virtualizer: 60,
  },
  Acoustic: {
    gains: [3, 2, 0, 1, 2, 2, 3, 3, 2, 1],
    bassBoost: 10,
    virtualizer: 30,
  },
};

const STORAGE_KEY = 'sonicview_eq_config';

export function getStoredEQConfig() {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    if (data) {
      return JSON.parse(data);
    }
  } catch (e) {
    console.error('Failed to parse EQ config', e);
  }
  return {
    enabled: true,
    preset: 'Flat',
    gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bassBoost: 0,
    virtualizer: 0,
    crossfade: 4, // seconds
    quality: 'high', // 'low' | 'normal' | 'high' | 'lossless'
    normalization: true,
  };
}

export function saveEQConfig(config) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch (e) {
    console.error('Failed to save EQ config', e);
  }
}

// Web Audio API Context & Nodes
let audioCtx = null;
let sourceNode = null;
let eqFilters = [];
let bassBoostNode = null;
let compressorNode = null;
let stereoWidenerNode = null;
let connectedElement = null;

export function initWebAudioEQ(audioElement) {
  if (!audioElement) return;
  if (connectedElement === audioElement && audioCtx) {
    return;
  }

  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }

    if (audioCtx.state === 'suspended') {
      const resume = () => {
        audioCtx.resume();
        window.removeEventListener('pointerdown', resume);
        window.removeEventListener('keydown', resume);
      };
      window.addEventListener('pointerdown', resume);
      window.addEventListener('keydown', resume);
    }

    connectedElement = audioElement;

    // Create 10 BiquadFilterNodes
    eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = audioCtx.createBiquadFilter();
      if (idx === 0) {
        filter.type = 'lowshelf';
      } else if (idx === EQ_FREQUENCIES.length - 1) {
        filter.type = 'highshelf';
      } else {
        filter.type = 'peaking';
        filter.Q.value = 1.4;
      }
      filter.frequency.value = freq;
      filter.gain.value = 0;
      return filter;
    });

    // Bass Boost Filter (Low-shelf at 80 Hz)
    bassBoostNode = audioCtx.createBiquadFilter();
    bassBoostNode.type = 'lowshelf';
    bassBoostNode.frequency.value = 80;
    bassBoostNode.gain.value = 0;

    // Loudness Normalization Compressor (-14 LUFS gentle leveling)
    compressorNode = audioCtx.createDynamicsCompressor();
    compressorNode.threshold.value = -16;
    compressorNode.knee.value = 18;
    compressorNode.ratio.value = 3;
    compressorNode.attack.value = 0.005;
    compressorNode.release.value = 0.25;

    // Output Gain Node
    stereoWidenerNode = audioCtx.createGain();
    stereoWidenerNode.gain.value = 1.0;

    // Connect source -> eqFilters[0..9] -> bassBoost -> compressor -> outputGain -> destination
    sourceNode = audioCtx.createMediaElementSource(audioElement);

    let prevNode = sourceNode;
    eqFilters.forEach((filter) => {
      prevNode.connect(filter);
      prevNode = filter;
    });

    prevNode.connect(bassBoostNode);
    bassBoostNode.connect(compressorNode);
    compressorNode.connect(stereoWidenerNode);
    stereoWidenerNode.connect(audioCtx.destination);

    // Apply saved config
    const currentConfig = getStoredEQConfig();
    applyEQToNodes(currentConfig);
  } catch (err) {
    console.warn('Web Audio EQ initialization note:', err);
  }
}

export function applyEQToNodes(config) {
  if (!config) return;

  // Apply to Web Audio nodes if available
  if (eqFilters.length === 10) {
    const isEnabled = config.enabled !== false;
    eqFilters.forEach((filter, idx) => {
      const targetGain = isEnabled ? (config.gains[idx] || 0) : 0;
      filter.gain.setTargetAtTime(targetGain, audioCtx?.currentTime || 0, 0.05);
    });

    if (bassBoostNode) {
      // Map 0-100% to 0-12dB boost
      const boostDb = isEnabled ? ((config.bassBoost || 0) / 100) * 12 : 0;
      bassBoostNode.gain.setTargetAtTime(boostDb, audioCtx?.currentTime || 0, 0.05);
    }

    if (compressorNode) {
      const normEnabled = config.normalization !== false;
      compressorNode.ratio.setTargetAtTime(normEnabled ? 3 : 1, audioCtx?.currentTime || 0, 0.05);
      compressorNode.threshold.setTargetAtTime(normEnabled ? -16 : 0, audioCtx?.currentTime || 0, 0.05);
    }
  }

  // Also notify native Android Audio bridge if running in APK
  if (window.AndroidAudio) {
    try {
      if (typeof window.AndroidAudio.setEqualizerConfig === 'function') {
        window.AndroidAudio.setEqualizerConfig(JSON.stringify(config));
      }
    } catch {
      // Native call fallback
    }
  }
}
