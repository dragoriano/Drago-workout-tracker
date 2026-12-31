import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkoutSession } from '../types';
import { trainingWeek } from './trainingWeek';

test('weekly volume ignores matching labels from earlier years and future or invalid sessions', () => {
  const now = new Date(2027, 0, 2, 12).getTime();
  const dates = [new Date(2026, 11, 27).getTime(), now, now, now + 1,
    new Date(2026, 11, 26, 23, 59).getTime(), new Date(2026, 0, 2).getTime(), NaN];
  const { days, recent, totalVolume } = trainingWeek(dates.map(date => ({ date, totalVolume: 10 } as WorkoutSession)), now);
  assert.deepEqual(days.map(d => d.volume), [10, 0, 0, 0, 0, 0, 20]);
  assert.equal(totalVolume, 30);
  assert.equal(recent.length, 3);
});
