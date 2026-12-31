import type { ExerciseHistory, WorkoutSession } from '../types';
import { hasCompletedWorkingLoad, liftResponse, progressionProfile } from './progressionProfile';
import { rateableTargets } from './coachFeedback';
import { exerciseHistoryEntry, usesGymSpecificLoads } from './workoutHistory';

// Store sessions are already in the selected display unit. Keep at most eight
// distinct recent exposures per lift, like the in-workout progression model.
export function reviewRecentLifts(sessions: WorkoutSession[], now: number) {
  const lifts = new Map<string, { name: string; history: ExerciseHistory[]; canRate: boolean; gymId?: string }>();
  const recent = sessions.filter(s => s.date <= now && s.date >= now - 168 * 86400000)
    .sort((a, b) => b.date - a.date);
  for (const session of recent) {
    for (const exercise of session.exercisesSnapshot ?? []) {
      if (exercise.trackingMode && exercise.trackingMode !== 'weight_reps') continue;
      if (!exercise.sets.some(hasCompletedWorkingLoad)) continue;
      const gymId = usesGymSpecificLoads(exercise) ? session.gymId : undefined;
      const key = JSON.stringify([exercise.name.trim().toLowerCase(), exercise.equipment]);
      let lift = lifts.get(key);
      if (!lift) {
        if (now - session.date >= 21 * 86400000) continue;
        lift = { name: exercise.name, history: [], canRate: rateableTargets(exercise).length > 0, gymId };
        lifts.set(key, lift);
      }
      if (lift.gymId !== gymId || lift.history.length === 8 || lift.history.some(row => row.sessionId === session.id)) continue;
      lift.history.unshift(exerciseHistoryEntry(session, exercise.sets));
    }
  }
  return Array.from(lifts.values()).flatMap(({ name, history, canRate }) => {
    const plateau = progressionProfile(history)?.plateau;
    const response = liftResponse(history);
    if (!plateau && !canRate && !response.priorOutcome) return [];
    const latest = history.at(-1)!;
    return [{ name, sessionId: latest.sessionId, date: latest.date, plateau, ...response, canRate }];
  }).sort((a, b) => Number(!!b.plateau) - Number(!!a.plateau) || b.date - a.date).slice(0, 4);
}
