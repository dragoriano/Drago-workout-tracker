import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Exercise, WorkoutProgram } from '../types/index.ts';
import { buildEditedExerciseSets, restoreLegacyGeneratedHold } from './programPrescription.ts';
import { computeSmartSets } from './workoutCoach.ts';

const ORIGINAL: Exercise = {
  id: 'plank', name: 'Plank', trackingMode: 'timed', notes: '', restTimerConfig: 90,
  history: [], lastUpdated: 1234,
  sets: [{ id: 'first', duration: 20, weight: 0, reps: 0, setType: 'working', completed: false }],
};

const PLAN: Pick<WorkoutProgram, 'createdAt' | 'experienceLevel' | 'equipmentProfile'> = {
  createdAt: ORIGINAL.lastUpdated, experienceLevel: 'beginner', equipmentProfile: 'full_gym',
};

describe('program prescriptions', () => {
  it('recovers an untouched legacy generated hold without re-marking logged or unrelated holds', () => {
    const legacy = restoreLegacyGeneratedHold(PLAN, ORIGINAL);
    assert.equal(legacy.generatedTimedTarget, true);
    assert.equal(computeSmartSets(legacy, false, null)[0].duration, 20);
    const completed = { ...ORIGINAL, sets: [{ ...ORIGINAL.sets[0], completed: true }] };
    assert.equal(restoreLegacyGeneratedHold(PLAN, completed), completed);
    const logged = { ...ORIGINAL, history: [{ sessionId: 'logged', date: 1235, sets: completed.sets }] };
    assert.equal(restoreLegacyGeneratedHold(PLAN, logged), logged);
    const custom = { ...ORIGINAL, name: 'Custom Plank' };
    assert.equal(restoreLegacyGeneratedHold(PLAN, custom), custom);
    assert.equal(restoreLegacyGeneratedHold({ ...PLAN, equipmentProfile: undefined }, ORIGINAL), ORIGINAL);
  });

  it('keeps different authored durations and set types when the duration input is untouched', () => {
    const exercise: Exercise = {
      ...ORIGINAL, generatedTimedTarget: true,
      sets: [...ORIGINAL.sets, { ...ORIGINAL.sets[0], id: 'second', duration: 10, setType: 'drop' }],
    };
    const unchanged = buildEditedExerciseSets(exercise, { count: 2, duration: 20, reps: 1, mode: 'timed' }, () => 'new');
    assert.deepEqual(unchanged.sets, exercise.sets);
    assert.equal(unchanged.generatedTimedTarget, true);
    const edited = buildEditedExerciseSets(exercise, { count: 2, duration: 45, reps: 1, mode: 'timed' }, () => 'new');
    assert.deepEqual(edited.sets.map(({ id, duration, setType }) => [id, duration, setType]), [
      ['first', 45, 'working'], ['second', 45, 'drop'],
    ]);
    assert.equal(edited.generatedTimedTarget, true);
  });
});
