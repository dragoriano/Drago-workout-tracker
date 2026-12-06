import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getExerciseMuscleGroups } from '../data/exercises.ts';
import type { WorkoutSession } from '../types/index.ts';
import { computeWeeklyVolumeLandmarks } from './volumeLandmarks.ts';

function makeSession(
  id: string,
  daysAgo: number,
  exercises: {
    name: string;
    primaryMuscle: string;
    secondaryMuscles?: string[];
    workingSets: number;
    warmupSets?: number;
  }[],
  now: number,
): WorkoutSession {
  const dayMs = 24 * 60 * 60 * 1000;
  return {
    id,
    programId: 'p1',
    dayId: 'd1',
    date: now - daysAgo * dayMs,
    totalVolume: 2000,
    PRs: [],
    duration: 2400,
    exercisesSnapshot: exercises.map((ex, i) => ({
      id: `${id}-ex-${i}`,
      name: ex.name,
      primaryMuscle: ex.primaryMuscle,
      secondaryMuscles: ex.secondaryMuscles ?? [],
      muscleGroup: [ex.primaryMuscle, ...(ex.secondaryMuscles ?? [])],
      notes: '',
      restTimerConfig: 90,
      lastUpdated: now,
      history: [],
      sets: [
        ...Array.from({ length: ex.warmupSets ?? 0 }, (_, wi) => ({
          id: `${id}-w-${wi}`,
          weight: 40,
          reps: 8,
          completed: true,
          setType: 'warmup' as const,
        })),
        ...Array.from({ length: ex.workingSets }, (_, si) => ({
          id: `${id}-s-${si}`,
          weight: 80,
          reps: 8,
          completed: true,
          setType: 'working' as const,
        })),
      ],
    })),
  };
}

describe('computeWeeklyVolumeLandmarks', () => {
  const NOW = 1_760_000_000_000;

  it('excludes warmups & stale sessions and credits +1 primary and +0.5 secondary', () => {
    const sessions: WorkoutSession[] = [
      makeSession(
        's-recent',
        2,
        [
          {
            name: 'Barbell Flat Standard Bench Press',
            primaryMuscle: 'Mid Chest',
            secondaryMuscles: ['Triceps', 'Front Delt'],
            workingSets: 8,
            warmupSets: 3,
          },
        ],
        NOW,
      ),
      makeSession(
        's-old',
        10,
        [{ name: 'Barbell Squat', primaryMuscle: 'Quads', workingSets: 10 }],
        NOW,
      ),
    ];

    const beginner = computeWeeklyVolumeLandmarks(sessions, {
      experienceLevel: 'beginner',
      resolveFallbackMuscles: getExerciseMuscleGroups,
      now: NOW,
    });
    const chestBeg = beginner.muscles.find((m) => m.muscle === 'Chest')!;
    const armsBeg = beginner.muscles.find((m) => m.muscle === 'Arms')!;
    const legsBeg = beginner.muscles.find((m) => m.muscle === 'Legs')!;

    assert.equal(chestBeg.effectiveSets, 8);
    assert.equal(armsBeg.effectiveSets, 4); // 8 * 0.5
    assert.equal(legsBeg.effectiveSets, 0);
    assert.equal(chestBeg.zone, 'optimal_mav'); // beginner Chest MAV 8-12

    // Same 8 sets for Intermediate Chest (< MEV 10)
    const inter = computeWeeklyVolumeLandmarks(sessions, {
      experienceLevel: 'intermediate',
      resolveFallbackMuscles: getExerciseMuscleGroups,
      now: NOW,
    });
    const chestInt = inter.muscles.find((m) => m.muscle === 'Chest')!;
    assert.equal(chestInt.zone, 'below_mev');
    assert.ok(inter.underTrainedMuscles.includes('Chest'));
  });

  it('flags overreaching muscles when weekly effective sets exceed MRV', () => {
    const sessions: WorkoutSession[] = [
      makeSession(
        's-high',
        1,
        [{ name: 'Barbell Flat Standard Bench Press', primaryMuscle: 'Mid Chest', workingSets: 24 }],
        NOW,
      ),
    ];

    const res = computeWeeklyVolumeLandmarks(sessions, {
      experienceLevel: 'intermediate',
      now: NOW,
    });
    const chest = res.muscles.find((m) => m.muscle === 'Chest')!;
    assert.equal(chest.zone, 'over_mrv');
    assert.deepEqual(res.overreachingMuscles, ['Chest']);
  });
});
