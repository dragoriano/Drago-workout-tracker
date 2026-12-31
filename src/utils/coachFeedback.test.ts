import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Exercise, WorkoutSession } from '../types';
import { rateExerciseTargets, rateableTargets } from './coachFeedback';
import { withExerciseHistory } from './workoutHistory';
import { buildRepeatedSessionExercises } from './repeatSession';

const set = { id: 'a', weight: 55, reps: 7, completed: true, coachTarget: { weight: 60, reps: 8 } };
const exercise = { id: 'ex', name: 'Bench Press', sets: [
  set, { ...set, id: 'b' }, { ...set, id: 'c', completed: false },
  { ...set, id: 'd', setType: 'warmup' }, { ...set, id: 'e', coachTarget: undefined },
] } as Exercise;
const session = { id: 'w', date: 12, exercisesSnapshot: [exercise] } as WorkoutSession;

test('rating applies only to completed coached working sets and can be changed or cleared', () => {
  const rated = rateExerciseTargets(session, 'ex', 'too_hard');
  assert.deepEqual(rated.exercisesSnapshot![0].sets.map(s => s.coachTarget?.feedback),
    ['too_hard', 'too_hard', undefined, undefined, undefined]);
  const edited = rateExerciseTargets(rated, 'ex', 'helpful');
  assert.equal(edited.exercisesSnapshot![0].sets[0].coachTarget?.feedback, 'helpful');
  assert.deepEqual(rateExerciseTargets(edited, 'ex', undefined), session);
  assert.deepEqual(set.coachTarget, { weight: 60, reps: 8 });
});

test('feedback follows history but is never copied into a repeat prescription', () => {
  const rated = rateExerciseTargets(session, 'ex', 'too_easy');
  assert.equal(withExerciseHistory(exercise, [rated]).history[0].sets[0].coachTarget?.feedback, 'too_easy');
  assert.ok(buildRepeatedSessionExercises(rated, [rated])[0].sets.every(s => !s.coachTarget));
});

test('rejects stale exercises and excludes nonweighted modes and malformed targets', () => {
  assert.throws(() => rateExerciseTargets(session, 'missing', 'too_easy'));
  assert.equal(rateableTargets({ ...exercise, trackingMode: 'assisted_reps' }).length, 0);
  assert.equal(rateableTargets({ ...exercise, sets: [{ ...set, weight: 0 }, { ...set, coachTarget: { weight: 3, reps: 0 } }] }).length, 0);
});
