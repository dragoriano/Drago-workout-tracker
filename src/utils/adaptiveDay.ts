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

export interface AdaptiveDaySuggestion {
  day: WorkoutDay;
  muscle: BroadMuscleGroup;
  recoveryPercent: number;
  hardSets: number;
  highEffortSets: number;
  belowTargetSets: number;
  lowestReadyPercent: number;
  targetMuscles: BroadMuscleGroup[];
}

type HardSetCounts = Pick<AdaptiveDaySuggestion, 'highEffortSets' | 'belowTargetSets'>;

const HARD_SET_WINDOW_MS = 72 * 60 * 60 * 1000;
const MIN_HARD_SETS = 2;

function classifyHardSet(set: WorkoutSet): keyof HardSetCounts | undefined {
  if (set?.completed !== true || !isWorkingSet(set)) return;

  const hasReps = Number.isInteger(set.reps) && set.reps > 0;
  const hasDuration = Number.isFinite(set.duration) && (set.duration ?? 0) > 0;
  if (!hasReps && !hasDuration) return;
  if (typeof set.rpe === 'number' && set.rpe >= 9 && set.rpe <= 10) return 'highEffortSets';

  // The stored target and actual load share a unit, even in older sessions.
  const target = set.coachTarget;
  if (target && hasReps &&
    Number.isFinite(set.weight) && set.weight > 0 &&
    Number.isFinite(target.weight) && target.weight > 0 &&
    Number.isInteger(target.reps) && target.reps > 0 &&
    (set.weight < target.weight || set.reps < target.reps)) return 'belowTargetSets';
}

/** Ranks alternatives by their lowest primary muscle recovery, with ties in program order. */
export function rankAdaptiveDays({
  program, plannedDayId, sessions, recovery, customExercises, flaggedJoints, now = Date.now(),
}: AdaptiveDayInput): AdaptiveDaySuggestion[] {
  if (program.status !== 'active' || !Number.isFinite(now)) return [];
  const plannedDay = program.days.find((day) => day.id === plannedDayId);
  if (!plannedDay || plannedDay.isDeloadDay || plannedDay.exercises.length === 0) return [];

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
  if (fatiguedPlannedMuscles.size === 0) return [];

  let latestProgramSession: WorkoutSession | undefined;
  const hardSetsByMuscle = new Map<BroadMuscleGroup, HardSetCounts>();
  for (const session of sessions) {
    if (!Number.isFinite(session.date) || session.date > now) continue;
    if (session.programId === program.id) {
      if (isSameDay(session.date, now)) return [];
      if (!latestProgramSession || session.date > latestProgramSession.date) latestProgramSession = session;
    }
    if (session.date < now - HARD_SET_WINDOW_MS) continue;

    for (const exercise of session.exercisesSnapshot ?? []) {
      const { primary } = resolveMuscles(exercise);
      if (!primary || !fatiguedPlannedMuscles.has(primary)) continue;
      const counts = hardSetsByMuscle.get(primary) ?? { highEffortSets: 0, belowTargetSets: 0 };
      for (const set of exercise.sets ?? []) {
        const reason = classifyHardSet(set);
        if (reason) counts[reason]++;
      }
      hardSetsByMuscle.set(primary, counts);
    }
  }

  let mostFatigued: { status: MuscleRecoveryStatus; counts: HardSetCounts; hardSets: number } | undefined;
  for (const status of fatiguedPlannedMuscles.values()) {
    const counts = hardSetsByMuscle.get(status.muscle);
    if (!counts) continue;
    const hardSets = counts.highEffortSets + counts.belowTargetSets;
    if (hardSets < MIN_HARD_SETS) continue;
    if (!mostFatigued || status.recoveryPercent < mostFatigued.status.recoveryPercent) {
      mostFatigued = { status, counts, hardSets };
    }
  }
  if (!mostFatigued) return [];

  const suggestions: AdaptiveDaySuggestion[] = [];
  for (const day of program.days) {
    if (day.id === plannedDayId || day.id === latestProgramSession?.dayId || day.isDeloadDay || day.exercises.length === 0) continue;

    let lowestReadyPercent = Infinity;
    const targetMuscles = new Set<BroadMuscleGroup>();
    const allReady = day.exercises.every((exercise) => {
      if (evaluateExerciseJointRisk(exercise.name, flaggedJoints, exercise.equipment)) return false;
      const { primary, secondary } = resolveMuscles(exercise);
      if (!primary) return false;
      const status = muscleStatuses.get(primary);
      if (status?.readiness !== 'ready' || !Number.isFinite(status.recoveryPercent)) return false;
      if (secondary.some((muscle) => muscleStatuses.get(muscle)?.readiness === 'fatigued')) return false;
      lowestReadyPercent = Math.min(lowestReadyPercent, status.recoveryPercent);
      targetMuscles.add(primary);
      return true;
    });
    if (allReady) {
      suggestions.push({
        day,
        muscle: mostFatigued.status.muscle,
        recoveryPercent: mostFatigued.status.recoveryPercent,
        hardSets: mostFatigued.hardSets,
        ...mostFatigued.counts,
        lowestReadyPercent,
        targetMuscles: [...targetMuscles],
      });
    }
  }

  return suggestions.sort((first, second) => second.lowestReadyPercent - first.lowestReadyPercent);
}

export function suggestAdaptiveDay(input: AdaptiveDayInput): AdaptiveDaySuggestion | null {
  return rankAdaptiveDays(input)[0] ?? null;
}
