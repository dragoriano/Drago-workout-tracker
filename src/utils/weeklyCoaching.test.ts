import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WeeklyCoaching } from '../features/home/WeeklyCoaching';
import type { Exercise, Set, WorkoutSession } from '../types';
import { computeWeeklyCoaching } from './weeklyCoaching';

const now = new Date(2026, 11, 31, 12).getTime();
const options = { now, unit: 'kg' } as const;

function date(daysAgo: number, hour = 10): number {
  return new Date(2026, 11, 31 - daysAgo, hour).getTime();
}

function set(details: Partial<Set> = {}): Set {
  return { id: 'set', weight: 50, reps: 8, completed: true, ...details };
}

function exercise(name: string, sets: Set[], details: Partial<Exercise> = {}): Exercise {
  return { id: name, name, notes: '', restTimerConfig: 120, lastUpdated: now, history: [], sets, ...details };
}

function workout(id: string, day: number, exercisesSnapshot: Exercise[], details: Partial<WorkoutSession> = {}): WorkoutSession {
  return {
    id,
    programId: 'program',
    dayId: 'day',
    date: date(day),
    totalVolume: 0,
    duration: 0,
    PRs: [],
    weightUnit: 'kg',
    exercisesSnapshot,
    ...details,
  };
}

test('weekly coaching uses local calendar dates and excludes future, warm-up and unfinished work', () => {
  const working = exercise('Bench Press', [
    set({ rpe: 8 }),
    set({ rpe: 9, setType: 'drop' }),
    set({ rpe: 10, setType: 'warmup' }),
    set({ rpe: 10, completed: false }),
    set(),
  ]);
  const review = computeWeeklyCoaching([
    workout('today', 0, []),
    workout('recent edge', 6, [working], { date: date(6, 0) }),
    workout('previous edge', 13, [working], { date: date(13, 0) }),
    workout('previous end', 7, []),
    workout('expired', 14, [working]),
    workout('future', 0, [working], { date: now + 60 }),
    workout('invalid', 0, [working], { date: Number.NaN }),
  ], options);

  assert.equal(review.current.sessionsCount, 2);
  assert.equal(review.previous.sessionsCount, 2);
  assert.equal(review.current.effort.workingSetsCount, 3);
  assert.equal(review.current.effort.ratedSetsCount, 2);
  assert.equal(review.current.effort.avgRpe, 8.5);
  assert.equal(review.previous.effort.workingSetsCount, 3);
});

test('weekly coaching only flags a muscle drop against a comparable training week', () => {
  const squat = exercise('My Squat', Array.from({ length: 2 }, () => set()));
  const bench = exercise('Bench Press', Array.from({ length: 4 }, () => set()), { primaryMuscle: 'Chest' });
  const customExercises = [{
    id: 'custom',
    name: 'My Squat',
    primaryMuscle: 'Quadriceps',
    secondaryMuscles: [],
    muscleGroups: ['Quadriceps'],
    createdAt: now,
  }];
  const history = [
    workout('old-1', 8, [squat, bench]),
    workout('old-2', 10, [squat]),
    workout('new-1', 1, [bench]),
    workout('new-2', 4, [bench]),
  ];
  const review = computeWeeklyCoaching(history, { ...options, customExercises });
  assert.deepEqual(review.muscleGaps, [
    { muscle: 'Legs', currentSets: 0, previousSets: 4, exerciseName: 'My Squat' },
  ]);
  assert.deepEqual(computeWeeklyCoaching(history.slice(0, 3), { ...options, customExercises }).muscleGaps, []);
});

test('weekly coaching normalizes stored units and compares compatible working sets', () => {
  const review = computeWeeklyCoaching([
    workout('old', 7, [
      exercise('Bench Press', [set({ weight: 100, reps: 6 })]),
      exercise('Cable Row', [set({ weight: 100 })]),
      exercise('High Rep Press', [set({ weight: 100, reps: 20 })]),
    ], { weightUnit: 'lbs', gymId: 'first' }),
    workout('new', 1, [
      exercise('Bench Press', [set({ weight: 50, reps: 6 }), set({ weight: 90, setType: 'warmup' })]),
      exercise('High Rep Press', [set({ weight: 60, reps: 20 })]),
    ], { gymId: 'first' }),
    workout('other gym', 2, [exercise('Cable Row', [set({ weight: 60 })])], { gymId: 'second' }),
    workout('unknown units', 2, [exercise('Cable Row', [set({ weight: 60 })])], { weightUnit: undefined, gymId: 'first' }),
  ], options);

  assert.deepEqual(review.exerciseProgress, [{
    exerciseName: 'Bench Press', metric: 'estimated_1rm', previous: 54.4, current: 60, unitKnown: true, assisted: false,
  }]);
});

test('weekly coaching compares reps and holds at the same logged load', () => {
  const pullup = (weight: number, reps: number) => exercise('Assisted Pull-Up', [
    set({ weight, reps }),
  ], { trackingMode: 'assisted_reps' });
  const plank = (duration: number) => exercise('Plank', [
    set({ weight: 0, reps: 0, duration }),
  ], { trackingMode: 'timed' });

  const review = computeWeeklyCoaching([
    workout('old', 10, [pullup(20, 6), plank(40)]),
    workout('new', 2, [pullup(30, 12), plank(50)]),
    workout('repeat', 1, [pullup(20, 7)]),
  ], options);

  assert.deepEqual(review.exerciseProgress, [
    { exerciseName: 'Plank', metric: 'hold_seconds', previous: 40, current: 50, unitKnown: true, load: 0, assisted: false },
    { exerciseName: 'Assisted Pull-Up', metric: 'reps', previous: 6, current: 7, unitKnown: true, load: 20, assisted: true },
  ]);
});

test('a recovery priority keeps progress visible and recommends an easier session', () => {
  const sessions = [
    workout('old', 8, [exercise('Bench Press', [set({ weight: 50 })])]),
    workout('new', 1, [exercise('Bench Press', [set({ weight: 55 })])]),
  ];
  const markup = renderToStaticMarkup(createElement(WeeklyCoaching, {
    sessions, now, unit: 'kg', customExercises: [], recoveryPriority: true,
  }));

  assert.match(markup, /Weekly Training Review/);
  assert.match(markup, /Bench Press/);
  assert.match(markup, /Keep your next session easy/);
  assert.doesNotMatch(markup, /see if you can repeat/);
});
