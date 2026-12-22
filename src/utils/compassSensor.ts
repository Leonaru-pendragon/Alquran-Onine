import { angularDifference, normalizeAngle } from './qiblaMath.ts';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export interface OrientationLikeEvent {
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
  absolute?: boolean;
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
}

export interface CompassHeadingSample {
  headingDeg: number;
  source: 'webkit' | 'absolute-euler' | 'relative-euler' | 'quaternion' | 'alpha-fallback';
  isAbsolute: boolean;
}

/**
 * Exact W3C Device Orientation 3D tilt-compensated compass heading from Euler angles (Z-X'-Y'').
 * Handles both flat devices (beta ≈ 0, gamma ≈ 0) AND hand-held tilted phones/tablets (e.g. beta = 45°),
 * plus portrait/landscape screen rotation (`screenAngleDeg`).
 *
 * Returns clockwise heading from North (0°–360°), or null if alpha/beta/gamma are unavailable or degenerate.
 */
export function computeTiltCompensatedHeading(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenAngleDeg = 0
): number | null {
  if (
    !Number.isFinite(alphaDeg) ||
    !Number.isFinite(betaDeg) ||
    !Number.isFinite(gammaDeg)
  ) {
    return null;
  }

  // When lying nearly flat on a table, simple 360 - alpha + screenAngle is exact and avoids gimbal noise
  if (Math.abs(betaDeg) < 8 && Math.abs(gammaDeg) < 8) {
    return normalizeAngle(360 - alphaDeg + screenAngleDeg);
  }

  const a = alphaDeg * DEG_TO_RAD;
  const b = betaDeg * DEG_TO_RAD;
  const g = gammaDeg * DEG_TO_RAD;

  const cA = Math.cos(a);
  const sA = Math.sin(a);
  const cB = Math.cos(b);
  const sB = Math.sin(b);
  const cG = Math.cos(g);
  const sG = Math.sin(g);

  // Device screen-right (+X) & screen-top (+Y) projection selection when held nearly upright vs flat
  const screenNorm = normalizeAngle(screenAngleDeg);
  let dirEast: number;
  let dirNorth: number;

  if (Math.abs(cB * cG) < 0.25) {
    // Device is held nearly vertical (pointing phone straight ahead at horizon):
    // Use the device BACK camera vector (-Z axis) projected onto the horizontal plane.
    // From R = Rz(a)*Rx(b)*Ry(g), column 3 = [cA*sG + sA*sB*cG, sA*sG - cA*sB*cG, cB*cG].
    dirEast = -(cA * sG + sA * sB * cG);
    dirNorth = -(sA * sG - cA * sB * cG);
  } else {
    // Device is flat or moderately tilted (0°..75°): use device top edge (+Y axis).
    // From R = Rz(a)*Rx(b)*Ry(g), column 2 = [-sA*cB, cA*cB, sB].
    dirEast = -sA * cB;
    dirNorth = cA * cB;
  }

  // Compensate for landscape/upside-down screen rotation
  const horizLen = Math.hypot(dirEast, dirNorth);
  if (horizLen < 1e-4) {
    return normalizeAngle(360 - alphaDeg + screenNorm);
  }

  const compassHeading = Math.atan2(dirEast, dirNorth) * RAD_TO_DEG;
  return normalizeAngle(compassHeading + screenNorm);
}

/**
 * Extracts clockwise compass heading from a W3C Generic Sensor API `AbsoluteOrientationSensor` quaternion.
 */
export function computeHeadingFromQuaternion(
  x: number,
  y: number,
  z: number,
  w: number,
  screenAngleDeg = 0
): number | null {
  if (![x, y, z, w].every(Number.isFinite)) return null;

  // Device +Y axis (top edge) in Earth ENU frame:
  const topEast = 2 * (x * y - w * z);
  const topNorth = 1 - 2 * (x * x + z * z);

  // Device -Z axis (back of phone) in Earth ENU frame (used when phone is held upright):
  const zUp = 1 - 2 * (x * x + y * y);
  let dirEast = topEast;
  let dirNorth = topNorth;

  if (Math.abs(zUp) < 0.25) {
    dirEast = -2 * (x * z + w * y);
    dirNorth = -2 * (y * z - w * x);
  }

  if (Math.hypot(dirEast, dirNorth) < 1e-4) return null;
  return normalizeAngle(Math.atan2(dirEast, dirNorth) * RAD_TO_DEG + screenAngleDeg);
}

/**
 * Extracts the best available clockwise heading (0°–360°) from a DeviceOrientationEvent.
 */
export function extractHeadingFromEvent(
  event: OrientationLikeEvent,
  screenAngleDeg = 0,
  forceAbsolute = false
): CompassHeadingSample | null {
  // Priority 1: iOS Safari webkitCompassHeading (CoreMotion fused, already tilt-compensated)
  if (
    typeof event.webkitCompassHeading === 'number' &&
    Number.isFinite(event.webkitCompassHeading) &&
    event.webkitCompassHeading >= 0
  ) {
    return {
      headingDeg: normalizeAngle(event.webkitCompassHeading),
      source: 'webkit',
      isAbsolute: true
    };
  }

  const isAbs = Boolean(forceAbsolute || event.absolute);

  // Priority 2: Tilt-compensated Euler angles (alpha, beta, gamma)
  if (
    typeof event.alpha === 'number' &&
    Number.isFinite(event.alpha) &&
    typeof event.beta === 'number' &&
    Number.isFinite(event.beta) &&
    typeof event.gamma === 'number' &&
    Number.isFinite(event.gamma)
  ) {
    const h = computeTiltCompensatedHeading(event.alpha, event.beta, event.gamma, screenAngleDeg);
    if (h !== null) {
      return {
        headingDeg: h,
        source: isAbs ? 'absolute-euler' : 'relative-euler',
        isAbsolute: isAbs
      };
    }
  }

  // Priority 3: Bare alpha fallback (for devices/emulators that emit alpha only)
  if (typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
    return {
      headingDeg: normalizeAngle(360 - event.alpha + screenAngleDeg),
      source: 'alpha-fallback',
      isAbsolute: isAbs
    };
  }

  return null;
}

/**
 * Circular exponential low-pass smoothing that takes the shortest angular path
 * across the 359° ↔ 0° boundary so the compass rose never snaps or spins backwards.
 */
export function smoothAngleStep(
  currentUnwrappedDeg: number,
  targetDeg: number,
  smoothingFactor = 0.22
): number {
  const delta = angularDifference(targetDeg, currentUnwrappedDeg);
  if (Math.abs(delta) < 0.02) {
    return currentUnwrappedDeg + delta;
  }
  return currentUnwrappedDeg + delta * Math.max(0.05, Math.min(1, smoothingFactor));
}

export function getScreenOrientationAngle(): number {
  if (typeof window === 'undefined') return 0;
  if (window.screen?.orientation && typeof window.screen.orientation.angle === 'number') {
    return normalizeAngle(window.screen.orientation.angle);
  }
  const legacy = (window as unknown as { orientation?: number }).orientation;
  return typeof legacy === 'number' && Number.isFinite(legacy) ? normalizeAngle(legacy) : 0;
}

export function requiresIOSOrientationPermission(): boolean {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    return false;
  }
  const doe = window.DeviceOrientationEvent as unknown as {
    requestPermission?: () => Promise<'granted' | 'denied'>;
  };
  return typeof doe.requestPermission === 'function';
}

export function isLikelyIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ reports MacIntel with multi-touch
  return /Macintosh/i.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
}
