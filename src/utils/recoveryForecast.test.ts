import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkoutSession, ReadinessCheckin } from '../types';
import { computeMuscleRecovery } from './muscleRecovery';
import { forecastRecovery, selectSessionAdjustment } from './recoveryForecast';
import { estimateRecoveryMargin } from './recoveryMargin';

const day = (n: number) => new Date(2026, 11, n, 12).getTime();
const now = day(7);
const sessions = [1, 3, 5, 7].map(n => ({
  date: day(n), exercisesSnapshot: [{ name: 'Bench Press', sets: [{ completed: true, rpe: 9 }] }],
} as WorkoutSession));
const checks = [1, 2, 3, 4, 5, 6].map(n => ({ date: day(n), score: n % 2 ? 60 : 30 } as ReadinessCheckin));
const input = { sessions, now, readinessCheckins: checks, recovery: computeMuscleRecovery(sessions, { now }) };

test('uses matched local dates and distinct check-ins, caps margin and forecasts without future sessions', () => {
  const result = forecastRecovery(input);
  assert.deepEqual(result.margin, { gap: 30, hours: 12, after: 3, other: 3 });
  const chest = result.rows.find(row => row.muscle === 'Chest')!;
  assert.equal(chest.current, 0);
  assert.equal(chest.hours, input.recovery.find(m => m.muscle === 'Chest')!.neededRecoveryHours + 12);
  assert.ok(chest.tomorrow > 0 && chest.later > chest.tomorrow && chest.later <= 100);
  assert.deepEqual(computeMuscleRecovery(sessions, { now, readinessCheckins: checks }), result.personalized);
  assert.equal(result.advisory?.level, 'deload_recommended');
  assert.equal(result.priority, true);
  assert.equal(forecastRecovery({ ...input, isDeloadWeek: true }).advisory, null);
});

test('sparse, repeated, future and missing logs cannot personalize recovery', () => {
  const sparse = [...checks.slice(0, 5), checks[1], { ...checks[5], date: day(8) }];
  assert.equal(estimateRecoveryMargin(sessions, sparse, now).gap, null);
  assert.equal(estimateRecoveryMargin([], checks, now).hours, 0);
  assert.deepEqual(forecastRecovery({ ...input, recovery: [] }).rows, []);
});

test('a deload or competing signals never offer stacked load changes', () => {
  assert.equal(selectSessionAdjustment(2.5, -5, false), 'fatigue');
  assert.equal(selectSessionAdjustment(-10, -5, false), 'readiness');
  assert.equal(selectSessionAdjustment(-10, -10, false), 'fatigue');
  assert.equal(selectSessionAdjustment(2.5, 0, true), null);
  assert.equal(selectSessionAdjustment(0, 0, false), null);
});
