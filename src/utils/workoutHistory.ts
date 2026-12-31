import type { Exercise, ExerciseHistory, WorkoutSession } from '../types';
import { classifyExerciseLoadSource } from './gymInventory';
import { getSetType, isWarmupSet } from './strength';

export function usesGymSpecificLoads(exercise: Pick<Exercise, 'name' | 'equipment'>): boolean {
  const source = classifyExerciseLoadSource(exercise.name, exercise.equipment);
  return source === 'pin_machine' || source === 'plate_loaded_machine' || source === 'cable';
}

export function exerciseHistoryEntry(session: WorkoutSession, sets: ExerciseHistory['sets']): ExerciseHistory {
  const startedAt = session.date - session.duration * 1000;
  return {
    sessionId: session.id,
    date: session.date,
    ...(session.duration > 0 && startedAt > 0 && { startedAt }),
    ...(session.gymId && { gymId: session.gymId }),
    ...(session.weightUnit && { weightUnit: session.weightUnit }),
    sets,
  };
}

/** A completed session only needs the sets logged in that session. */
export function compactSession(session: WorkoutSession): WorkoutSession {
  const exercises = session.exercisesSnapshot;
  if (!Array.isArray(exercises) || !exercises.some(exercise => exercise && exercise.history?.length !== 0)) return session;

  return {
    ...session,
    exercisesSnapshot: exercises.map((exercise) =>
      !exercise || exercise.history?.length === 0 ? exercise : { ...exercise, history: [] },
    ),
  };
}

/** Build exercise history from the logged sets in chronological order. */
export function withExerciseHistory(
  exercise: Omit<Exercise, 'history'>,
  sessions: WorkoutSession[],
  before?: Pick<WorkoutSession, 'id' | 'date'>,
): Exercise {
  const name = exercise.name.trim().toLowerCase();
  const history: ExerciseHistory[] = [];
  const seen = new Set<string>();

  for (const session of sessions) {
    if (before && (session.id === before.id || session.date >= before.date)) continue;
    if (seen.has(session.id)) continue;

    const matches = session.exercisesSnapshot?.filter((entry) =>
      entry.name.trim().toLowerCase() === name &&
      (!entry.trackingMode || !exercise.trackingMode || entry.trackingMode === exercise.trackingMode) &&
      (!entry.equipment || !exercise.equipment || entry.equipment === exercise.equipment),
    );
    const match = matches?.find((entry) => entry.sets?.some((set) => set.completed && getSetType(set) === 'working')) ??
      matches?.find((entry) => entry.sets?.some((set) => set.completed && !isWarmupSet(set))) ?? matches?.[0];
    if (match) {
      history.push(exerciseHistoryEntry(session, match.sets || []));
      seen.add(session.id);
    }
  }

  history.sort((a, b) => a.date - b.date);
  return { ...exercise, history };
}
