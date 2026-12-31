import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Goal, WorkoutDay } from '../types';
import { forecastRecovery } from './recoveryForecast';
import { dailyCoaching } from './dailyCoaching';

const forecast = forecastRecovery({ sessions: [], readinessCheckins: [], now: Date.now(), recovery: [] });
const input = { day: { name: 'Pull', exercises: [{ name: 'Row' }] } as WorkoutDay,
  forecast, activeGoals: [{ title: 'Bigger row', linkedExerciseName: 'row' } as Goal],
  targets: ['Back' as const], scheduled: false };

test('links goals to the selected day while prioritizing a draft or deload', () => {
  assert.match(dailyCoaching(input).title, /Bigger row/);
  const deload = { ...input, forecast: { ...forecast, isDeloadWeek: true, priority: true } };
  assert.match(dailyCoaching(deload).title, /deload/);
  assert.match(dailyCoaching({ ...deload, draft: 'Quick workout' }).title, /open workout/);
});

test('only a recovering target overrides an exercise goal', () => {
  const current = { ...forecast, rows: [{ muscle: 'Back' as const, hours: 24, current: 50, tomorrow: 100, later: 100 }] };
  const result = dailyCoaching({ ...input, forecast: current, alternative: 'Push' });
  assert.ok(result.cautious);
  assert.match(result.reason, /Compare Push/);
  assert.equal(dailyCoaching({ ...input, forecast: current, targets: ['Arms'] }).cautious, false);
});
