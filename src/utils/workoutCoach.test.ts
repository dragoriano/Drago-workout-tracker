import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPostWorkoutCoachDebrief,
  classifyLiftForProgression,
  computeOverloadSpikePercent,
  computeSmartSets,
  computeSmartWeightIncrement,
  detectSessionPRs,
  detectTopSetBackoffPattern,
  estimateWorkoutDurationMinutes,
  evaluateExerciseCoach,
  evaluateLiveSetAutoregulation,
  refreshGymCoachSets,
  roundSmartLoad,
} from './workoutCoach.ts';
import { AppSettings, CoachFeedback, Exercise, Set, WorkoutDay, WorkoutSession } from '../types/index.ts';
import { createDefaultGyms } from './gymInventory';

const BASE_SETTINGS: AppSettings = {
  theme: 'dark',
  themeColor: 'indigo',
  smartSuggestions: true,
  overloadWarnings: true,
  autoDeload: true,
  soundEnabled: true,
  vibrateOnComplete: true,
  voiceCountdownEnabled: false,
  syncEnabled: false,
  weightUnit: 'kg',
};

function makeSets(weight: number, reps: number, completed: boolean, count = 3): Set[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `set-${idx}`,
    weight,
    reps,
    completed,
  }));
}

function makeExercise(overrides: Partial<Exercise> = {}): Exercise {
  return {
    id: 'ex-1',
    name: 'Barbell Flat Standard Bench Press',
    notes: '',
    sets: makeSets(60, 8, true, 3),
    history: [],
    restTimerConfig: 90,
    lastUpdated: 1_700_000_000_000,
    ...overrides,
  };
}

describe('Smart Coach v4', () => {
  function lift(weights: number[], reps = 8): Exercise {
    return makeExercise({
      name: 'Barbell Back Squat', equipment: 'Barbell',
      sets: makeSets(weights.at(-1)!, reps, false),
      history: weights.map((weight, i) => ({
        sessionId: String(i), date: 1000 + i, sets: makeSets(weight, reps, true),
      })),
    });
  }

  it('uses learned load steps in the card, prefilled workout and post-workout projection', () => {
    const ex = lift([60, 62.5, 65]);
    const settings = { ...BASE_SETTINGS, gyms: createDefaultGyms('kg') };
    const sets = computeSmartSets(ex, false, settings);
    const recommendation = evaluateExerciseCoach({ ...ex, sets }, false, settings, { previewGenerated: true });
    assert.equal(recommendation.profile?.typicalStep, 2.5);
    assert.equal(recommendation.targetWeight, 67.5);
    assert.match(recommendation.rationale, /2 successful increases/);
    assert.ok(sets.every(set => set.weight === 67.5 && set.coachTarget?.weight === 67.5 && set.coachTarget.reps === 8));
    const debrief = buildPostWorkoutCoachDebrief({
      id: '2', programId: 'p', dayId: 'd', date: 1002, duration: 60, PRs: [], totalVolume: 1560,
      exercisesSnapshot: [{ ...ex, sets: ex.history[2].sets }],
    }, settings);
    assert.equal(debrief.overloadReady[0].nextTargetSummary, '67.5 kg × 8');
    assert.equal(evaluateExerciseCoach(lift([90, 100, 110]), false, settings).targetWeight, 115);
  });

  it('uses a rep instead of an unavailable jump and does not treat the new rep as an old miss', () => {
    const ex = lift([58, 59, 60]);
    const settings = { ...BASE_SETTINGS, gyms: createDefaultGyms('kg') };
    const sets = computeSmartSets(ex, false, settings);
    assert.deepEqual(sets[0].coachTarget, { weight: 60, reps: 9 });
    const preview = evaluateExerciseCoach({ ...ex, sets }, false, settings, { previewGenerated: true });
    assert.equal(preview.progressionKind, 'double_reps');
    assert.equal(preview.targetReps, 9);
    assert.equal(preview.targetWeight, 60);
    assert.equal(evaluateExerciseCoach(lift([58, 59, 60], 10), false, settings).status, 'maintain');
  });

  it('holds after repeated lighter choices and leaves completed performance untouched', () => {
    const ex = lift([60, 60, 60]);
    for (const row of ex.history.slice(1)) {
      for (const set of row.sets) set.coachTarget = { weight: 65, reps: 8 };
    }
    const before = structuredClone(ex);
    const result = evaluateExerciseCoach(ex, false, BASE_SETTINGS);
    assert.equal(result.status, 'maintain');
    assert.equal(result.profile?.recentLowered, 2);
    assert.deepEqual(computeSmartSets(ex, false, BASE_SETTINGS)[0].coachTarget, { weight: 60, reps: 8 });
    assert.deepEqual(ex, before);
  });

  it('recognizes repeated heavier misses even after two successful lighter sessions', () => {
    const ex = lift([60, 65, 65, 60, 60]);
    for (const row of ex.history.slice(1, 3)) {
      for (const set of row.sets) { set.coachTarget = { weight: 65, reps: 8 }; set.reps = 6; }
    }
    const result = evaluateExerciseCoach(ex, false, BASE_SETTINGS);
    assert.equal(result.profile?.missedIncreases, 2);
    assert.equal(result.targetWeight, 60);
    assert.equal(result.targetReps, 9);
    assert.match(result.rationale, /2 heavier attempts/);
    const missed = { ...ex, history: ex.history.slice(0, 3), sets: makeSets(65, 6, false) };
    assert.equal(evaluateExerciseCoach(missed, false, BASE_SETTINGS).status, 'auto_deload');
  });

  it('retries the original goal when a missed performance became the program template', () => {
    const ex = lift([60, 60, 65]);
    ex.sets = makeSets(65, 6, false);
    ex.history[2].sets = ex.sets.map(set => ({ ...set, completed: true, coachTarget: { weight: 65, reps: 8 } }));
    const result = evaluateExerciseCoach(ex, false, BASE_SETTINGS);
    assert.equal(result.status, 'retry');
    assert.equal(result.targetReps, 8);
    assert.deepEqual(computeSmartSets(ex, false, BASE_SETTINGS)[0].coachTarget, { weight: 65, reps: 8 });
  });

  it('keeps prefilled reps visible when the current program uses a different target', () => {
    const ex = lift([60, 62.5, 65]);
    ex.sets = makeSets(65, 6, false);
    const sets = computeSmartSets(ex, false, BASE_SETTINGS);
    assert.equal(sets[0].coachTarget?.reps, 6);
    assert.equal(evaluateExerciseCoach({ ...ex, sets }, false, BASE_SETTINGS, { previewGenerated: true }).targetReps, 6);
  });

  it('preserves recovery gates and clears targets on disabled, special and non-weighted sets', () => {
    const ex = lift([60, 62.5, 65]);
    const sets = computeSmartSets(ex, false, BASE_SETTINGS);
    const planned = { ...ex, sets };
    assert.equal(evaluateExerciseCoach(planned, false, BASE_SETTINGS, { todayReadinessScore: 20 }).status, 'fatigue_hold');
    assert.equal(evaluateExerciseCoach(planned, true, BASE_SETTINGS).status, 'deload_day');
    for (const result of [
      computeSmartSets(planned, true, BASE_SETTINGS),
      computeSmartSets(planned, false, { ...BASE_SETTINGS, smartSuggestions: false }),
      computeSmartSets({ ...planned, trackingMode: 'timed' }, false, BASE_SETTINGS),
      computeSmartSets({ ...planned, sets: sets.map(s => ({ ...s, setType: 'warmup' })) }, false, BASE_SETTINGS),
    ]) assert.ok(result.every(set => !set.coachTarget));
  });
});

describe('Coach feedback and progression stalls', () => {
  function workout(feedback?: CoachFeedback, sessions = 2, rpe?: number): Exercise {
    const sets = makeSets(60, 8, false);
    const history = Array.from({ length: sessions }, (_, index) => ({
      sessionId: String(index),
      date: 1_767_225_600_000 + index * 4 * 86_400_000,
      sets: sets.map((set) => ({
        ...set,
        completed: true,
        rpe,
        coachTarget: {
          weight: 60, reps: 8,
          ...(index === sessions - 1 && feedback && { feedback }),
        },
      })),
    }));
    return makeExercise({ sets, history });
  }

  function clock(exercise: Exercise) {
    return { now: exercise.history.at(-1)!.date };
  }

  it('uses Too easy to advance one set after a clean exposure', () => {
    const ex = workout('too_easy', 1);
    const context = clock(ex);
    const hold = workout(undefined, 1);
    assert.equal(evaluateExerciseCoach(hold, false, BASE_SETTINGS, context).status, 'maintain');
    const next = computeSmartSets(ex, false, BASE_SETTINGS, context);
    assert.deepEqual(next.map((set) => set.coachTarget), [
      { weight: 60, reps: 9 }, { weight: 60, reps: 8 }, { weight: 60, reps: 8 },
    ]);
    const preview = evaluateExerciseCoach({ ...ex, sets: next }, false, BASE_SETTINGS, { ...context, previewGenerated: true });
    assert.equal(preview.targetWeight, 60);
    assert.equal(preview.targetReps, 9);
    assert.match(preview.rationale, /“Too easy”.*one rep to the first working set/);
    const fatigued = { ...context, todayReadinessScore: 30 };
    assert.equal(evaluateExerciseCoach(ex, false, BASE_SETTINGS, fatigued).targetReps, 8);
  });

  it('applies the extra rep to the first ordinary working set after a drop set', () => {
    const ex = workout('too_easy', 1);
    ex.sets[0].setType = 'drop';
    const next = computeSmartSets(ex, false, BASE_SETTINGS, clock(ex));
    assert.deepEqual(next.map(set => set.reps), [8, 9, 8]);
    assert.equal(next[0].coachTarget, undefined);
    assert.equal(next[1].coachTarget?.reps, 9);
  });

  it('uses the same historical working set for a feedback-adjusted load and rep count', () => {
    const ex = workout('too_easy', 1);
    ex.sets = ex.sets.slice(0, 1);
    ex.history[0].sets.unshift({ id: 'drop', setType: 'drop', weight: 30, reps: 8, completed: true });
    const [next] = computeSmartSets(ex, false, BASE_SETTINGS, clock(ex));
    assert.deepEqual(next.coachTarget, { weight: 60, reps: 9 });
    assert.equal(next.weight, 60);
    assert.equal(next.reps, 9);
  });

  it('uses machine history from the active gym and excludes work at other gyms', () => {
    const ex = workout(undefined, 4, 8);
    ex.name = 'Machine Chest Press';
    ex.equipment = 'Machine';
    ex.history.forEach((entry, i) => {
      entry.gymId = i % 2 ? 'B' : 'A';
      if (entry.gymId === 'A') {
        entry.sets.forEach(set => { set.weight = 40; delete set.coachTarget; });
      }
    });
    const evaluation = evaluateExerciseCoach(ex, false, { ...BASE_SETTINGS, activeGymId: 'A' }, clock(ex));
    assert.equal(evaluation.plateau, undefined);
    assert.equal(evaluation.targetWeight, 42.5);
    assert.equal(computeSmartSets(ex, false, { ...BASE_SETTINGS, activeGymId: 'B' }, clock(ex))[0].weight, 62.5);
    const unseen = evaluateExerciseCoach(ex, false, { ...BASE_SETTINGS, activeGymId: 'C' }, clock(ex));
    assert.equal(unseen.status, 'first_session');
    assert.equal(unseen.targetWeight, 0);
    assert.equal(computeSmartSets(ex, false, { ...BASE_SETTINGS, activeGymId: 'C' }, clock(ex))[0].weight, 0);
  });

  it('recomputes untouched machine prescriptions and keeps edits across repeated gym switches', () => {
    const ex = workout('too_easy', 1);
    ex.name = 'Machine Chest Press';
    ex.equipment = 'Machine';
    ex.history[0].gymId = 'main';
    ex.history.unshift({ ...ex.history[0], sessionId: 'home', gymId: 'home', date: ex.history[0].date - 86_400_000,
      sets: makeSets(35, 8, true),
    });
    const atMain = { ...BASE_SETTINGS, activeGymId: 'main' };
    const atHome = { ...BASE_SETTINGS, activeGymId: 'home' };
    const context = clock(ex);
    const from = { ...ex, sets: computeSmartSets(ex, false, atMain, context) };
    assert.deepEqual(from.sets[0].coachTarget, { weight: 60, reps: 9 });
    from.sets[1].weight = 35;
    from.sets[2].reps = 12;

    const to = refreshGymCoachSets(from, false, atHome, context);
    assert.deepEqual(to.sets.map(set => [set.weight, set.reps]), [[35, 8], [35, 8], [35, 12]]);
    assert.deepEqual(to.sets[0].coachTarget, { weight: 35, reps: 8 });
    assert.deepEqual(refreshGymCoachSets(to, false, atMain, context).sets.map(set => [set.weight, set.reps]),
      [[60, 9], [35, 8], [60, 12]],
    );
    const unseen = refreshGymCoachSets(to, false, { ...BASE_SETTINGS, activeGymId: 'new' }, context);
    assert.equal(unseen.sets[0].weight, 0);
    assert.equal(unseen.sets[0].coachTarget, undefined);
    assert.equal(unseen.sets[1].weight, 35);
    const logged = { ...to, sets: [{ ...to.sets[0], completed: true }, ...to.sets.slice(1)] };
    assert.strictEqual(refreshGymCoachSets(logged, false, atMain, context), logged);

    const warmup: Set = { ...ex.sets[0], id: 'warmup', setType: 'warmup', weight: 40 };
    const mixed = { ...ex, sets: [warmup, ...ex.sets] };
    assert.equal(computeSmartSets(mixed, false, atHome, context)[0].weight, 0);
  });

  it('leaves the next prescription unchanged after a late rating of an earlier workout', () => {
    const ex = workout();
    const context = clock(ex);
    const before = computeSmartSets(ex, false, BASE_SETTINGS, context);
    ex.history[0].sets.forEach(set => {
      Object.assign(set.coachTarget!, { feedback: 'too_hard', feedbackAt: context.now + 1 });
    });
    assert.deepEqual(computeSmartSets(ex, false, BASE_SETTINGS, context), before);
    assert.doesNotMatch(evaluateExerciseCoach(ex, false, BASE_SETTINGS, context).rationale, /After your/);
  });

  it('ignores a workout that left the lift untouched', () => {
    const ex = workout('too_easy', 1);
    const next = workout(undefined, 2).history[1];
    next.sets.forEach(set => { set.completed = false; });
    ex.history.push(next);
    const context = clock(ex);
    assert.doesNotMatch(evaluateExerciseCoach(ex, false, BASE_SETTINGS, context).rationale, /fell short|Missed/);
    assert.deepEqual(computeSmartSets(ex, false, BASE_SETTINGS, context).map(set => set.reps), [9, 8, 8]);
  });

  it('eases a Too hard target and consolidates when the following workout meets the new prescription', () => {
    const ex = workout('too_hard');
    const context = clock(ex);
    const suggested = evaluateExerciseCoach(ex, false, BASE_SETTINGS, context);
    assert.equal(suggested.targetWeight, 60);
    assert.equal(suggested.targetReps, 7);
    assert.match(suggested.rationale, /“Too hard”.*one fewer rep/);
    const next = computeSmartSets(ex, false, BASE_SETTINGS, context);
    assert.ok(next.every((set) => set.reps === 7 && set.coachTarget?.feedback === undefined));
    const completed = { ...ex, sets: next, history: [
      ...ex.history,
      { sessionId: 'next', date: context.now + 4 * 86_400_000, sets: next.map((set) => ({ ...set, completed: true })) },
    ] };
    const followUp = evaluateExerciseCoach(completed, false, BASE_SETTINGS, clock(completed));
    assert.equal(followUp.targetWeight, 60);
    assert.equal(followUp.targetReps, 7);
    assert.match(followUp.rationale, /Repeat the load and reps.*you met the next logged target/);
  });

  it('does not increase a single-rep target rated too hard', () => {
    const ex = workout('too_hard', 2);
    ex.sets.forEach(set => { set.reps = 1; });
    for (const entry of ex.history) for (const set of entry.sets) {
      set.reps = 1;
      set.coachTarget!.reps = 1;
    }
    const next = computeSmartSets(ex, false, BASE_SETTINGS, clock(ex));
    assert.ok(next.every(set => set.weight === 60 && set.reps === 1));
  });

  it('acknowledges Helpful and preserves recovery and retry guidance', () => {
    const ex = workout('helpful');
    const context = clock(ex);
    assert.deepEqual(computeSmartSets(ex, false, BASE_SETTINGS, context),
      computeSmartSets(workout(), false, BASE_SETTINGS, context));
    assert.match(evaluateExerciseCoach(ex, false, BASE_SETTINGS, context).rationale, /“Helpful”/);
    assert.equal(evaluateExerciseCoach(ex, true, BASE_SETTINGS, context).status, 'deload_day');
    const hard = workout('too_easy', 2, 9.5);
    assert.equal(evaluateExerciseCoach(hard, false, BASE_SETTINGS, clock(hard)).status, 'rpe_hold');
    ex.history[1].sets[0].reps = 6;
    assert.equal(evaluateExerciseCoach(ex, false, BASE_SETTINGS, context).status, 'retry');
  });

  it('changes the next target after a plateau with actions matched to recent effort', () => {
    const ex = workout(undefined, 4, 8);
    const context = clock(ex);
    const plateau = evaluateExerciseCoach(ex, false, BASE_SETTINGS, context);
    assert.deepEqual(plateau.plateau, { sessions: 4, weight: 60 });
    assert.match(plateau.rationale, /Plateau across 4 comparable workouts.*one rep to the first working set/);
    assert.deepEqual(computeSmartSets(ex, false, BASE_SETTINGS, context).map((set) => [set.weight, set.reps]),
      [[60, 9], [60, 8], [60, 8]]);
    const higherEffort = workout(undefined, 4, 9);
    assert.match(evaluateExerciseCoach(higherEffort, false, BASE_SETTINGS, context).rationale, /one easier session/);
    assert.deepEqual(computeSmartSets(higherEffort, false, BASE_SETTINGS, context).map((set) => [set.weight, set.reps]),
      [[60, 7], [60, 7], [60, 7]]);
    const rated = workout('too_hard', 4, 8);
    const ratedTarget = evaluateExerciseCoach(rated, false, BASE_SETTINGS, context);
    assert.equal(ratedTarget.targetReps, 7);
    assert.match(ratedTarget.rationale, /Plateau across 4 comparable workouts.*“Too hard”/);
    const fatigued = evaluateExerciseCoach(ex, false, BASE_SETTINGS, { ...context, todayReadinessScore: 30 });
    assert.equal(fatigued.status, 'fatigue_hold');
    assert.equal(fatigued.targetWeight, 60);
    assert.equal(fatigued.targetReps, 8);
  });
});

describe('computeSmartSets', () => {
  it('uses prescribed hold lengths for a generated exercise and with suggestions disabled', () => {
    const hold = { id: 'hold', reps: 1, weight: 0, duration: 20, completed: false };
    const exercise = makeExercise({
      name: 'Plank',
      trackingMode: 'timed',
      sets: [hold, { ...hold, id: 'second', duration: 25 }],
      history: [{ sessionId: 'other', date: 1000, sets: [{ ...hold, completed: true, duration: 180 }] }],
    });
    const disabled = { ...BASE_SETTINGS, smartSuggestions: false };
    const generated = { ...exercise, generatedTimedTarget: true };
    assert.deepEqual(computeSmartSets(exercise, false, disabled).map(set => set.duration), [20, 25]);
    assert.deepEqual(computeSmartSets(generated, false, BASE_SETTINGS).map(set => set.duration), [20, 25]);
    assert.equal(evaluateExerciseCoach(generated, false, BASE_SETTINGS).targetDuration, 20);
    assert.equal(computeSmartSets(exercise, false, BASE_SETTINGS)[0].duration, 180);
  });

  it('resets completed status on first session with no history', () => {
    const exercise = makeExercise({ sets: makeSets(50, 10, true, 2), history: [] });

    const result = computeSmartSets(exercise, false, BASE_SETTINGS);

    assert.equal(result.length, 2);
    assert.deepEqual(
      result.map((s) => ({ weight: s.weight, reps: s.reps, completed: s.completed })),
      [
        { weight: 50, reps: 10, completed: false },
        { weight: 50, reps: 10, completed: false },
      ],
    );
  });

  it('scales last session weight to 60% rounded to nearest 0.5 on deload day', () => {
    const exercise = makeExercise({
      sets: makeSets(0, 8, false, 2),
      history: [
        { sessionId: 's1', date: 1000, sets: makeSets(83, 8, true, 2) },
      ],
    });

    const result = computeSmartSets(exercise, true, BASE_SETTINGS);

    // 83 * 0.6 = 49.8 -> nearest 0.5 = 50
    assert.deepEqual(result.map((s) => s.weight), [50, 50]);
    assert.ok(result.every((s) => s.completed === false));
  });

  it('adds +2.5 overload after 2 consecutive completed sessions when smartSuggestions is enabled', () => {
    const exercise = makeExercise({
      sets: makeSets(60, 8, false, 3),
      history: [
        { sessionId: 's1', date: 1000, sets: makeSets(80, 8, true, 3) },
        { sessionId: 's2', date: 2000, sets: makeSets(80, 8, true, 3) },
      ],
    });

    const result = computeSmartSets(exercise, false, BASE_SETTINGS);

    assert.deepEqual(result.map((s) => s.weight), [82.5, 82.5, 82.5]);
  });

  it('holds weight when smartSuggestions is disabled or only 1 consecutive success exists', () => {
    const twoWins = makeExercise({
      sets: makeSets(60, 8, false, 2),
      history: [
        { sessionId: 's1', date: 1000, sets: makeSets(80, 8, true, 2) },
        { sessionId: 's2', date: 2000, sets: makeSets(80, 8, true, 2) },
      ],
    });
    const oneWin = makeExercise({
      sets: makeSets(60, 8, false, 2),
      history: [{ sessionId: 's1', date: 1000, sets: makeSets(80, 8, true, 2) }],
    });

    const disabledResult = computeSmartSets(twoWins, false, {
      ...BASE_SETTINGS,
      smartSuggestions: false,
    });
    const oneWinResult = computeSmartSets(oneWin, false, BASE_SETTINGS);

    assert.deepEqual(disabledResult.map((s) => s.weight), [80, 80]);
    assert.deepEqual(oneWinResult.map((s) => s.weight), [80, 80]);
  });

  it('keeps current weight after 1 failed session', () => {
    const exercise = makeExercise({
      sets: makeSets(0, 8, false, 2),
      history: [
        { sessionId: 's1', date: 1000, sets: makeSets(100, 8, true, 2) },
        {
          sessionId: 's2',
          date: 2000,
          sets: [
            { id: 'a', weight: 100, reps: 8, completed: true },
            { id: 'b', weight: 100, reps: 6, completed: false },
          ],
        },
      ],
    });

    const result = computeSmartSets(exercise, false, BASE_SETTINGS);

    assert.deepEqual(result.map((s) => s.weight), [100, 100]);
  });

  it('auto-deloads -10% after 2 consecutive fails and -15% after 3 fails when autoDeload is enabled', () => {
    const failSets = [
      { id: 'a', weight: 100, reps: 8, completed: true },
      { id: 'b', weight: 100, reps: 5, completed: false },
    ];
    const twoFails = makeExercise({
      sets: makeSets(0, 8, false, 2),
      history: [
        { sessionId: 's1', date: 1000, sets: failSets },
        { sessionId: 's2', date: 2000, sets: failSets },
      ],
    });
    const threeFails = makeExercise({
      sets: makeSets(0, 8, false, 2),
      history: [
        { sessionId: 's1', date: 1000, sets: failSets },
        { sessionId: 's2', date: 2000, sets: failSets },
        { sessionId: 's3', date: 3000, sets: failSets },
      ],
    });

    const resultTwo = computeSmartSets(twoFails, false, BASE_SETTINGS);
    const resultThree = computeSmartSets(threeFails, false, BASE_SETTINGS);
    const resultDisabled = computeSmartSets(threeFails, false, {
      ...BASE_SETTINGS,
      autoDeload: false,
    });

    assert.deepEqual(resultTwo.map((s) => s.weight), [90, 90]);
    assert.deepEqual(resultThree.map((s) => s.weight), [85, 85]);
    assert.deepEqual(resultDisabled.map((s) => s.weight), [100, 100]);
  });

  it('excludes warmup sets from streak fails, preserves warmup weights and set types, and clears rpe', () => {
    const exercise = makeExercise({
      sets: [
        { id: 't0', weight: 40, reps: 10, completed: true, setType: 'warmup' },
        { id: 't1', weight: 80, reps: 8, completed: true, setType: 'working', rpe: 8 },
        { id: 't2', weight: 80, reps: 8, completed: true, setType: 'failure', rpe: 9.5 },
      ],
      history: [
        {
          sessionId: 's1',
          date: 1000,
          sets: [
            { id: 'h1w', weight: 40, reps: 10, completed: false, setType: 'warmup' },
            { id: 'h1a', weight: 80, reps: 8, completed: true, setType: 'working', rpe: 8 },
            { id: 'h1b', weight: 80, reps: 8, completed: true, setType: 'failure', rpe: 9 },
          ],
        },
        {
          sessionId: 's2',
          date: 2000,
          sets: [
            { id: 'h2w', weight: 42.5, reps: 10, completed: false, setType: 'warmup' },
            { id: 'h2a', weight: 80, reps: 8, completed: true, setType: 'working', rpe: 8 },
            { id: 'h2b', weight: 80, reps: 8, completed: true, setType: 'failure', rpe: 9 },
          ],
        },
      ],
    });

    const evalRes = evaluateExerciseCoach(exercise, false, BASE_SETTINGS);
    const smartSets = computeSmartSets(exercise, false, BASE_SETTINGS);

    assert.equal(evalRes.status, 'overload');
    assert.equal(evalRes.avgRecentRpe, 8.5);
    assert.deepEqual(
      smartSets.map((s) => ({
        weight: s.weight,
        setType: s.setType,
        completed: s.completed,
        rpe: s.rpe,
      })),
      [
        { weight: 42.5, setType: 'warmup', completed: false, rpe: undefined },
        { weight: 82.5, setType: 'working', completed: false, rpe: undefined },
        { weight: 82.5, setType: 'failure', completed: false, rpe: undefined },
      ],
    );
  });

  it('holds weight with rpe_hold status when completed working sets average RPE >= 9.5', () => {
    const maxedOut = makeExercise({
      sets: makeSets(100, 5, false, 2),
      history: [
        {
          sessionId: 's1',
          date: 1000,
          sets: [
            { id: 'a1', weight: 100, reps: 5, completed: true, rpe: 9.5 },
            { id: 'a2', weight: 100, reps: 5, completed: true, rpe: 10 },
          ],
        },
        {
          sessionId: 's2',
          date: 2000,
          sets: [
            { id: 'b1', weight: 100, reps: 5, completed: true, rpe: 9.5 },
            { id: 'b2', weight: 100, reps: 5, completed: true, rpe: 9.5 },
          ],
        },
      ],
    });

    const evalRes = evaluateExerciseCoach(maxedOut, false, BASE_SETTINGS);
    const resultSets = computeSmartSets(maxedOut, false, BASE_SETTINGS);

    assert.equal(evalRes.status, 'rpe_hold');
    assert.equal(evalRes.avgRecentRpe, 9.5);
  assert.deepEqual(resultSets.map((s) => s.weight), [100, 100]);
  });

  it('progresses timed holds +5s, reduces assisted load -2.5, and adds +1 rep for pure bodyweight', () => {
    const timedEx = makeExercise({
      name: 'Plank',
      trackingMode: 'timed',
      sets: [{ id: 't1', weight: 0, reps: 1, duration: 45, completed: false }],
      history: [
        { sessionId: 's1', date: 1000, sets: [{ id: 'a', weight: 0, reps: 1, duration: 45, completed: true }] },
        { sessionId: 's2', date: 2000, sets: [{ id: 'b', weight: 0, reps: 1, duration: 45, completed: true }] },
      ],
    });
    const assistedEx = makeExercise({
      name: 'Assisted Pull-Up',
      trackingMode: 'assisted_reps',
      sets: makeSets(30, 8, false, 2),
      history: [
        { sessionId: 's1', date: 1000, sets: makeSets(30, 8, true, 2) },
        { sessionId: 's2', date: 2000, sets: makeSets(30, 8, true, 2) },
      ],
    });
    const assistedFail = makeExercise({
      name: 'Assisted Pull-Up',
      trackingMode: 'assisted_reps',
      sets: makeSets(30, 8, false, 2),
      history: [
        { sessionId: 's1', date: 1000, sets: makeSets(30, 8, false, 2) },
        { sessionId: 's2', date: 2000, sets: makeSets(30, 8, false, 2) },
      ],
    });
    const bwEx = makeExercise({
      name: 'Push-Up',
      trackingMode: 'bodyweight_reps',
      sets: makeSets(0, 12, false, 2),
      history: [
        { sessionId: 's1', date: 1000, sets: makeSets(0, 12, true, 2) },
        { sessionId: 's2', date: 2000, sets: makeSets(0, 12, true, 2) },
      ],
    });

    assert.equal(computeSmartSets(timedEx, false, BASE_SETTINGS)[0].duration, 50);
    assert.deepEqual(computeSmartSets(assistedEx, false, BASE_SETTINGS).map((s) => s.weight), [27.5, 27.5]);
    assert.deepEqual(computeSmartSets(assistedFail, false, BASE_SETTINGS).map((s) => s.weight), [33, 33]);
    assert.deepEqual(computeSmartSets(bwEx, false, BASE_SETTINGS).map((s) => s.reps), [13, 13]);
  });
});

describe('estimateWorkoutDurationMinutes', () => {
  it('returns null for null or empty workout day', () => {
    assert.equal(estimateWorkoutDurationMinutes(null), null);
    assert.equal(
      estimateWorkoutDurationMinutes({ id: 'd1', name: 'Empty', order: 0, exercises: [] }),
      null,
    );
  });

  it('computes scaled duration range rounded to 5 minutes', () => {
    const shortDay: WorkoutDay = {
      id: 'd1',
      name: 'HIT',
      order: 0,
      exercises: [makeExercise({ sets: makeSets(60, 8, false, 1), restTimerConfig: 60 })],
    };
    const longDay: WorkoutDay = {
      id: 'd2',
      name: 'Volume',
      order: 0,
      exercises: Array.from({ length: 6 }, (_, i) =>
        makeExercise({ id: `e${i}`, sets: makeSets(60, 10, false, 4), restTimerConfig: 120 }),
      ),
    };

    const shortEst = estimateWorkoutDurationMinutes(shortDay);
    const longEst = estimateWorkoutDurationMinutes(longDay);

    assert.ok(shortEst !== null);
    assert.ok(longEst !== null);
    assert.equal(shortEst.min % 5, 0);
    assert.equal(shortEst.max % 5, 0);
    assert.ok(shortEst.min >= 10 && shortEst.max >= shortEst.min + 5);
    assert.ok(longEst.min > shortEst.max);
  });

  it('reduces estimated duration when exercises share rest as a superset', () => {
    const exA = makeExercise({ id: 'a', sets: makeSets(60, 10, false, 4), restTimerConfig: 120 });
    const exB = makeExercise({ id: 'b', sets: makeSets(40, 10, false, 4), restTimerConfig: 120 });
    const exC = makeExercise({ id: 'c', sets: makeSets(20, 12, false, 4), restTimerConfig: 120 });
    const exD = makeExercise({ id: 'd', sets: makeSets(15, 12, false, 4), restTimerConfig: 120 });

    const ungrouped = estimateWorkoutDurationMinutes({
      id: 'u',
      name: 'Ungrouped',
      order: 0,
      exercises: [exA, exB, exC, exD],
    });
    const grouped = estimateWorkoutDurationMinutes({
      id: 'g',
      name: 'Grouped',
      order: 0,
      exercises: [
        { ...exA, supersetId: 's1' },
        { ...exB, supersetId: 's1' },
        { ...exC, supersetId: 's2' },
        { ...exD, supersetId: 's2' },
      ],
    });

    assert.ok(ungrouped && grouped);
    assert.ok(grouped.min < ungrouped.min);
  });
});

describe('detectSessionPRs', () => {
  it('sums only completed sets and detects weight PRs and 1RM PRs independently', () => {
    const exercises: Exercise[] = [
      makeExercise({
        id: 'bench',
        name: 'Bench Press',
        sets: [
          { id: '1', weight: 100, reps: 5, completed: true },
          { id: '2', weight: 105, reps: 3, completed: true }, // Weight PR (105 > 100), e1RM 115.5 < 116.7
          { id: '3', weight: 110, reps: 1, completed: false },
        ],
        history: [{ sessionId: 'prev', date: 1000, sets: makeSets(100, 5, true, 3) }],
      }),
      makeExercise({
        id: 'squat',
        name: 'Barbell Squat',
        sets: [{ id: '4', weight: 100, reps: 8, completed: true }], // e1RM PR 126.7 > 116.7 without weight PR
        history: [{ sessionId: 'prev', date: 1000, sets: makeSets(100, 5, true, 3) }],
      }),
      makeExercise({
        id: 'row',
        name: 'Barbell Row',
        sets: [{ id: '5', weight: 80, reps: 8, completed: true }],
        history: [{ sessionId: 'prev', date: 1000, sets: makeSets(90, 8, true, 3) }],
      }),
    ];

    const { totalVolume, detectedPRs } = detectSessionPRs(exercises);

    assert.equal(totalVolume, 100 * 5 + 105 * 3 + 100 * 8 + 80 * 8);
    assert.deepEqual(detectedPRs, [
      {
        exerciseId: 'bench',
        exerciseName: 'Bench Press',
        type: 'weight',
        value: 105,
        previousValue: 100,
      },
      {
        exerciseId: 'squat',
        exerciseName: 'Barbell Squat',
        type: '1rm',
        value: 126.7,
        previousValue: 116.7,
      },
    ]);
  });

  it('excludes warmup sets from totalVolume and weight/1RM PRs while counting drop and failure sets', () => {
    const exercises: Exercise[] = [
      makeExercise({
        id: 'deadlift',
        name: 'Deadlift',
        sets: [
          { id: 'w1', weight: 200, reps: 5, completed: true, setType: 'warmup' },
          { id: 'f1', weight: 150, reps: 5, completed: true, setType: 'failure' },
          { id: 'd1', weight: 120, reps: 8, completed: true, setType: 'drop' },
        ],
        history: [
          {
            sessionId: 'prev',
            date: 1000,
            sets: [
              { id: 'hw1', weight: 220, reps: 3, completed: true, setType: 'warmup' },
              { id: 'hw2', weight: 140, reps: 5, completed: true },
            ],
          },
        ],
      }),
    ];

    const { totalVolume, detectedPRs } = detectSessionPRs(exercises);

    assert.equal(totalVolume, 150 * 5 + 120 * 8);
    assert.deepEqual(detectedPRs, [
      {
        exerciseId: 'deadlift',
        exerciseName: 'Deadlift',
        type: 'weight',
        value: 150,
        previousValue: 140,
      },
      {
        exerciseId: 'deadlift',
        exerciseName: 'Deadlift',
        type: '1rm',
        value: 175,
        previousValue: 163.3,
      },
    ]);
  });

  it('excludes timed and assisted exercises from volume and detects duration PRs', () => {
    const exercises: Exercise[] = [
      makeExercise({
        id: 'plank',
        name: 'Plank',
        trackingMode: 'timed',
        sets: [{ id: 'p1', weight: 20, reps: 1, duration: 60, completed: true }],
        history: [
          {
            sessionId: 'prev',
            date: 1000,
            sets: [{ id: 'hp1', weight: 20, reps: 1, duration: 45, completed: true }],
          },
        ],
      }),
      makeExercise({
        id: 'assist',
        name: 'Assisted Dip',
        trackingMode: 'assisted_reps',
        sets: [{ id: 'a1', weight: 25, reps: 12, completed: true }],
        history: [
          {
            sessionId: 'prev',
            date: 1000,
            sets: [{ id: 'ha1', weight: 30, reps: 10, completed: true }],
          },
        ],
      }),
    ];

    const { totalVolume, detectedPRs } = detectSessionPRs(exercises);
    assert.equal(totalVolume, 0);
    assert.deepEqual(detectedPRs, [
      {
        exerciseId: 'plank',
        exerciseName: 'Plank',
        type: 'duration',
        value: 60,
        previousValue: 45,
      },
      {
        exerciseId: 'assist',
        exerciseName: 'Assisted Dip',
        type: 'reps',
        value: 12,
        previousValue: 10,
      },
    ]);
  });
});

describe('computeOverloadSpikePercent', () => {
  it('returns 0 when no prior sessions exist and averages top 3 most recent sessions', () => {
    assert.equal(computeOverloadSpikePercent(5000, []), 0);

    const sessions: WorkoutSession[] = [
      { id: 'old', programId: 'p', dayId: 'd', date: 1000, totalVolume: 1000, PRs: [], duration: 60, exercisesSnapshot: [] },
      { id: 'r1', programId: 'p', dayId: 'd', date: 2000, totalVolume: 4000, PRs: [], duration: 60, exercisesSnapshot: [] },
      { id: 'r2', programId: 'p', dayId: 'd', date: 3000, totalVolume: 4000, PRs: [], duration: 60, exercisesSnapshot: [] },
      { id: 'r3', programId: 'p', dayId: 'd', date: 4000, totalVolume: 4000, PRs: [], duration: 60, exercisesSnapshot: [] },
    ];

    // Most recent 3 average = 4000; 5200 is +30%
    assert.equal(computeOverloadSpikePercent(5200, sessions), 30);
  });
});

describe('Smart Coach v2 — Double Progression, Context & Live Autoregulation', () => {
  it('scales increments by lift class and unit (Barbell Squat +5kg/+10lbs, DB +1kg/+2kg)', () => {
    assert.equal(classifyLiftForProgression('Barbell Back Squat'), 'compound_lower');
    assert.equal(classifyLiftForProgression('Dumbbell Bicep Curl'), 'dumbbell_isolation');
    assert.equal(classifyLiftForProgression('Barbell Flat Standard Bench Press'), 'compound_upper');

    assert.equal(computeSmartWeightIncrement('Barbell Back Squat', BASE_SETTINGS, 120), 5);
    assert.equal(
      computeSmartWeightIncrement('Barbell Back Squat', { ...BASE_SETTINGS, weightUnit: 'lbs' }, 225),
      10,
    );
    assert.equal(computeSmartWeightIncrement('Dumbbell Lateral Raise', BASE_SETTINGS, 10), 1);
    assert.equal(computeSmartWeightIncrement('Dumbbell Incline Press', BASE_SETTINGS, 30), 2);
  });

  it('uses double progression for dumbbell/isolation lifts (climb reps -> 12, then bump weight & reset)', () => {
    const curlClimbing = makeExercise({
      name: 'Dumbbell Bicep Curl',
      sets: makeSets(14, 10, false, 2),
      history: [
        { sessionId: 's1', date: 1000, sets: makeSets(14, 10, true, 2) },
        { sessionId: 's2', date: 2000, sets: makeSets(14, 10, true, 2) },
      ],
    });
    const climbEval = evaluateExerciseCoach(curlClimbing, false, BASE_SETTINGS);
    const climbSets = computeSmartSets(curlClimbing, false, BASE_SETTINGS);
    assert.equal(climbEval.progressionKind, 'double_reps');
    assert.deepEqual(climbSets.map((s) => s.weight), [14, 14]);
    assert.deepEqual(climbSets.map((s) => s.reps), [11, 11]);

    const curlTop = makeExercise({
      name: 'Dumbbell Bicep Curl',
      sets: makeSets(14, 12, false, 2),
      history: [
        { sessionId: 's1', date: 1000, sets: makeSets(14, 12, true, 2) },
        { sessionId: 's2', date: 2000, sets: makeSets(14, 12, true, 2) },
      ],
    });
    const topEval = evaluateExerciseCoach(curlTop, false, BASE_SETTINGS);
    const topSets = computeSmartSets(curlTop, false, BASE_SETTINGS);
    assert.equal(topEval.progressionKind, 'double_weight_reset');
    assert.deepEqual(topSets.map((s) => s.weight), [15, 15]);
    assert.deepEqual(topSets.map((s) => s.reps), [8, 8]);
  });

  it('triggers layoff welcome-back ramp, RPE <= 7 fast-track, and fatigued muscle hold', () => {
    const now = 1_750_000_000_000;
    const day = 86_400_000;

    const layoffEx = makeExercise({
      name: 'Barbell Deadlift',
      sets: makeSets(180, 5, false, 2),
      history: [{ sessionId: 's1', date: now - 28 * day, sets: makeSets(180, 5, true, 2) }],
    });
    const layoffEval = evaluateExerciseCoach(layoffEx, false, BASE_SETTINGS, { now });
    assert.equal(layoffEval.status, 'layoff_ramp');
    assert.equal(layoffEval.deloadReductionPct, 10);
    assert.deepEqual(
      computeSmartSets(layoffEx, false, BASE_SETTINGS, { now }).map((s) => s.weight),
      [162, 162],
    );

    const easySingle = makeExercise({
      name: 'Barbell Back Squat',
      sets: makeSets(120, 5, false, 2),
      history: [
        {
          sessionId: 's1',
          date: now - 3 * day,
          sets: [
            { id: '1', weight: 120, reps: 5, completed: true, rpe: 6.5 },
            { id: '2', weight: 120, reps: 5, completed: true, rpe: 7.0 },
          ],
        },
      ],
    });
    const fastEval = evaluateExerciseCoach(easySingle, false, BASE_SETTINGS, { now });
    assert.equal(fastEval.status, 'overload');
    assert.equal(fastEval.fastTracked, true);
    assert.equal(fastEval.weightModifier, 5);

    const fatiguedHold = evaluateExerciseCoach(easySingle, false, BASE_SETTINGS, {
      now,
      muscleReadiness: {
        muscle: 'Legs',
        color: '#22c55e',
        directSets: 14,
        effectiveSets: 14,
        weeklyVolume: 4000,
        minTarget: 10,
        maxTarget: 20,
        volumeZone: 'optimal',
        lastTrainedAt: now - day,
        hoursSinceTrained: 24,
        neededRecoveryHours: 72,
        recoveryPercent: 35,
        readiness: 'fatigued',
      },
    });
    assert.equal(fatiguedHold.status, 'fatigue_hold');
  });

  it('generates live set-by-set autoregulation nudges (-5% high RPE, +5% low RPE)', () => {
    const hardEx = makeExercise({
      name: 'Barbell Flat Standard Bench Press',
      sets: [
        { id: 's1', weight: 100, reps: 5, completed: true, rpe: 9.5 },
        { id: 's2', weight: 100, reps: 5, completed: false },
      ],
    });
    const dropNudge = evaluateLiveSetAutoregulation(hardEx, BASE_SETTINGS);
    assert.ok(dropNudge);
    assert.equal(dropNudge.direction, 'drop');
    assert.equal(dropNudge.suggestedWeight, 95);

    const easyEx = makeExercise({
      name: 'Barbell Back Squat',
      sets: [
        { id: 's1', weight: 100, reps: 5, completed: true, rpe: 6.5 },
        { id: 's2', weight: 100, reps: 5, completed: false },
      ],
    });
    const bumpNudge = evaluateLiveSetAutoregulation(easyEx, BASE_SETTINGS);
    assert.ok(bumpNudge);
    assert.equal(bumpNudge.direction, 'bump');
    assert.equal(bumpNudge.suggestedWeight, 105);
  });

  it('bases live autoregulation on completed set weight with monotonicity guards and RIR labels', () => {
    const staleNextEx = makeExercise({
      name: 'Barbell Overhead Press',
      sets: [
        { id: 's1', weight: 35, reps: 8, completed: true, rpe: 9 },
        { id: 's2', weight: 31.5, reps: 4, completed: false },
      ],
    });
    const staleNudge = evaluateLiveSetAutoregulation(staleNextEx, BASE_SETTINGS);
    assert.ok(staleNudge);
    assert.equal(staleNudge.direction, 'bump');
    assert.equal(staleNudge.suggestedWeight, 37);
    assert.match(staleNudge.reason, /35kg/);

    const rampUpEx = makeExercise({
      name: 'Barbell Back Squat',
      sets: [
        { id: 's1', weight: 80, reps: 10, completed: true, rpe: 6.5 },
        { id: 's2', weight: 100, reps: 6, completed: false },
      ],
    });
    assert.equal(evaluateLiveSetAutoregulation(rampUpEx, BASE_SETTINGS), null);

    const backOffEx = makeExercise({
      name: 'Barbell Back Squat',
      sets: [
        { id: 's1', weight: 100, reps: 5, completed: true, rpe: 9.5 },
        { id: 's2', weight: 85, reps: 8, completed: false },
      ],
    });
    assert.equal(evaluateLiveSetAutoregulation(backOffEx, BASE_SETTINGS), null);

    const rirSettings = { ...BASE_SETTINGS, effortScale: 'rir' as const };
    const hardEx = makeExercise({
      name: 'Barbell Flat Standard Bench Press',
      sets: [
        { id: 's1', weight: 100, reps: 5, completed: true, rpe: 9.5 },
        { id: 's2', weight: 100, reps: 5, completed: false },
      ],
    });
    const rirDrop = evaluateLiveSetAutoregulation(hardEx, rirSettings);
    assert.ok(rirDrop);
    assert.match(rirDrop.reason, /RIR 0\.5/);

    const easyEx = makeExercise({
      name: 'Barbell Back Squat',
      sets: [
        { id: 's1', weight: 100, reps: 5, completed: true, rpe: 6.5 },
        { id: 's2', weight: 100, reps: 5, completed: false },
      ],
    });
    const rirBump = evaluateLiveSetAutoregulation(easyEx, rirSettings);
    assert.ok(rirBump);
    assert.match(rirBump.reason, /RIR 3\.5/);
  });

  it('builds a post-workout Smart Coach Debrief projecting next-session targets', () => {
    const session: WorkoutSession = {
      id: 'sess-debrief',
      programId: 'p1',
      dayId: 'd1',
      date: 1_750_000_000_000,
      totalVolume: 3000,
      PRs: [],
      duration: 2400,
      exercisesSnapshot: [
        makeExercise({
          id: 'ex-sq',
          name: 'Barbell Back Squat',
          sets: [{ id: 'a1', weight: 140, reps: 5, completed: true, rpe: 6.5 }],
          history: [],
        }),
        makeExercise({
          id: 'ex-ohp',
          name: 'Overhead Press',
          sets: [{ id: 'b1', weight: 60, reps: 4, completed: false, rpe: 9.5 }],
          history: [],
        }),
      ],
    };

    const debrief = buildPostWorkoutCoachDebrief(session, BASE_SETTINGS);
    assert.equal(debrief.avgSessionRpe, 6.5);
    assert.equal(debrief.overloadReady.length, 1);
    assert.equal(debrief.overloadReady[0].nextTargetSummary, '145 kg × 5');
    assert.equal(debrief.deloadOrRetry.length, 1);
  });

  it('classifies heavy DB/cable compounds as compound lifts, validates reps, tolerates extra bonus sets & applies readiness hold', () => {
    assert.equal(classifyLiftForProgression('Dumbbell Bench Press'), 'compound_upper');
    assert.equal(classifyLiftForProgression('Dumbbell Incline Press'), 'compound_upper');
    assert.equal(classifyLiftForProgression('Dumbbell Row'), 'compound_upper');
    assert.equal(classifyLiftForProgression('Dumbbell Romanian Deadlift'), 'compound_lower');
    assert.equal(classifyLiftForProgression('Dumbbell Lateral Raise'), 'dumbbell_isolation');
    assert.equal(classifyLiftForProgression('Cable Row'), 'compound_upper');
    assert.equal(classifyLiftForProgression('Cable Tricep Pushdown'), 'dumbbell_isolation');

    // Rep miss even when marked completed -> retry (not overload)
    const repMiss = makeExercise({
      name: 'Barbell Flat Standard Bench Press',
      sets: makeSets(80, 8, false, 3),
      history: [
        { sessionId: 'h1', date: 1000, sets: makeSets(80, 8, true, 3) },
        { sessionId: 'h2', date: 2000, sets: makeSets(80, 4, true, 3) },
      ],
    });
    assert.equal(evaluateExerciseCoach(repMiss, false, BASE_SETTINGS).status, 'retry');

    // Trailing unchecked 4th bonus set does NOT fail when all 3 planned sets met target
    const bonusSet = makeExercise({
      name: 'Barbell Flat Standard Bench Press',
      sets: makeSets(80, 8, false, 3),
      history: [
        { sessionId: 'h1', date: 1000, sets: makeSets(80, 8, true, 3) },
        {
          sessionId: 'h2',
          date: 2000,
          sets: [
            ...makeSets(80, 8, true, 3),
            { id: 'bonus', weight: 80, reps: 8, completed: false },
          ],
        },
      ],
    });
    assert.equal(evaluateExerciseCoach(bonusSet, false, BASE_SETTINGS).status, 'overload');

    // Low daily readiness (< 40) triggers fatigue hold
    const lowReadinessEval = evaluateExerciseCoach(bonusSet, false, BASE_SETTINGS, {
      todayReadinessScore: 32,
    });
    assert.equal(lowReadinessEval.status, 'fatigue_hold');
    assert.match(lowReadinessEval.rationale, /32\/100/);

    // lbs unit scaling for assisted_reps and weighted bodyweight_reps
    const lbsSettings = { ...BASE_SETTINGS, weightUnit: 'lbs' as const };
    const assistLbs = makeExercise({
      name: 'Assisted Pull-Up',
      trackingMode: 'assisted_reps',
      sets: makeSets(60, 8, false, 2),
      history: [
        { sessionId: 'a1', date: 1000, sets: makeSets(60, 8, true, 2) },
        { sessionId: 'a2', date: 2000, sets: makeSets(60, 8, true, 2) },
      ],
    });
    assert.equal(evaluateExerciseCoach(assistLbs, false, lbsSettings).weightModifier, -5);
  });

  it('rounds loads to barbell plates and dumbbell steps, calibrates back-off sets, and guards ascending pyramids', () => {
    const plateSettings: AppSettings = {
      ...BASE_SETTINGS,
      barbellWeight: 20,
      availablePlates: [25, 20, 15, 10, 5, 2.5, 1.25],
    };
    assert.equal(roundSmartLoad(36.75, 'Barbell Overhead Press', plateSettings), 37.5);
    assert.equal(roundSmartLoad(31.5, 'Barbell Bench Press', plateSettings), 32.5);
    assert.equal(roundSmartLoad(17.1, 'Dumbbell Curl', plateSettings), 18);

    // Top-set + back-off calibration (-12% of completed top set)
    const topSetEx = makeExercise({
      name: 'Barbell Back Squat',
      sets: [
        { id: 't1', weight: 100, reps: 5, completed: true, rpe: 8 },
        { id: 'b1', weight: 80, reps: 8, completed: false },
        { id: 'b2', weight: 80, reps: 8, completed: false },
      ],
    });
    assert.equal(detectTopSetBackoffPattern(topSetEx.sets), true);
    const backoffNudge = evaluateLiveSetAutoregulation(topSetEx, plateSettings);
    assert.ok(backoffNudge);
    assert.equal(backoffNudge.kind, 'backoff');
    assert.equal(backoffNudge.suggestedWeight, 87.5);
    assert.deepEqual(backoffNudge.remainingPendingSetIds, ['b1', 'b2']);

    // Ascending pyramid transition should NOT fire false rep-extra bump
    const pyramidEx = makeExercise({
      name: 'Barbell Flat Standard Bench Press',
      sets: [
        { id: 'p1', weight: 60, reps: 10, completed: true, rpe: 7.5 },
        { id: 'p2', weight: 80, reps: 5, completed: false },
      ],
    });
    assert.equal(evaluateLiveSetAutoregulation(pyramidEx, plateSettings), null);

    // Live coach target reflects prescribed overload even after editing Set 1 weight
    const editedEx = makeExercise({
      name: 'Barbell Flat Standard Bench Press',
      sets: [
        { id: 'e1', weight: 99, reps: 8, completed: false },
        { id: 'e2', weight: 80, reps: 8, completed: false },
      ],
      history: [
        { sessionId: 'h1', date: 1000, sets: makeSets(80, 8, true, 2) },
        { sessionId: 'h2', date: 2000, sets: makeSets(80, 8, true, 2) },
      ],
    });
    const evalRes = evaluateExerciseCoach(editedEx, false, BASE_SETTINGS);
    assert.equal(evalRes.status, 'overload');
    assert.equal(evalRes.targetWeight, 82.5);
  });

  it('snaps coach progression to active gym stack and pivots to +reps at gym ceiling', () => {
    const gymSettings: AppSettings = {
      ...BASE_SETTINGS,
      gyms: [
        {
          id: 'g-hotel',
          name: 'Hotel Gym',
          equipmentPreset: 'dumbbells_only',
          barbellWeight: 20,
          availablePlates: [20, 10, 5, 2.5],
          dumbbellRange: { min: 2, max: 24, step: 2 },
          cableRange: { min: 2.5, max: 50, step: 2.5, addOnStep: 0 },
          machineRange: { min: 5, max: 80, step: 5, addOnStep: 0 },
        },
      ],
      activeGymId: 'g-hotel',
    };

    // Pin machine jumps by real 5 kg stack step instead of generic 2.5 kg
    const machEx = makeExercise({
      name: 'Leg Extension',
      sets: makeSets(40, 12, false),
      history: [
        { sessionId: 'm1', date: 1000, sets: makeSets(40, 12, true, 2) },
        { sessionId: 'm2', date: 2000, sets: makeSets(40, 12, true, 2) },
      ],
    });
    const machEval = evaluateExerciseCoach(machEx, false, gymSettings);
    assert.equal(machEval.status, 'overload');
    assert.equal(machEval.targetWeight, 45);

    // Dumbbell Bench Press at Hotel Gym ceiling (24 kg) pivots to +1 rep
    const maxDbEx = makeExercise({
      name: 'Dumbbell Bench Press',
      sets: makeSets(24, 10, false),
      history: [
        { sessionId: 'd1', date: 1000, sets: makeSets(24, 10, true, 2) },
        { sessionId: 'd2', date: 2000, sets: makeSets(24, 10, true, 2) },
      ],
    });
    const maxDbEval = evaluateExerciseCoach(maxDbEx, false, gymSettings);
    assert.equal(maxDbEval.status, 'overload');
    assert.equal(maxDbEval.progressionKind, 'double_reps');
    assert.equal(maxDbEval.targetWeight, 24);
    assert.equal(maxDbEval.targetReps, 11);
    assert.match(maxDbEval.rationale, /Hotel Gym max/i);

    // Live autoregulation skips upward bump when already at gym max
    const atMaxLive = makeExercise({
      name: 'Dumbbell Bench Press',
      sets: [
        { id: 'x1', weight: 24, reps: 12, completed: true, rpe: 6 },
        { id: 'x2', weight: 24, reps: 8, completed: false },
      ],
    });
    assert.equal(evaluateLiveSetAutoregulation(atMaxLive, gymSettings), null);
  });

  it('progresses each custom dumbbell set to the next weight across a split rack', () => {
    const gymSettings: AppSettings = {
      ...BASE_SETTINGS,
      gyms: [{
        id: 'g-split',
        name: 'Split Rack',
        equipmentPreset: 'home_gym',
        barbellWeight: 20,
        availablePlates: [10, 5],
        dumbbellRange: { min: 2, max: 20, step: 4, splitBelow: 8, lightStep: 1 },
        cableRange: { min: 5, max: 50, step: 5 },
        machineRange: { min: 5, max: 50, step: 5 },
      }],
    };
    const sets = [
      { id: 'top', weight: 8, reps: 8, completed: true },
      { id: 'backoff', weight: 6, reps: 8, completed: true },
    ];
    const press = makeExercise({
      name: 'High Incline Press',
      equipment: 'Dumbbell',
      sets: sets.map((set) => ({ ...set, completed: false })),
      history: [{ sessionId: 'a', date: 1000, sets }, { sessionId: 'b', date: 2000, sets }],
    });

    assert.equal(evaluateExerciseCoach(press, false, gymSettings).targetWeight, 12);
    assert.deepEqual(computeSmartSets(press, false, gymSettings).map((set) => set.weight), [12, 7]);
    assert.equal(evaluateLiveSetAutoregulation({
      ...press,
      sets: [
        { ...sets[0], rpe: 6 },
        { ...sets[1], weight: 8, completed: false },
      ],
    }, gymSettings), null);
  });

  it('uses the next smaller assistance on a stack and progresses reps at its lightest setting', () => {
    const gymSettings: AppSettings = {
      ...BASE_SETTINGS,
      gyms: [{
        id: 'g-stack',
        name: 'Stack Gym',
        equipmentPreset: 'full_gym',
        barbellWeight: 20,
        availablePlates: [10, 5],
        dumbbellRange: { min: 2, max: 20, step: 2 },
        cableRange: { min: 5, max: 50, step: 5 },
        machineRange: { min: 5, max: 80, step: 5, addOnStep: 1.25 },
      }],
    };
    const assistedExercise = (weight: number) => makeExercise({
      name: 'Assisted Pull-Up',
      trackingMode: 'assisted_reps',
      sets: makeSets(weight, 4, false, 2),
      history: [
        { sessionId: 'a', date: 1000, sets: makeSets(weight, 4, true, 2) },
        { sessionId: 'b', date: 2000, sets: makeSets(weight, 4, true, 2) },
      ],
    });

    assert.deepEqual(
      computeSmartSets(assistedExercise(10), false, gymSettings).map((set) => set.weight),
      [6.25, 6.25],
    );
    const minimum = assistedExercise(5);
    const evaluation = evaluateExerciseCoach(minimum, false, gymSettings);
    assert.equal(evaluation.progressionKind, 'double_reps');
    assert.equal(evaluation.targetWeight, 5);
    assert.equal(evaluation.targetReps, 5);
    assert.deepEqual(computeSmartSets(minimum, false, gymSettings).map((set) => set.reps), [5, 5]);
  });
});
