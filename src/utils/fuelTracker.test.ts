import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DailyFuelLog } from '../types/index.ts';
import { applyFuelPatch, computeFuelStreaks, getTodayFuelLog } from './fuelTracker.ts';
import { toLocalDateKey } from './weeklySchedule.ts';

describe('fuelTracker helper', () => {
  it('returns an empty today log when none is stored and clamps deltas >= 0', () => {
    const now = new Date(2026, 11, 6, 12, 0, 0);
    const today = getTodayFuelLog([], now);
    assert.equal(today.dateKey, toLocalDateKey(now));
    assert.equal(today.waterMl, 0);

    const added = applyFuelPatch(today, { waterMlDelta: 500, proteinGramsDelta: 30, creatineTaken: true });
    assert.equal(added.waterMl, 500);
    assert.equal(added.proteinGrams, 30);
    assert.equal(added.creatineTaken, true);

    const clamped = applyFuelPatch(added, { waterMlDelta: -999, proteinGramsDelta: -50 });
    assert.equal(clamped.waterMl, 0);
    assert.equal(clamped.proteinGrams, 0);
  });

  it('computes hydration and creatine streaks cleanly including ongoing today grace', () => {
    const ref = new Date(2026, 11, 6, 11, 0, 0); // Dec 6
    const dec5 = new Date(2026, 11, 5, 11, 0, 0);
    const dec4 = new Date(2026, 11, 4, 11, 0, 0);
    const dec3 = new Date(2026, 11, 3, 11, 0, 0);

    const logs: DailyFuelLog[] = [
      {
        dateKey: toLocalDateKey(dec5),
        date: dec5.getTime(),
        waterMl: 3000,
        proteinGrams: 160,
        calories: 2400,
        creatineTaken: true,
        updatedAt: dec5.getTime(),
      },
      {
        dateKey: toLocalDateKey(dec4),
        date: dec4.getTime(),
        waterMl: 3250,
        proteinGrams: 150,
        calories: 2300,
        creatineTaken: true,
        updatedAt: dec4.getTime(),
      },
      {
        dateKey: toLocalDateKey(dec3),
        date: dec3.getTime(),
        waterMl: 2000, // missed 3000 goal
        proteinGrams: 140,
        calories: 2200,
        creatineTaken: false,
        updatedAt: dec3.getTime(),
      },
    ];

    const summary = computeFuelStreaks(logs, 3000, ref);
    assert.equal(summary.hydrationStreakDays, 2);
    assert.equal(summary.creatineStreakDays, 2);
    assert.equal(summary.avgWater7dMl, Math.round((3000 + 3250 + 2000) / 3));
    assert.equal(summary.avgProtein7dGrams, 150);
  });
});
