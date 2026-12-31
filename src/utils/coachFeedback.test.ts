import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Exercise, WorkoutSession } from '../types';
import { rateExerciseTargets, rateableTargets, reconcileEditedTargets } from './coachFeedback';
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
  const cleared = rateExerciseTargets(edited, 'ex', undefined);
  assert.equal(cleared.workoutUpdatedAt, session.date);
  assert.ok(cleared.updatedAt! > edited.updatedAt!);
  assert.deepEqual(cleared.exercisesSnapshot[0].sets[0].coachTarget, { ...set.coachTarget, feedbackAt: cleared.updatedAt });
  assert.deepEqual(set.coachTarget, { weight: 60, reps: 8 });
});

test('a temporarily incomplete set cannot resurrect a cleared or superseded vote', () => {
  for (const replacement of [undefined, 'too_easy'] as const) {
    const rated = rateExerciseTargets(session, 'ex', 'too_hard');
    rated.exercisesSnapshot[0].sets[0].completed = false;
    const changed = rateExerciseTargets(rated, 'ex', replacement);
    changed.exercisesSnapshot[0].sets[0].completed = true;
    const restored = reconcileEditedTargets(changed);
    assert.deepEqual(rateableTargets(restored.exercisesSnapshot[0]).map(s => s.coachTarget?.feedback),
      [replacement, replacement]);
  }
});

test('feedback follows history but is never copied into a repeat prescription', () => {
  const rated = rateExerciseTargets(session, 'ex', 'too_easy');
  assert.equal(withExerciseHistory(exercise, [rated]).history[0].sets[0].coachTarget?.feedback, 'too_easy');
  assert.ok(buildRepeatedSessionExercises(rated, [rated])[0].sets.every(s => !s.coachTarget));
});

test('editing a legacy workout preserves the rating when deleting the last set carrying it', () => {
  const rated = rateExerciseTargets(session, 'ex', 'too_hard');
  delete rated.coachRatings;
  const edited = {
    ...rated,
    exercisesSnapshot: [{ ...exercise, sets: [] }],
  };
  const saved = reconcileEditedTargets(edited, rated);
  assert.equal(saved.coachRatings?.ex.feedback, 'too_hard');
  saved.exercisesSnapshot[0].sets = [{ ...set, id: 'replacement' }];
  assert.equal(reconcileEditedTargets(saved).exercisesSnapshot[0].sets[0].coachTarget?.feedback, 'too_hard');
});

test('rejects stale exercises and excludes nonweighted modes and malformed targets', () => {
  assert.throws(() => rateExerciseTargets(session, 'missing', 'too_easy'));
  assert.equal(rateableTargets({ ...exercise, trackingMode: 'assisted_reps' }).length, 0);
  assert.equal(rateableTargets({ ...exercise, sets: [{ ...set, weight: 0 }, { ...set, coachTarget: { weight: 3, reps: 0 } }] }).length, 0);
});
