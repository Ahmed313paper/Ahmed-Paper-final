import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Hand,
  RotateCcw,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  TILT_GYRO_FALLBACK_MS,
  TILT_NO_SENSOR_TIMEOUT_MS,
  clampInitialBaselineDeg,
  computeTiltSteerFromDegrees,
  extractAccelerometerTiltDeg,
  extractOrientationTiltDeg,
  normalizeScreenOrientationAngle,
  smoothTiltReading,
} from '../utils/gameTiltMath.js';

function getCurrentScreenOrientationAngle() {
  if (typeof window === 'undefined') return 0;
  const raw =
    window.screen?.orientation?.angle ??
    (typeof window.orientation === 'number' ? window.orientation : 0);
  return normalizeScreenOrientationAngle(raw);
}

function requestMotionPermissionsSync() {
  const promises = [];
  if (typeof window === 'undefined') return promises;
  if (
    typeof window.DeviceOrientationEvent !== 'undefined' &&
    typeof window.DeviceOrientationEvent.requestPermission === 'function'
  ) {
    try {
      promises.push(
        Promise.resolve(window.DeviceOrientationEvent.requestPermission()).catch(() => 'denied')
      );
    } catch {
      promises.push(Promise.resolve('denied'));
    }
  }
  if (
    typeof window.DeviceMotionEvent !== 'undefined' &&
    typeof window.DeviceMotionEvent.requestPermission === 'function'
  ) {
    try {
      promises.push(
        Promise.resolve(window.DeviceMotionEvent.requestPermission()).catch(() => 'denied')
      );
    } catch {
      promises.push(Promise.resolve('denied'));
    }
  }
  return promises;
}

const STORAGE_KEY = 'mivra_secret_game_v1';

const DEFAULT_PREFS = {
  highScore: 0,
  sensitivity: 'medium', // 'low' | 'medium' | 'high'
  controlMode: 'touch', // 'tilt' | 'touch'
  muted: false,
};

const SENSITIVITY_SCALE = {
  low: 0.72,
  medium: 1.0,
  high: 1.45,
};

const SENSITIVITY_META = {
  low: { label: 'هادئ', next: 'medium' },
  medium: { label: 'متوازن', next: 'high' },
  high: { label: 'سريع', next: 'low' },
};

function loadGamePrefs() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_PREFS };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_PREFS };
    }
    return {
      highScore:
        typeof parsed.highScore === 'number' &&
        Number.isFinite(parsed.highScore) &&
        parsed.highScore >= 0
          ? Math.floor(parsed.highScore)
          : 0,
      sensitivity: ['low', 'medium', 'high'].includes(parsed.sensitivity)
        ? parsed.sensitivity
        : 'medium',
      controlMode: ['tilt', 'touch'].includes(parsed.controlMode)
        ? parsed.controlMode
        : 'touch',
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : false,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function saveGamePrefs(prefs) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        highScore:
          Number.isFinite(prefs?.highScore) && prefs.highScore >= 0
            ? Math.floor(prefs.highScore)
            : 0,
        sensitivity: ['low', 'medium', 'high'].includes(prefs?.sensitivity)
          ? prefs.sensitivity
          : 'medium',
        controlMode: ['tilt', 'touch'].includes(prefs?.controlMode)
          ? prefs.controlMode
          : 'touch',
        muted: Boolean(prefs?.muted),
      })
    );
  } catch {
    // ignore storage errors
  }
}

function safeVibrate(pattern) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore vibration errors
  }
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColorHex(hexA, hexB, t) {
  const clampT = Math.max(0, Math.min(1, t));
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(lerp(ar, br, clampT));
  const g = Math.round(lerp(ag, bg, clampT));
  const bl = Math.round(lerp(ab, bb, clampT));
  return `rgb(${r}, ${g}, ${bl})`;
}

function drawRoundedRectPath(ctx, x, y, w, h, radii) {
  const [tl = 0, tr = 0, br = 0, bl = 0] = Array.isArray(radii)
    ? radii
    : [radii, radii, radii, radii];
  const rTL = Math.min(tl, w * 0.5, h * 0.5);
  const rTR = Math.min(tr, w * 0.5, h * 0.5);
  const rBR = Math.min(br, w * 0.5, h * 0.5);
  const rBL = Math.min(bl, w * 0.5, h * 0.5);

  ctx.beginPath();
  ctx.moveTo(x + rTL, y);
  ctx.lineTo(x + w - rTR, y);
  if (rTR > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + rTR);
  ctx.lineTo(x + w, y + h - rBR);
  if (rBR > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - rBR, y + h);
  ctx.lineTo(x + rBL, y + h);
  if (rBL > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - rBL);
  ctx.lineTo(x, y + rTL);
  if (rTL > 0) ctx.quadraticCurveTo(x, y, x + rTL, y);
  ctx.closePath();
}

/**
 * Isolated Web Audio procedural sound synthesizer (zero external audio files).
 */
function createProceduralAudio() {
  let ctx = null;
  let noiseBuffer = null;
  let bgmTimer = null;
  let bgmRunning = false;
  let bgmStep = 0;
  const activeBgmNodes = new Set();

  // 16-step dark-arcade chiptune pattern (~125 BPM -> 240ms eighth-note grid)
  const BGM_LEAD_NOTES = [
    440.0, 523.25, 659.25, 523.25,
    349.23, 440.0, 523.25, 440.0,
    392.0, 493.88, 587.33, 493.88,
    329.63, 392.0, 493.88, 659.25,
  ];
  const BGM_BASS_NOTES = [
    110.0, 0, 220.0, 110.0,
    87.31, 0, 174.61, 87.31,
    98.0, 0, 196.0, 98.0,
    82.41, 0, 164.81, 98.0,
  ];

  const ensureCtx = () => {
    try {
      if (typeof window === 'undefined') return null;
      if (!ctx) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return null;
        ctx = new AudioCtor();
      }
      if (ctx.state === 'suspended') {
        const res = ctx.resume?.();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      }
      return ctx;
    } catch {
      return null;
    }
  };

  const getNoiseBuffer = (audioCtx) => {
    if (noiseBuffer) return noiseBuffer;
    const len = Math.floor(audioCtx.sampleRate * 0.35);
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buf;
    return buf;
  };

  const stopBgm = () => {
    bgmRunning = false;
    if (bgmTimer) {
      window.clearInterval(bgmTimer);
      bgmTimer = null;
    }
    activeBgmNodes.forEach((entry) => {
      try {
        entry.osc.onended = null;
        entry.osc.stop();
      } catch {
        // ignore
      }
      try {
        entry.osc.disconnect();
        entry.gain.disconnect();
      } catch {
        // ignore
      }
    });
    activeBgmNodes.clear();
  };

  const scheduleBgmStep = () => {
    try {
      if (!bgmRunning) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        stopBgm();
        return;
      }
      const audioCtx = ctx;
      if (!audioCtx || audioCtx.state === 'closed') {
        stopBgm();
        return;
      }
      if (audioCtx.state === 'suspended') return;

      const idx = bgmStep % BGM_LEAD_NOTES.length;
      bgmStep = (bgmStep + 1) % BGM_LEAD_NOTES.length;

      const now = audioCtx.currentTime;
      const leadFreq = BGM_LEAD_NOTES[idx];
      if (leadFreq > 0) {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(leadFreq, now);
        gain.gain.setValueAtTime(0.0005, now);
        gain.gain.linearRampToValueAtTime(0.036, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.2);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        const entry = { osc, gain };
        activeBgmNodes.add(entry);
        osc.onended = () => {
          activeBgmNodes.delete(entry);
          try {
            osc.disconnect();
            gain.disconnect();
          } catch {
            // ignore
          }
        };
        osc.start(now);
        osc.stop(now + 0.21);
      }

      const bassFreq = BGM_BASS_NOTES[idx];
      if (bassFreq > 0) {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(bassFreq, now);
        gain.gain.setValueAtTime(0.0005, now);
        gain.gain.linearRampToValueAtTime(0.014, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.19);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        const entry = { osc, gain };
        activeBgmNodes.add(entry);
        osc.onended = () => {
          activeBgmNodes.delete(entry);
          try {
            osc.disconnect();
            gain.disconnect();
          } catch {
            // ignore
          }
        };
        osc.start(now);
        osc.stop(now + 0.2);
      }
    } catch {
      // ignore bgm scheduling errors
    }
  };

  const startBgm = (muted) => {
    try {
      if (muted) {
        stopBgm();
        return;
      }
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const audioCtx = ensureCtx();
      if (!audioCtx || audioCtx.state === 'closed') return;
      if (bgmRunning) return;
      bgmRunning = true;
      bgmStep = 0;
      scheduleBgmStep();
      bgmTimer = window.setInterval(scheduleBgmStep, 240);
    } catch {
      // ignore bgm start errors
    }
  };

  return {
    unlock: () => {
      ensureCtx();
    },
    startBgm,
    stopBgm,
    playNearMiss: (muted, combo = 2) => {
      if (muted) return;
      try {
        const audioCtx = ensureCtx();
        if (!audioCtx) return;
        const now = audioCtx.currentTime;
        const baseFreq = 520 + Math.min(combo, 5) * 65;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, now);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.32, now + 0.13);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.075, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.17);
      } catch {
        // ignore audio errors
      }
    },
    playRecordChime: (muted) => {
      if (muted) return;
      try {
        const audioCtx = ensureCtx();
        if (!audioCtx) return;
        const now = audioCtx.currentTime;
        // Distinct 4-note ascending arcade fanfare (C5 -> E5 -> G5 -> C6)
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx, arr) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'triangle';
          const t0 = now + idx * 0.085;
          const dur = idx === arr.length - 1 ? 0.32 : 0.18;
          osc.frequency.setValueAtTime(freq, t0);
          gain.gain.setValueAtTime(0.001, t0);
          gain.gain.linearRampToValueAtTime(0.105, t0 + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(t0);
          osc.stop(t0 + dur + 0.015);
        });
      } catch {
        // ignore
      }
    },
    playPowerUp: (muted) => {
      if (muted) return;
      try {
        const audioCtx = ensureCtx();
        if (!audioCtx) return;
        const now = audioCtx.currentTime;
        [587.33, 880].forEach((freq, idx) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'triangle';
          const t0 = now + idx * 0.06;
          osc.frequency.setValueAtTime(freq, t0);
          gain.gain.setValueAtTime(0.001, t0);
          gain.gain.linearRampToValueAtTime(0.08, t0 + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(t0);
          osc.stop(t0 + 0.17);
        });
      } catch {
        // ignore
      }
    },
    playWindWhoosh: (muted) => {
      if (muted) return;
      try {
        const audioCtx = ensureCtx();
        if (!audioCtx) return;
        const now = audioCtx.currentTime;
        const src = audioCtx.createBufferSource();
        src.buffer = getNoiseBuffer(audioCtx);
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(320, now);
        filter.frequency.exponentialRampToValueAtTime(1100, now + 0.18);
        filter.Q.value = 1.6;
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.1, now + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(audioCtx.destination);
        src.start(now);
        src.stop(now + 0.3);
      } catch {
        // ignore
      }
    },
    playWarningPing: (muted) => {
      if (muted) return;
      try {
        const audioCtx = ensureCtx();
        if (!audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(920, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.04, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.1);
      } catch {
        // ignore
      }
    },
    playHitRustle: (muted) => {
      if (muted) return;
      try {
        const audioCtx = ensureCtx();
        if (!audioCtx) return;
        const now = audioCtx.currentTime;
        const src = audioCtx.createBufferSource();
        src.buffer = getNoiseBuffer(audioCtx);
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(750, now);
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0.13, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(audioCtx.destination);
        src.start(now);
        src.stop(now + 0.2);
      } catch {
        // ignore
      }
    },
    close: () => {
      try {
        stopBgm();
        if (ctx) {
          const res = ctx.close?.();
          if (res && typeof res.catch === 'function') {
            res.catch(() => {});
          }
          ctx = null;
        }
        noiseBuffer = null;
      } catch {
        // ignore
      }
    },
  };
}

const POWERUP_META = {
  shield: { color: '#38BDF8', glow: 'rgba(56, 189, 248, 0.55)' },
  slowmo: { color: '#FBBF24', glow: 'rgba(251, 191, 36, 0.55)' },
  pulse: { color: '#E2E8F0', glow: 'rgba(226, 232, 240, 0.6)' },
  repair: { color: '#FB7185', glow: 'rgba(251, 113, 133, 0.6)' },
};

class GameErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    // Contained locally so the portal never closes or resets parent App state
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        dir="rtl"
        style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100dvh',
          zIndex: 99999,
          background: '#07070A',
        }}
        className="text-white flex items-center justify-center p-6"
      >
        <div className="w-full max-w-xs rounded-3xl border border-white/15 bg-[#0D0D13] p-6 text-center space-y-4">
          <p className="text-sm font-extrabold text-white">تعذّر عرض الجولة مؤقتاً</p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false })}
              className="flex-1 h-11 rounded-2xl bg-[#E60026] text-white text-xs font-black"
            >
              إعادة المحاولة
            </button>
            <button
              type="button"
              onClick={() => this.props.onClose?.('EXPLICIT_EXIT_BUTTON')}
              className="w-11 h-11 rounded-2xl bg-white/10 text-white flex items-center justify-center"
              aria-label="خروج"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }
}

function MivraSecretGameInner({ onClose }) {
  const initialPrefs = useRef(loadGamePrefs());
  const mountTimestampRef = useRef(Date.now());
  const [isVisible, setIsVisible] = useState(false);
  const [phase, setPhase] = useState('start'); // 'start' | 'playing' | 'gameover'
  const [gameOverVisible, setGameOverVisible] = useState(false);

  const [sensitivity, setSensitivity] = useState(initialPrefs.current.sensitivity);
  const [controlMode, setControlMode] = useState(initialPrefs.current.controlMode);
  const [muted, setMuted] = useState(initialPrefs.current.muted);
  const [highScore, setHighScore] = useState(initialPrefs.current.highScore);

  const [liveScore, setLiveScore] = useState(0);
  const [rollingScore, setRollingScore] = useState(null);
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [recordPulse, setRecordPulse] = useState(false);
  const [tiltFallbackNotice, setTiltFallbackNotice] = useState(false);

  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const audioRef = useRef(null);
  const phaseRef = useRef(phase);
  const controlModeRef = useRef(controlMode);
  const prefsRef = useRef({ sensitivity, controlMode, muted, highScore });
  phaseRef.current = phase;
  controlModeRef.current = controlMode;
  prefsRef.current = { sensitivity, controlMode, muted, highScore };

  const recordPulseTimerRef = useRef(0);
  const tiltFallbackTimerRef = useRef(0);
  const rollRafRef = useRef(0);
  const gameOverTimerRef = useRef(0);
  const startingRef = useRef(false);
  const runStartHighScoreRef = useRef(initialPrefs.current.highScore);
  const recordBeatenThisRunRef = useRef(false);
  const sensorConfirmedRef = useRef(false);

  // Input state refs (no React re-renders per frame)
  const keysRef = useRef({ left: false, right: false });
  const touchSteerRef = useRef({ active: false, pointerId: null, lastX: 0, targetVx: 0 });
  const tiltRef = useRef({
    baseline: null,
    smoothedDeg: null,
    rawSteer: 0,
    smoothSteer: 0,
    active: false,
  });

  const showTiltFallbackPill = useCallback(() => {
    setTiltFallbackNotice(true);
    if (tiltFallbackTimerRef.current) window.clearTimeout(tiltFallbackTimerRef.current);
    tiltFallbackTimerRef.current = window.setTimeout(() => {
      setTiltFallbackNotice(false);
      tiltFallbackTimerRef.current = 0;
    }, 2500);
  }, []);

  // Smooth 250ms dark fade-in on portal mount + strict body scroll lock
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';

    const fadeRaf = window.requestAnimationFrame(() => {
      setIsVisible(true);
    });

    return () => {
      window.cancelAnimationFrame(fadeRaf);
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
    };
  }, []);

  // Persist user preferences cleanly under single localStorage key
  useEffect(() => {
    saveGamePrefs({ highScore, sensitivity, controlMode, muted });
  }, [highScore, sensitivity, controlMode, muted]);

  // Reset opposite input state cleanly whenever controlMode changes so switching modes never leaks
  useEffect(() => {
    tiltRef.current.baseline = null;
    tiltRef.current.smoothedDeg = null;
    tiltRef.current.rawSteer = 0;
    tiltRef.current.smoothSteer = 0;
    tiltRef.current.active = false;
    sensorConfirmedRef.current = false;
    touchSteerRef.current.active = false;
    touchSteerRef.current.pointerId = null;
    touchSteerRef.current.targetVx = 0;
  }, [controlMode]);

  // Mutable 60fps simulation world state
  const worldRef = useRef(null);

  const resetWorld = useCallback((width, height, startYRatio = 0.42) => {
    const stars = Array.from({ length: 44 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.7 + Math.random() * 1.4,
      speed: 18 + Math.random() * 34,
      alpha: 0.18 + Math.random() * 0.48,
    }));

    worldRef.current = {
      width,
      height,
      time: 0,
      graceTimer: 1.2, // Clean 1.2s obstacle-free grace period for smooth tilt calibration
      score: 0,
      prevHighScore: prefsRef.current.highScore,
      surpassedRecord: false,
      combo: 1,
      comboTimer: 0,
      integrity: 3,
      invulnTimer: 0,
      shield: false,
      slowMoTimer: 0,
      dampenTimer: 0,
      player: {
        x: width * 0.5,
        y: height * startYRatio,
        targetY: Math.max(105, Math.min(height * 0.26, 200)),
        vx: 0,
        roll: 0,
        width: 36,
        radius: 15,
        trail: [],
      },
      stars,
      ledges: [],
      windBands: [],
      raindrops: [],
      crossers: [],
      pursuers: [],
      embers: [],
      powerUps: [],
      particles: [],
      shockwaves: [],
      timers: {
        ledge: 0.25,
        wind: 2.6,
        rain: 0.45,
        crosser: 2.8,
        pursuer: 4.5,
        ember: 0.5,
        powerUp: 5.5,
      },
      lastGapCenter: width * 0.5,
    };

    tiltRef.current.baseline = null;
    tiltRef.current.smoothedDeg = null;
    tiltRef.current.rawSteer = 0;
    tiltRef.current.smoothSteer = 0;
  }, []);

  // Ensure audio synth instance exists & cleans up strictly on unmount
  useEffect(() => {
    audioRef.current = createProceduralAudio();
    return () => {
      if (recordPulseTimerRef.current) window.clearTimeout(recordPulseTimerRef.current);
      if (tiltFallbackTimerRef.current) window.clearTimeout(tiltFallbackTimerRef.current);
      if (gameOverTimerRef.current) window.clearTimeout(gameOverTimerRef.current);
      if (rollRafRef.current) window.cancelAnimationFrame(rollRafRef.current);
      audioRef.current?.close();
      audioRef.current = null;
    };
  }, []);

  // Strictly keep arcade BGM active ONLY during active gameplay when unmuted and visible
  useEffect(() => {
    const syncBgm = () => {
      const shouldPlay =
        phase === 'playing' &&
        !muted &&
        (typeof document === 'undefined' || document.visibilityState === 'visible');
      if (shouldPlay) {
        audioRef.current?.unlock();
        audioRef.current?.startBgm(false);
      } else {
        audioRef.current?.stopBgm();
      }
    };

    syncBgm();
    if (typeof document === 'undefined') return undefined;
    document.addEventListener('visibilitychange', syncBgm);
    return () => {
      document.removeEventListener('visibilitychange', syncBgm);
    };
  }, [phase, muted]);

  const handleClose = useCallback(() => {
    if (Date.now() - mountTimestampRef.current < 400) return;
    if (recordPulseTimerRef.current) window.clearTimeout(recordPulseTimerRef.current);
    if (tiltFallbackTimerRef.current) window.clearTimeout(tiltFallbackTimerRef.current);
    if (gameOverTimerRef.current) window.clearTimeout(gameOverTimerRef.current);
    if (rollRafRef.current) window.cancelAnimationFrame(rollRafRef.current);
    audioRef.current?.stopBgm();
    audioRef.current?.close();
    audioRef.current = null;
    onClose?.('EXPLICIT_EXIT_BUTTON');
  }, [onClose]);

  const handleToggleControlMode = useCallback(() => {
    const nextMode = controlModeRef.current === 'touch' ? 'tilt' : 'touch';
    // Strict synchronous iOS 13+ permission call on line 1 of user gesture when activating Tilt
    const permissionPromises = nextMode === 'tilt' ? requestMotionPermissionsSync() : [];

    controlModeRef.current = nextMode;
    sensorConfirmedRef.current = false;
    touchSteerRef.current = { active: false, pointerId: null, lastX: 0, targetVx: 0 };
    tiltRef.current = { baseline: null, smoothedDeg: null, rawSteer: 0, smoothSteer: 0, active: false };
    setControlMode(nextMode);

    if (permissionPromises.length > 0) {
      Promise.all(permissionPromises).then((results) => {
        const explicitlyDenied = results.every((r) => r === 'denied');
        if (explicitlyDenied) {
          controlModeRef.current = 'touch';
          setControlMode('touch');
          showTiltFallbackPill();
        }
      });
    }
  }, [showTiltFallbackPill]);

  const startGame = useCallback(async () => {
    if (startingRef.current) return;
    // STRICT iOS 13+ requirement: invoke requestPermission() synchronously as the VERY FIRST action
    // inside the user click handler before any await or async step.
    const permissionPromises =
      controlModeRef.current === 'tilt' ? requestMotionPermissionsSync() : [];

    startingRef.current = true;
    try {
      try {
        audioRef.current?.unlock();
      } catch {
        // ignore audio unlock errors on first run
      }
      if (recordPulseTimerRef.current) window.clearTimeout(recordPulseTimerRef.current);
      if (gameOverTimerRef.current) window.clearTimeout(gameOverTimerRef.current);
      if (rollRafRef.current) window.cancelAnimationFrame(rollRafRef.current);

      runStartHighScoreRef.current = prefsRef.current.highScore;
      recordBeatenThisRunRef.current = false;
      sensorConfirmedRef.current = false;
      touchSteerRef.current = { active: false, pointerId: null, lastX: 0, targetVx: 0 };

      setRecordPulse(false);
      setIsNewRecord(false);
      setGameOverVisible(false);
      setLiveScore(0);

      // Smooth counter roll-down from previous highScore to 0 when starting
      const wasStart = phaseRef.current === 'start';
      const startFrom = wasStart ? prefsRef.current.highScore : 0;
      if (startFrom > 0) {
        const rollDuration = 280;
        const rollStart = performance.now();
        setRollingScore(startFrom);
        const stepRoll = (now) => {
          const t = Math.min(1, (now - rollStart) / rollDuration);
          const eased = 1 - Math.pow(1 - t, 3);
          setRollingScore(Math.round(startFrom * (1 - eased)));
          if (t < 1) {
            rollRafRef.current = window.requestAnimationFrame(stepRoll);
          } else {
            setRollingScore(null);
            rollRafRef.current = 0;
          }
        };
        rollRafRef.current = window.requestAnimationFrame(stepRoll);
      } else {
        setRollingScore(null);
      }

      if (permissionPromises.length > 0) {
        try {
          const results = await Promise.all(permissionPromises);
          const explicitlyDenied = results.every((r) => r === 'denied');
          if (explicitlyDenied) {
            controlModeRef.current = 'touch';
            setControlMode('touch');
            showTiltFallbackPill();
          }
        } catch {
          controlModeRef.current = 'touch';
          setControlMode('touch');
          showTiltFallbackPill();
        }
      }

      const rect = containerRef.current?.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect?.width || window.innerWidth || 390));
      const h = Math.max(420, Math.round(rect?.height || window.innerHeight || 760));

      // Preserve current leaf position when transitioning from Start screen
      const prevPlayer = worldRef.current?.player;
      resetWorld(w, h, 0.42);
      if (prevPlayer && wasStart) {
        worldRef.current.player.x = prevPlayer.x;
        worldRef.current.player.y = prevPlayer.y;
        worldRef.current.player.roll = prevPlayer.roll;
      }

      phaseRef.current = 'playing';
      setPhase('playing');
      audioRef.current?.startBgm(prefsRef.current.muted);
    } finally {
      startingRef.current = false;
    }
  }, [resetWorld, showTiltFallbackPill]);

  // Global keyboard listeners (always active while mounted)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        keysRef.current.left = true;
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        keysRef.current.right = true;
      }
    };

    const onKeyUp = (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        keysRef.current.left = false;
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        keysRef.current.right = false;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Dual-Sensor Tilt Engine (Gyroscope + 400ms Automatic Accelerometer Fallback)
  // Listeners are attached ONLY when controlMode === 'tilt' and torn down cleanly in Touch mode.
  useEffect(() => {
    if (controlMode !== 'tilt') {
      tiltRef.current.active = false;
      tiltRef.current.baseline = null;
      tiltRef.current.smoothedDeg = null;
      tiltRef.current.rawSteer = 0;
      tiltRef.current.smoothSteer = 0;
      return undefined;
    }

    let hasGyroReading = false;
    let allowAccelFallback = false;
    const isApple =
      typeof document !== 'undefined' && document.documentElement?.dataset?.ios === 'true';

    const applyTiltDegrees = (deg) => {
      sensorConfirmedRef.current = true;
      tiltRef.current.active = true;
      const smoothed = smoothTiltReading(tiltRef.current.smoothedDeg, deg);
      tiltRef.current.smoothedDeg = smoothed;
      if (tiltRef.current.baseline === null) {
        tiltRef.current.baseline = clampInitialBaselineDeg(smoothed);
      }
      tiltRef.current.rawSteer = computeTiltSteerFromDegrees(smoothed, tiltRef.current.baseline);
    };

    const onDeviceOrientation = (e) => {
      if (controlModeRef.current !== 'tilt') return;
      const deg = extractOrientationTiltDeg(e, getCurrentScreenOrientationAngle());
      if (deg === null) return;
      if (!hasGyroReading) {
        hasGyroReading = true;
        // Re-anchor cleanly once gyro locks in case accel had briefly run
        tiltRef.current.smoothedDeg = null;
        tiltRef.current.baseline = null;
      }
      applyTiltDegrees(deg);
    };

    const onDeviceMotion = (e) => {
      if (controlModeRef.current !== 'tilt') return;
      if (hasGyroReading || !allowAccelFallback) return;
      const deg = extractAccelerometerTiltDeg(
        e.accelerationIncludingGravity,
        getCurrentScreenOrientationAngle(),
        isApple
      );
      if (deg === null) return;
      applyTiltDegrees(deg);
    };

    const gyroWaitTimer = window.setTimeout(() => {
      if (!hasGyroReading && controlModeRef.current === 'tilt') {
        allowAccelFallback = true;
      }
    }, TILT_GYRO_FALLBACK_MS);

    window.addEventListener('deviceorientation', onDeviceOrientation);
    window.addEventListener('devicemotion', onDeviceMotion);

    return () => {
      window.clearTimeout(gyroWaitTimer);
      window.removeEventListener('deviceorientation', onDeviceOrientation);
      window.removeEventListener('devicemotion', onDeviceMotion);
    };
  }, [controlMode]);

  // Graceful fallback to Touch mode if no valid sensor arrives within 1500ms of starting a Tilt run
  useEffect(() => {
    if (phase !== 'playing' || controlMode !== 'tilt') return undefined;
    if (sensorConfirmedRef.current) return undefined;

    const noSensorTimer = window.setTimeout(() => {
      if (
        phaseRef.current === 'playing' &&
        controlModeRef.current === 'tilt' &&
        !sensorConfirmedRef.current
      ) {
        controlModeRef.current = 'touch';
        tiltRef.current = {
          baseline: null,
          smoothedDeg: null,
          rawSteer: 0,
          smoothSteer: 0,
          active: false,
        };
        setControlMode('touch');
        showTiltFallbackPill();
      }
    }, TILT_NO_SENSOR_TIMEOUT_MS);

    return () => {
      window.clearTimeout(noSensorTimer);
    };
  }, [phase, controlMode, showTiltFallbackPill]);

  // Canvas 1:1 DPR Resize sync
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return undefined;

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(300, Math.round(rect.width || window.innerWidth || 390));
      const h = Math.max(360, Math.round(rect.height || window.innerHeight || 760));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      if (worldRef.current) {
        worldRef.current.width = w;
        worldRef.current.height = h;
        worldRef.current.player.x = Math.max(24, Math.min(w - 24, worldRef.current.player.x));
        worldRef.current.player.targetY = Math.max(105, Math.min(h * 0.26, 200));
        if (phaseRef.current === 'playing') {
          worldRef.current.player.y = worldRef.current.player.targetY;
        }
      }
    };

    syncSize();
    let rafResize = 0;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (rafResize) window.cancelAnimationFrame(rafResize);
            rafResize = window.requestAnimationFrame(syncSize);
          })
        : null;
    ro?.observe(container);
    window.addEventListener('resize', syncSize);

    return () => {
      if (rafResize) window.cancelAnimationFrame(rafResize);
      ro?.disconnect();
      window.removeEventListener('resize', syncSize);
    };
  }, []);

  // Main 60fps requestAnimationFrame loop with clamped deltaTime
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let scoreSyncAcc = 0;

    const spawnBurst = (world, x, y, color, count = 14, speed = 170) => {
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.5;
        const mag = speed * (0.45 + Math.random() * 0.75);
        world.particles.push({
          x,
          y,
          vx: Math.cos(ang) * mag,
          vy: Math.sin(ang) * mag,
          size: 2.4 + Math.random() * 4.2,
          life: 0.5 + Math.random() * 0.45,
          maxLife: 0.95,
          color,
          rot: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 9,
        });
      }
    };

    const awardNearMiss = (world) => {
      const nextCombo = Math.min(5, world.combo + 1);
      world.combo = nextCombo;
      world.comboTimer = 4.6;
      world.score += 25 * nextCombo;
      audioRef.current?.playNearMiss(prefsRef.current.muted, nextCombo);
      safeVibrate(8);
    };

    const damagePlayer = (world, hitX, hitY) => {
      if (world.invulnTimer > 0) return;
      if (world.shield) {
        world.shield = false;
        world.invulnTimer = 1.0;
        spawnBurst(world, world.player.x, world.player.y, '#38BDF8', 18, 220);
        world.shockwaves.push({
          x: world.player.x,
          y: world.player.y,
          r: 16,
          maxR: 130,
          life: 0.35,
          maxLife: 0.35,
          color: '#38BDF8',
        });
        audioRef.current?.playWindWhoosh(prefsRef.current.muted);
        safeVibrate([15, 25, 15]);
        return;
      }

      world.integrity = Math.max(0, world.integrity - 1);
      world.combo = 1;
      world.comboTimer = 0;
      world.invulnTimer = 1.35;
      spawnBurst(world, (world.player.x + hitX) * 0.5, (world.player.y + hitY) * 0.5, '#F8FAFC', 14, 200);
      spawnBurst(world, world.player.x, world.player.y, '#E60026', 12, 165);
      audioRef.current?.playHitRustle(prefsRef.current.muted);
      safeVibrate([35, 30, 35]);

      if (world.integrity <= 0) {
        audioRef.current?.stopBgm();
        // Dramatic final burst into crisp white and crimson pixels
        spawnBurst(world, world.player.x, world.player.y, '#FFFFFF', 26, 290);
        spawnBurst(world, world.player.x, world.player.y, '#E60026', 24, 260);
        world.player.trail = [];

        const finalScore = Math.floor(world.score);
        setLiveScore(finalScore);
        if (finalScore > prefsRef.current.highScore) {
          setHighScore(finalScore);
          setIsNewRecord(true);
        }
        setPhase('gameover');
        gameOverTimerRef.current = window.setTimeout(() => {
          setGameOverVisible(true);
        }, 260);
      }
    };

    const drawPaperLeafHero = (ctx, x, y, roll, integrity, invulnTimer, shield, time) => {
      if (invulnTimer > 0 && Math.floor(invulnTimer * 16) % 2 === 0) {
        ctx.globalAlpha = 0.36;
      }

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(roll);

      if (shield) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, 26 + Math.sin(time * 6) * 2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.lineWidth = 2;
        ctx.shadowColor = '#38BDF8';
        ctx.shadowBlur = 14;
        ctx.stroke();
        ctx.restore();
      }

      // Glow shifts subtly to crimson distress as paper integrity drops
      if (integrity === 1) {
        ctx.shadowColor = 'rgba(230, 0, 38, 0.85)';
        ctx.shadowBlur = 18;
      } else if (integrity === 2) {
        ctx.shadowColor = 'rgba(230, 0, 38, 0.45)';
        ctx.shadowBlur = 15;
      } else {
        ctx.shadowColor = 'rgba(255, 255, 255, 0.48)';
        ctx.shadowBlur = 14;
      }

      // Left half: crisp glowing white blade
      ctx.beginPath();
      ctx.moveTo(-4, 14);
      ctx.bezierCurveTo(-18, 4, -14, -14, 10, -20);
      ctx.bezierCurveTo(2, -9, -2, 3, -4, 14);
      ctx.closePath();
      ctx.fillStyle = integrity === 1 ? '#FFE4E6' : '#F8FAFC';
      ctx.fill();

      // Right half: crimson leaf belly with MIVRA pixel-bite motif
      ctx.beginPath();
      ctx.moveTo(10, -20);
      ctx.lineTo(14, 1);
      ctx.lineTo(8, 2);
      ctx.lineTo(9, 8);
      ctx.lineTo(4, 9);
      ctx.lineTo(3, 15);
      ctx.bezierCurveTo(-1, 16, -3, 15, -4, 14);
      ctx.bezierCurveTo(-1, 2, 3, -9, 10, -20);
      ctx.closePath();
      ctx.fillStyle = '#E60026';
      ctx.fill();

      // Central sweeping vein
      ctx.beginPath();
      ctx.moveTo(9, -18);
      ctx.quadraticCurveTo(0, -2, -7, 19);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.1;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Subtle floating pixel accent
      ctx.fillStyle = '#E60026';
      ctx.fillRect(10, 6, 3.6, 3.6);
      ctx.fillRect(14.5, 1.5, 2.6, 2.6);

      // Visual edge cracks communicated cleanly on the leaf itself
      if (integrity <= 2) {
        ctx.strokeStyle = '#07070A';
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.moveTo(-11, -3);
        ctx.lineTo(-4, -1);
        ctx.lineTo(-7, 4);
        ctx.stroke();
      }
      if (integrity <= 1) {
        ctx.strokeStyle = '#07070A';
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(10, -7);
        ctx.lineTo(3, -4);
        ctx.lineTo(7, 1);
        ctx.stroke();
      }

      ctx.restore();
      ctx.globalAlpha = 1;
    };

    const tick = (now) => {
      const rawDt = (now - lastTs) / 1000;
      lastTs = now;
      const dt = Math.max(0.001, Math.min(0.05, rawDt));

      const canvas = canvasRef.current;
      const world = worldRef.current;

      if (
        canvas &&
        world &&
        canvas.width > 0 &&
        canvas.height > 0 &&
        Number.isFinite(world.width) &&
        Number.isFinite(world.height) &&
        world.width > 0 &&
        world.height > 0
      ) {
        try {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            const currentPhase = phaseRef.current;

        // Ambient starfield & floating leaf animation on Start Screen
        if (currentPhase === 'start') {
          world.time += dt;
          for (let i = 0; i < world.stars.length; i++) {
            const s = world.stars[i];
            s.y -= s.speed * 0.65 * dt;
            if (s.y < -4) {
              s.y = world.height + 4;
              s.x = Math.random() * world.width;
            }
          }
          world.player.x = world.width * 0.5 + Math.sin(world.time * 1.4) * 18;
          world.player.y = world.height * 0.41 + Math.sin(world.time * 2.1) * 9;
          world.player.roll = Math.sin(world.time * 1.4) * 0.14;
        } else if (currentPhase === 'gameover') {
          // Keep starfield & final shatter particles animating smoothly
          world.time += dt;
          for (let i = 0; i < world.stars.length; i++) {
            const s = world.stars[i];
            s.y -= s.speed * 0.45 * dt;
            if (s.y < -4) {
              s.y = world.height + 4;
              s.x = Math.random() * world.width;
            }
          }
          for (let i = world.particles.length - 1; i >= 0; i--) {
            const pt = world.particles[i];
            pt.x += pt.vx * dt;
            pt.y += pt.vy * dt;
            pt.vx *= Math.exp(-2.8 * dt);
            pt.vy *= Math.exp(-2.8 * dt);
            pt.rot += pt.vRot * dt;
            pt.life -= dt;
            if (pt.life <= 0) world.particles.splice(i, 1);
          }
        } else if (currentPhase === 'playing') {
          world.time += dt;
          const timeScale = world.slowMoTimer > 0 ? 0.45 : 1;
          const simDt = dt * timeScale;

          if (world.graceTimer > 0) world.graceTimer = Math.max(0, world.graceTimer - dt);
          if (world.invulnTimer > 0) world.invulnTimer = Math.max(0, world.invulnTimer - dt);
          if (world.slowMoTimer > 0) world.slowMoTimer = Math.max(0, world.slowMoTimer - dt);
          if (world.dampenTimer > 0) world.dampenTimer = Math.max(0, world.dampenTimer - dt);
          if (world.comboTimer > 0) {
            world.comboTimer -= dt;
            if (world.comboTimer <= 0) world.combo = 1;
          }

          const difficulty = Math.min(2.6, world.score / 1100);
          const scrollSpeed = (210 + difficulty * 135) * timeScale;

          // Score rises smoothly once initial grace glide gets underway
          if (world.graceTimer <= 0.8) {
            world.score += 32 * dt * world.combo;
          }

          // Check mid-run new record moment (pulse score crimson + 4-note retro fanfare + vibrate)
          const flooredScore = Math.floor(world.score);
          if (
            runStartHighScoreRef.current > 0 &&
            flooredScore > runStartHighScoreRef.current &&
            !recordBeatenThisRunRef.current
          ) {
            recordBeatenThisRunRef.current = true;
            world.surpassedRecord = true;
            setRecordPulse(true);
            audioRef.current?.playRecordChime(prefsRef.current.muted);
            safeVibrate([20, 35, 25]);
            if (recordPulseTimerRef.current) window.clearTimeout(recordPulseTimerRef.current);
            recordPulseTimerRef.current = window.setTimeout(() => {
              setRecordPulse(false);
            }, 1000);
          }

          // Stars background drift
          for (let i = 0; i < world.stars.length; i++) {
            const s = world.stars[i];
            s.y -= (s.speed + difficulty * 22) * simDt;
            if (s.y < -4) {
              s.y = world.height + 4;
              s.x = Math.random() * world.width;
            }
          }

          // Strict mutual exclusion: Tilt OR Touch steering (+ Keyboard fallback)
          const sens = SENSITIVITY_SCALE[prefsRef.current.sensitivity] || 1.0;
          const dampenFactor = world.dampenTimer > 0 ? 0.46 : 1.0;
          let steer = 0;

          if (keysRef.current.left) steer -= 1;
          if (keysRef.current.right) steer += 1;

          if (controlModeRef.current === 'tilt') {
            touchSteerRef.current.active = false;
            touchSteerRef.current.pointerId = null;
            touchSteerRef.current.targetVx = 0;
            if (tiltRef.current.active) {
              tiltRef.current.smoothSteer = lerp(
                tiltRef.current.smoothSteer,
                tiltRef.current.rawSteer,
                1 - Math.exp(-12 * dt)
              );
              steer += tiltRef.current.smoothSteer * sens;
            }
          } else {
            tiltRef.current.rawSteer = 0;
            tiltRef.current.smoothSteer = 0;
            tiltRef.current.active = false;
            if (touchSteerRef.current.active) {
              steer += touchSteerRef.current.targetVx * sens;
              touchSteerRef.current.targetVx *= Math.exp(-14 * dt);
            }
          }

          steer = Math.max(-1.6, Math.min(1.6, steer));

          const p = world.player;
          // Smoothly glide leaf from start position to top anchor during grace period
          p.y = lerp(p.y, p.targetY, 1 - Math.exp(-6 * dt));

          const touchSpeedMul = controlModeRef.current === 'touch' ? 1.1 : 1.0;
          const maxSpeed = 480 * sens * dampenFactor * touchSpeedMul;
          const accel = 1850 * sens * dampenFactor * touchSpeedMul;
          const sway = Math.sin(world.time * 2.3) * 24;

          p.vx += steer * accel * dt;
          for (let i = 0; i < world.windBands.length; i++) {
            const wb = world.windBands[i];
            if (Math.abs(p.y - wb.y) < wb.height * 0.55) {
              p.vx += wb.force * dt;
            }
          }

          p.vx *= Math.exp(-4.8 * dt);
          p.vx = Math.max(-maxSpeed, Math.min(maxSpeed, p.vx));

          p.x += (p.vx + sway) * dt;
          const margin = p.width * 0.5 + 8;
          if (p.x < margin) {
            p.x = margin;
            p.vx = Math.max(0, p.vx * -0.25);
          } else if (p.x > world.width - margin) {
            p.x = world.width - margin;
            p.vx = Math.min(0, p.vx * -0.25);
          }

          const targetRoll = Math.max(-0.46, Math.min(0.46, p.vx / 520));
          p.roll = lerp(p.roll, targetRoll, 1 - Math.exp(-14 * dt));

          p.trail.unshift({ x: p.x, y: p.y + 10 });
          for (let i = 0; i < p.trail.length; i++) {
            p.trail[i].y -= scrollSpeed * dt * 0.72;
          }
          if (p.trail.length > 22) p.trail.length = 22;

          // --- PROCEDURAL SPAWNERS (strictly gated until 1.2s grace period finishes) ---
          if (world.graceTimer <= 0) {
            world.timers.ledge -= simDt;
            if (world.timers.ledge <= 0) {
              const minSafeGap = Math.max(102, p.width * 2.75);
              const gapWidth = Math.max(minSafeGap, Math.min(world.width * 0.54, 178 - difficulty * 26));
              const maxShift = Math.min(world.width * 0.44, 180);
              const minC = gapWidth * 0.5 + 14;
              const maxC = world.width - gapWidth * 0.5 - 14;
              const rawC = world.lastGapCenter + (Math.random() * 2 - 1) * maxShift;
              const gapCenter = Math.max(minC, Math.min(maxC, rawC));
              world.lastGapCenter = gapCenter;

              const leftW = Math.max(0, gapCenter - gapWidth * 0.5);
              const rightX = gapCenter + gapWidth * 0.5;
              const rightW = Math.max(0, world.width - rightX);

              world.ledges.push({
                y: world.height + 28,
                height: 16,
                leftW,
                rightX,
                rightW,
                nearMissed: false,
              });
              world.timers.ledge = Math.max(0.72, 1.32 - difficulty * 0.22) + Math.random() * 0.25;
            }

            world.timers.wind -= simDt;
            if (world.timers.wind <= 0) {
              const dir = Math.random() < 0.5 ? 1 : -1;
              world.windBands.push({
                y: world.height + 40,
                height: 82,
                dir,
                force: dir * (190 + difficulty * 50),
              });
              world.timers.wind = 4.2 + Math.random() * 2.5;
            }

            if (world.score >= 500) {
              world.timers.rain -= simDt;
              if (world.timers.rain <= 0) {
                world.raindrops.push({
                  x: 20 + Math.random() * (world.width - 40),
                  y: -24,
                  vy: 480 + Math.random() * 190 + difficulty * 60,
                  len: 18 + Math.random() * 12,
                });
                world.timers.rain = Math.max(0.16, 0.38 - difficulty * 0.08);
              }

              world.timers.crosser -= simDt;
              if (world.timers.crosser <= 0) {
                const fromLeft = Math.random() < 0.5;
                const targetY = Math.max(130, Math.min(world.height * 0.65, p.y + (Math.random() - 0.35) * 180));
                world.crossers.push({
                  x: fromLeft ? -28 : world.width + 28,
                  y: targetY,
                  dir: fromLeft ? 1 : -1,
                  speed: 370 + difficulty * 110,
                  warningTimer: 1.0,
                  radius: 13,
                  nearMissed: false,
                });
                audioRef.current?.playWarningPing(prefsRef.current.muted);
                world.timers.crosser = Math.max(1.85, 3.4 - difficulty * 0.5) + Math.random() * 0.9;
              }
            }

            if (world.score >= 1500) {
              world.timers.pursuer -= simDt;
              if (world.timers.pursuer <= 0) {
                world.pursuers.push({
                  x: Math.max(30, Math.min(world.width - 30, p.x + (Math.random() - 0.5) * 90)),
                  y: 64,
                  vy: 0,
                  state: 'align',
                  timer: 0.75,
                  radius: 13,
                  nearMissed: false,
                });
                audioRef.current?.playWarningPing(prefsRef.current.muted);
                world.timers.pursuer = Math.max(2.6, 4.4 - (difficulty - 1.3) * 0.5) + Math.random() * 0.8;
              }

              world.timers.ember -= simDt;
              if (world.timers.ember <= 0) {
                world.embers.push({
                  x: 24 + Math.random() * (world.width - 48),
                  y: world.height + 16,
                  vy: -(220 + Math.random() * 120),
                  driftPhase: Math.random() * Math.PI * 2,
                  radius: 7 + Math.random() * 3,
                  nearMissed: false,
                });
                world.timers.ember = Math.max(0.45, 0.95 - (difficulty - 1.3) * 0.14);
              }
            }

            world.timers.powerUp -= dt;
            if (world.timers.powerUp <= 0) {
              const types =
                world.integrity < 3 ? ['shield', 'slowmo', 'pulse', 'repair'] : ['shield', 'slowmo', 'pulse'];
              const kind = types[Math.floor(Math.random() * types.length)];
              world.powerUps.push({
                x: Math.max(36, Math.min(world.width - 36, world.lastGapCenter + (Math.random() - 0.5) * 60)),
                y: world.height + 24,
                kind,
                radius: 13,
                pulsePhase: Math.random() * Math.PI * 2,
              });
              world.timers.powerUp = 7.5 + Math.random() * 4.5;
            }
          }

          // --- UPDATE ENTITIES & COLLISIONS ---
          for (let i = world.ledges.length - 1; i >= 0; i--) {
            const l = world.ledges[i];
            l.y -= scrollSpeed * dt;

            const yOverlap = p.y + p.radius > l.y - l.height * 0.5 && p.y - p.radius < l.y + l.height * 0.5;
            if (yOverlap) {
              const hitLeft = l.leftW > 0 && p.x - p.radius < l.leftW;
              const hitRight = l.rightW > 0 && p.x + p.radius > l.rightX;
              if (hitLeft || hitRight) {
                damagePlayer(world, p.x, l.y);
              }
            } else if (!l.nearMissed && l.y + l.height * 0.5 < p.y - p.radius) {
              const distLeftEdge = l.leftW > 0 ? Math.abs(p.x - p.radius - l.leftW) : 999;
              const distRightEdge = l.rightW > 0 ? Math.abs(l.rightX - (p.x + p.radius)) : 999;
              l.nearMissed = true;
              if (Math.min(distLeftEdge, distRightEdge) < 22) {
                awardNearMiss(world);
              }
            }

            if (l.y < -40) world.ledges.splice(i, 1);
          }

          for (let i = world.windBands.length - 1; i >= 0; i--) {
            const wb = world.windBands[i];
            wb.y -= scrollSpeed * 0.85 * dt;
            if (wb.y < -80) world.windBands.splice(i, 1);
          }

          for (let i = world.raindrops.length - 1; i >= 0; i--) {
            const r = world.raindrops[i];
            r.y += r.vy * simDt;
            if (Math.abs(r.x - p.x) < p.radius + 4 && r.y > p.y - p.radius && r.y - r.len < p.y + p.radius) {
              world.dampenTimer = 1.15;
              spawnBurst(world, r.x, r.y, '#93C5FD', 6, 110);
              world.raindrops.splice(i, 1);
              continue;
            }
            if (r.y - r.len > world.height + 20) world.raindrops.splice(i, 1);
          }

          for (let i = world.crossers.length - 1; i >= 0; i--) {
            const c = world.crossers[i];
            if (c.warningTimer > 0) {
              c.warningTimer -= simDt;
            } else {
              c.x += c.dir * c.speed * simDt;
              const dist = Math.hypot(p.x - c.x, p.y - c.y);
              if (dist < p.radius + c.radius - 2) {
                damagePlayer(world, c.x, c.y);
                world.crossers.splice(i, 1);
                continue;
              }
              if (
                !c.nearMissed &&
                dist < p.radius + c.radius + 26 &&
                ((c.dir > 0 && c.x > p.x) || (c.dir < 0 && c.x < p.x))
              ) {
                c.nearMissed = true;
                awardNearMiss(world);
              }
              if (c.x < -60 || c.x > world.width + 60) {
                world.crossers.splice(i, 1);
              }
            }
          }

          for (let i = world.pursuers.length - 1; i >= 0; i--) {
            const pr = world.pursuers[i];
            if (pr.state === 'align') {
              pr.x = lerp(pr.x, p.x, 1 - Math.exp(-5 * simDt));
              pr.timer -= simDt;
              if (pr.timer <= 0) {
                pr.state = 'lock';
                pr.timer = 0.55;
              }
            } else if (pr.state === 'lock') {
              pr.timer -= simDt;
              if (pr.timer <= 0) {
                pr.state = 'dash';
                pr.vy = 540 + difficulty * 90;
              }
            } else {
              pr.y += pr.vy * simDt;
              const dist = Math.hypot(p.x - pr.x, p.y - pr.y);
              if (dist < p.radius + pr.radius - 2) {
                damagePlayer(world, pr.x, pr.y);
                world.pursuers.splice(i, 1);
                continue;
              }
              if (!pr.nearMissed && pr.y > p.y + p.radius && dist < p.radius + pr.radius + 26) {
                pr.nearMissed = true;
                awardNearMiss(world);
              }
              if (pr.y > world.height + 40) world.pursuers.splice(i, 1);
            }
          }

          for (let i = world.embers.length - 1; i >= 0; i--) {
            const em = world.embers[i];
            em.y += em.vy * simDt;
            em.x += Math.sin(world.time * 4 + em.driftPhase) * 42 * simDt;
            const dist = Math.hypot(p.x - em.x, p.y - em.y);
            if (dist < p.radius + em.radius - 1) {
              damagePlayer(world, em.x, em.y);
              world.embers.splice(i, 1);
              continue;
            }
            if (!em.nearMissed && em.y < p.y - p.radius && dist < p.radius + em.radius + 22) {
              em.nearMissed = true;
              awardNearMiss(world);
            }
            if (em.y < -30) world.embers.splice(i, 1);
          }

          for (let i = world.powerUps.length - 1; i >= 0; i--) {
            const pu = world.powerUps[i];
            pu.y -= scrollSpeed * 0.85 * dt;
            const dist = Math.hypot(p.x - pu.x, p.y - pu.y);
            if (dist < p.radius + pu.radius + 4) {
              const meta = POWERUP_META[pu.kind];
              audioRef.current?.playPowerUp(prefsRef.current.muted);
              safeVibrate(14);
              spawnBurst(world, pu.x, pu.y, meta.color, 16, 190);

              if (pu.kind === 'shield') {
                world.shield = true;
              } else if (pu.kind === 'slowmo') {
                world.slowMoTimer = 5.0;
              } else if (pu.kind === 'pulse') {
                audioRef.current?.playWindWhoosh(prefsRef.current.muted);
                world.shockwaves.push({
                  x: p.x,
                  y: p.y,
                  r: 18,
                  maxR: Math.max(world.width, world.height) * 0.55,
                  life: 0.45,
                  maxLife: 0.45,
                  color: '#E2E8F0',
                });
                const clearRadius = 280;
                world.crossers = world.crossers.filter((c) => Math.hypot(c.x - p.x, c.y - p.y) > clearRadius);
                world.pursuers = world.pursuers.filter((pr) => Math.hypot(pr.x - p.x, pr.y - p.y) > clearRadius);
                world.embers = world.embers.filter((em) => Math.hypot(em.x - p.x, em.y - p.y) > clearRadius);
                world.raindrops = [];
                world.score += 40;
              } else if (pu.kind === 'repair') {
                world.integrity = Math.min(3, world.integrity + 1);
                world.score += 50;
              }

              world.powerUps.splice(i, 1);
              continue;
            }
            if (pu.y < -30) world.powerUps.splice(i, 1);
          }

          for (let i = world.particles.length - 1; i >= 0; i--) {
            const pt = world.particles[i];
            pt.x += pt.vx * dt;
            pt.y += pt.vy * dt;
            pt.vx *= Math.exp(-3 * dt);
            pt.rot += pt.vRot * dt;
            pt.life -= dt;
            if (pt.life <= 0) world.particles.splice(i, 1);
          }

          for (let i = world.shockwaves.length - 1; i >= 0; i--) {
            const sw = world.shockwaves[i];
            sw.life -= dt;
            const prog = 1 - Math.max(0, sw.life / sw.maxLife);
            sw.r = lerp(18, sw.maxR, prog);
            if (sw.life <= 0) world.shockwaves.splice(i, 1);
          }

          // Sync live score counter smoothly (~15fps)
          scoreSyncAcc += dt;
          if (scoreSyncAcc >= 0.066) {
            scoreSyncAcc = 0;
            setLiveScore(Math.floor(world.score));
          }
        }

        // --- RENDER CANVAS ---
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const { width, height } = world;

        let topCol = '#07070A';
        let botCol = '#0C0D14';
        if (world.score < 500) {
          const t = world.score / 500;
          topCol = lerpColorHex('#07070A', '#0D0711', t);
          botCol = lerpColorHex('#0C0D14', '#180B13', t);
        } else if (world.score < 1500) {
          const t = (world.score - 500) / 1000;
          topCol = lerpColorHex('#0D0711', '#0A0407', t);
          botCol = lerpColorHex('#180B13', '#1E070E', t);
        } else {
          topCol = '#080306';
          botCol = '#1B060D';
        }

        const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
        bgGrad.addColorStop(0, topCol);
        bgGrad.addColorStop(1, botCol);
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, width, height);

        if (world.slowMoTimer > 0 && currentPhase === 'playing') {
          ctx.fillStyle = 'rgba(251, 191, 36, 0.05)';
          ctx.fillRect(0, 0, width, height);
        }

        // Background starfield
        for (let i = 0; i < world.stars.length; i++) {
          const s = world.stars[i];
          ctx.fillStyle = `rgba(255, 255, 255, ${s.alpha})`;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Wind bands
        for (let i = 0; i < world.windBands.length; i++) {
          const wb = world.windBands[i];
          ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
          ctx.fillRect(0, wb.y - wb.height * 0.5, width, wb.height);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.lineWidth = 1.3;
          for (let k = 0; k < 4; k++) {
            const offset =
              (((world.time * 180 * wb.dir + k * 95) % (width + 80)) + (width + 80)) % (width + 80) - 40;
            const sy = wb.y - wb.height * 0.3 + k * 18;
            ctx.beginPath();
            ctx.moveTo(offset, sy);
            ctx.lineTo(offset + 34 * wb.dir, sy);
            ctx.stroke();
          }
        }

        // Ledges
        for (let i = 0; i < world.ledges.length; i++) {
          const l = world.ledges[i];
          const topY = l.y - l.height * 0.5;
          ctx.fillStyle = '#18181D';
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
          ctx.lineWidth = 1.2;

          if (l.leftW > 0) {
            drawRoundedRectPath(ctx, -4, topY, l.leftW + 4, l.height, [0, 8, 8, 0]);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#E60026';
            ctx.fillRect(l.leftW - 3, topY + 2, 3, l.height - 4);
            ctx.fillStyle = '#18181D';
          }
          if (l.rightW > 0) {
            drawRoundedRectPath(ctx, l.rightX, topY, l.rightW + 4, l.height, [8, 0, 0, 8]);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#E60026';
            ctx.fillRect(l.rightX, topY + 2, 3, l.height - 4);
          }
        }

        // Raindrops
        ctx.strokeStyle = 'rgba(147, 197, 253, 0.72)';
        ctx.lineWidth = 1.8;
        ctx.lineCap = 'round';
        for (let i = 0; i < world.raindrops.length; i++) {
          const r = world.raindrops[i];
          ctx.beginPath();
          ctx.moveTo(r.x, r.y);
          ctx.lineTo(r.x, r.y - r.len);
          ctx.stroke();
        }

        // Power-up orbs
        for (let i = 0; i < world.powerUps.length; i++) {
          const pu = world.powerUps[i];
          const meta = POWERUP_META[pu.kind];
          const pulse = 1 + Math.sin(world.time * 6 + pu.pulsePhase) * 0.14;
          ctx.save();
          ctx.translate(pu.x, pu.y);
          ctx.scale(pulse, pulse);
          ctx.shadowColor = meta.glow;
          ctx.shadowBlur = 16;
          ctx.fillStyle = meta.color;
          ctx.beginPath();
          ctx.arc(0, 0, pu.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(-3, -3, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Horizontal crossing enemies + 1s pulsing `!` warning indicator
        for (let i = 0; i < world.crossers.length; i++) {
          const c = world.crossers[i];
          if (c.warningTimer > 0) {
            const pulseAlpha = 0.45 + 0.55 * Math.abs(Math.sin(world.time * 12));
            const edgeX = c.dir > 0 ? 22 : width - 22;
            ctx.save();
            ctx.globalAlpha = pulseAlpha;
            ctx.fillStyle = '#E60026';
            ctx.beginPath();
            ctx.arc(edgeX, c.y, 13, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.font = 'bold 15px Cairo, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('!', edgeX, c.y + 1);
            ctx.restore();
          } else {
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.scale(c.dir, 1);
            ctx.shadowColor = 'rgba(230, 0, 38, 0.7)';
            ctx.shadowBlur = 10;
            ctx.fillStyle = '#F8FAFC';
            ctx.beginPath();
            ctx.moveTo(15, 0);
            ctx.lineTo(-10, -9);
            ctx.lineTo(-4, 0);
            ctx.lineTo(-10, 9);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#E60026';
            ctx.beginPath();
            ctx.arc(4, 0, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }

        // Tracking pursuers
        for (let i = 0; i < world.pursuers.length; i++) {
          const pr = world.pursuers[i];
          ctx.save();
          ctx.translate(pr.x, pr.y);
          ctx.shadowColor = pr.state === 'lock' ? '#E60026' : 'rgba(251, 113, 133, 0.55)';
          ctx.shadowBlur = pr.state === 'lock' ? 20 : 10;
          ctx.fillStyle = pr.state === 'lock' ? '#E60026' : '#FCA5A5';
          ctx.beginPath();
          ctx.moveTo(0, 14);
          ctx.lineTo(-11, -10);
          ctx.lineTo(0, -5);
          ctx.lineTo(11, -10);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        // Rising embers
        for (let i = 0; i < world.embers.length; i++) {
          const em = world.embers[i];
          ctx.save();
          ctx.shadowColor = 'rgba(249, 115, 22, 0.85)';
          ctx.shadowBlur = 12;
          ctx.fillStyle = '#FB923C';
          ctx.beginPath();
          ctx.arc(em.x, em.y, em.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#FEF08A';
          ctx.beginPath();
          ctx.arc(em.x, em.y, em.radius * 0.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Air-ribbon trail & Paper-Leaf Hero (hidden after final shatter on gameover)
        if (currentPhase !== 'gameover') {
          const trail = world.player.trail;
          if (trail.length > 1) {
            for (let i = 0; i < trail.length - 1; i++) {
              const frac = 1 - i / trail.length;
              ctx.strokeStyle = `rgba(230, 0, 38, ${frac * 0.45})`;
              ctx.lineWidth = frac * 5.5;
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(trail[i].x, trail[i].y);
              ctx.lineTo(trail[i + 1].x, trail[i + 1].y);
              ctx.stroke();
            }
          }

          drawPaperLeafHero(
            ctx,
            world.player.x,
            world.player.y,
            world.player.roll,
            world.integrity,
            world.invulnTimer,
            world.shield,
            world.time
          );
        }

        // Shockwaves
        for (let i = 0; i < world.shockwaves.length; i++) {
          const sw = world.shockwaves[i];
          const alpha = Math.max(0, sw.life / sw.maxLife);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = sw.color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Burst pixels & debris particles
        for (let i = 0; i < world.particles.length; i++) {
          const pt = world.particles[i];
          ctx.save();
          ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
          ctx.translate(pt.x, pt.y);
          ctx.rotate(pt.rot);
          ctx.fillStyle = pt.color;
          ctx.fillRect(-pt.size * 0.5, -pt.size * 0.5, pt.size, pt.size);
          ctx.restore();
        }
          }
        } catch {
          // Safely skip a malformed first frame without crashing or closing the game
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const rect = containerRef.current?.getBoundingClientRect();
    resetWorld(
      Math.max(320, Math.round(rect?.width || window.innerWidth || 390)),
      Math.max(420, Math.round(rect?.height || window.innerHeight || 760)),
      0.42
    );

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [resetWorld]);

  // Touch / Pointer Steering directly on canvas (STRICTLY ignored when Tilt mode is active)
  const handleCanvasPointerDown = (e) => {
    if (controlModeRef.current !== 'touch' || phaseRef.current !== 'playing') {
      touchSteerRef.current.active = false;
      touchSteerRef.current.pointerId = null;
      touchSteerRef.current.targetVx = 0;
      return;
    }
    touchSteerRef.current.active = true;
    touchSteerRef.current.pointerId = e.pointerId;
    touchSteerRef.current.lastX = e.clientX;
    touchSteerRef.current.targetVx = 0;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleCanvasPointerMove = (e) => {
    if (controlModeRef.current !== 'touch') {
      touchSteerRef.current.active = false;
      touchSteerRef.current.pointerId = null;
      touchSteerRef.current.targetVx = 0;
      return;
    }
    if (phaseRef.current !== 'playing' || !touchSteerRef.current.active) return;
    if (touchSteerRef.current.pointerId !== null && e.pointerId !== touchSteerRef.current.pointerId) return;
    const dx = e.clientX - touchSteerRef.current.lastX;
    touchSteerRef.current.lastX = e.clientX;
    touchSteerRef.current.targetVx = Math.max(-1.6, Math.min(1.6, dx / 12));
  };

  const handleCanvasPointerUp = (e) => {
    if (touchSteerRef.current.pointerId === e.pointerId || controlModeRef.current !== 'touch') {
      touchSteerRef.current.active = false;
      touchSteerRef.current.pointerId = null;
      touchSteerRef.current.targetVx = 0;
      try {
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const displayedTopScore =
    phase === 'start'
      ? highScore
      : rollingScore !== null
        ? rollingScore
        : liveScore;

  const settingsPill = (
    <div
      dir="rtl"
      className="w-full rounded-full bg-[#121218]/90 border border-white/12 p-1.5 flex items-center justify-between gap-1"
    >
      <button
        type="button"
        data-testid="mivra-game-mode-toggle"
        onClick={handleToggleControlMode}
        className="flex-1 h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] text-xs font-extrabold text-white inline-flex items-center justify-center gap-1.5 transition-colors"
      >
        {controlMode === 'tilt' ? (
          <Smartphone className="w-3.5 h-3.5 text-[#E60026]" />
        ) : (
          <Hand className="w-3.5 h-3.5 text-[#E60026]" />
        )}
        <span>{controlMode === 'tilt' ? 'إمالة' : 'لمس'}</span>
      </button>

      <button
        type="button"
        onClick={() => setSensitivity((s) => SENSITIVITY_META[s]?.next || 'medium')}
        className="flex-1 h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] text-xs font-extrabold text-white/90 inline-flex items-center justify-center transition-colors"
      >
        <span>{SENSITIVITY_META[sensitivity]?.label || 'متوازن'}</span>
      </button>

      <button
        type="button"
        onClick={() => setMuted((m) => !m)}
        aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
        className="w-9 h-9 shrink-0 rounded-full bg-white/[0.06] hover:bg-white/[0.11] text-white/85 flex items-center justify-center transition-colors"
      >
        {muted ? <VolumeX className="w-4 h-4 text-white/55" /> : <Volume2 className="w-4 h-4" />}
      </button>
    </div>
  );

  const gameUI = (
    <div
      ref={containerRef}
      data-testid="mivra-secret-game"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100dvh',
        zIndex: 99999,
        background: '#07070A',
        overflow: 'hidden',
        overscrollBehavior: 'none',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        opacity: isVisible ? 1 : 0,
        transition: 'opacity 250ms ease',
      }}
      className="text-white flex flex-col"
    >
      {/* Fullscreen Interactive HTML5 Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        style={{ touchAction: 'none' }}
        className="absolute inset-0 w-full h-full block"
      />

      {/* Minimal Unified Top Bar: Physical Left = Smart Score, Physical Right = Exit */}
      <div
        dir="ltr"
        style={{
          paddingTop: 'var(--ap-game-top-pad)',
          paddingInline: '18px',
        }}
        className="fixed top-0 left-0 right-0 z-30 flex items-start justify-between pointer-events-none"
      >
        {/* Top-Left (Physical Left): Smart Score Counter */}
        <div className="pointer-events-auto flex flex-col items-start">
          <span
            style={
              recordPulse
                ? {
                    color: '#E60026',
                    textShadow: '0 0 18px rgba(230, 0, 38, 0.85)',
                    transform: 'scale(1.12)',
                  }
                : undefined
            }
            className="text-2xl sm:text-3xl font-black font-mono tabular-nums tracking-tight text-white transition-all duration-300 origin-left leading-none"
          >
            {displayedTopScore}
          </span>
          {phase === 'start' && (
            <span dir="rtl" className="mt-1 text-[11px] font-bold text-white/50 leading-none">
              أعلى رقم
            </span>
          )}
        </div>

        {/* Top-Right (Physical Right): Clean Dark Translucent Circular Exit Button */}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            handleClose();
          }}
          aria-label="خروج"
          className={`pointer-events-auto w-10 h-10 rounded-full bg-white/[0.08] border border-white/15 flex items-center justify-center text-white transition-all duration-200 ${
            phase === 'playing'
              ? 'opacity-45 hover:opacity-95 active:opacity-100'
              : 'opacity-95 hover:opacity-100 hover:bg-white/[0.14]'
          }`}
        >
          <X className="w-4 h-4" strokeWidth={2.4} />
        </button>
      </div>

      {/* Tiny 2.5s Non-Intrusive Top-Center Pill Notice if Motion Sensor Is Denied / Unavailable */}
      {tiltFallbackNotice && (
        <div
          dir="rtl"
          role="status"
          data-testid="mivra-tilt-fallback-pill"
          style={{ top: 'calc(var(--ap-game-top-pad) + 4px)' }}
          className="fixed left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-full bg-[#121218]/92 border border-white/15 text-[11px] font-bold text-white/90 shadow-lg backdrop-blur-md whitespace-nowrap pointer-events-none animate-pop-in"
        >
          حساس الحركة غير مفعّل — تم التحويل للمس
        </div>
      )}

      {/* Start Controls in Lower Third — Smoothly slides down & fades out in 250ms on Start */}
      {phase !== 'gameover' && (
        <div
          dir="rtl"
          style={{
            paddingBottom: 'max(env(safe-area-inset-bottom), 28px)',
            transitionDuration: '250ms',
          }}
          className={`fixed bottom-0 left-0 right-0 z-20 px-5 transition-all ease-out ${
            phase === 'start'
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 translate-y-6 pointer-events-none'
          }`}
        >
          <div className="w-full max-w-xs mx-auto flex flex-col items-center gap-3">
            <button
              type="button"
              data-testid="mivra-game-start-btn"
              onClick={startGame}
              className="w-full h-12 rounded-2xl bg-[#E60026] hover:bg-[#CC0022] active:scale-[0.98] text-white text-sm font-black shadow-[0_8px_28px_rgba(230,0,38,0.35)] transition-all"
            >
              ابدأ التحدي
            </button>
            {settingsPill}
          </div>
        </div>
      )}

      {/* Minimal Translucent Game Over Center Card */}
      {phase === 'gameover' && (
        <div
          dir="rtl"
          style={{ transitionDuration: '250ms' }}
          className={`relative z-20 flex-1 flex items-center justify-center p-5 transition-opacity ${
            gameOverVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="w-full max-w-xs rounded-3xl border border-white/12 bg-[#0D0D13]/85 p-5 shadow-2xl flex flex-col items-center gap-4 text-center">
            <div className="flex flex-col items-center gap-1.5">
              {isNewRecord && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#E60026]/20 border border-[#E60026]/45 text-[#FB7185] text-[11px] font-black">
                  رقم قياسي جديد
                </span>
              )}
              <span className="text-xs font-bold text-white/55">نتيجة الجولة</span>
              <span dir="ltr" className="text-4xl font-black font-mono tabular-nums text-white leading-none">
                {liveScore}
              </span>
            </div>

            <button
              type="button"
              data-testid="mivra-game-restart-btn"
              onClick={startGame}
              className="w-full h-12 rounded-2xl bg-[#E60026] hover:bg-[#CC0022] active:scale-[0.98] text-white text-sm font-black shadow-[0_8px_28px_rgba(230,0,38,0.35)] inline-flex items-center justify-center gap-2 transition-all"
            >
              <RotateCcw className="w-4 h-4" />
              <span>إعادة اللعب</span>
            </button>

            {settingsPill}
          </div>
        </div>
      )}
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(gameUI, document.body);
}

export default function MivraSecretGame({ onClose }) {
  return (
    <GameErrorBoundary onClose={onClose}>
      <MivraSecretGameInner onClose={onClose} />
    </GameErrorBoundary>
  );
}
