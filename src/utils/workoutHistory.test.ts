import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Exercise, WorkoutSession } from '../types/index.ts';
import { compactSession, withExerciseHistory } from './workoutHistory.ts';

const press: Exercise = {
  id: 'press',
  name: 'Bench Press',
  notes: 'Pause at the bottom',
  sets: [{ id: 'set-1', weight: 120, reps: 6, completed: true, rpe: 8, formReviewId: 'review' }],
  history: [],
  restTimerConfig: 90,
  lastUpdated: 100,
  supersetId: 'superset',
};

function session(id: string, date: number, exercisesSnapshot = [press]): WorkoutSession {
  return {
    id,
    date,
    duration: 3600,
    totalVolume: 720,
    dayId: 'push',
    programId: 'program',
    weightUnit: 'lbs',
    gymId: 'gym',
    PRs: [{ exerciseId: press.id, exerciseName: press.name, type: 'weight', value: 120, previousValue: 110 }],
    exercisesSnapshot,
  };
}

describe('compactSession', () => {
  it('removes redundant history while preserving the logged sets and session metadata', () => {
    const history = [{ sessionId: 'older', date: 10, sets: press.sets }];
    const populatedExercise = { ...press, history };
    const otherExercise = { ...press, name: 'Incline Press' };
    const original = session('original', 100, [populatedExercise, otherExercise]);
    const compacted = compactSession(original);

    assert.deepEqual(compacted, { ...original, exercisesSnapshot: [press, otherExercise] });
    assert.strictEqual(compacted.PRs, original.PRs);
    assert.strictEqual(compacted.exercisesSnapshot[0].sets, populatedExercise.sets);
    assert.strictEqual(compacted.exercisesSnapshot[1], otherExercise);
    assert.strictEqual(original.exercisesSnapshot[0].history, history);
  });

  it('reuses sessions with empty exercise history', () => {
    const original = session('original', 100);
    assert.strictEqual(compactSession(original), original);
  });
});

describe('withExerciseHistory', () => {
  it('keeps named lifts separate by equipment and tracking mode while accepting legacy history', () => {
    const barbell = { ...press, equipment: 'Barbell', trackingMode: 'weight_reps' } as const;
    const history = withExerciseHistory(barbell, [
      session('legacy', 1), session('matching', 2, [barbell]),
      session('other-gear', 3, [{ ...barbell, equipment: 'Dumbbell' }]),
      session('other-mode', 4, [{ ...barbell, trackingMode: 'timed' }]),
    ]).history;
    assert.deepEqual(history.map(row => row.sessionId), ['legacy', 'matching']);
  });

  it('uses canonical sets and matches normalized names once per session in date order', () => {
    const oldPress = { ...press, name: '  bEnCh pReSs ', sets: [{ ...press.sets[0], weight: 110 }] };
    const recent = session('recent', 50);
    const old = session('old', 10, [oldPress, press]);
    const other = session('other', 20, [{ ...press, name: 'Incline Press' }]);
    const result = withExerciseHistory(press, [recent, old, other, recent]);

    assert.deepEqual(result.history, [
      { sessionId: 'old', date: 10, sets: oldPress.sets, gymId: 'gym', weightUnit: 'lbs' },
      { sessionId: 'recent', date: 50, sets: press.sets, gymId: 'gym', weightUnit: 'lbs' },
    ]);
    assert.strictEqual(result.history[0].sets, oldPress.sets);
    assert.deepEqual(press.history, []);
  });

  it('rebuilds history strictly before the selected session for historical summaries', () => {
    const earlier = session('earlier', 10);
    const current = session('current', 20);
    const sameTime = session('same-time', 20);
    const future = session('future', 30);
    const duplicateCurrent = session('current', 15);
    const result = withExerciseHistory(press, [future, earlier, current, sameTime, duplicateCurrent], current);

    assert.deepEqual(result.history, [{ sessionId: 'earlier', date: 10, sets: press.sets, gymId: 'gym', weightUnit: 'lbs' }]);
  });

  it('uses a logged duplicate when the first matching exercise was skipped', () => {
    const skipped = { ...press, sets: [{ ...press.sets[0], completed: false }] };
    const logged = { ...press, id: 'second', sets: [{ ...press.sets[0], weight: 90 }] };
    const history = withExerciseHistory(press, [session('workout', 100, [skipped, logged])]).history;
    assert.equal(history.length, 1);
    assert.strictEqual(history[0].sets, logged.sets);
  });

  it('estimates when a workout began from the logged finish time and duration', () => {
    const logged = session('logged', 1_767_225_600_000);
    assert.equal(withExerciseHistory(press, [logged]).history[0].startedAt, logged.date - 3_600_000);
  });
});
