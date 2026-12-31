import type { Exercise, ExerciseHistory, WorkoutSession } from '../types';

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

    const match = session.exercisesSnapshot?.find((entry) =>
      entry.name.trim().toLowerCase() === name &&
      (!entry.trackingMode || !exercise.trackingMode || entry.trackingMode === exercise.trackingMode) &&
      (!entry.equipment || !exercise.equipment || entry.equipment === exercise.equipment),
    );
    if (match) {
      history.push({ sessionId: session.id, date: session.date, sets: match.sets || [] });
      seen.add(session.id);
    }
  }

  history.sort((a, b) => a.date - b.date);
  return { ...exercise, history };
}
