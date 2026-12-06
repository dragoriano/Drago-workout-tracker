import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CardioLog } from '../types/index.ts';
import {
  computeWeeklyCardioSummary,
  estimateCardioCalories,
  suggestWarmupRoutine,
} from './conditioning.ts';

describe('conditioning helper', () => {
  it('matches warm-up routines by workout name or primary muscles', () => {
    assert.equal(suggestWarmupRoutine('Leg Day A').id, 'lower_body');
    assert.equal(suggestWarmupRoutine('Back & Biceps').id, 'upper_pull');
    assert.equal(suggestWarmupRoutine('Push Hypertrophy').id, 'upper_push');
    assert.equal(suggestWarmupRoutine('Quick Workout', []).id, 'full_body');
  });

  it('estimates calories scaled by activity and intensity', () => {
    const z2 = estimateCardioCalories('run', 30, 'zone2');
    const hiit = estimateCardioCalories('run', 30, 'hiit');
    assert.ok(z2 > 200 && hiit > z2);
  });

  it('aggregates 7-day cardio summary while ignoring older sessions', () => {
    const now = 1_700_000_000_000;
    const logs: CardioLog[] = [
      {
        id: 'c1',
        date: now - 1 * 86_400_000,
        activity: 'run',
        durationMinutes: 30,
        distanceKm: 5.2,
        intensity: 'zone2',
      },
      {
        id: 'c2',
        date: now - 3 * 86_400_000,
        activity: 'hiit',
        durationMinutes: 15,
        caloriesBurned: 240,
        intensity: 'hiit',
      },
      {
        id: 'old',
        date: now - 10 * 86_400_000,
        activity: 'cycle',
        durationMinutes: 60,
        intensity: 'moderate',
      },
    ];

    const summary = computeWeeklyCardioSummary(logs, now);
    assert.equal(summary.sessionCount, 2);
    assert.equal(summary.totalMinutes, 45);
    assert.equal(summary.zone2Minutes, 30);
    assert.equal(summary.hiitMinutes, 15);
    assert.equal(summary.totalDistanceKm, 5.2);
    assert.ok(summary.totalCalories > 240);
  });
});
