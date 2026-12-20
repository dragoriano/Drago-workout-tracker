import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateProactiveFatigue } from './proactiveFatigue.ts';
import type { ReadinessCheckin, WorkoutSession } from '../types/index.ts';
import type { WeeklyVolumeSummary } from './volumeLandmarks.ts';

const NOW = 1_760_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

function makeHighRpeSession(id: string, daysAgo: number, rpe: number): WorkoutSession {
  return {
    id,
    programId: 'p1',
    dayId: 'd1',
    date: NOW - daysAgo * DAY_MS,
    totalVolume: 2000,
    PRs: [],
    duration: 3000,
    exercisesSnapshot: [
      {
        id: 'ex1',
        name: 'Barbell Squat',
        notes: '',
        history: [],
        restTimerConfig: 120,
        lastUpdated: NOW,
        sets: [
          { id: 's1', weight: 100, reps: 5, completed: true, rpe },
          { id: 's2', weight: 100, reps: 5, completed: true, rpe },
        ],
      },
    ],
  };
}

function makeCheckin(id: string, daysAgo: number, score: number): ReadinessCheckin {
  return {
    id,
    date: NOW - daysAgo * DAY_MS,
    sleep: 2,
    energy: 2,
    soreness: 2,
    stress: 2,
    score,
  };
}

function makeVolumeSummary(overreachingMuscles: WeeklyVolumeSummary['overreachingMuscles']): WeeklyVolumeSummary {
  return {
    experienceLevel: 'intermediate',
    muscles: [],
    underTrainedMuscles: [],
    overreachingMuscles,
    totalEffectiveSets: 50,
  };
}

describe('evaluateProactiveFatigue', () => {
  it('returns null on deload weeks or healthy recovery', () => {
    assert.equal(
      evaluateProactiveFatigue({
        sessions: [makeHighRpeSession('s1', 1, 9.5)],
        readinessCheckins: [makeCheckin('c1', 1, 40)],
        volumeSummary: makeVolumeSummary(['Chest', 'Back']),
        isDeloadWeek: true,
        now: NOW,
      }),
      null,
    );

    assert.equal(
      evaluateProactiveFatigue({
        sessions: [makeHighRpeSession('s1', 1, 7.5)],
        readinessCheckins: [makeCheckin('c1', 1, 82)],
        volumeSummary: makeVolumeSummary([]),
        now: NOW,
      }),
      null,
    );
  });

  it('recommends early deload when 2+ fatigue signals stack and formats RIR', () => {
    const advisory = evaluateProactiveFatigue({
      sessions: [makeHighRpeSession('s1', 1, 9.5), makeHighRpeSession('s2', 3, 9)],
      readinessCheckins: [makeCheckin('c1', 1, 45), makeCheckin('c2', 2, 48)],
      volumeSummary: makeVolumeSummary(['Legs']),
      effortScale: 'rir',
      now: NOW,
    });
    assert.ok(advisory);
    assert.equal(advisory.level, 'deload_recommended');
    assert.equal(advisory.loadAdjustmentPct, -10);
    assert.equal(advisory.setAdjustment, -1);
    assert.match(advisory.rationale, /RIR/);
  });

  it('triggers watch tier when 1 muscle is over MRV with moderate fatigue', () => {
    const advisory = evaluateProactiveFatigue({
      sessions: [makeHighRpeSession('s1', 1, 8.9)],
      readinessCheckins: [makeCheckin('c1', 1, 65)],
      volumeSummary: makeVolumeSummary(['Chest']),
      now: NOW,
    });
    assert.ok(advisory);
    assert.equal(advisory.level, 'watch');
    assert.equal(advisory.loadAdjustmentPct, -5);
    assert.equal(advisory.setAdjustment, 0);
  });
});
