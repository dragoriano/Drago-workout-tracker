import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EXERCISE_DATABASE } from '../data/exercises.ts';
import {
  computeExerciseLibraryStats,
  computeExerciseSuggestions,
  filterExerciseLibrary,
} from './exerciseLibrary.ts';
import type { WorkoutSession } from '../types/index.ts';

describe('EXERCISE_DATABASE expansion integrity', () => {
  it('contains at least 550 exercises with zero case-insensitive duplicate names and valid primaryMuscle', () => {
    assert.ok(
      EXERCISE_DATABASE.length >= 550,
      `Expected >= 550 exercises, got ${EXERCISE_DATABASE.length}`,
    );

    const seen = new Set<string>();
    for (const ex of EXERCISE_DATABASE) {
      const key = ex.name.toLowerCase().trim();
      assert.ok(!seen.has(key), `Duplicate exercise name detected: ${ex.name}`);
      seen.add(key);
      assert.ok(ex.primaryMuscle.trim().length > 0, `Missing primaryMuscle for ${ex.name}`);
      assert.ok(ex.muscleGroups.length > 0, `Missing muscleGroups for ${ex.name}`);
    }
  });
});

describe('exerciseLibrary helpers', () => {
  it('filters catalog by query, broad muscle, equipment, and custom flag', () => {
    const custom = {
      name: 'My Custom Belt Squat',
      primaryMuscle: 'Quads',
      secondaryMuscles: ['Glutes'],
      muscleGroups: ['Quads', 'Glutes'],
      isCustom: true,
      equipment: 'Machine' as const,
    };
    const merged = [custom, ...EXERCISE_DATABASE];

    const kettlebells = filterExerciseLibrary(merged, { equipment: 'Kettlebell', query: 'Goblet' });
    assert.ok(kettlebells.some((e) => e.name === 'Kettlebell Goblet Squat'));
    assert.ok(!kettlebells.some((e) => e.name === 'Dumbbell Goblet Squat'));

    const customOnly = filterExerciseLibrary(merged, { customOnly: true });
    assert.equal(customOnly.length, 1);
    assert.equal(customOnly[0].name, 'My Custom Belt Squat');
  });

  it('computes historical stats while excluding warmup sets', () => {
    const sessions: WorkoutSession[] = [
      {
        id: 's1',
        programId: 'p1',
        dayId: 'd1',
        date: 1700000000000,
        duration: 1800,
        totalVolume: 800,
        PRs: [],
        exercisesSnapshot: [
          {
            id: 'e1',
            name: 'Trap Bar Deadlift',
            muscleGroup: ['Glutes'],
            primaryMuscle: 'Glutes',
            secondaryMuscles: ['Quads'],
            notes: '',
            restTimerConfig: 120,
            lastUpdated: 1700000000000,
            history: [],
            sets: [
              { id: 'w1', weight: 180, reps: 1, completed: true, setType: 'warmup' },
              { id: 's1', weight: 140, reps: 5, completed: true, setType: 'working' },
            ],
          },
        ],
      },
    ];

    const stats = computeExerciseLibraryStats('Trap Bar Deadlift', sessions);
    assert.equal(stats.sessionCount, 1);
    assert.equal(stats.bestWeight, 140);
    assert.equal(stats.bestReps, 5);
    assert.ok(stats.bestE1rm >= 160);
  });

  it('suggests untried exercises matching equipment profile and excluding flagged joints', () => {
    const bwOnly = computeExerciseSuggestions({
      catalog: EXERCISE_DATABASE,
      sessions: [],
      equipmentProfile: 'calisthenics',
      limit: 4,
    });
    assert.equal(bwOnly.length, 4);
    assert.ok(bwOnly.every((s) => s.category === 'Bodyweight'));

    const shoulderSafe = computeExerciseSuggestions({
      catalog: EXERCISE_DATABASE,
      sessions: [],
      equipmentProfile: 'full_gym',
      flaggedJoints: ['shoulder'],
      limit: 6,
    });
    assert.ok(shoulderSafe.some((s) => s.category === 'Weight Training'));
    assert.ok(shoulderSafe.some((s) => s.category === 'Bodyweight'));
    assert.ok(!shoulderSafe.some((s) => s.item.name === 'Barbell Z-Press'));
  });
});
