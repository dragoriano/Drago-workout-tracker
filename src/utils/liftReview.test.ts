import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewRecentLifts } from './liftReview';
import type { WorkoutSession, CoachFeedback } from '../types';

const now = Date.now();
function row(days: number, feedback?: CoachFeedback): WorkoutSession {
  return {
    id: 's-' + days, date: now - days * 86400000,
    exercisesSnapshot: [{ id: 'squat', name: 'Squat', sets: [
      { id: 'set', completed: true, weight: 60, reps: 8, coachTarget: { weight: 60, reps: 8, feedback } },
    ] }],
  } as WorkoutSession;
}

test('lift review reports a previous rating and the next distinct exposure in chronological order', () => {
  const result = reviewRecentLifts([row(0), row(5, 'too_easy'), row(0), row(10), row(15), row(-1)], now);
  assert.equal(result.length, 1);
  assert.equal(result[0].sessionId, 's-0');
  assert.equal(result[0].plateau?.sessions, 4);
  assert.deepEqual(result[0].priorOutcome, { feedback: 'too_easy', outcome: 'met' });
  assert.equal(result[0].canRate, true);
});

test('old, unrelated and incomplete work never produces a current rating link', () => {
  const incomplete = row(2);
  incomplete.exercisesSnapshot![0].sets[0].completed = false;
  assert.deepEqual(reviewRecentLifts([row(22), incomplete], now), []);
});
