import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FormReview } from '../types/index.ts';
import { compareFormReviews, computeFormTrends } from './formTrends.ts';

function makeReview(id: string, name: string, date: number, score: number, rom: number): FormReview {
  return {
    id,
    sessionId: 'sess-1',
    exerciseId: 'ex-1',
    exerciseName: name,
    profileId: 'squat',
    date,
    durationMs: 4000,
    repCount: 5,
    overallScore: score,
    avgRomPct: rom,
    avgEccentricSec: 2.0,
    avgConcentricSec: 0.9,
    velocityDropPct: 18,
    estimatedRpe: 8,
    topCues: [],
    reps: [],
    faults: [],
    frames: [],
  };
}

describe('formTrends & side-by-side comparison', () => {
  it('computes chronological score trends and deltas per exercise', () => {
    const r1 = makeReview('r1', 'Barbell Back Squat', 1_750_000_000_000, 78, 86);
    const r2 = makeReview('r2', 'Weighted Dips', 1_750_100_000_000, 90, 96);
    const r3 = makeReview('r3', 'Barbell Back Squat', 1_750_200_000_000, 92, 98);

    const all = computeFormTrends([r3, r1, r2]);
    assert.equal(all.totalReviews, 3);
    assert.deepEqual(all.exercises, ['Barbell Back Squat', 'Weighted Dips']);

    const squatOnly = computeFormTrends([r3, r1, r2], 'Barbell Back Squat');
    assert.equal(squatOnly.totalReviews, 2);
    assert.equal(squatOnly.latestScore, 92);
    assert.equal(squatOnly.scoreDelta, 14);
    assert.equal(squatOnly.avgRomPct, 92);
  });

  it('compares two clips and produces score/ROM deltas and summary', () => {
    const baseline = makeReview('a', 'Weighted Dips', 1000, 76, 85);
    const improved = makeReview('b', 'Weighted Dips', 2000, 91, 98);
    const cmp = compareFormReviews(baseline, improved);
    assert.equal(cmp.scoreDelta, 15);
    assert.equal(cmp.romDelta, 13);
    assert.ok(cmp.summary.includes('+15 pts'));
  });
});
