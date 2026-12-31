import type { Exercise, ExerciseTrackingMode, Set, WorkoutProgram } from '../types';
import { getExerciseTrackingMode } from './exerciseModes';

/** Recover the hold in untouched templates generated before the marker existed. */
export function restoreLegacyGeneratedHold(
  program: Pick<WorkoutProgram, 'createdAt' | 'experienceLevel' | 'equipmentProfile'>,
  exercise: Exercise,
): Exercise {
  if (exercise.generatedTimedTarget !== undefined || !program.experienceLevel || !program.equipmentProfile ||
      exercise.lastUpdated !== program.createdAt || exercise.history?.length ||
      exercise.name !== 'Plank' || exercise.trackingMode !== 'timed') return exercise;

  const holds = exercise.sets;
  if (!holds?.length || !holds.every((set) => !set.completed && !set.weight && !set.reps &&
      (!set.setType || set.setType === 'working') && set.duration === holds[0].duration &&
      (set.duration === 20 || set.duration === 25 || set.duration === 30))) return exercise;
  return { ...exercise, generatedTimedTarget: true };
}

export function buildEditedExerciseSets(
  existing: Exercise | null,
  targets: { count: number; reps: number; duration: number; mode: ExerciseTrackingMode },
  createId: () => string,
): Pick<Exercise, 'sets' | 'generatedTimedTarget'> {
  const { count, reps, duration, mode } = targets;
  const template = existing?.sets[0];
  const timed = mode === 'timed';
  const sameMode = existing !== null && getExerciseTrackingMode(existing) === mode;
  const durationChanged = !sameMode || duration !== (template?.duration ?? 45);
  const repsChanged = !sameMode || reps !== (template?.reps ?? 10);

  const sets: Set[] = Array.from({ length: count }, (_, index) => {
    const original = existing?.sets[index];
    return {
      id: original?.id ?? createId(),
      weight: original?.weight ?? 0,
      reps: timed ? (sameMode ? original?.reps ?? 0 : 0) : (repsChanged ? reps : original?.reps ?? reps),
      ...(timed && { duration: durationChanged ? duration : original?.duration ?? duration }),
      ...(original?.setType && { setType: original.setType }),
      completed: false,
    };
  });

  return {
    sets,
    generatedTimedTarget: timed && (durationChanged || existing?.generatedTimedTarget) ? true : undefined,
  };
}
