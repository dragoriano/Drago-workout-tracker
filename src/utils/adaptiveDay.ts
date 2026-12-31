import { isSameDay } from 'date-fns';
import { getExerciseMuscleGroups } from '../data/exercises';
import type { CustomExercise, JointArea, Set as WorkoutSet, WorkoutDay, WorkoutProgram, WorkoutSession } from '../types';
import { evaluateExerciseJointRisk } from './jointGuard';
import { resolveExerciseBroadMuscles, type BroadMuscleGroup, type MuscleRecoveryStatus } from './muscleRecovery';
import { isWorkingSet } from './strength';

interface AdaptiveDayInput {
  program: WorkoutProgram;
  plannedDayId: string;
  sessions: WorkoutSession[];
  recovery: MuscleRecoveryStatus[];
  customExercises: CustomExercise[];
  flaggedJoints?: JointArea[];
  now?: number;
}

interface AdaptiveDaySuggestion {
  day: WorkoutDay;
  muscle: BroadMuscleGroup;
  recoveryPercent: number;
  hardSets: number;
  lowestReadyPercent: number;
}

const HARD_SET_WINDOW_MS = 72 * 60 * 60 * 1000;
const MIN_HARD_SETS = 2;

function isHardSet(set: WorkoutSet): boolean {
  if (!set.completed || !isWorkingSet(set)) return false;

  const hasReps = Number.isInteger(set.reps) && set.reps > 0;
  const hasDuration = Number.isFinite(set.duration) && (set.duration ?? 0) > 0;
  if (!hasReps && !hasDuration) return false;
  if (typeof set.rpe === 'number' && set.rpe >= 9 && set.rpe <= 10) return true;

  // The stored target and actual load share a unit, even in older sessions.
  const target = set.coachTarget;
  return !!target && hasReps &&
    Number.isFinite(set.weight) && set.weight > 0 &&
    Number.isFinite(target.weight) && target.weight > 0 &&
    Number.isInteger(target.reps) && target.reps > 0 &&
    (set.weight < target.weight || set.reps < target.reps);
}

/** Suggests a day based on saved workout performance and current muscle recovery. */
export function suggestAdaptiveDay({
  program, plannedDayId, sessions, recovery, customExercises, flaggedJoints, now = Date.now(),
}: AdaptiveDayInput): AdaptiveDaySuggestion | null {
  if (program.status !== 'active' || !Number.isFinite(now)) return null;
  const plannedDay = program.days.find((day) => day.id === plannedDayId);
  if (!plannedDay || plannedDay.isDeloadDay || plannedDay.exercises.length === 0) return null;

  const muscleStatuses = new Map(recovery.map((status) => [status.muscle, status]));
  const resolveMuscles = (exercise: WorkoutDay['exercises'][number]) =>
    resolveExerciseBroadMuscles(exercise, customExercises, getExerciseMuscleGroups);
  const fatiguedPlannedMuscles = new Map<BroadMuscleGroup, MuscleRecoveryStatus>();
  for (const exercise of plannedDay.exercises) {
    const { primary } = resolveMuscles(exercise);
    const status = primary ? muscleStatuses.get(primary) : undefined;
    if (status?.readiness === 'fatigued' && Number.isFinite(status.recoveryPercent)) {
      fatiguedPlannedMuscles.set(status.muscle, status);
    }
  }
  if (fatiguedPlannedMuscles.size === 0) return null;

  let latestProgramSession: WorkoutSession | undefined;
  const hardSetsByMuscle = new Map<BroadMuscleGroup, number>();
  for (const session of sessions) {
    if (!Number.isFinite(session.date) || session.date > now) continue;
    if (session.programId === program.id) {
      if (isSameDay(session.date, now)) return null;
      if (!latestProgramSession || session.date > latestProgramSession.date) latestProgramSession = session;
    }
    if (session.date < now - HARD_SET_WINDOW_MS) continue;

    for (const exercise of session.exercisesSnapshot ?? []) {
      const { primary } = resolveMuscles(exercise);
      if (!primary || !fatiguedPlannedMuscles.has(primary)) continue;
      const hardSets = (exercise.sets ?? []).filter(isHardSet).length;
      hardSetsByMuscle.set(primary, (hardSetsByMuscle.get(primary) ?? 0) + hardSets);
    }
  }

  let mostFatigued: MuscleRecoveryStatus | undefined;
  for (const status of fatiguedPlannedMuscles.values()) {
    if ((hardSetsByMuscle.get(status.muscle) ?? 0) < MIN_HARD_SETS) continue;
    if (!mostFatigued || status.recoveryPercent < mostFatigued.recoveryPercent) mostFatigued = status;
  }
  if (!mostFatigued) return null;

  let bestDay: WorkoutDay | undefined;
  let bestRecovery = -Infinity;
  for (const day of program.days) {
    if (day.id === plannedDayId || day.id === latestProgramSession?.dayId || day.isDeloadDay || day.exercises.length === 0) continue;

    let lowestReadyPercent = Infinity;
    const allReady = day.exercises.every((exercise) => {
      if (evaluateExerciseJointRisk(exercise.name, flaggedJoints, exercise.equipment)) return false;
      const { primary, secondary } = resolveMuscles(exercise);
      const status = primary ? muscleStatuses.get(primary) : undefined;
      if (status?.readiness !== 'ready' || !Number.isFinite(status.recoveryPercent)) return false;
      if (secondary.some((muscle) => muscleStatuses.get(muscle)?.readiness === 'fatigued')) return false;
      lowestReadyPercent = Math.min(lowestReadyPercent, status.recoveryPercent);
      return true;
    });
    if (allReady && lowestReadyPercent > bestRecovery) {
      bestDay = day;
      bestRecovery = lowestReadyPercent;
    }
  }

  return bestDay ? {
    day: bestDay,
    muscle: mostFatigued.muscle,
    recoveryPercent: mostFatigued.recoveryPercent,
    hardSets: hardSetsByMuscle.get(mostFatigued.muscle) ?? 0,
    lowestReadyPercent: bestRecovery,
  } : null;
}
