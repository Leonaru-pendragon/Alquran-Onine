import { INDONESIA_CITY_PRESETS, MUI_QIBLA_REFERENCE } from '../data/indonesiaCities.ts';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

// WGS84 Ellipsoid Constants
const WGS84_A = 6378137.0; // semi-major axis (meters)
const WGS84_F = 1 / 298.257223563; // flattening
const WGS84_B = WGS84_A * (1 - WGS84_F); // semi-minor axis (meters)

export interface QiblaCalculationResult {
  /** Exact Great-Circle azimuth clockwise from True North (0°–360°) per Ilmu Falak Kemenag RI & MUI */
  azimuthDeg: number;
  /** formatted DMS e.g. 295° 09′ 04″ */
  azimuthDms: string;
  /** WGS84 ellipsoidal geodesic azimuth (Vincenty inverse) for scientific cross-check */
  vincentyAzimuthDeg: number;
  /** Difference in arcminutes between Spherical (MUI/Kemenag) and Ellipsoidal WGS84 */
  modelDeltaArcMin: number;
  /** Opposite azimuth (180° away, shadow direction when facing the Sun) */
  backAzimuthDeg: number;
  /** Exact offset from West or East towards North or South (format Kemenag RI: e.g. "25° 09′ 04″ B-U") */
  kemenagCardinalOffsetLabel: string;
  /** Indonesian 8-point cardinal name (e.g. "Barat Laut") */
  arahMataAngin: string;
  /** Geodesic distance to Ka'bah in kilometers (WGS84 Vincenty, accurate to <0.5 m) */
  distanceKm: number;
  /** True when user is inside Masjidil Haram (~< 500 m from Ka'bah) */
  isNearKaabah: boolean;
  /** Approximate magnetic declination (degrees East +, West -) */
  estimatedDeclinationDeg: number;
  /** Detected Indonesian timezone offset from longitude when not using a preset */
  tzOffsetHours: 3 | 7 | 8 | 9;
  tzLabel: 'WIB' | 'WITA' | 'WIT' | 'WAS';
}

export interface SolarPosition {
  azimuthDeg: number;
  elevationDeg: number;
  declinationDeg: number;
  equationOfTimeMin: number;
}

export interface DailyRashdulQiblat {
  /** Direct alignment (Sun azimuth == Qibla azimuth, facing sun = facing Qibla) */
  searah: {
    found: boolean;
    timeFormatted: string | null;
    elevationDeg: number | null;
    azimuthDeg: number | null;
  };
  /** Opposite alignment (Sun azimuth == Qibla + 180°, object shadow points to Qibla) */
  bayangan: {
    found: boolean;
    timeFormatted: string | null;
    elevationDeg: number | null;
    azimuthDeg: number | null;
  };
  tzLabel: string;
}

export interface IstiwaAzhamEvent {
  dateLabel: string;
  year: number;
  isLeapYear: boolean;
  wibTime: string;
  witaTime: string;
  witTime: string;
  utcIso: string;
  daysRemaining: number;
  note: string;
}

export function normalizeAngle(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

export function angularDifference(angleA: number, angleB: number): number {
  const diff = normalizeAngle(angleA - angleB);
  return diff > 180 ? diff - 360 : diff;
}

export function formatDMS(deg: number, includeSeconds = true): string {
  const normalized = normalizeAngle(deg);
  const abs = Math.abs(normalized);
  let d = Math.floor(abs);
  const remMin = (abs - d) * 60;
  let m = Math.floor(remMin);
  let s = Math.round((remMin - m) * 60);

  if (s === 60) {
    s = 0;
    m += 1;
  }
  if (m === 60) {
    m = 0;
    d = (d + 1) % 360;
  }

  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return includeSeconds ? `${d}° ${mm}′ ${ss}″` : `${d}° ${mm}′`;
}

export function formatDeltaDMS(deg: number): string {
  const abs = Math.abs(deg);
  let d = Math.floor(abs);
  const remMin = (abs - d) * 60;
  let m = Math.floor(remMin);
  let s = Math.round((remMin - m) * 60);

  if (s === 60) {
    s = 0;
    m += 1;
  }
  if (m === 60) {
    m = 0;
    d += 1;
  }
  return `${d}° ${String(m).padStart(2, '0')}′ ${String(s).padStart(2, '0')}″`;
}

export function formatCoordDMS(deg: number, kind: 'lat' | 'lng'): string {
  const abs = Math.abs(deg);
  let d = Math.floor(abs);
  const remMin = (abs - d) * 60;
  let m = Math.floor(remMin);
  let s = Math.round((remMin - m) * 600) / 10;

  if (s >= 60) {
    s = 0;
    m += 1;
  }
  if (m === 60) {
    m = 0;
    d += 1;
  }
  const suffix = kind === 'lat' ? (deg >= 0 ? 'LU' : 'LS') : deg >= 0 ? 'BT' : 'BB';
  return `${d}° ${String(m).padStart(2, '0')}′ ${s.toFixed(1).replace('.', ',')}″ ${suffix}`;
}

export function getCardinalNameID(azimuthDeg: number): string {
  const a = normalizeAngle(azimuthDeg);
  if (a >= 337.5 || a < 22.5) return 'Utara';
  if (a < 67.5) return 'Timur Laut';
  if (a < 112.5) return 'Timur';
  if (a < 157.5) return 'Tenggara';
  if (a < 202.5) return 'Selatan';
  if (a < 247.5) return 'Barat Daya';
  if (a < 292.5) return 'Barat';
  return 'Barat Laut';
}

export function getKemenagCardinalOffsetLabel(azimuthDeg: number): string {
  const a = normalizeAngle(azimuthDeg);
  if (a >= 270 && a <= 360) {
    const fromWest = a - 270;
    return fromWest <= 45
      ? `${formatDeltaDMS(fromWest)} B–U`
      : `${formatDeltaDMS(360 - a)} U–B`;
  }
  if (a > 0 && a <= 90) {
    return a <= 45
      ? `${formatDeltaDMS(a)} U–T`
      : `${formatDeltaDMS(90 - a)} T–U`;
  }
  if (a > 90 && a <= 180) {
    return a <= 135
      ? `${formatDeltaDMS(a - 90)} T–S`
      : `${formatDeltaDMS(180 - a)} S–T`;
  }
  return a <= 225
    ? `${formatDeltaDMS(a - 180)} S–B`
    : `${formatDeltaDMS(270 - a)} B–S`;
}

export function detectTimezoneFromLongitude(lng: number): {
  tzOffsetHours: 3 | 7 | 8 | 9;
  tzLabel: 'WIB' | 'WITA' | 'WIT' | 'WAS';
} {
  // Saudi Arabia / Makkah zone check
  if (lng >= 34 && lng <= 55) return { tzOffsetHours: 3, tzLabel: 'WAS' };
  if (lng < 114.5) return { tzOffsetHours: 7, tzLabel: 'WIB' };
  if (lng < 126.5) return { tzOffsetHours: 8, tzLabel: 'WITA' };
  return { tzOffsetHours: 9, tzLabel: 'WIT' };
}

/**
 * Estimates magnetic declination (degrees East +, West -) by inverse-distance weighting
 * against epoch 2025–2026 WMM reference values across 38 Indonesian capitals + Makkah.
 */
export function estimateIndonesiaDeclination(lat: number, lng: number): number {
  let sumWeight = 0;
  let sumVal = 0;
  for (const city of INDONESIA_CITY_PRESETS) {
    const dLat = lat - city.latitude;
    const dLng = lng - city.longitude;
    const d2 = dLat * dLat + dLng * dLng;
    if (d2 < 0.0001) return city.declinationDeg;
    const w = 1 / (d2 + 0.5);
    sumWeight += w;
    sumVal += w * city.declinationDeg;
  }
  return Math.round((sumVal / sumWeight) * 10) / 10;
}

/**
 * Vincenty's inverse formula on the WGS84 ellipsoid for high-precision geodesic distance & azimuth.
 * Accurate to <0.5 mm on Earth.
 */
export function vincentyInverseWGS84(
  lat1Deg: number,
  lon1Deg: number,
  lat2Deg: number,
  lon2Deg: number
): { distanceMeters: number; initialBearingDeg: number } {
  const L = (lon2Deg - lon1Deg) * DEG_TO_RAD;
  const U1 = Math.atan((1 - WGS84_F) * Math.tan(lat1Deg * DEG_TO_RAD));
  const U2 = Math.atan((1 - WGS84_F) * Math.tan(lat2Deg * DEG_TO_RAD));
  const sinU1 = Math.sin(U1);
  const cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2);
  const cosU2 = Math.cos(U2);

  let lambda = L;
  let sinSigma = 0;
  let cosSigma = 0;
  let sigma = 0;
  let sinAlpha = 0;
  let cosSqAlpha = 0;
  let cos2SigmaM = 0;

  let iterLimit = 100;
  let lambdaP = 0;
  do {
    const sinLambda = Math.sin(lambda);
    const cosLambda = Math.cos(lambda);
    sinSigma = Math.sqrt(
      Math.pow(cosU2 * sinLambda, 2) +
        Math.pow(cosU1 * sinU2 - sinU1 * cosU2 * cosLambda, 2)
    );
    if (sinSigma === 0) {
      return { distanceMeters: 0, initialBearingDeg: 0 };
    }
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cosSqAlpha === 0 ? 0 : cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha;
    const C = (WGS84_F / 16) * cosSqAlpha * (4 + WGS84_F * (4 - 3 * cosSqAlpha));
    lambdaP = lambda;
    lambda =
      L +
      (1 - C) *
        WGS84_F *
        sinAlpha *
        (sigma +
          C *
            sinSigma *
            (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
  } while (Math.abs(lambda - lambdaP) > 1e-12 && --iterLimit > 0);

  const uSq = (cosSqAlpha * (WGS84_A * WGS84_A - WGS84_B * WGS84_B)) / (WGS84_B * WGS84_B);
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const deltaSigma =
    B *
    sinSigma *
    (cos2SigmaM +
      (B / 4) *
        (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
          (B / 6) *
            cos2SigmaM *
            (-3 + 4 * sinSigma * sinSigma) *
            (-3 + 4 * cos2SigmaM * cos2SigmaM)));

  const s = WGS84_B * A * (sigma - deltaSigma);
  const fwdAz = Math.atan2(
    cosU2 * Math.sin(lambda),
    cosU1 * sinU2 - sinU1 * cosU2 * Math.cos(lambda)
  );
  return {
    distanceMeters: s,
    initialBearingDeg: normalizeAngle(fwdAz * RAD_TO_DEG)
  };
}

/**
 * Computes exact Qibla azimuth according to Fatwa MUI No. 05 Tahun 2010 & Ilmu Falak Kemenag RI
 * using Great-Circle Spherical Trigonometry on Ka'bah WGS84 coordinates (21°25'21.04" LU, 39°49'34.33" BT).
 */
export function calculateQiblaMUI(
  latitude: number,
  longitude: number,
  presetTz?: { tzOffsetHours: 3 | 7 | 8 | 9; tzLabel: 'WIB' | 'WITA' | 'WIT' | 'WAS'; declinationDeg?: number }
): QiblaCalculationResult {
  const latK = MUI_QIBLA_REFERENCE.kaabah.latitude;
  const lngK = MUI_QIBLA_REFERENCE.kaabah.longitude;

  const vincenty = vincentyInverseWGS84(latitude, longitude, latK, lngK);
  const distanceKm = vincenty.distanceMeters / 1000;
  const isNearKaabah = distanceKm < 0.5;

  // Spherical Great-Circle Bearing (atan2 handles all quadrants cleanly without cotangent singularities)
  const phiT = latitude * DEG_TO_RAD;
  const phiK = latK * DEG_TO_RAD;
  const dLambda = (lngK - longitude) * DEG_TO_RAD;

  const y = Math.sin(dLambda) * Math.cos(phiK);
  const x = Math.cos(phiT) * Math.sin(phiK) - Math.sin(phiT) * Math.cos(phiK) * Math.cos(dLambda);
  const azimuthDeg = isNearKaabah ? 0 : normalizeAngle(Math.atan2(y, x) * RAD_TO_DEG);

  const tz = presetTz
    ? { tzOffsetHours: presetTz.tzOffsetHours, tzLabel: presetTz.tzLabel }
    : detectTimezoneFromLongitude(longitude);

  const deltaDeg = isNearKaabah ? 0 : angularDifference(azimuthDeg, vincenty.initialBearingDeg);

  return {
    azimuthDeg,
    azimuthDms: formatDMS(azimuthDeg, true),
    vincentyAzimuthDeg: vincenty.initialBearingDeg,
    modelDeltaArcMin: Math.round(Math.abs(deltaDeg) * 60 * 10) / 10,
    backAzimuthDeg: normalizeAngle(azimuthDeg + 180),
    kemenagCardinalOffsetLabel: isNearKaabah
      ? 'Di Area Ka’bah'
      : getKemenagCardinalOffsetLabel(azimuthDeg),
    arahMataAngin: isNearKaabah ? 'Pusat Ka’bah' : getCardinalNameID(azimuthDeg),
    distanceKm,
    isNearKaabah,
    estimatedDeclinationDeg:
      presetTz?.declinationDeg !== undefined
        ? presetTz.declinationDeg
        : estimateIndonesiaDeclination(latitude, longitude),
    tzOffsetHours: tz.tzOffsetHours,
    tzLabel: tz.tzLabel
  };
}

/**
 * NOAA / Jean Meeus solar position algorithm (azimuth clockwise from True North, elevation above horizon).
 * Accurate to within ~0.02°–0.05° for Rashdul Qiblat verification.
 */
export function calculateSolarPosition(date: Date, latitude: number, longitude: number): SolarPosition {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525.0;

  // Geometric mean longitude & anomaly of the Sun
  const L0 = normalizeAngle(280.46646 + T * (36000.76983 + T * 0.0003032));
  const M = normalizeAngle(357.52911 + T * (35999.05029 - 0.0001537 * T));
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);

  // Sun equation of center
  const Mrad = M * DEG_TO_RAD;
  const C =
    Math.sin(Mrad) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * Mrad) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * Mrad) * 0.000289;

  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const apparentLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * DEG_TO_RAD);

  // Mean & corrected obliquity of the ecliptic
  const eps0 =
    23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * DEG_TO_RAD);

  const sinDecl = Math.sin(eps * DEG_TO_RAD) * Math.sin(apparentLong * DEG_TO_RAD);
  const declRad = Math.asin(Math.max(-1, Math.min(1, sinDecl)));
  const declinationDeg = declRad * RAD_TO_DEG;

  // Equation of time (minutes)
  const y = Math.pow(Math.tan((eps / 2) * DEG_TO_RAD), 2);
  const L0rad = L0 * DEG_TO_RAD;
  const eqTimeMin =
    4 *
    RAD_TO_DEG *
    (y * Math.sin(2 * L0rad) -
      2 * e * Math.sin(Mrad) +
      4 * e * y * Math.sin(Mrad) * Math.cos(2 * L0rad) -
      0.5 * y * y * Math.sin(4 * L0rad) -
      1.25 * e * e * Math.sin(2 * Mrad));

  // True solar time & hour angle
  const utcMinutes =
    date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const trueSolarTime = ((utcMinutes + eqTimeMin + 4 * longitude) % 1440 + 1440) % 1440;
  const hourAngleDeg = trueSolarTime / 4 < 0 ? trueSolarTime / 4 + 180 : trueSolarTime / 4 - 180;
  const haRad = hourAngleDeg * DEG_TO_RAD;

  const latRad = latitude * DEG_TO_RAD;
  const cosZenith =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad);
  const zenithRad = Math.acos(Math.max(-1, Math.min(1, cosZenith)));
  const elevationDeg = 90 - zenithRad * RAD_TO_DEG;

  const sinZenith = Math.sin(zenithRad);
  let azimuthDeg = 0;
  if (sinZenith > 1e-6) {
    const azY = -Math.sin(haRad) * Math.cos(declRad);
    const azX =
      Math.sin(declRad) * Math.cos(latRad) -
      Math.cos(declRad) * Math.sin(latRad) * Math.cos(haRad);
    azimuthDeg = normalizeAngle(Math.atan2(azY, azX) * RAD_TO_DEG);
  }

  return {
    azimuthDeg,
    elevationDeg,
    declinationDeg,
    equationOfTimeMin: eqTimeMin
  };
}

function formatTimeInOffset(utcMs: number, tzOffsetHours: number): string {
  const local = new Date(utcMs + tzOffsetHours * 3600000);
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Finds today's daily Rashdul Qiblat windows (both direct Sun alignment and shadow alignment)
 * in the location's local timezone by scanning solar azimuth crossings while above horizon.
 */
export function calculateDailyRashdulQiblat(
  now: Date,
  latitude: number,
  longitude: number,
  qiblaAzimuthDeg: number,
  tzOffsetHours: number,
  tzLabel: string
): DailyRashdulQiblat {
  const localNow = new Date(now.getTime() + tzOffsetHours * 3600000);
  const localMidnightUtcMs =
    Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate()) -
    tzOffsetHours * 3600000;

  const backAz = normalizeAngle(qiblaAzimuthDeg + 180);

  let bestDirect: { utcMs: number; diff: number; elevationDeg: number; azimuthDeg: number } | null =
    null;
  let bestShadow: { utcMs: number; diff: number; elevationDeg: number; azimuthDeg: number } | null =
    null;

  // Scan local daylight hours in 2-minute steps, then refine matching crossing to ~10 seconds
  const stepMs = 2 * 60 * 1000;
  for (let offsetMs = 4 * 3600000; offsetMs <= 20 * 3600000; offsetMs += stepMs) {
    const t = localMidnightUtcMs + offsetMs;
    const sol = calculateSolarPosition(new Date(t), latitude, longitude);
    if (sol.elevationDeg <= 2) continue;

    const dDirect = Math.abs(angularDifference(sol.azimuthDeg, qiblaAzimuthDeg));
    if (dDirect < 1.5 && (!bestDirect || dDirect < bestDirect.diff)) {
      bestDirect = { utcMs: t, diff: dDirect, elevationDeg: sol.elevationDeg, azimuthDeg: sol.azimuthDeg };
    }

    const dShadow = Math.abs(angularDifference(sol.azimuthDeg, backAz));
    if (dShadow < 1.5 && (!bestShadow || dShadow < bestShadow.diff)) {
      bestShadow = { utcMs: t, diff: dShadow, elevationDeg: sol.elevationDeg, azimuthDeg: sol.azimuthDeg };
    }
  }

  // Refine matching crossing to 10-second precision
  const refine = (
    coarse: { utcMs: number; diff: number; elevationDeg: number; azimuthDeg: number } | null,
    targetAz: number
  ) => {
    if (!coarse) return null;
    let best = coarse;
    for (let dt = -120_000; dt <= 120_000; dt += 10_000) {
      const t = coarse.utcMs + dt;
      const sol = calculateSolarPosition(new Date(t), latitude, longitude);
      if (sol.elevationDeg <= 2) continue;
      const d = Math.abs(angularDifference(sol.azimuthDeg, targetAz));
      if (d < best.diff) {
        best = { utcMs: t, diff: d, elevationDeg: sol.elevationDeg, azimuthDeg: sol.azimuthDeg };
      }
    }
    return best;
  };

  bestDirect = refine(bestDirect, qiblaAzimuthDeg);
  bestShadow = refine(bestShadow, backAz);

  return {
    searah: bestDirect
      ? {
          found: true,
          timeFormatted: `${formatTimeInOffset(bestDirect.utcMs, tzOffsetHours)} ${tzLabel}`,
          elevationDeg: Math.round(bestDirect.elevationDeg * 10) / 10,
          azimuthDeg: Math.round(bestDirect.azimuthDeg * 10) / 10
        }
      : { found: false, timeFormatted: null, elevationDeg: null, azimuthDeg: null },
    bayangan: bestShadow
      ? {
          found: true,
          timeFormatted: `${formatTimeInOffset(bestShadow.utcMs, tzOffsetHours)} ${tzLabel}`,
          elevationDeg: Math.round(bestShadow.elevationDeg * 10) / 10,
          azimuthDeg: Math.round(bestShadow.azimuthDeg * 10) / 10
        }
      : { found: false, timeFormatted: null, elevationDeg: null, azimuthDeg: null },
    tzLabel
  };
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Computes the next official Kemenag RI / MUI Istiwa A'zham (Rashdul Qiblat Global) date.
 * - Tahun Kabisat: 27 Mei (16.18 WIB) & 15 Juli (16.27 WIB)
 * - Tahun Biasa:   28 Mei (16.18 WIB) & 16 Juli (16.27 WIB)
 */
export function getNextIstiwaAzham(now: Date): IstiwaAzhamEvent {
  const buildEventsForYear = (year: number): Array<Omit<IstiwaAzhamEvent, 'daysRemaining'> & { ms: number }> => {
    const leap = isLeapYear(year);
    const mayDay = leap ? 27 : 28;
    const julDay = leap ? 15 : 16;

    const mayUtcMs = Date.UTC(year, 4, mayDay, 9, 18, 0); // 16:18 WIB
    const julUtcMs = Date.UTC(year, 6, julDay, 9, 27, 0); // 16:27 WIB

    return [
      {
        dateLabel: `${mayDay} Mei ${year}`,
        year,
        isLeapYear: leap,
        wibTime: '16:18 WIB',
        witaTime: '17:18 WITA',
        witTime: '18:18 WIT',
        utcIso: new Date(mayUtcMs).toISOString(),
        ms: mayUtcMs,
        note: 'Matahari tepat di atas Ka’bah (12:18 WAS). Bayangan benda tegak lurus mengarah berlawanan Ka’bah.'
      },
      {
        dateLabel: `${julDay} Juli ${year}`,
        year,
        isLeapYear: leap,
        wibTime: '16:27 WIB',
        witaTime: '17:27 WITA',
        witTime: '18:27 WIT',
        utcIso: new Date(julUtcMs).toISOString(),
        ms: julUtcMs,
        note: 'Matahari tepat di atas Ka’bah (12:27 WAS). Verifikasi garis saf dengan tongkat tegak lurus & waktu BMKG.'
      }
    ];
  };

  const candidates = [
    ...buildEventsForYear(now.getUTCFullYear()),
    ...buildEventsForYear(now.getUTCFullYear() + 1)
  ];

  const upcoming = candidates.find((e) => e.ms >= now.getTime() - 3600000) ?? candidates[0];
  const daysRemaining = Math.max(0, Math.ceil((upcoming.ms - now.getTime()) / 86400000));

  return {
    dateLabel: upcoming.dateLabel,
    year: upcoming.year,
    isLeapYear: upcoming.isLeapYear,
    wibTime: upcoming.wibTime,
    witaTime: upcoming.witaTime,
    witTime: upcoming.witTime,
    utcIso: upcoming.utcIso,
    daysRemaining,
    note: upcoming.note
  };
}

export function validateCoordinates(
  latStr: string,
  lngStr: string
): { valid: boolean; latitude?: number; longitude?: number; latError?: string; lngError?: string } {
  const cleanLat = latStr.trim().replace(',', '.');
  const cleanLng = lngStr.trim().replace(',', '.');
  const lat = Number(cleanLat);
  const lng = Number(cleanLng);

  let latError: string | undefined;
  let lngError: string | undefined;

  if (!cleanLat || !Number.isFinite(lat)) {
    latError = 'Masukkan angka lintang yang valid (contoh: -6.175392).';
  } else if (lat < -90 || lat > 90) {
    latError = 'Lintang harus berada di antara -90° (LS) dan 90° (LU).';
  }

  if (!cleanLng || !Number.isFinite(lng)) {
    lngError = 'Masukkan angka bujur yang valid (contoh: 106.827153).';
  } else if (lng < -180 || lng > 180) {
    lngError = 'Bujur harus berada di antara -180° (BB) dan 180° (BT).';
  }

  if (latError || lngError) {
    return { valid: false, latError, lngError };
  }

  return { valid: true, latitude: lat, longitude: lng };
}

/**
 * Pure compass dial rotation helper.
 * When device points to `effectiveHeading` (True North), rotating the rose dial by `-effectiveHeading`
 * places True North at its real-world position, and the Qibla needle at `qiblaAzimuth - effectiveHeading`
 * relative to top-of-device (12 o'clock).
 */
export function computeCompassAngles(params: {
  qiblaAzimuthDeg: number;
  rawHeadingDeg: number;
  declinationDeg: number;
  useMagneticCorrection: boolean;
  sunAzimuthDeg?: number;
}): {
  effectiveHeadingDeg: number;
  roseRotationDeg: number;
  qiblaNeedleDeg: number;
  sunMarkerDeg: number | null;
  alignmentErrorDeg: number;
  isAligned: boolean;
} {
  const effectiveHeadingDeg = normalizeAngle(
    params.useMagneticCorrection
      ? params.rawHeadingDeg + params.declinationDeg
      : params.rawHeadingDeg
  );
  const roseRotationDeg = normalizeAngle(-effectiveHeadingDeg);
  const qiblaNeedleDeg = normalizeAngle(params.qiblaAzimuthDeg - effectiveHeadingDeg);
  const alignmentErrorDeg = angularDifference(params.qiblaAzimuthDeg, effectiveHeadingDeg);
  const isAligned = Math.abs(alignmentErrorDeg) <= 2.0;

  return {
    effectiveHeadingDeg,
    roseRotationDeg,
    qiblaNeedleDeg,
    sunMarkerDeg:
      params.sunAzimuthDeg !== undefined
        ? normalizeAngle(params.sunAzimuthDeg - effectiveHeadingDeg)
        : null,
    alignmentErrorDeg,
    isAligned
  };
}
