import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateExerciseJointRisk, pickJointSafeSwaps } from './jointGuard.ts';
import type { CatalogExerciseItem } from './customExercises.ts';

describe('jointGuard', () => {
  it('returns null when no joints are flagged', () => {
    assert.equal(evaluateExerciseJointRisk('Barbell Flat Standard Bench Press', []), null);
    assert.equal(evaluateExerciseJointRisk('Barbell Back Squat', undefined), null);
  });

  it('flags shoulder-demanding presses while allowing neutral/landmine alternatives', () => {
    const benchRisk = evaluateExerciseJointRisk('Barbell Flat Standard Bench Press', ['shoulder']);
    assert.equal(benchRisk?.joint, 'shoulder');

    const floorPress = evaluateExerciseJointRisk('Dumbbell Floor Press', ['shoulder']);
    assert.equal(floorPress, null);

    const landmine = evaluateExerciseJointRisk('Single Arm Landmine Press', ['shoulder']);
    assert.equal(landmine, null);
  });

  it('flags lumbar shear movements on lower_back guard while sparing chest-supported rows', () => {
    const bbRowRisk = evaluateExerciseJointRisk('Barbell Pendlay Row', ['lower_back']);
    assert.equal(bbRowRisk?.joint, 'lower_back');

    const chestSupported = evaluateExerciseJointRisk('Chest-Supported Dumbbell Row', ['lower_back']);
    assert.equal(chestSupported, null);
  });

  it('picks safe catalog swaps matching primary muscle and excluding flagged joints', () => {
    const catalog: CatalogExerciseItem[] = [
      { name: 'Barbell Flat Standard Bench Press', primaryMuscle: 'Mid Chest', secondaryMuscles: ['Triceps'], muscleGroups: ['Mid Chest', 'Triceps'] },
      { name: 'Dumbbell Floor Press', primaryMuscle: 'Mid Chest', secondaryMuscles: ['Triceps'], muscleGroups: ['Mid Chest', 'Triceps'] },
      { name: 'Barbell Incline Bench Press', primaryMuscle: 'Upper Chest', secondaryMuscles: ['Triceps'], muscleGroups: ['Upper Chest', 'Triceps'] },
      { name: 'Single Arm Landmine Press', primaryMuscle: 'Mid Chest', secondaryMuscles: ['Front Delt'], muscleGroups: ['Mid Chest', 'Front Delt'] },
    ];

    const swaps = pickJointSafeSwaps(
      'Barbell Flat Standard Bench Press',
      'Mid Chest',
      ['shoulder'],
      catalog,
      3,
    );
    assert.ok(swaps.some((s) => s.name === 'Dumbbell Floor Press'));
    assert.ok(swaps.some((s) => s.name === 'Single Arm Landmine Press'));
    assert.ok(!swaps.some((s) => s.name === 'Barbell Incline Bench Press'));

    const fallbackSwaps = pickJointSafeSwaps(
      'Barbell Flat Standard Bench Press',
      '',
      ['shoulder'],
      catalog,
      3,
    );
    assert.ok(fallbackSwaps.some((s) => s.name === 'Dumbbell Floor Press'));
  });
});
