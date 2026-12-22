import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INDONESIA_CITY_PRESETS,
  MUI_QIBLA_REFERENCE,
  getCityPresetById
} from '../../data/indonesiaCities';
import {
  angularDifference,
  calculateDailyRashdulQiblat,
  calculateQiblaMUI,
  calculateSolarPosition,
  computeCompassAngles,
  formatCoordDMS,
  formatDMS,
  getNextIstiwaAzham,
  isLeapYear,
  normalizeAngle,
  validateCoordinates,
  vincentyInverseWGS84
} from '../qiblaMath';

test('MUI official Kaabah WGS84 coordinates match Ditjen Bimas Islam / SIHAT Kemenag RI', () => {
  assert.equal(MUI_QIBLA_REFERENCE.fatwaNomor, 'Fatwa MUI No. 05 Tahun 2010');
  assert.equal(MUI_QIBLA_REFERENCE.kaabah.latitude, 21.422511);
  assert.equal(MUI_QIBLA_REFERENCE.kaabah.longitude, 39.826203);
  assert.equal(INDONESIA_CITY_PRESETS.length, 39, 'Should include all 38 provincial capitals + Makkah');
});

test('calculateQiblaMUI matches official Kemenag RI / MUI azimuths across Sabang to Merauke', () => {
  // Jakarta (Monas): ~295.15° UTSB (~25° 09' B–U), ~7,916 km
  const jakarta = getCityPresetById('dki-jakarta')!;
  const qJkt = calculateQiblaMUI(jakarta.latitude, jakarta.longitude, jakarta);
  assert.ok(qJkt.azimuthDeg > 295.0 && qJkt.azimuthDeg < 295.3, `Expected Jakarta ~295.15°, got ${qJkt.azimuthDeg}`);
  assert.equal(qJkt.arahMataAngin, 'Barat Laut');
  assert.ok(qJkt.kemenagCardinalOffsetLabel.endsWith('B–U'));
  assert.ok(qJkt.distanceKm > 7900 && qJkt.distanceKm < 7935, `Expected Jakarta distance ~7916 km, got ${qJkt.distanceKm}`);
  assert.ok(qJkt.modelDeltaArcMin < 10, `Spherical MUI vs WGS84 Vincenty should agree within <10 arcmin across Indonesia, got ${qJkt.modelDeltaArcMin}`);

  // Banda Aceh: ~292.2° UTSB
  const aceh = getCityPresetById('aceh')!;
  const qAceh = calculateQiblaMUI(aceh.latitude, aceh.longitude, aceh);
  assert.ok(qAceh.azimuthDeg > 292.0 && qAceh.azimuthDeg < 292.5, `Expected Aceh ~292.2°, got ${qAceh.azimuthDeg}`);
  assert.ok(qAceh.distanceKm > 6200 && qAceh.distanceKm < 6400);

  // Surabaya: ~294.0° UTSB
  const surabaya = getCityPresetById('jatim')!;
  const qSby = calculateQiblaMUI(surabaya.latitude, surabaya.longitude, surabaya);
  assert.ok(qSby.azimuthDeg > 293.8 && qSby.azimuthDeg < 294.3, `Expected Surabaya ~294.0°, got ${qSby.azimuthDeg}`);

  // Yogyakarta: ~294.7° UTSB
  const diy = getCityPresetById('diy')!;
  const qDiy = calculateQiblaMUI(diy.latitude, diy.longitude, diy);
  assert.ok(qDiy.azimuthDeg > 294.5 && qDiy.azimuthDeg < 294.9, `Expected Yogyakarta ~294.7°, got ${qDiy.azimuthDeg}`);

  // Makassar: ~292.4° UTSB
  const makassar = getCityPresetById('sulsel')!;
  const qMks = calculateQiblaMUI(makassar.latitude, makassar.longitude, makassar);
  assert.ok(qMks.azimuthDeg > 292.1 && qMks.azimuthDeg < 292.7, `Expected Makassar ~292.4°, got ${qMks.azimuthDeg}`);

  // Jayapura: ~291.5° UTSB
  const jayapura = getCityPresetById('papua')!;
  const qJyp = calculateQiblaMUI(jayapura.latitude, jayapura.longitude, jayapura);
  assert.ok(qJyp.azimuthDeg > 291.2 && qJyp.azimuthDeg < 291.9, `Expected Jayapura ~291.5°, got ${qJyp.azimuthDeg}`);

  // Makkah itself ('ainul ka'bah): distance ~0 km
  const makkah = getCityPresetById('makkah')!;
  const qMkh = calculateQiblaMUI(makkah.latitude, makkah.longitude, makkah);
  assert.equal(qMkh.isNearKaabah, true);
  assert.equal(qMkh.distanceKm, 0);
});

test('vincentyInverseWGS84 handles identical points and matches Jakarta-Makkah geodesic', () => {
  const zero = vincentyInverseWGS84(21.422511, 39.826203, 21.422511, 39.826203);
  assert.equal(zero.distanceMeters, 0);
  const jkt = vincentyInverseWGS84(-6.175392, 106.827153, 21.422511, 39.826203);
  assert.ok(jkt.distanceMeters > 7_900_000 && jkt.distanceMeters < 7_940_000);
});

test('DMS formatting, angle normalization, and shortest-path angular difference are exact', () => {
  assert.equal(normalizeAngle(-45), 315);
  assert.equal(normalizeAngle(725), 5);
  assert.equal(angularDifference(359, 1), -2);
  assert.equal(angularDifference(1, 359), 2);
  assert.equal(formatDMS(295.151111), '295° 09′ 04″');
  assert.equal(formatDMS(359.99999), '0° 00′ 00″');
  assert.equal(formatCoordDMS(-6.175392, 'lat'), '6° 10′ 31,4″ LS');
  assert.equal(formatCoordDMS(106.827153, 'lng'), '106° 49′ 37,8″ BT');
});

test('validateCoordinates accepts comma/dot decimals and rejects out-of-range inputs', () => {
  const validComma = validateCoordinates('-6,175392', '106,827153');
  assert.equal(validComma.valid, true);
  assert.equal(validComma.latitude, -6.175392);
  assert.equal(validComma.longitude, 106.827153);

  const badLat = validateCoordinates('95', '106.8');
  assert.equal(badLat.valid, false);
  assert.ok(badLat.latError);

  const badLng = validateCoordinates('-6.1', '190');
  assert.equal(badLng.valid, false);
  assert.ok(badLng.lngError);

  const empty = validateCoordinates('', '');
  assert.equal(empty.valid, false);
  assert.ok(empty.latError);
  assert.ok(empty.lngError);
});

test('computeCompassAngles applies magnetic declination correction and detects ±2° alignment accurately', () => {
  // Without magnetic correction
  const aligned = computeCompassAngles({
    qiblaAzimuthDeg: 295.15,
    rawHeadingDeg: 294.5,
    declinationDeg: 0.7,
    useMagneticCorrection: false
  });
  assert.equal(aligned.isAligned, true);
  assert.ok(Math.abs(aligned.alignmentErrorDeg - 0.65) < 0.01);

  // With magnetic correction (+0.7° East)
  const corrected = computeCompassAngles({
    qiblaAzimuthDeg: 295.15,
    rawHeadingDeg: 294.45,
    declinationDeg: 0.7,
    useMagneticCorrection: true
  });
  assert.equal(corrected.effectiveHeadingDeg, 295.15);
  assert.equal(corrected.isAligned, true);
  assert.ok(Math.abs(corrected.qiblaNeedleDeg) < 0.001 || Math.abs(corrected.qiblaNeedleDeg - 360) < 0.001);
});

test('Istiwa Azham (Rashdul Qiblat Global) matches official leap-year and normal-year Kemenag RI dates', () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2026), false);
  assert.equal(isLeapYear(2028), true);

  // Before May in non-leap year 2026 -> 28 Mei 2026 16:18 WIB
  const early2026 = getNextIstiwaAzham(new Date('2026-03-01T00:00:00Z'));
  assert.equal(early2026.dateLabel, '28 Mei 2026');
  assert.equal(early2026.wibTime, '16:18 WIB');
  assert.equal(early2026.witaTime, '17:18 WITA');
  assert.equal(early2026.witTime, '18:18 WIT');

  // Between May & July in non-leap year 2026 -> 16 Juli 2026 16:27 WIB
  const mid2026 = getNextIstiwaAzham(new Date('2026-06-15T00:00:00Z'));
  assert.equal(mid2026.dateLabel, '16 Juli 2026');
  assert.equal(mid2026.wibTime, '16:27 WIB');

  // Before May in leap year 2028 -> 27 Mei 2028
  const early2028 = getNextIstiwaAzham(new Date('2028-02-01T00:00:00Z'));
  assert.equal(early2028.dateLabel, '27 Mei 2028');
  assert.equal(early2028.isLeapYear, true);

  // After July in 2026 -> rolls over to 28 Mei 2027
  const late2026 = getNextIstiwaAzham(new Date('2026-12-22T00:00:00Z'));
  assert.equal(late2026.dateLabel, '28 Mei 2027');
});

test('NOAA solar position confirms Sun is directly overhead Kaabah during Istiwa Azham (28 Mei 2026 16:18 WIB)', () => {
  // 28 Mei 2026 16:18 WIB = 09:18 UTC
  const istiwaMoment = new Date('2026-05-28T09:18:00Z');
  const solAtKaabah = calculateSolarPosition(
    istiwaMoment,
    MUI_QIBLA_REFERENCE.kaabah.latitude,
    MUI_QIBLA_REFERENCE.kaabah.longitude
  );
  assert.ok(solAtKaabah.elevationDeg > 89.5, `Sun should be near zenith (90°) at Ka'bah during Istiwa Azham, got ${solAtKaabah.elevationDeg}°`);

  // Verify daily Rashdul Qiblat at Jakarta on 28 Mei 2026 finds ~16:18 WIB direct alignment
  const jkt = getCityPresetById('dki-jakarta')!;
  const qJkt = calculateQiblaMUI(jkt.latitude, jkt.longitude, jkt);
  const daily = calculateDailyRashdulQiblat(
    istiwaMoment,
    jkt.latitude,
    jkt.longitude,
    qJkt.azimuthDeg,
    jkt.tzOffsetHours,
    jkt.tzLabel
  );
  assert.equal(daily.searah.found, true, 'Direct Rashdul Qiblat should occur in Jakarta on 28 Mei 2026');
  assert.ok(
    daily.searah.timeFormatted === '16:18 WIB' || daily.searah.timeFormatted === '16:19 WIB',
    `Expected 16:18/16:19 WIB, got ${daily.searah.timeFormatted}`
  );
});
