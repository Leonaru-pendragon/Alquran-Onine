import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHeadingFromQuaternion,
  computeTiltCompensatedHeading,
  extractHeadingFromEvent,
  smoothAngleStep
} from '../compassSensor';

function assertAngleNear(actual: number | null, expected: number, tolerance = 1.0, label = '') {
  assert.notEqual(actual, null, `${label}: heading should not be null`);
  const diff = Math.abs((((actual! - expected + 540) % 360) - 180));
  assert.ok(diff <= tolerance, `${label}: expected ${expected}° ±${tolerance}°, got ${actual!.toFixed(2)}°`);
}

test('computeTiltCompensatedHeading gives accurate cardinal directions when flat', () => {
  // W3C convention: alpha = 0 -> North (0°), alpha = 90 -> West (270°), alpha = 180 -> South (180°), alpha = 270 -> East (90°)
  assertAngleNear(computeTiltCompensatedHeading(0, 0, 0, 0), 0, 0.5, 'North flat');
  assertAngleNear(computeTiltCompensatedHeading(90, 0, 0, 0), 270, 0.5, 'West flat');
  assertAngleNear(computeTiltCompensatedHeading(180, 0, 0, 0), 180, 0.5, 'South flat');
  assertAngleNear(computeTiltCompensatedHeading(270, 0, 0, 0), 90, 0.5, 'East flat');
});

test('computeTiltCompensatedHeading stays accurate when phone is held tilted (beta = 45° or upright beta = 88°)', () => {
  // Facing North tilted up 45°
  assertAngleNear(computeTiltCompensatedHeading(0, 45, 0, 0), 0, 0.5, 'North tilted 45°');
  // Facing West tilted up 45° (alpha = 90° CCW)
  assertAngleNear(computeTiltCompensatedHeading(90, 45, 0, 0), 270, 0.5, 'West tilted 45°');
  // Facing East tilted up 45° (alpha = 270° CCW)
  assertAngleNear(computeTiltCompensatedHeading(270, 45, 0, 0), 90, 0.5, 'East tilted 45°');

  // Facing North held nearly upright (beta = 88°, back camera points North)
  assertAngleNear(computeTiltCompensatedHeading(0, 88, 0, 0), 0, 1.0, 'North upright 88°');
  // Facing West held nearly upright (beta = 88°, alpha = 90°)
  assertAngleNear(computeTiltCompensatedHeading(90, 88, 0, 0), 270, 1.0, 'West upright 88°');
  // Facing East held nearly upright (beta = 88°, alpha = 270°)
  assertAngleNear(computeTiltCompensatedHeading(270, 88, 0, 0), 90, 1.0, 'East upright 88°');
});

test('computeTiltCompensatedHeading compensates for landscape screen rotation', () => {
  assertAngleNear(computeTiltCompensatedHeading(0, 0, 0, 90), 90, 0.5, 'Rotated 90°');
  assertAngleNear(computeTiltCompensatedHeading(90, 45, 0, 90), 0, 0.5, 'Landscape North');
});

test('extractHeadingFromEvent prioritizes iOS webkitCompassHeading, then absolute Euler, then alpha fallback', () => {
  const ios = extractHeadingFromEvent({
    alpha: 120,
    beta: 25,
    gamma: 5,
    webkitCompassHeading: 295.15
  });
  assert.equal(ios?.source, 'webkit');
  assert.equal(ios?.isAbsolute, true);
  assertAngleNear(ios?.headingDeg ?? null, 295.15, 0.01, 'iOS heading');

  const androidAbs = extractHeadingFromEvent(
    { alpha: 65, beta: 40, gamma: 0, absolute: true },
    0,
    true
  );
  assert.equal(androidAbs?.source, 'absolute-euler');
  assert.equal(androidAbs?.isAbsolute, true);
  assertAngleNear(androidAbs?.headingDeg ?? null, 295, 0.5, 'Android absolute');

  const rel = extractHeadingFromEvent({ alpha: 90, beta: null, gamma: null, absolute: false });
  assert.equal(rel?.source, 'alpha-fallback');
  assert.equal(rel?.isAbsolute, false);
  assertAngleNear(rel?.headingDeg ?? null, 270, 0.5, 'Alpha-only fallback');
});

test('computeHeadingFromQuaternion computes identity (North) and 90° yaw (West)', () => {
  // Identity quaternion [0,0,0,1] -> facing North (0°)
  assertAngleNear(computeHeadingFromQuaternion(0, 0, 0, 1, 0), 0, 0.5, 'Identity North');
  // Rotation +90° around +Z axis (CCW = facing West = 270°): q = [0, 0, sin(45°), cos(45°)]
  const s = Math.SQRT1_2;
  assertAngleNear(computeHeadingFromQuaternion(0, 0, s, s, 0), 270, 0.5, '90° CCW West');
  // Rotation -90° around +Z axis (CW = facing East = 90°)
  assertAngleNear(computeHeadingFromQuaternion(0, 0, -s, s, 0), 90, 0.5, '90° CW East');
});

test('smoothAngleStep takes shortest circular path across 359° ↔ 0° without backwards spin', () => {
  const stepForward = smoothAngleStep(359, 1, 0.5);
  assert.ok(stepForward > 359 && stepForward <= 361, `Should step forward through 360°, got ${stepForward}`);

  const stepBackward = smoothAngleStep(1, 359, 0.5);
  assert.ok(stepBackward < 1 && stepBackward >= -1, `Should step backward through 0°, got ${stepBackward}`);
});
