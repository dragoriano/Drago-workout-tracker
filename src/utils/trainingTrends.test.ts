import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CustomExercise, Exercise, Set, WorkoutSession } from '../types';
import { computeTrainingTrends } from './trainingTrends';

const date = (day: number, hour = 12) => new Date(2026, 2, day, hour).getTime();
const now = date(20);
const defaults = { days: 7, unit: 'kg', now } as const;

function set(patch: Partial<Set> = {}): Set {
  return { id: 'set', weight: 60, reps: 5, completed: true, ...patch };
}

function exercise(patch: Partial<Exercise> = {}): Exercise {
  return {
    id: 'exercise',
    name: 'Bench Press',
    notes: '',
    sets: [set()],
    history: [],
    restTimerConfig: 0,
    lastUpdated: 0,
    ...patch,
  };
}

function session(day: number, exercisesSnapshot: Exercise[], patch: Partial<WorkoutSession> = {}): WorkoutSession {
  return {
    id: String(day),
    programId: 'program',
    dayId: 'day',
    date: date(day),
    totalVolume: 9999,
    PRs: [],
    duration: 0,
    weightUnit: 'kg',
    exercisesSnapshot,
    ...patch,
  };
}

test('uses adjacent calendar periods and rejects future and invalid dates', () => {
  const result = computeTrainingTrends(
    [
      session(6, [exercise()]),
      session(7, [exercise()], { date: date(7, 0) }),
      session(14, [exercise()], { date: date(14, 0) }),
      session(20, [exercise()], { date: date(20, 13) }),
      session(20, [exercise()], { date: Number.NaN }),
      session(20, [exercise()]),
    ],
    [],
    [],
    defaults,
  );

  assert.deepEqual(result.previous, { start: date(7, 0), end: date(13, 0) });
  assert.deepEqual(result.current, { start: date(14, 0), end: date(20, 0) });
  assert.equal(result.volume.previous, 300);
  assert.equal(result.volume.current, 600);
  assert.deepEqual(result.volume.buckets.map(({ current }) => current), [300, 0, 0, 0, 0, 0, 300]);
});

test('sums external working loads across units and keeps legacy summary totals', () => {
  const result = computeTrainingTrends(
    [
      session(16, [
        exercise({
          sets: [
            set(),
            set({ id: 'w', weight: 100, setType: 'warmup' }),
            set({ id: 'i', weight: 120, completed: false }),
          ],
        }),
        exercise({ name: 'Assisted Pull-Up' }),
        exercise({ name: 'Weighted Plank', trackingMode: 'timed' }),
        exercise({ name: 'Ring Dips', trackingMode: 'bodyweight_reps', sets: [set({ weight: 20, reps: 8 })] }),
      ]),
      session(17, [], { totalVolume: 220.462262, weightUnit: 'lbs' }),
      session(13, [exercise({ sets: [set({ weight: 132.2773572 })] })], { weightUnit: 'lbs' }),
    ],
    [],
    [],
    defaults,
  );

  assert.ok(Math.abs((result.volume.current ?? 0) - 560) < 0.01);
  assert.ok(Math.abs((result.volume.previous ?? 0) - 300) < 0.01);
  assert.equal(result.strength.length, 1);
  assert.equal(result.strength[0].label, 'Bench Press');
  assert.equal(result.strength[0].current, 70);
  assert.ok(Math.abs((result.strength[0].previous ?? 0) - 70) < 0.1);
});

test('counts primary and unique secondary working sets and distinguishes zero from missing', () => {
  const custom: CustomExercise = {
    id: 'custom',
    name: 'Custom press',
    primaryMuscle: 'Chest',
    secondaryMuscles: ['Triceps', 'Biceps', 'Chest'],
    muscleGroups: [],
    createdAt: 0,
  };
  const result = computeTrainingTrends(
    [
      session(19, [exercise({ name: custom.name, sets: [set({ weight: 0 }), set({ weight: 0 })] })]),
      session(8, [exercise({ name: 'A squat', primaryMuscle: 'Quads' })]),
    ],
    [],
    [custom],
    defaults,
  );

  const chest = result.muscles.find(({ label }) => label === 'Chest');
  const arms = result.muscles.find(({ label }) => label === 'Arms');
  assert.equal(chest?.current, 2);
  assert.equal(chest?.previous, 0);
  assert.equal(arms?.current, 1);
  assert.equal(result.volume.current, 0);

  const sparse = computeTrainingTrends([session(19, [exercise()])], [], [], defaults);
  assert.equal(sparse.volume.previous, null);
  assert.equal(sparse.volume.buckets[0].previous, null);
  assert.equal(sparse.muscles.find(({ label }) => label === 'Chest')?.previous, null);
  assert.equal(sparse.strength[0]?.previous, null);
});

test('uses the strongest session estimate and weekly buckets on wider windows', () => {
  const result = computeTrainingTrends(
    [
      session(19, [exercise({ name: ' BENCH PRESS ', sets: [set({ weight: 85 })] })]),
      session(18, [exercise({ sets: [set({ weight: 100, reps: 1 })] })]),
      session(1, [exercise()]),
      session(-18, [exercise({ sets: [set({ weight: 90, reps: 1 })] })]),
    ],
    [],
    [],
    { ...defaults, days: 28 },
  );
  assert.equal(result.bucketDays, 7);
  assert.equal(result.strength.length, 1);
  assert.deepEqual(result.strength[0].buckets.map(({ current }) => current), [null, 70, null, 100]);
  assert.equal(result.strength[0].current, 100);
  assert.equal(result.strength[0].previous, 90);
});

test('compares the latest measurement, normalizes known units, and leaves sparse weeks empty', () => {
  const result = computeTrainingTrends(
    [],
    [
      { id: 'new', type: 'weight', unit: 'kg', value: 80, date: date(19) },
      { id: 'older', type: 'weight', unit: 'lbs', value: 180, date: date(2) },
      { id: 'previous', type: 'weight', unit: 'pounds', value: 185, date: date(-14) },
      { id: 'inches', type: 'waist', unit: 'in', value: 32, date: date(-14) },
      { id: 'cm', type: 'waist', unit: 'cm', value: 80, date: date(16) },
      { id: 'other-unit', type: 'waist', unit: 'unknown', value: 12, date: date(16) },
      { id: 'invalid', type: 'weight', unit: 'kg', value: 0, date: date(20) },
      { id: 'future', type: 'weight', unit: 'kg', value: 90, date: date(21) },
    ],
    [],
    { ...defaults, days: 28 },
  );
  const bodyWeight = result.measurements.find(({ label }) => label === 'Body weight');
  const waist = result.measurements.find(({ label, unit }) => label === 'Waist' && unit === 'cm');
  assert.equal(bodyWeight?.current, 80);
  assert.ok(Math.abs((bodyWeight?.previous ?? 0) - 83.91) < 0.01);
  assert.deepEqual(bodyWeight?.buckets.map(({ current }) => current === null), [true, false, true, false]);
  assert.equal(waist?.current, 80);
  assert.equal(waist?.previous, 81.28);
  assert.equal(result.measurements.find(({ unit }) => unit === 'unknown')?.previous, null);
});
