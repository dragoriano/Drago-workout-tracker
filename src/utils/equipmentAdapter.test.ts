import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Exercise } from '../types/index.ts';
import type { CatalogExerciseItem } from './customExercises.ts';
import {
  findEquipmentMismatches,
  isExerciseCompatibleWithProfile,
} from './equipmentAdapter.ts';

describe('equipmentAdapter', () => {
  it('uses custom equipment and never replaces a lift with logged sets', () => {
    const lift: Exercise = {
      id: 'press', name: 'Dumbbell press alternative', equipment: 'Cable',
      notes: '', history: [], restTimerConfig: 90, lastUpdated: 1000,
      sets: [{ id: 's1', weight: 25, reps: 8, completed: false }],
    };
    const started = { ...lift, id: 'logged', sets: [{ ...lift.sets[0], completed: true }, ...lift.sets] };
    const mismatches = findEquipmentMismatches([lift, started], 'dumbbells_only', []);
    assert.deepEqual(mismatches.map(m => m.exercise.id), ['press']);
    assert.equal(mismatches[0].detectedEquipment, 'Cable');
  });

  it('evaluates exercise compatibility per gym profile', () => {
    assert.equal(isExerciseCompatibleWithProfile('Cable Fly', 'dumbbells_only'), false);
    assert.equal(isExerciseCompatibleWithProfile('Dumbbell Floor Press', 'dumbbells_only'), true);
    assert.equal(isExerciseCompatibleWithProfile('Push-Up', 'calisthenics'), true);
    assert.equal(isExerciseCompatibleWithProfile('Barbell Back Squat', 'home_gym'), true);
  });

  it('finds mismatches and suggests joint-safe compatible swaps', () => {
    const exercises: Exercise[] = [
      {
        id: 'ex1',
        name: 'Cable Lat Pulldown',
        muscleGroup: ['Lats'],
        primaryMuscle: 'Lats',
        secondaryMuscles: ['Biceps'],
        notes: '',
        sets: [],
        history: [],
        restTimerConfig: 90,
        lastUpdated: 1000,
      },
      {
        id: 'ex2',
        name: 'Australian Pull-Up',
        muscleGroup: ['Upper Back'],
        primaryMuscle: 'Upper Back',
        secondaryMuscles: ['Biceps'],
        notes: '',
        sets: [],
        history: [],
        restTimerConfig: 90,
        lastUpdated: 1000,
      },
    ];

    const catalog: CatalogExerciseItem[] = [
      { name: 'Pull-Up', primaryMuscle: 'Lats', secondaryMuscles: ['Biceps'], muscleGroups: ['Lats', 'Biceps'], equipment: 'Bodyweight' },
      { name: 'Chin-Up', primaryMuscle: 'Lats', secondaryMuscles: ['Biceps'], muscleGroups: ['Lats', 'Biceps'], equipment: 'Bodyweight' },
      { name: 'Barbell Bent-Over Row', primaryMuscle: 'Lats', secondaryMuscles: ['Biceps'], muscleGroups: ['Lats', 'Biceps'], equipment: 'Barbell' },
    ];

    const mismatches = findEquipmentMismatches(exercises, 'calisthenics', catalog);
    assert.equal(mismatches.length, 1);
    assert.equal(mismatches[0].exercise.id, 'ex1');
    assert.equal(mismatches[0].detectedEquipment, 'Cable');
    assert.ok(mismatches[0].replacement);
    assert.equal(mismatches[0].replacement?.name, 'Pull-Up');
  });
});
