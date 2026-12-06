import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkoutSession } from '../types/index.ts';
import { buildRepeatedSessionExercises } from './repeatSession.ts';

describe('repeatSession', () => {
  it('clones snapshot with fresh IDs, uncompleted sets, and preserved superset pairing', () => {
    const past: WorkoutSession = {
      id: 'sess-1',
      programId: 'prog-1',
      dayId: 'day-1',
      workoutName: 'Push Day',
      date: Date.now() - 86_400_000,
      duration: 2400,
      totalVolume: 3000,
      PRs: [],
      exercisesSnapshot: [
        {
          id: 'ex-old-1',
          name: 'Barbell Bench Press',
          muscleGroup: ['Mid Chest'],
          primaryMuscle: 'Mid Chest',
          secondaryMuscles: ['Triceps'],
          notes: 'Paused',
          supersetId: 'sup-old',
          restTimerConfig: 120,
          lastUpdated: 1000,
          history: [],
          sets: [
            { id: 's-1', weight: 80, reps: 8, completed: true, rpe: 8 },
            { id: 's-2', weight: 80, reps: 8, completed: true, setType: 'drop' },
          ],
        },
        {
          id: 'ex-old-2',
          name: 'Cable Fly',
          muscleGroup: ['Mid Chest'],
          primaryMuscle: 'Mid Chest',
          secondaryMuscles: [],
          notes: '',
          supersetId: 'sup-old',
          restTimerConfig: 90,
          lastUpdated: 1000,
          history: [],
          sets: [{ id: 's-3', weight: 15, reps: 12, completed: true }],
        },
      ],
    };

    const repeated = buildRepeatedSessionExercises(past, [past]);
    assert.equal(repeated.length, 2);
    assert.notEqual(repeated[0].id, 'ex-old-1');
    assert.notEqual(repeated[0].sets[0].id, 's-1');
    assert.equal(repeated[0].sets[0].completed, false);
    assert.equal(repeated[0].sets[0].weight, 80);
    assert.equal(repeated[0].sets[1].setType, 'drop');
    assert.ok(repeated[0].supersetId);
    assert.equal(repeated[0].supersetId, repeated[1].supersetId);
    assert.notEqual(repeated[0].supersetId, 'sup-old');
    assert.equal(repeated[0].history.length, 1);
  });

  it('returns empty array for sessions with empty snapshot', () => {
    const empty: WorkoutSession = {
      id: 'sess-empty',
      programId: 'freestyle',
      dayId: 'freestyle',
      date: Date.now(),
      duration: 600,
      totalVolume: 0,
      PRs: [],
      exercisesSnapshot: [],
    };
    assert.deepEqual(buildRepeatedSessionExercises(empty, []), []);
  });
});
