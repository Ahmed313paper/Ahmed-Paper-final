export const TILT_DEADZONE_DEG = 3;
export const TILT_FULL_RANGE_DEG = 24;
export const TILT_SMOOTH_PREV_WEIGHT = 0.78;
export const TILT_SMOOTH_CURR_WEIGHT = 0.22;
export const TILT_BASELINE_CLAMP_DEG = 28;
export const TILT_GYRO_FALLBACK_MS = 400;
export const TILT_NO_SENSOR_TIMEOUT_MS = 1500;

export function normalizeScreenOrientationAngle(rawAngle) {
  const num = Number(rawAngle);
  if (!Number.isFinite(num)) return 0;
  const mod = ((Math.round(num) % 360) + 360) % 360;
  if (mod >= 45 && mod < 135) return 90;
  if (mod >= 135 && mod < 225) return 180;
  if (mod >= 225 && mod < 315) return 270;
  return 0;
}

export function extractOrientationTiltDeg(event, orientationAngle = 0) {
  if (!event || typeof event !== 'object') return null;
  const angle = normalizeScreenOrientationAngle(orientationAngle);
  let val = null;
  if (angle === 90) {
    val = event.beta;
  } else if (angle === 270) {
    val = typeof event.beta === 'number' ? -event.beta : null;
  } else if (angle === 180) {
    val = typeof event.gamma === 'number' ? -event.gamma : null;
  } else {
    val = event.gamma;
  }
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return val;
}

export function extractAccelerometerTiltDeg(acc, orientationAngle = 0, isApple = false) {
  if (!acc || typeof acc !== 'object') return null;
  const angle = normalizeScreenOrientationAngle(orientationAngle);
  let rawAx = null;
  if (angle === 90) {
    rawAx = typeof acc.y === 'number' ? -acc.y : null;
  } else if (angle === 270) {
    rawAx = acc.y;
  } else if (angle === 180) {
    rawAx = typeof acc.x === 'number' ? -acc.x : null;
  } else {
    rawAx = acc.x;
  }
  if (typeof rawAx !== 'number' || !Number.isFinite(rawAx)) return null;

  // Normalize polarity so tilting right ALWAYS yields positive tilt on both iOS and Android
  const normalizedAx = isApple ? rawAx : -rawAx;
  const ratio = Math.max(-1, Math.min(1, normalizedAx / 9.81));
  return Math.asin(ratio) * (180 / Math.PI);
}

export function clampInitialBaselineDeg(rawDeg) {
  if (typeof rawDeg !== 'number' || !Number.isFinite(rawDeg)) return 0;
  return Math.max(-TILT_BASELINE_CLAMP_DEG, Math.min(TILT_BASELINE_CLAMP_DEG, rawDeg));
}

export function smoothTiltReading(prevSmoothedDeg, rawDeg) {
  if (typeof prevSmoothedDeg !== 'number' || !Number.isFinite(prevSmoothedDeg)) {
    return rawDeg;
  }
  return prevSmoothedDeg * TILT_SMOOTH_PREV_WEIGHT + rawDeg * TILT_SMOOTH_CURR_WEIGHT;
}

export function computeTiltSteerFromDegrees(smoothedDeg, baselineDeg) {
  if (
    typeof smoothedDeg !== 'number' ||
    !Number.isFinite(smoothedDeg) ||
    typeof baselineDeg !== 'number' ||
    !Number.isFinite(baselineDeg)
  ) {
    return 0;
  }
  const delta = smoothedDeg - baselineDeg;
  if (Math.abs(delta) <= TILT_DEADZONE_DEG) {
    return 0;
  }
  const adjusted = delta - Math.sign(delta) * TILT_DEADZONE_DEG;
  return Math.max(-1, Math.min(1, adjusted / TILT_FULL_RANGE_DEG));
}
