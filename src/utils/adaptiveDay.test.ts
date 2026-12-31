import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Exercise, Set as WorkoutSet, WorkoutDay, WorkoutProgram, WorkoutSession } from '../types';
import { rankAdaptiveDays, suggestAdaptiveDay } from './adaptiveDay';
import { computeMuscleRecovery, type MuscleRecoveryStatus } from './muscleRecovery';

const NOW = new Date(2026, 11, 31, 12).getTime();
const HOUR = 60 * 60 * 1000;

function set(id: string, fields: Partial<WorkoutSet> = {}): WorkoutSet {
  return { id, weight: 60, reps: 8, completed: true, ...fields };
}

const hardSets = [set('1', { rpe: 9 }), set('2', { rpe: 9.5 })];

function exercise(name: string, primaryMuscle?: string, fields: Partial<Exercise> = {}): Exercise {
  return { id: name, name, primaryMuscle, sets: [], history: [], notes: '', restTimerConfig: 60, lastUpdated: 0, ...fields };
}

function day(id: string, exercises: Exercise[], fields: Partial<WorkoutDay> = {}): WorkoutDay {
  return { id, name: id, order: 0, exercises, ...fields };
}

const push = day('Push', [exercise('Bench Press', 'Mid Chest')]);
const pull = day('Pull', [exercise('Lat Pulldown', 'Lats')]);
const legs = day('Legs', [exercise('Squat', 'Quads')]);

function session(id: string, dayId: string, exercisesSnapshot: Exercise[], date = NOW - 20 * HOUR, programId = 'program'): WorkoutSession {
  return { id, programId, dayId, date, exercisesSnapshot, duration: 30, totalVolume: 0, PRs: [] };
}

function recovery(overrides: Partial<MuscleRecoveryStatus>[] = []): MuscleRecoveryStatus[] {
  return computeMuscleRecovery([]).map((status) => ({
    ...status,
    ...(status.muscle === 'Chest' ? { readiness: 'fatigued', recoveryPercent: 30 } : {}),
    ...overrides.find((entry) => entry.muscle === status.muscle),
  }));
}

function fixture(): Parameters<typeof suggestAdaptiveDay>[0] {
  const program: WorkoutProgram = {
    id: 'program', name: 'Split', theme: '', status: 'active', createdAt: 0, updatedAt: 0,
    days: [push, pull, legs],
  };
  return {
    program, now: NOW, plannedDayId: push.id, recovery: recovery(), customExercises: [],
    sessions: [session('last', 'Another day', [exercise('Bench Press', 'Mid Chest', { sets: hardSets })])],
  };
}

describe('suggestAdaptiveDay', () => {
  it('skips alternatives that conflict with the user’s joint guards', () => {
    const input = fixture();
    input.program.days = [push, legs, pull];
    assert.equal(suggestAdaptiveDay(input)?.day, legs);
    assert.equal(suggestAdaptiveDay({ ...input, flaggedJoints: ['knee'] })?.day, pull);
  });

  it('suggests the day with the strongest minimum primary recovery without changing the plan or the logs', () => {
    const input = fixture();
    const mixed = day('Mixed', [...legs.exercises, exercise('Curl', 'Biceps'), exercise('Leg Press', 'Quads')]);
    input.program.days = [push, mixed, pull];
    input.recovery = computeMuscleRecovery(input.sessions, { now: NOW }).map((status) => {
      if (status.muscle === 'Back') return { ...status, recoveryPercent: 96 };
      if (status.muscle === 'Arms') return { ...status, recoveryPercent: 90 };
      return status;
    });
    const original = structuredClone(input);

    const ranked = rankAdaptiveDays(input);
    const evidence = { muscle: 'Chest', recoveryPercent: 33, hardSets: 2, highEffortSets: 2, belowTargetSets: 0 };
    assert.deepEqual(ranked, [
      { ...evidence, day: pull, lowestReadyPercent: 96, targetMuscles: ['Back'] },
      { ...evidence, day: mixed, lowestReadyPercent: 90, targetMuscles: ['Legs', 'Arms'] },
    ]);
    assert.deepEqual(suggestAdaptiveDay(input), ranked[0]);
    assert.deepEqual(input, original);
  });

  it('counts actual misses against the same set’s weight or rep target across sessions', () => {
    const input = fixture();
    input.sessions = [
      session('weighted', 'Other', [exercise('Bench Press', 'Mid Chest', { sets: [
        set('1', { coachTarget: { weight: 65, reps: 8 } }),
        set('2', { coachTarget: { weight: 60, reps: 8 } }),
        set('3', { weight: 40, reps: 12 }),
      ] })]),
      { ...session('different-unit', 'Other', [exercise('Press', 'Upper Chest', { sets: [
        set('4', { weight: 135, reps: 7, coachTarget: { weight: 135, reps: 8 } }),
      ] })], NOW - 72 * HOUR, 'other program'), weightUnit: 'lbs' },
    ];

    const suggestion = suggestAdaptiveDay(input);
    assert.equal(suggestion?.hardSets, 2);
    assert.equal(suggestion.highEffortSets, 0);
    assert.equal(suggestion.belowTargetSets, 2);
    input.sessions.pop();
    assert.equal(suggestAdaptiveDay(input), null);
  });

  it('counts a high-effort miss once and uses the evidence for the most fatigued primary muscle', () => {
    const input = fixture();
    input.program.days = [{ ...push, exercises: [...push.exercises, exercise('Curl', 'Biceps')] }, pull, legs];
    input.recovery = recovery([{ muscle: 'Arms', readiness: 'fatigued', recoveryPercent: 20 }]);
    input.sessions[0].exercisesSnapshot.push(exercise('Curl', 'Biceps', { sets: [
      set('1', { rpe: 9, coachTarget: { weight: 65, reps: 8 } }),
    ] }));
    assert.equal(suggestAdaptiveDay(input)?.muscle, 'Chest');

    input.sessions[0].exercisesSnapshot[1].sets.push(set('2', { coachTarget: { weight: 60, reps: 9 } }));
    const suggestion = suggestAdaptiveDay(input);
    assert.equal(suggestion?.muscle, 'Arms');
    assert.equal(suggestion.recoveryPercent, 20);
    assert.equal(suggestion.hardSets, 2);
    assert.equal(suggestion.highEffortSets, 1);
    assert.equal(suggestion.belowTargetSets, 1);
  });

  it('ignores malformed effort, performance and target values', () => {
    const input = fixture();
    input.sessions[0].exercisesSnapshot[0].sets = [
      hardSets[0],
      set('invalid RPE', { rpe: 11 }),
      set('invalid duration and reps', { rpe: 10, reps: 2.5, duration: Infinity }),
      set('invalid logged load', { weight: NaN, coachTarget: { weight: 60, reps: 9 } }),
      set('invalid target weight', { coachTarget: { weight: Infinity, reps: 9 } }),
      set('invalid target reps', { coachTarget: { weight: 65, reps: 8.5 } }),
    ];

    assert.deepEqual(rankAdaptiveDays(input), []);

    input.sessions[0].exercisesSnapshot[0].sets.push(set('timed', { rpe: 9, reps: 0, duration: 30 }));
    assert.equal(suggestAdaptiveDay(input)?.highEffortSets, 2);
  });

  it('ignores easy, incomplete, warmup, unrelated, stale, and future evidence', () => {
    const input = fixture();
    input.sessions = [
      session('last', 'Other', [
        exercise('Bench Press', 'Mid Chest', { sets: [
          hardSets[0], set('2', { rpe: 8.5 }), set('3', { rpe: 9, completed: false }),
          set('4', { rpe: 9, setType: 'warmup' }), set('5', { rpe: 10, reps: 0 }),
        ] }),
        exercise('Press', 'Front Delt', { secondaryMuscles: ['Mid Chest'], sets: hardSets }),
      ]),
      session('stale', 'Other', [exercise('Bench Press', 'Mid Chest', { sets: hardSets })], NOW - 72 * HOUR - 1),
      session('future', 'Other', [exercise('Bench Press', 'Mid Chest', { sets: hardSets })], NOW + 1),
    ];

    assert.equal(suggestAdaptiveDay(input), null);
  });

  it('requires the evidenced muscle to be fatigued and respects program and day guardrails', () => {
    const input = fixture();
    const { program } = input;
    for (const variant of [
      { ...input, program: { ...program, status: 'paused' as const } },
      { ...input, plannedDayId: 'unknown' },
      { ...input, program: { ...program, days: [{ ...push, exercises: [] }, pull] } },
      { ...input, program: { ...program, days: [{ ...push, isDeloadDay: true }, pull] } },
      { ...input, recovery: recovery([{ muscle: 'Chest', readiness: 'recovering', recoveryPercent: 65 }]) },
      { ...input, sessions: [...input.sessions, session('today', 'Other', [], NOW - HOUR)] },
    ]) {
      assert.equal(suggestAdaptiveDay(variant), null);
    }
  });

  it('skips last-performed, empty, deload, unknown, recovering, and overlapping alternatives', () => {
    const input = fixture();
    const optional = day('Core', [exercise('Crunch', 'Abdominals')]);
    input.program.days = [
      push,
      pull,
      day('Empty', []),
      day('Deload', legs.exercises, { isDeloadDay: true }),
      day('Unknown exercise', [...legs.exercises, exercise('Mystery move')]),
      day('Unknown readiness', [exercise('Hip Thrust', 'Glutes')]),
      day('Recovering', [exercise('Lateral Raise', 'Side Delt')]),
      day('Fatigued primary', push.exercises),
      day('Fatigued secondary', [exercise('Triceps Press', 'Triceps', { secondaryMuscles: ['Mid Chest'] })]),
      optional,
    ];
    input.sessions.push(session('recent', pull.id, [], NOW - 16 * HOUR));
    input.recovery = recovery([
      { muscle: 'Shoulders', readiness: 'recovering', recoveryPercent: 70 },
      { muscle: 'Core', recoveryPercent: 89 },
    ]).filter((status) => status.muscle !== 'Glutes');

    assert.equal(suggestAdaptiveDay(input)?.day, optional);
    input.program.days.pop();
    assert.equal(suggestAdaptiveDay(input), null);
  });

  it('resolves custom exercise primary muscles and breaks readiness ties in program order', () => {
    const input = fixture();
    const custom = day('Custom', [exercise('My lift')]);
    input.program.days = [push, custom, legs];
    input.customExercises = [{ id: 'custom', name: 'My lift', primaryMuscle: 'Lats', secondaryMuscles: [], muscleGroups: ['Lats'], createdAt: 0 }];
    input.sessions.push(session('other-today', 'Other', [], NOW - HOUR, 'other program'));

    assert.deepEqual(rankAdaptiveDays(input).map(({ day }) => day), [custom, legs]);
    input.program.days = [push, legs, custom];
    assert.deepEqual(rankAdaptiveDays(input).map(({ day }) => day), [legs, custom]);
  });
});
