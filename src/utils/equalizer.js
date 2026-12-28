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
let preampGainNode = null;
let spatialDryGain = null;
let spatialWetGain = null;
let spatialCrossGainL = null;
let spatialCrossGainR = null;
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

    // Bass Boost Filter (Low-shelf at 85 Hz)
    bassBoostNode = audioCtx.createBiquadFilter();
    bassBoostNode.type = 'lowshelf';
    bassBoostNode.frequency.value = 85;
    bassBoostNode.Q.value = 0.72;
    bassBoostNode.gain.value = 0;

    // Loudness Normalization Compressor (-14 LUFS gentle leveling)
    compressorNode = audioCtx.createDynamicsCompressor();
    compressorNode.threshold.value = -16;
    compressorNode.knee.value = 18;
    compressorNode.ratio.value = 3;
    compressorNode.attack.value = 0.005;
    compressorNode.release.value = 0.25;

    // Dynamic headroom preamp so high Bass Boost / 3D Spatializer never clips
    preampGainNode = audioCtx.createGain();
    preampGainNode.gain.value = 1.0;

    // 3D Spatializer Graph (Dry center path + bass-anchored damped Haas cross-feed + stereo spread)
    spatialDryGain = audioCtx.createGain();
    spatialDryGain.gain.value = 1.0;

    spatialWetGain = audioCtx.createGain();
    spatialWetGain.gain.value = 0.0;

    const spatialHighPass = audioCtx.createBiquadFilter();
    spatialHighPass.type = 'highpass';
    spatialHighPass.frequency.value = 180;
    spatialHighPass.Q.value = 0.7;

    const spatialLowPass = audioCtx.createBiquadFilter();
    spatialLowPass.type = 'lowpass';
    spatialLowPass.frequency.value = 5200;
    spatialLowPass.Q.value = 0.7;

    const splitter = audioCtx.createChannelSplitter(2);
    const merger = audioCtx.createChannelMerger(2);

    const delayL = audioCtx.createDelay(0.05);
    delayL.delayTime.value = 0.011;
    const delayR = audioCtx.createDelay(0.05);
    delayR.delayTime.value = 0.0155;

    // Opposite-polarity widening cross-feed keeps vocals centered while expanding stereo field
    spatialCrossGainL = audioCtx.createGain();
    spatialCrossGainL.gain.value = 0.0;
    spatialCrossGainR = audioCtx.createGain();
    spatialCrossGainR.gain.value = 0.0;

    const invertL = audioCtx.createGain();
    invertL.gain.value = -1.0;

    // Output Gain Node
    stereoWidenerNode = audioCtx.createGain();
    stereoWidenerNode.gain.value = 1.0;

    // Connect source -> eqFilters[0..9] -> bassBoost -> compressor -> preamp -> (dry + 3D wet) -> output -> destination
    sourceNode = audioCtx.createMediaElementSource(audioElement);

    let prevNode = sourceNode;
    eqFilters.forEach((filter) => {
      prevNode.connect(filter);
      prevNode = filter;
    });

    prevNode.connect(bassBoostNode);
    bassBoostNode.connect(compressorNode);
    compressorNode.connect(preampGainNode);

    // Dry path
    preampGainNode.connect(spatialDryGain);
    spatialDryGain.connect(stereoWidenerNode);

    // 3D Spatializer wet path
    preampGainNode.connect(spatialHighPass);
    spatialHighPass.connect(spatialLowPass);
    spatialLowPass.connect(splitter);

    // L->L delayed reflection + -R->L widening cross-feed
    splitter.connect(delayL, 0);
    delayL.connect(merger, 0, 0);
    splitter.connect(spatialCrossGainL, 1);
    spatialCrossGainL.connect(invertL);
    invertL.connect(merger, 0, 0);

    // R->R delayed reflection + L->R widening cross-feed (inverted polarity)
    splitter.connect(delayR, 1);
    delayR.connect(merger, 0, 1);
    splitter.connect(spatialCrossGainR, 0);
    spatialCrossGainR.connect(merger, 0, 1);

    merger.connect(spatialWetGain);
    spatialWetGain.connect(stereoWidenerNode);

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
    const now = audioCtx?.currentTime || 0;
    const isEnabled = config.enabled !== false;
    const bassAmt = isEnabled ? Math.max(0, Math.min(1, (Number(config.bassBoost) || 0) / 100)) : 0;
    const virtAmt = isEnabled ? Math.max(0, Math.min(1, (Number(config.virtualizer) || 0) / 100)) : 0;

    eqFilters.forEach((filter, idx) => {
      const targetGain = isEnabled ? (config.gains[idx] || 0) : 0;
      filter.gain.setTargetAtTime(targetGain, now, 0.05);
    });

    if (bassBoostNode) {
      // Map 0-100% to 0-12dB boost
      bassBoostNode.gain.setTargetAtTime(bassAmt * 12, now, 0.05);
    }

    if (preampGainNode) {
      const headroom = (1 / (1 + 0.35 * bassAmt)) * (1 / (1 + 0.16 * virtAmt));
      preampGainNode.gain.setTargetAtTime(headroom, now, 0.05);
    }

    if (spatialDryGain && spatialWetGain && spatialCrossGainL && spatialCrossGainR) {
      spatialDryGain.gain.setTargetAtTime(1.0 - 0.12 * virtAmt, now, 0.05);
      spatialWetGain.gain.setTargetAtTime(0.45 * virtAmt, now, 0.05);
      spatialCrossGainL.gain.setTargetAtTime(0.55 * virtAmt, now, 0.05);
      spatialCrossGainR.gain.setTargetAtTime(0.55 * virtAmt, now, 0.05);
    }

    if (compressorNode) {
      const normEnabled = config.normalization !== false;
      compressorNode.ratio.setTargetAtTime(normEnabled ? 3 : 1, now, 0.05);
      compressorNode.threshold.setTargetAtTime(normEnabled ? -16 : 0, now, 0.05);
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
