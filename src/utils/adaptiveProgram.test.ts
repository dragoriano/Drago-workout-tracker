import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { subDays } from 'date-fns';
import type { AppSettings, CustomExercise, Exercise, Set as WorkoutSet, WorkoutDay, WorkoutProgram, WorkoutSession } from '../types';
import { createAdaptiveProgramCopy, previewAdaptiveProgram } from './adaptiveProgram';
import { getMondayOfWeek } from './weeklySchedule';

const NOW = new Date(2026, 11, 31, 12).getTime();
const SETTINGS: AppSettings = {
  theme: 'light', themeColor: '', smartSuggestions: true, overloadWarnings: true,
  autoDeload: true, soundEnabled: false, voiceCountdownEnabled: false, syncEnabled: false,
  trainingExperience: 'intermediate',
};

function set(id: string, fields: Partial<WorkoutSet> = {}): WorkoutSet {
  return { id, weight: 20, reps: 8, completed: false, ...fields };
}

function exercise(name = 'Dumbbell Bench Press', fields: Partial<Exercise> = {}): Exercise {
  return {
    id: name, name, primaryMuscle: 'Mid Chest', sets: [set('1'), set('2'), set('3')],
    history: [], notes: '', restTimerConfig: 90, lastUpdated: 0, ...fields,
  };
}

function day(id = 'push', exercises = [exercise()], fields: Partial<WorkoutDay> = {}): WorkoutDay {
  return { id, name: id, order: 0, exercises, ...fields };
}

function program(days = [day()], fields: Partial<WorkoutProgram> = {}): WorkoutProgram {
  return {
    id: 'program', name: 'Split', status: 'active', theme: '', days, createdAt: 1, updatedAt: 1, ...fields,
  };
}

function session(
  id: string, date: number, exercisesSnapshot: Exercise[], fields: Partial<WorkoutSession> = {},
): WorkoutSession {
  return { id, programId: 'program', dayId: 'push', date, exercisesSnapshot, totalVolume: 0, PRs: [], duration: 0, ...fields };
}

function logged(ex: Exercise, fields: Partial<WorkoutSet>): Exercise {
  return { ...ex, sets: ex.sets.map((entry) => ({ ...entry, completed: true, ...fields })) };
}

function recent(exercisesSnapshot: Exercise[], fields: Partial<WorkoutSession> = {}): WorkoutSession[] {
  return [session('newer', subDays(NOW, 3).getTime(), exercisesSnapshot, fields), session('older', subDays(NOW, 7).getTime(), exercisesSnapshot, fields)];
}

function preview(source: WorkoutProgram, sessions: WorkoutSession[], fields: Partial<Parameters<typeof previewAdaptiveProgram>[0]> = {}) {
  return previewAdaptiveProgram({ program: source, sessions, customExercises: [], settings: SETTINGS, now: NOW, ...fields });
}

describe('previewAdaptiveProgram', () => {
  it('adds at most one working set when the same full prescription has repeatedly felt manageable', () => {
    const row = exercise('Dumbbell Row', { primaryMuscle: 'Lats' });
    const source = program([day('push', [exercise(), row])]);
    const logs = recent(source.days[0].exercises.map((entry) => logged(entry, { rpe: 7.5 })));
    const result = preview(source, logs);

    assert.equal(result.beforeSets, 6);
    assert.equal(result.afterSets, 7);
    assert.equal(result.changes.length, 1);
    assert.deepEqual(result.days[0].exercises[0].sets.at(-1), source.days[0].exercises[0].sets.at(-1));
    assert.equal(source.days[0].exercises[0].sets.length, 3);
  });

  it('keeps volume for a beginner, while prioritizing recovery, or when the plan has not been logged at its prescribed load', () => {
    const source = program();
    const lift = source.days[0].exercises[0];
    const logs = recent([logged(lift, { rpe: 7 })]);

    assert.equal(preview(source, logs, { settings: { ...SETTINGS, trainingExperience: 'beginner' } }).changes.length, 0);
    assert.equal(preview({ ...source, experienceLevel: 'beginner' }, logs).changes.length, 0);
    assert.equal(preview(source, logs, { recoveryPriority: true }).changes.length, 0);
    assert.equal(preview(source, recent([logged(lift, { rpe: 7, weight: 5 })])).changes.length, 0);
    assert.equal(preview(source, recent([logged(lift, { rpe: undefined })])).changes.length, 0);
    const withRepeatedPins = { ...source, weekdaySchedule: { 1: 'push', 4: 'push' } };
    assert.equal(preview(withRepeatedPins, logs).changes.length, 0);
  });

  it('compares logged and prescribed load in the same unit', () => {
    const source = program(undefined, { weightUnit: 'kg' });
    const lift = source.days[0].exercises[0];
    const logs = recent([logged(lift, { rpe: 7, weight: 23 })], { weightUnit: 'lbs' });
    assert.equal(preview(source, logs).changes.length, 0);
    const comparable = recent([logged(lift, { rpe: 7, weight: 45 })], { weightUnit: 'lbs' });
    assert.equal(preview(source, comparable).changes.length, 1);
  });

  it('reduces volume when recent comparable workouts repeatedly miss the target, including assisted exercises', () => {
    const supported = exercise('Assisted Pull-Up', {
      primaryMuscle: 'Lats', trackingMode: 'assisted_reps',
      sets: [set('warmup', { setType: 'warmup' }), set('1'), set('2')],
    });
    const source = program([day('push', [supported])]);
    const needsMoreAssistance = recent([logged(supported, { weight: 30, coachTarget: { weight: 20, reps: 8 } })]);
    const result = preview(source, needsMoreAssistance, { recoveryPriority: true });
    assert.equal(result.beforeSets, 2);
    assert.equal(result.afterSets, 1);
    assert.deepEqual(result.days[0].exercises[0].sets.map((entry) => entry.id), ['warmup', '1']);
    const needsLessAssistance = recent([logged(supported, { weight: 15, coachTarget: { weight: 20, reps: 8 } })]);
    assert.equal(preview(source, needsLessAssistance).changes.length, 0);
  });

  it('ignores future, stale, duplicated, warm-up, incomplete and deload records as proof of repeat strain', () => {
    const lift = exercise();
    const source = program([day(), day('deload', [lift], { isDeloadDay: true })]);
    const oneHardSession = recent([logged(lift, { rpe: 10 })])[0];
    const badEvidence = [
      oneHardSession,
      { ...oneHardSession },
      session('future', NOW + 2_000, [logged(lift, { rpe: 10 })]),
      session('stale', subDays(NOW, 29).getTime(), [logged(lift, { rpe: 10 })]),
      session('deload', subDays(NOW, 2).getTime(), [logged(lift, { rpe: 10 })], { dayId: 'deload' }),
      session('warmups', subDays(NOW, 4).getTime(), [logged(lift, { rpe: 10, setType: 'warmup' })]),
      session('incomplete', subDays(NOW, 5).getTime(), [logged(lift, { rpe: 10, completed: false })]),
    ];
    assert.equal(preview(source, badEvidence).changes.length, 0);
  });

  it('selects a familiar compatible press and bases its load on logged targets for that replacement', () => {
    const original = exercise('Barbell Bench Press', { equipment: 'Barbell' });
    const alternative: CustomExercise = {
      id: 'custom', name: 'Neutral-Grip Dumbbell Floor Press', primaryMuscle: 'Mid Chest', secondaryMuscles: [],
      muscleGroups: ['Mid Chest'], equipment: 'Dumbbell', createdAt: 0,
    };
    const alt = exercise(alternative.name, { equipment: 'Dumbbell' });
    const logs = recent([logged(original, { rpe: 9.5 }), logged(alt, { rpe: 7, weight: 12 })]);
    const source = program([day('push', [original])]);
    const result = preview(source, logs, {
      customExercises: [alternative],
      settings: { ...SETTINGS, flaggedJoints: ['shoulder'], gymEquipmentProfile: 'dumbbells_only' },
    });

    assert.equal(result.blockers.length, 0);
    assert.equal(result.days[0].exercises[0].name, alternative.name);
    assert.equal(result.afterSets, 2);
    assert.deepEqual(result.days[0].exercises[0].sets.map((entry) => entry.weight), [12, 12]);
    assert.equal(preview(source, [], { settings: { ...SETTINGS, flaggedJoints: ['shoulder'] } }).blockers.length, 1);
  });

  it('frees a redundant low-attendance weekday after four complete weeks and retains each distinct workout', () => {
    const legs = day('legs', [exercise('Goblet Squat', { primaryMuscle: 'Quads' })]);
    const schedule = { 1: 'push', 3: 'legs', 5: 'push' };
    const source = program([day(), legs], { weekdaySchedule: schedule });
    const monday = getMondayOfWeek(NOW);
    const history = [7, 14, 21, 28].flatMap((days) => [
      session(`mon-${days}`, subDays(monday, days).getTime(), [logged(exercise(), {})]),
      session(`wed-${days}`, subDays(monday, days - 2).getTime(), [logged(legs.exercises[0], {})], { dayId: 'legs' }),
    ]);
    const result = preview(source, history);

    assert.deepEqual(result.weekdaySchedule, { 1: 'push', 3: 'legs' });
    assert.equal(result.beforeDays, 3);
    assert.equal(result.afterDays, 2);
    assert.equal(result.beforeSets, 9);
    assert.equal(result.afterSets, 6);
    assert.deepEqual(source.weekdaySchedule, schedule);

    const unique = program([day(), legs], { weekdaySchedule: { 1: 'push', 3: 'legs' } });
    assert.deepEqual(preview(unique, history.filter((entry) => entry.dayId === 'push')).weekdaySchedule, unique.weekdaySchedule);
  });

  it('protects a programmed deload week and explicit deload day targets', () => {
    const lite = day('deload', [exercise()], { isDeloadDay: true });
    const logs = recent([logged(exercise(), { rpe: 10 })]);
    const source = program([day(), lite]);
    assert.deepEqual(preview(source, logs).days[1], lite);
    const deloading = {
      ...source,
      mesocycle: { name: 'Base', startDate: subDays(NOW, 21).getTime(), totalWeeks: 4, includeDeloadWeek: true, goalFocus: 'strength' },
    } satisfies WorkoutProgram;
    assert.equal(preview(deloading, logs).changes.length, 0);
  });
});

describe('createAdaptiveProgramCopy', () => {
  it('creates an independent paused template with fresh nested links and no historical data', () => {
    const savedSet = set('historical', { completed: true, rpe: 10, formReviewId: 'review', coachTarget: { weight: 20, reps: 8 } });
    const pair = [exercise('Dumbbell Bench Press', {
      history: [{ sessionId: 'session', date: 1, sets: [savedSet] }],
      sets: [savedSet], secondaryMuscles: ['Triceps'], supersetId: 'group', supersetOrder: 0,
    }), exercise('Dumbbell Row', { supersetId: 'group', supersetOrder: 1 })];
    const source = program([day('push', pair)], {
      weekdaySchedule: { 1: 'push', 3: 'deleted' },
      mesocycle: { name: 'Base', totalWeeks: 4, startDate: 1, completedAt: 2, includeDeloadWeek: true, goalFocus: 'strength' },
    });
    const original = structuredClone(source);
    let nextId = 0;
    const copy = createAdaptiveProgramCopy(source, preview(source, []), { now: NOW, makeId: () => `new-${++nextId}` });

    assert.deepEqual(source, original);
    assert.equal(copy.status, 'paused');
    assert.equal(copy.name, 'Split (Adaptive)');
    assert.ok(copy.id.startsWith('new-'));
    assert.equal(copy.mesocycle?.startDate, NOW);
    assert.equal(copy.mesocycle?.completedAt, undefined);
    assert.deepEqual(copy.weekdaySchedule, { 1: copy.days[0].id });
    const [first, second] = copy.days[0].exercises;
    assert.equal(first.supersetId, second.supersetId);
    assert.ok(first.supersetId?.startsWith('new-'));
    assert.deepEqual(first.history, []);
    assert.notEqual(first.secondaryMuscles, pair[0].secondaryMuscles);
    assert.deepEqual(first.sets[0], {
      id: first.sets[0].id, weight: 20, reps: 8, duration: undefined, setType: undefined, completed: false,
    });
    const allIds = [copy.id, copy.days[0].id, first.supersetId, ...copy.days[0].exercises.flatMap((entry) => [entry.id, ...entry.sets.map((item) => item.id)])];
    assert.equal(new Set(allIds).size, allIds.length);
    assert.ok(allIds.every((id) => id?.startsWith('new-')));
  });
});
