import type { Exercise, WorkoutSession } from '../types';
import { generateId } from './uuid';
import { withExerciseHistory } from './workoutHistory';

/**
 * Clones a historical WorkoutSession into fresh uncompleted Exercise entries
 * while preserving superset groups and hydrating global exercise history.
 */
export function buildRepeatedSessionExercises(
  sourceSession: WorkoutSession,
  allSessions: WorkoutSession[],
): Exercise[] {
  const snapshot = sourceSession.exercisesSnapshot || [];
  if (snapshot.length === 0) return [];

  const supersetRemap = new Map<string, string>();
  const now = Date.now();

  return snapshot.map((ex) => {
    const { history } = withExerciseHistory(ex, allSessions);

    let nextSupersetId: string | undefined;
    if (ex.supersetId) {
      if (!supersetRemap.has(ex.supersetId)) {
        supersetRemap.set(ex.supersetId, generateId());
      }
      nextSupersetId = supersetRemap.get(ex.supersetId);
    }

    const clonedSets = (ex.sets || []).map((s) => ({
      id: generateId(),
      weight: s.weight,
      reps: s.reps,
      ...(typeof s.duration === 'number' ? { duration: s.duration } : {}),
      completed: false,
      ...(s.setType && s.setType !== 'working' ? { setType: s.setType } : {}),
    }));

    return {
      ...ex,
      id: generateId(),
      supersetId: nextSupersetId,
      sets:
        clonedSets.length > 0
          ? clonedSets
          : [{ id: generateId(), weight: 0, reps: 10, completed: false, setType: 'working' }],
      history,
      lastUpdated: now,
    };
  });
}
