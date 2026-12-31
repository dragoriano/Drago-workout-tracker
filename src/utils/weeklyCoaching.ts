import { format, startOfDay, subDays } from 'date-fns';
import { getExerciseMuscleGroups } from '../data/exercises';
import type { CustomExercise, Exercise, Set, WorkoutSession } from '../types';
import { computeEffortSummary, type EffortSummary } from './analytics';
import { getExerciseTrackingMode } from './exerciseModes';
import { resolveExerciseBroadMuscles, type BroadMuscleGroup } from './muscleRecovery';
import { calculateEstimated1RM, getSetType, isWarmupSet, type WeightUnit } from './strength';
import { convertWeight } from './strengthStandards';
import { parseWeightUnit } from './workoutUnits';

interface WeeklyCoachingWindow {
  sessionsCount: number;
  effort: EffortSummary;
}

export interface WeeklyMuscleGap {
  muscle: BroadMuscleGroup;
  currentSets: number;
  previousSets: number;
  exerciseName: string;
}

interface ExercisePerformance {
  exerciseName: string;
  metric: 'estimated_1rm' | 'reps' | 'hold_seconds';
  value: number;
  unitKnown: boolean;
  load?: number;
  assisted: boolean;
}

export interface WeeklyExerciseProgress extends Omit<ExercisePerformance, 'value'> {
  current: number;
  previous: number;
}

export interface WeeklyCoachingSummary {
  dateRangeLabel: string;
  current: WeeklyCoachingWindow;
  previous: WeeklyCoachingWindow;
  muscleGaps: WeeklyMuscleGap[];
  exerciseProgress: WeeklyExerciseProgress[];
}

function getPerformance(
  exercise: Exercise,
  set: Set,
  storedUnit: WeightUnit | undefined,
  unit: WeightUnit,
): ExercisePerformance | null {
  if (getSetType(set) !== 'working' || !Number.isFinite(set.weight) || set.weight < 0) return null;
  const mode = getExerciseTrackingMode(exercise);
  const load = storedUnit ? convertWeight(set.weight, storedUnit, unit) : set.weight;
  const base = {
    exerciseName: exercise.name,
    assisted: mode === 'assisted_reps',
    unitKnown: Boolean(storedUnit) || set.weight === 0,
  };

  if (mode === 'weight_reps') {
    if (set.reps > 12) return null;
    const value = calculateEstimated1RM(load, set.reps);
    return value > 0 ? { ...base, metric: 'estimated_1rm', value } : null;
  }

  const value = mode === 'timed' ? set.duration : set.reps;
  if (value === undefined || !Number.isFinite(value) || value <= 0) return null;
  return {
    ...base,
    metric: mode === 'timed' ? 'hold_seconds' : 'reps',
    value,
    load: Math.round(load * 100) / 100,
  };
}

function summarizeWindow(
  sessions: WorkoutSession[],
  customExercises: CustomExercise[],
  unit: WeightUnit,
  end: number,
) {
  const directWork = new Map<BroadMuscleGroup, { sets: number; exercises: Map<string, number> }>();
  const performances = new Map<string, ExercisePerformance>();
  for (const session of sessions) {
    const storedUnit = parseWeightUnit(session.weightUnit);
    for (const exercise of session.exercisesSnapshot ?? []) {
      const working = (exercise.sets ?? []).filter((set) => set.completed && !isWarmupSet(set));
      if (!working.length) continue;

      const { primary } = resolveExerciseBroadMuscles(exercise, customExercises, getExerciseMuscleGroups);
      if (primary) {
        const stat = directWork.get(primary) ?? { sets: 0, exercises: new Map() };
        stat.sets += working.length;
        stat.exercises.set(exercise.name, (stat.exercises.get(exercise.name) ?? 0) + working.length);
        directWork.set(primary, stat);
      }

      for (const set of working) {
        const performance = getPerformance(exercise, set, storedUnit, unit);
        if (!performance) continue;
        const key = JSON.stringify([
          exercise.name.trim().toLowerCase(),
          getExerciseTrackingMode(exercise),
          exercise.equipment,
          session.gymId,
          // A legacy load has unknown units. Compare it only with another legacy log.
          performance.unitKnown,
          performance.load,
        ]);
        if (performance.value > (performances.get(key)?.value ?? 0)) {
          performances.set(key, performance);
        }
      }
    }
  }
  return {
    stats: { sessionsCount: sessions.length, effort: computeEffortSummary(sessions, 8, end) },
    directWork,
    performances,
  };
}

export function computeWeeklyCoaching(
  sessions: WorkoutSession[],
  options: { now: number; unit: WeightUnit; customExercises?: CustomExercise[] },
): WeeklyCoachingSummary {
  const { now, unit, customExercises = [] } = options;
  const today = startOfDay(now);
  const currentStart = subDays(today, 6).getTime();
  const previousStart = subDays(today, 13).getTime();
  const recent = sessions.filter((session) => session.date >= previousStart && session.date <= now);
  const current = summarizeWindow(recent.filter((session) => session.date >= currentStart), customExercises, unit, now);
  const previous = summarizeWindow(recent.filter((session) => session.date < currentStart), customExercises, unit, currentStart);

  const muscleGaps: WeeklyMuscleGap[] = [];
  const exerciseProgress: WeeklyExerciseProgress[] = [];
  // If overall training is down, individual gaps are more likely to reflect a shorter week.
  if (
    current.stats.sessionsCount >= 2 &&
    previous.stats.sessionsCount >= 2 &&
    current.stats.effort.workingSetsCount >= previous.stats.effort.workingSetsCount * 0.75
  ) {
    for (const [muscle, stat] of previous.directWork) {
      const currentSets = current.directWork.get(muscle)?.sets ?? 0;
      if (stat.sets < 4 || currentSets > stat.sets * 0.5) continue;
      const [exerciseName] = [...stat.exercises].sort((a, b) => b[1] - a[1])[0];
      muscleGaps.push({ muscle, currentSets, previousSets: stat.sets, exerciseName });
    }
  }
  muscleGaps.sort((a, b) => (b.previousSets - b.currentSets) - (a.previousSets - a.currentSets));

  for (const [key, performance] of current.performances) {
    const baseline = previous.performances.get(key);
    if (!baseline) continue;
    const { value, ...description } = performance;
    const increase = value - baseline.value;
    const threshold = performance.metric === 'estimated_1rm' ? baseline.value * 0.03 : 1;
    if (increase >= threshold) {
      exerciseProgress.push({ ...description, current: value, previous: baseline.value });
    }
  }
  exerciseProgress.sort((a, b) => b.current / b.previous - a.current / a.previous);
  const featured = new Map<string, WeeklyExerciseProgress>();
  for (const item of exerciseProgress) {
    const name = item.exerciseName.trim().toLowerCase();
    if (!featured.has(name)) featured.set(name, item);
  }

  return {
    dateRangeLabel: `${format(currentStart, 'MMM d')} – ${format(today, 'MMM d')}`,
    current: current.stats,
    previous: previous.stats,
    muscleGaps: muscleGaps.slice(0, 2),
    exerciseProgress: [...featured.values()].slice(0, 3),
  };
}
