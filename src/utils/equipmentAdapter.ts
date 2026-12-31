import type {
  Exercise,
  ExerciseEquipment,
  GymEquipmentProfile,
  JointArea,
} from '../types';
import type { CatalogExerciseItem } from './customExercises';
import {
  inferExerciseEquipment,
  inferMovementPattern,
} from './exerciseTechnique';
import { evaluateExerciseJointRisk } from './jointGuard';
import {
  inferBroadMusclesFromName,
  isTrackedMuscleGroup,
  mapToMuscleGroup,
} from './muscleRecovery';

const ALLOWED_EQUIPMENT_BY_PROFILE: Record<
  GymEquipmentProfile,
  ReadonlySet<ExerciseEquipment>
> = {
  full_gym: new Set([
    'Barbell',
    'Dumbbell',
    'Machine',
    'Cable',
    'Bodyweight',
    'Kettlebell',
    'Other',
  ]),
  dumbbells_only: new Set(['Dumbbell', 'Bodyweight', 'Kettlebell']),
  home_gym: new Set(['Barbell', 'Dumbbell', 'Bodyweight', 'Kettlebell']),
  calisthenics: new Set(['Bodyweight']),
};

export interface EquipmentMismatchItem {
  exercise: Exercise;
  detectedEquipment: ExerciseEquipment;
  replacement: CatalogExerciseItem | null;
}

/**
 * Checks whether an exercise's equipment fits within the user's active gym equipment profile.
 */
export function isExerciseCompatibleWithProfile(
  exerciseName: string,
  profile: GymEquipmentProfile,
  explicitEquipment?: ExerciseEquipment,
): boolean {
  const allowed = ALLOWED_EQUIPMENT_BY_PROFILE[profile] ?? ALLOWED_EQUIPMENT_BY_PROFILE.full_gym;
  const detected = inferExerciseEquipment(exerciseName, explicitEquipment);
  return allowed.has(detected);
}

/**
 * Finds workout exercises incompatible with `profile` and picks the best joint-safe,
 * profile-compatible replacement targeting the same broad muscle group and movement pattern.
 */
export function findEquipmentMismatches(
  exercises: readonly Exercise[],
  profile: GymEquipmentProfile,
  catalog: readonly CatalogExerciseItem[],
  flaggedJoints?: JointArea[],
): EquipmentMismatchItem[] {
  if (profile === 'full_gym') return [];

  const allowed = ALLOWED_EQUIPMENT_BY_PROFILE[profile];
  const mismatches: EquipmentMismatchItem[] = [];

  for (const exercise of exercises) {
    if (exercise.sets.some(set => set.completed)) continue;
    const eq = inferExerciseEquipment(exercise.name, exercise.equipment);
    if (allowed.has(eq)) continue;

    const mapped = mapToMuscleGroup(exercise.primaryMuscle || '');
    const targetBroad = isTrackedMuscleGroup(mapped)
      ? mapped
      : (inferBroadMusclesFromName(exercise.name)[0] ?? null);
    const targetPattern = inferMovementPattern(exercise.name);
    const currentKey = exercise.name.toLowerCase().trim();

    let bestItem: CatalogExerciseItem | null = null;
    let bestScore = -1;

    for (const candidate of catalog) {
      if (candidate.name.toLowerCase().trim() === currentKey) continue;
      const candEq = inferExerciseEquipment(candidate.name, candidate.equipment);
      if (!allowed.has(candEq)) continue;
      if (evaluateExerciseJointRisk(candidate.name, flaggedJoints, candidate.equipment)) continue;

      const candMapped = mapToMuscleGroup(candidate.primaryMuscle || '');
      const candBroad = isTrackedMuscleGroup(candMapped)
        ? candMapped
        : (inferBroadMusclesFromName(candidate.name)[0] ?? null);

      if (targetBroad && candBroad !== targetBroad) continue;

      let score = 1;
      if (inferMovementPattern(candidate.name) === targetPattern) score += 5;
      if (profile === 'dumbbells_only' && candEq === 'Dumbbell') score += 3;
      if (profile === 'home_gym' && (candEq === 'Barbell' || candEq === 'Dumbbell')) score += 2;
      if (profile === 'calisthenics' && candEq === 'Bodyweight') score += 3;

      if (score > bestScore) {
        bestScore = score;
        bestItem = candidate;
      }
    }

    mismatches.push({
      exercise,
      detectedEquipment: eq,
      replacement: bestItem,
    });
  }

  return mismatches;
}
