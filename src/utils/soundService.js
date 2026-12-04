/**
 * Ahmed's Paper V3.0 (Part 3A) — MIVRA Signature Notification Chime & Audio/Haptics Service
 * 100% offline Web Audio API synthesis (zero external audio files, zero network calls).
 */

let sharedAudioCtx = null;
let runtimePrefs = {
  soundEnabled: true,
  hapticsEnabled: true,
};

export function syncAudioHapticsPrefs(prefs = {}) {
  if (typeof prefs.soundEnabled === 'boolean') {
    runtimePrefs.soundEnabled = prefs.soundEnabled;
  }
  if (typeof prefs.hapticsEnabled === 'boolean') {
    runtimePrefs.hapticsEnabled = prefs.hapticsEnabled;
  }
  return { ...runtimePrefs };
}

export function getAudioHapticsPrefs() {
  return { ...runtimePrefs };
}

function getOrCreateAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume?.().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Safely primes/unlocks the Web AudioContext on first user gesture.
 */
export function unlockAudioEngine() {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume?.().catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Pure descriptor for the MIVRA Signature Chime waveform (~280ms total):
 * Warm minimalist two-note crystalline rising fifth (E5 -> B5) with subtle harmonic shimmer.
 */
export const MIVRA_CHIME_SPEC = {
  durationMs: 280,
  notes: [
    { freqHz: 659.25, overtoneHz: 1318.5, startSec: 0, decaySec: 0.17, gain: 0.085 },
    { freqHz: 987.77, overtoneHz: 1975.53, startSec: 0.09, decaySec: 0.19, gain: 0.095 },
  ],
};

/**
 * Synthesizes and plays the MIVRA Signature Notification Chime (~280ms).
 * Fails silently if disabled, muted, or blocked by browser autoplay policy.
 */
export function playMivraChime({ force = false, audioContext = null } = {}) {
  if (!force && !runtimePrefs.soundEnabled) return false;

  const ctx = audioContext || getOrCreateAudioContext();
  if (!ctx || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
    return false;
  }

  try {
    if (ctx.state === 'suspended') {
      ctx.resume?.().catch(() => {});
    }

    const now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;

    for (const note of MIVRA_CHIME_SPEC.notes) {
      const start = now + note.startSec;
      const stop = start + note.decaySec + 0.03;

      // Fundamental warm sine tone
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freqHz, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(note.gain, start + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.decaySec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(stop);

      // Gentle crystalline harmonic shimmer (2x octave, very soft)
      const shimmer = ctx.createOscillator();
      const shimmerGain = ctx.createGain();
      shimmer.type = 'triangle';
      shimmer.frequency.setValueAtTime(note.overtoneHz, start);

      shimmerGain.gain.setValueAtTime(0.0001, start);
      shimmerGain.gain.linearRampToValueAtTime(note.gain * 0.22, start + 0.012);
      shimmerGain.gain.exponentialRampToValueAtTime(0.0001, start + note.decaySec * 0.72);

      shimmer.connect(shimmerGain);
      shimmerGain.connect(ctx.destination);
      shimmer.start(start);
      shimmer.stop(stop);
    }

    return true;
  } catch {
    return false;
  }
}

export function isHapticsEnabled() {
  return Boolean(runtimePrefs.hapticsEnabled);
}
