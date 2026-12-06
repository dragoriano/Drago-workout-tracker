import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getVideoClipIdsToPrune } from '../storage/db.ts';
import type { PosePoint2D } from '../types/index.ts';
import {
  classifyMovementProfile,
  createFormAnalyzerSession,
  estimateRpeFromVelocityDrop,
} from './formAnalyzer.ts';
import {
  computeAngleDeg,
  computeVerticalTiltDeg,
  LM,
  smoothLandmarks,
} from './poseGeometry.ts';

function blankPose(): PosePoint2D[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0.9 }));
}

function makeSquatPose(kneeDeg: number, torsoLeanDeg = 18): PosePoint2D[] {
  const pts = blankPose();
  const ankle = { x: 0.5, y: 0.85, v: 0.98 };
  const knee = { x: 0.56, y: 0.65, v: 0.98 };
  // Place hip at distance 0.20 from knee such that interior angle (hip-knee-ankle) equals kneeDeg
  // vector knee->ankle points (-0.06, +0.20)
  const v2Angle = Math.atan2(ankle.y - knee.y, ankle.x - knee.x);
  const hipDir = v2Angle - (kneeDeg * Math.PI) / 180;
  const hip = {
    x: knee.x + Math.cos(hipDir) * 0.22,
    y: knee.y + Math.sin(hipDir) * 0.22,
    v: 0.98,
  };
  const leanRad = (torsoLeanDeg * Math.PI) / 180;
  const shoulder = {
    x: hip.x + Math.sin(leanRad) * 0.24,
    y: hip.y - Math.cos(leanRad) * 0.24,
    v: 0.98,
  };
  pts[LM.LEFT_ANKLE] = ankle;
  pts[LM.LEFT_KNEE] = knee;
  pts[LM.LEFT_HIP] = hip;
  pts[LM.LEFT_SHOULDER] = shoulder;
  pts[LM.LEFT_ELBOW] = { x: shoulder.x + 0.04, y: shoulder.y + 0.1, v: 0.95 };
  pts[LM.LEFT_WRIST] = { x: shoulder.x + 0.05, y: shoulder.y + 0.02, v: 0.95 };
  pts[LM.RIGHT_SHOULDER] = { x: shoulder.x, y: shoulder.y, v: 0.2 };
  pts[LM.RIGHT_HIP] = { x: hip.x, y: hip.y, v: 0.2 };
  return pts;
}

function makeDipPose(elbowDeg: number, torsoSwingDeg = 6, shoulderBelowElbow = true): PosePoint2D[] {
  const pts = blankPose();
  const elbow = { x: 0.5, y: 0.45, v: 0.98 };
  const wrist = { x: 0.5, y: 0.62, v: 0.98 }; // forearm vertical downward (angle pi/2)
  const forearmDir = Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x);
  // shoulder->elbow meets forearm at elbowDeg
  const shoulderDir = forearmDir - (elbowDeg * Math.PI) / 180;
  const shoulder = {
    x: elbow.x + Math.cos(shoulderDir) * 0.18,
    y: shoulderBelowElbow && elbowDeg <= 95
      ? elbow.y + 0.01
      : elbow.y + Math.sin(shoulderDir) * 0.18,
    v: 0.98,
  };
  const swingRad = (torsoSwingDeg * Math.PI) / 180;
  const hip = {
    x: shoulder.x + Math.sin(swingRad) * 0.26,
    y: shoulder.y + Math.cos(swingRad) * 0.26,
    v: 0.98,
  };
  pts[LM.LEFT_WRIST] = wrist;
  pts[LM.LEFT_ELBOW] = elbow;
  pts[LM.LEFT_SHOULDER] = shoulder;
  pts[LM.LEFT_HIP] = hip;
  pts[LM.LEFT_KNEE] = { x: hip.x, y: hip.y + 0.16, v: 0.9 };
  pts[LM.LEFT_ANKLE] = { x: hip.x, y: hip.y + 0.3, v: 0.9 };
  pts[LM.RIGHT_SHOULDER] = { x: shoulder.x, y: shoulder.y, v: 0.2 };
  pts[LM.RIGHT_HIP] = { x: hip.x, y: hip.y, v: 0.2 };
  return pts;
}

function feedAngleSequence(
  analyzer: ReturnType<typeof createFormAnalyzerSession>,
  makePose: (angle: number) => PosePoint2D[],
  cycles: { angles: number[]; stepMs: number }[],
) {
  let t = 0;
  for (const cycle of cycles) {
    for (const ang of cycle.angles) {
      // Feed 2 frames per angle step to settle EMA smoother cleanly
      analyzer.processFrame(makePose(ang), t);
      t += cycle.stepMs;
    }
  }
  return t;
}

describe('poseGeometry helpers', () => {
  it('computes accurate 90° and 180° joint angles and vertical torso tilt', () => {
    const a = { x: 0.5, y: 0.2 };
    const b = { x: 0.5, y: 0.5 };
    const c = { x: 0.8, y: 0.5 };
    assert.equal(computeAngleDeg(a, b, c), 90);
    assert.equal(computeAngleDeg(a, b, { x: 0.5, y: 0.9 }), 180);

    assert.equal(computeVerticalTiltDeg({ x: 0.5, y: 0.2 }, { x: 0.5, y: 0.6 }), 0);
    assert.equal(computeVerticalTiltDeg({ x: 0.7, y: 0.4 }, { x: 0.5, y: 0.6 }), 45);
  });

  it('smooths jittery landmark frames with EMA filter', () => {
    const first = { 11: { x: 0.5, y: 0.5, v: 0.9 } };
    const next = Array.from({ length: 33 }, (_, i) =>
      i === 11 ? { x: 0.7, y: 0.5, v: 0.9 } : { x: 0.5, y: 0.5, v: 0.9 },
    );
    const smoothed = smoothLandmarks(first, next, 0.5);
    assert.equal(smoothed[11].x, 0.6);
  });
});

describe('formAnalyzer movement classification & biomechanics', () => {
  it('classifies key exercises including Weighted Dips ahead of bench/press patterns', () => {
    assert.equal(classifyMovementProfile('Weighted Chest Dips'), 'dip');
    assert.equal(classifyMovementProfile('Tricep Dip'), 'dip');
    assert.equal(classifyMovementProfile('Barbell Back Squat'), 'squat');
    assert.equal(classifyMovementProfile('Barbell Flat Bench Press'), 'bench');
    assert.equal(classifyMovementProfile('Romanian Deadlift'), 'deadlift');
    assert.equal(classifyMovementProfile('Standing Overhead Press'), 'ohp');
    assert.equal(classifyMovementProfile('Weighted Pull-Ups'), 'pull');
    assert.equal(classifyMovementProfile('Dumbbell Bicep Curl'), 'curl');
    assert.equal(classifyMovementProfile('Cable Lateral Raise'), 'raise');
    assert.equal(classifyMovementProfile('Farmer Walk Hold'), 'generic');
  });

  it('counts Squat reps, flags shallow depth, and calculates velocity drop & RPE', () => {
    const analyzer = createFormAnalyzerSession('Barbell Back Squat');
    assert.equal(analyzer.profileId, 'squat');

    // Rep 1: Fast crisp depth to ~85°
    // Rep 2: Slower & shallow ~115° with slight forward lean -> should trigger shallow_depth
    const totalMs = feedAngleSequence(
      analyzer,
      (ang) => makeSquatPose(ang, ang < 125 ? 24 : 12),
      [
        {
          stepMs: 220,
          angles: [168, 168, 145, 125, 105, 85, 85, 105, 130, 158, 165, 165],
        },
        {
          stepMs: 320,
          angles: [166, 150, 128, 118, 118, 118, 132, 148, 160, 164],
        },
      ],
    );

    const review = analyzer.finalize({
      id: 'fr-sq-1',
      sessionId: 'sess-1',
      exerciseId: 'ex-sq',
      exerciseName: 'Barbell Back Squat',
      durationMs: totalMs,
    });

    assert.equal(review.repCount, 2);
    assert.equal(review.reps[0].faults.length, 0);
    assert.ok(review.reps[1].faults.some((f) => f.code === 'shallow_depth'));
    assert.ok(review.velocityDropPct > 0);
    assert.ok(review.estimatedRpe !== null);
    assert.ok(review.frames.length > 5);
  });

  it('analyzes Weighted Dips for elbow depth, swing faults, and clean lockout', () => {
    const analyzer = createFormAnalyzerSession('Weighted Dips');
    assert.equal(analyzer.profileId, 'dip');

    const totalMs = feedAngleSequence(
      analyzer,
      (ang) => makeDipPose(ang, 8, true),
      [
        {
          stepMs: 220,
          angles: [166, 166, 138, 115, 92, 86, 86, 110, 138, 160, 164],
        },
      ],
    );

    const review = analyzer.finalize({
      id: 'fr-dip-1',
      sessionId: 'sess-1',
      exerciseId: 'ex-dip',
      exerciseName: 'Weighted Dips',
      durationMs: totalMs,
    });

    assert.equal(review.profileId, 'dip');
    assert.equal(review.repCount, 1);
    assert.ok(review.overallScore >= 85);
    assert.equal(review.faults.length, 0);
  });

  it('maps velocity drop percentages to RPE cleanly and enforces 15-clip auto-pruning', () => {
    assert.equal(estimateRpeFromVelocityDrop(5, 1), null);
    assert.equal(estimateRpeFromVelocityDrop(8, 5), 6.5);
    assert.equal(estimateRpeFromVelocityDrop(25, 5), 8.5);
    assert.equal(estimateRpeFromVelocityDrop(44, 5), 9.5);

    const mockReviews = Array.from({ length: 18 }, (_, i) => ({
      id: `rev-${i + 1}`,
      date: 1000 + i * 100,
      videoBlob: i === 0 ? undefined : new Blob(['ok']),
    }));
    const pruned = getVideoClipIdsToPrune(mockReviews, 15);
    // 17 reviews have blobs -> oldest 2 with blobs (rev-2, rev-3) pruned; rev-1 had no blob
    assert.deepEqual(pruned, ['rev-3', 'rev-2']);
  });

  it('classifies v2.7.0 weight and bodyweight staples into accurate MediaPipe movement profiles', () => {
    assert.equal(classifyMovementProfile('Trap Bar Deadlift'), 'deadlift');
    assert.equal(classifyMovementProfile('Bulgarian Split Squat (BW)'), 'squat');
    assert.equal(classifyMovementProfile('Reverse Nordic Curl'), 'squat');
    assert.equal(classifyMovementProfile('Elevated Pike Push-Up'), 'ohp');
    assert.equal(classifyMovementProfile('Australian Pull-Up'), 'pull');
    assert.equal(classifyMovementProfile('Barbell Meadows Row'), 'pull');
    assert.equal(classifyMovementProfile('Barbell Larsen Press'), 'bench');
    assert.equal(classifyMovementProfile('Dumbbell Zottman Curl'), 'curl');
    assert.equal(classifyMovementProfile('Dumbbell Lu Raise'), 'raise');
  });
});
