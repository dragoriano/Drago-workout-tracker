import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Exercise, ExerciseTrackingMode, Goal, Measurement, WorkoutProgram, WorkoutSession } from '../types';
import { exerciseInUnit, goalInUnit, measurementInUnit, parseWeightUnit, programInUnit, sessionInUnit } from './workoutUnits';
import { liftResponse } from './progressionProfile';
import { exerciseHistoryEntry } from './workoutHistory';

function makeExercise(trackingMode: ExerciseTrackingMode, weight = 20): Exercise {
  return {
    id: trackingMode,
    name: trackingMode,
    trackingMode,
    notes: 'Use a slow lowering phase',
    sets: [{ id: 's1', weight, reps: 8, duration: 45, rpe: 9, completed: true }],
    history: [{ sessionId: 'earlier', date: 1, sets: [{ id: 's2', weight: 10, reps: 6, completed: true }] }],
    restTimerConfig: 60,
    lastUpdated: 8,
  };
}

test('session conversion scales all loads, volume, and weight-based PRs', () => {
  const weights = makeExercise('weight_reps');
  weights.sets[0].coachTarget = { weight: 22.5, reps: 10, feedback: 'too_easy' };
  weights.history[0].sets[0].coachTarget = { weight: 12.5, reps: 8, feedback: 'too_hard' };
  const session: WorkoutSession = {
    id: 'session', programId: 'p', dayId: 'd1', date: 9, updatedAt: 10, duration: 2700,
    weightUnit: 'kg', totalVolume: 1200,
    exercisesSnapshot: [
      weights,
      makeExercise('assisted_reps', 15),
      makeExercise('bodyweight_reps', 5),
      makeExercise('bodyweight_reps', 0),
      makeExercise('timed', 10),
    ],
    PRs: [
      { exerciseId: 'weight_reps', exerciseName: 'Bench', type: 'weight', value: 20, previousValue: 10 },
      { exerciseId: 'weight_reps', exerciseName: 'Bench', type: 'volume', value: 200, previousValue: 100 },
      { exerciseId: 'weight_reps', exerciseName: 'Bench', type: '1rm', value: 30, previousValue: 25 },
      { exerciseId: 'timed', exerciseName: 'Hold', type: 'duration', value: 45, previousValue: 30 },
      { exerciseId: 'assisted_reps', exerciseName: 'Dip', type: 'reps', value: 8, previousValue: 6 },
    ],
  };
  const original = structuredClone(session);
  const converted = sessionInUnit(session, 'lbs');

  assert.equal(converted.weightUnit, 'lbs');
  assert.equal(converted.totalVolume, 2645.55);
  assert.equal(converted.duration, 2700);
  assert.equal(converted.updatedAt, 10);
  assert.deepEqual(converted.exercisesSnapshot.map((exercise) => exercise.sets[0].weight), [44.09, 33.07, 11.02, 0, 22.05]);
  assert.deepEqual(converted.exercisesSnapshot[4].sets[0], { ...session.exercisesSnapshot[4].sets[0], weight: 22.05 });
  assert.deepEqual(converted.exercisesSnapshot[0].sets[0].coachTarget, { weight: 49.6, reps: 10, feedback: 'too_easy' });
  assert.deepEqual(converted.exercisesSnapshot[0].history[0].sets[0], {
    id: 's2', weight: 22.05, reps: 6, completed: true, coachTarget: { weight: 27.56, reps: 8, feedback: 'too_hard' },
  });
  assert.deepEqual(converted.PRs.map(({ value, previousValue }) => [value, previousValue]), [
    [44.09, 22.05], [440.92, 220.46], [66.14, 55.12], [45, 30], [8, 6],
  ]);
  assert.equal(sessionInUnit(converted, 'lbs'), converted);
  assert.deepEqual(session, original);
});

test('coach outcomes compare the original loads when display rounding crosses the threshold', () => {
  const actual = makeExercise('weight_reps', 100.06);
  actual.sets[0].coachTarget = { weight: 100.01, reps: actual.sets[0].reps };
  const session: WorkoutSession = {
    id: 'session', programId: 'p', dayId: 'd1', date: 9, duration: 2700,
    weightUnit: 'lbs', totalVolume: 1200, exercisesSnapshot: [actual], PRs: [],
  };
  const outcome = (row: WorkoutSession) => liftResponse([exerciseHistoryEntry(row, row.exercisesSnapshot[0].sets)]).latestOutcome;
  assert.equal(outcome(session), 'met');
  const converted = structuredClone(sessionInUnit(session, 'kg'));
  const [set] = converted.exercisesSnapshot[0].sets;
  assert.equal(set.weight, 45.39);
  assert.equal(set.coachTarget?.weight, 45.36);
  assert.equal(outcome(converted), 'met');
  assert.equal(outcome(sessionInUnit(converted, 'lbs')), 'met');
  set.weight = 45.4;
  assert.equal(outcome(converted), 'exceeded');
});

test('program conversion includes historical sets and preserves existing timestamps and source values', () => {
  const exercise = makeExercise('weight_reps', 220.46);
  exercise.sets[0].coachTarget = { weight: 225, reps: 8 };
  const program: WorkoutProgram = {
    id: 'p', name: 'Program', theme: 'blue', status: 'active', createdAt: 1, updatedAt: 2, weightUnit: 'lbs',
    days: [{ id: 'd1', name: 'Day one', order: 1, exercises: [exercise] }],
  };
  const converted = programInUnit(program, 'kg');

  assert.equal(converted.weightUnit, 'kg');
  assert.equal(converted.updatedAt, 2);
  assert.equal(converted.days[0].exercises[0].sets[0].weight, 100);
  assert.deepEqual(converted.days[0].exercises[0].sets[0].coachTarget, { weight: 102.06, reps: 8 });
  assert.equal(converted.days[0].exercises[0].history[0].sets[0].weight, 4.54);
  assert.equal(exercise.sets[0].weight, 220.46);
  assert.equal(exercise.history[0].sets[0].weight, 10);
  assert.equal(exerciseInUnit(exercise, 'lbs', 'lbs'), exercise);
  assert.equal(programInUnit(program, 'lbs'), program);
});

test('untagged programs and sessions adopt the requested unit without scaling values', () => {
  const program: WorkoutProgram = {
    id: 'p', name: 'Legacy', theme: 'blue', status: 'active', createdAt: 1, updatedAt: 2,
    days: [{ id: 'd1', name: 'Day one', order: 1, exercises: [makeExercise('weight_reps')] }],
  };
  const session: WorkoutSession = {
    id: 'session', programId: 'p', dayId: 'd1', date: 9, duration: 2700, totalVolume: 1200,
    exercisesSnapshot: program.days[0].exercises, PRs: [],
  };

  const taggedProgram = programInUnit(program, 'lbs');
  const taggedSession = sessionInUnit(session, 'lbs');
  assert.deepEqual(taggedProgram, { ...program, weightUnit: 'lbs' });
  assert.deepEqual(taggedSession, { ...session, weightUnit: 'lbs' });
  assert.equal(taggedProgram.days, program.days);
  assert.equal(taggedSession.exercisesSnapshot, session.exercisesSnapshot);
});

test('imported unit aliases are recognized without treating invalid tags as pounds', () => {
  assert.equal(parseWeightUnit(' Pounds '), 'lbs');
  assert.equal(parseWeightUnit('Kilograms'), 'kg');
  assert.equal(parseWeightUnit('workouts'), undefined);
  assert.equal(parseWeightUnit(7), undefined);

  // Raw JSON backups can contain tags outside the normalized TypeScript model.
  const session = {
    id: 'session', programId: 'p', dayId: 'd1', date: 9, duration: 2700,
    totalVolume: 10, exercisesSnapshot: [], PRs: [],
    ...JSON.parse('{"weightUnit":"KGS"}'),
  } as WorkoutSession;
  assert.equal(sessionInUnit(session, 'lbs').totalVolume, 22.05);
  assert.equal(sessionInUnit(session, 'kg').totalVolume, 10);

  const program = {
    id: 'p', name: 'Program', theme: 'blue', status: 'active', createdAt: 1, updatedAt: 2,
    days: [{ id: 'd1', name: 'Day one', order: 1, exercises: [makeExercise('weight_reps')] }],
    ...JSON.parse('{"weightUnit":7}'),
  } as WorkoutProgram;
  const converted = programInUnit(program, 'kg');
  assert.equal(converted.weightUnit, 'kg');
  assert.equal(converted.days, program.days);
});

test('goal conversion includes the target, current, and starting values', () => {
  const goal: Goal = {
    id: 'goal', title: 'Target weight', targetValue: 80, currentValue: 85, startValue: 90,
    unit: 'kg', deadline: null, completed: false, createdAt: 1, trackingType: 'body_weight', direction: 'decrease',
  };
  const converted = goalInUnit(goal, 'lbs');
  assert.deepEqual(converted, { ...goal, unit: 'lbs', targetValue: 176.37, currentValue: 187.39, startValue: 198.42 });
  assert.equal(goalInUnit(converted, 'lbs'), converted);

  const { startValue, ...goalWithoutStart } = goal;
  const weeklyVolume: Goal = { ...goalWithoutStart, trackingType: 'weekly_volume', targetValue: 1000, currentValue: 500 };
  assert.deepEqual(goalInUnit(weeklyVolume, 'lbs'), { ...weeklyVolume, unit: 'lbs', targetValue: 2204.62, currentValue: 1102.31 });
  const workoutCount: Goal = { ...goalWithoutStart, trackingType: 'monthly_workouts', unit: 'workouts' };
  assert.equal(goalInUnit(workoutCount, 'lbs'), workoutCount);
});

test('measurement conversion reads legacy pound labels and preserves non-weight measurements', () => {
  const weight: Measurement = { id: 'm1', type: 'weight', unit: 'lb', value: 176.37, date: 1, note: 'Morning' };
  const converted = measurementInUnit(weight, 'kg');
  assert.deepEqual(converted, { ...weight, unit: 'kg', value: 80 });
  assert.equal(measurementInUnit(converted, 'kg'), converted);

  const length: Measurement = { id: 'm2', type: 'waist', unit: 'cm', value: 80, date: 1 };
  assert.equal(measurementInUnit(length, 'lbs'), length);
});
