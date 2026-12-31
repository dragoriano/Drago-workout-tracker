import { differenceInCalendarDays, startOfDay, subDays } from 'date-fns';
import type { CustomExercise, Measurement, WorkoutSession } from '../types';
import { getExerciseMuscleGroups } from '../data/exercises';
import {
  calculateSetWorkingVolume,
  inferTrackingModeFromName,
  supportsEstimated1RM,
} from './exerciseModes';
import { resolveExerciseBroadMuscles, type BroadMuscleGroup } from './muscleRecovery';
import { getBestSet1RM, isWarmupSet, type WeightUnit } from './strength';
import { convertWeight } from './strengthStandards';
import { parseWeightUnit } from './workoutUnits';

export const TREND_PERIOD_DAYS = [7, 28, 84] as const;
export type TrendPeriodDays = (typeof TREND_PERIOD_DAYS)[number];

type Period = 'current' | 'previous';
type Aggregation = 'sum' | 'best' | 'latest';

interface TrendBucket {
  value: number;
  date: number;
}

interface TrendPeriod {
  start: number;
  end: number;
}

export interface TrendSeries {
  label: string;
  unit: string;
  current: number | null;
  previous: number | null;
  buckets: {
    index: number;
    current: number | null;
    previous: number | null;
  }[];
}

interface MutableSeries {
  label: string;
  unit: string;
  aggregation: Aggregation;
  buckets: Record<Period, (TrendBucket | undefined)[]>;
}

const MEASUREMENT_LABELS: Record<string, string> = {
  weight: 'Body weight',
  chest: 'Chest',
  arms: 'Arms',
  waist: 'Waist',
  thighs: 'Thighs',
  calves: 'Calves',
};

function normalizeMeasurement(measurement: Measurement, unit: WeightUnit) {
  const inputUnit = measurement.unit.trim().toLowerCase();
  const weightUnit = parseWeightUnit(inputUnit);
  if (measurement.type === 'weight' && weightUnit) {
    return { unit, value: convertWeight(measurement.value, weightUnit, unit) };
  }
  if (/^(in|inch|inches|")$/.test(inputUnit)) {
    return { unit: 'cm', value: measurement.value * 2.54 };
  }
  return { unit: inputUnit, value: measurement.value };
}

function mergeTrendValue(
  previous: TrendBucket | undefined,
  next: TrendBucket,
  aggregation: Aggregation,
): TrendBucket {
  if (!previous) return next;
  if (aggregation === 'sum') return { value: previous.value + next.value, date: next.date };
  if (aggregation === 'best') return next.value > previous.value ? next : previous;
  return next.date >= previous.date ? next : previous;
}

function compareSeries(a: TrendSeries, b: TrendSeries) {
  const availability = (series: TrendSeries) =>
    Number(series.current !== null) * 2 + Number(series.previous !== null);
  return availability(b) - availability(a) || a.label.localeCompare(b.label);
}

export function computeTrainingTrends(
  sessions: WorkoutSession[],
  measurements: Measurement[],
  customExercises: CustomExercise[],
  { days, unit, now = Date.now() }: { days: TrendPeriodDays; unit: WeightUnit; now?: number },
): {
  current: TrendPeriod;
  previous: TrendPeriod;
  bucketDays: number;
  volume: TrendSeries;
  muscles: TrendSeries[];
  strength: TrendSeries[];
  measurements: TrendSeries[];
} {
  const today = startOfDay(now);
  const current = { start: subDays(today, days - 1).getTime(), end: today.getTime() };
  const previous = {
    start: subDays(today, days * 2 - 1).getTime(),
    end: subDays(today, days).getTime(),
  };
  const bucketDays = days === 7 ? 1 : 7;
  const bucketCount = days / bucketDays;

  function getBucket(date: number) {
    if (!Number.isFinite(date) || date < previous.start || date > now) return null;
    const period = date >= current.start ? 'current' : 'previous';
    const start = period === 'current' ? current.start : previous.start;
    const index = Math.floor(differenceInCalendarDays(date, start) / bucketDays);
    return { period, index } as const;
  }

  function makeSeries(label: string, unit: string, aggregation: Aggregation): MutableSeries {
    return {
      label,
      unit,
      aggregation,
      buckets: {
        current: Array.from({ length: bucketCount }),
        previous: Array.from({ length: bucketCount }),
      },
    };
  }

  function finalizeSeries({ label, unit, aggregation, buckets }: MutableSeries): TrendSeries {
    function summarize(points: (TrendBucket | undefined)[]) {
      return points.reduce<TrendBucket | undefined>(
        (total, point) => (point ? mergeTrendValue(total, point, aggregation) : total),
        undefined,
      )?.value ?? null;
    }
    return {
      label,
      unit,
      current: summarize(buckets.current),
      previous: summarize(buckets.previous),
      buckets: buckets.current.map((point, index) => ({
        index,
        current: point?.value ?? null,
        previous: buckets.previous[index]?.value ?? null,
      })),
    };
  }

  function addPoint(
    series: MutableSeries,
    { period, index }: NonNullable<ReturnType<typeof getBucket>>,
    value: number,
    date: number,
  ) {
    const buckets = series.buckets[period];
    buckets[index] = mergeTrendValue(buckets[index], { value, date }, series.aggregation);
  }

  const volume = makeSeries('Training volume', `${unit} × reps`, 'sum');
  const detailedWorkouts = makeSeries('Detailed workouts', '', 'sum');
  const muscles = new Map<BroadMuscleGroup, MutableSeries>();
  const strength = new Map<string, MutableSeries>();
  const measurementSeries = new Map<string, MutableSeries>();

  for (const session of sessions) {
    const bucket = getBucket(session.date);
    if (!bucket) continue;
    const loggedUnit = parseWeightUnit(session.weightUnit) ?? unit;
    const exercises = session.exercisesSnapshot ?? [];
    if (exercises.length) addPoint(detailedWorkouts, bucket, 1, session.date);
    let sessionVolume = 0;
    const sessionSets = new Map<BroadMuscleGroup, number>();

    for (const exercise of exercises) {
      const workingSets = (exercise.sets ?? []).filter((set) => set.completed && !isWarmupSet(set));
      if (!workingSets.length) continue;
      const mode = exercise.trackingMode ?? inferTrackingModeFromName(exercise.name, exercise.equipment);
      for (const set of workingSets) sessionVolume += calculateSetWorkingVolume(set, mode);

      const { primary, secondary } = resolveExerciseBroadMuscles(
        exercise,
        customExercises,
        getExerciseMuscleGroups,
      );
      if (primary) sessionSets.set(primary, (sessionSets.get(primary) ?? 0) + workingSets.length);
      for (const group of secondary) {
        if (group === primary) continue;
        sessionSets.set(group, (sessionSets.get(group) ?? 0) + workingSets.length * 0.5);
      }

      if (!supportsEstimated1RM(mode)) continue;
      const best = getBestSet1RM(workingSets.filter(
        (set) => Number.isFinite(set.weight) && Number.isFinite(set.reps),
      ));
      const label = exercise.name.trim();
      if (best && label) {
        const key = label.toLowerCase();
        const series = strength.get(key) ?? makeSeries(label, unit, 'best');
        addPoint(series, bucket, convertWeight(best.e1rm, loggedUnit, unit), session.date);
        strength.set(key, series);
      }
    }

    // Older sessions can have a volume total without the underlying sets.
    if (!exercises.length && Number.isFinite(session.totalVolume)) {
      sessionVolume = Math.max(0, session.totalVolume);
    }
    addPoint(volume, bucket, convertWeight(sessionVolume, loggedUnit, unit), session.date);

    for (const [group, count] of sessionSets) {
      const series = muscles.get(group) ?? makeSeries(group, 'sets', 'sum');
      addPoint(series, bucket, count, session.date);
      muscles.set(group, series);
    }
  }

  for (const measurement of measurements) {
    const bucket = getBucket(measurement.date);
    if (!bucket || !Number.isFinite(measurement.value) || measurement.value <= 0) continue;
    const normalized = normalizeMeasurement(measurement, unit);
    const key = `${measurement.type}:${normalized.unit}`;
    const label = MEASUREMENT_LABELS[measurement.type] ?? measurement.type;
    const series = measurementSeries.get(key) ?? makeSeries(label, normalized.unit, 'latest');
    addPoint(series, bucket, normalized.value, measurement.date);
    measurementSeries.set(key, series);
  }

  function finalizeAdditiveSeries(entry: MutableSeries, coverage: TrendSeries): TrendSeries {
    const series = finalizeSeries(entry);
    return {
      ...series,
      current: coverage.current === null ? null : series.current ?? 0,
      previous: coverage.previous === null ? null : series.previous ?? 0,
      buckets: series.buckets.map(({ index, current, previous }) => ({
        index,
        current: coverage.current === null ? null : current ?? 0,
        previous: coverage.previous === null ? null : previous ?? 0,
      })),
    };
  }

  const muscleCoverage = finalizeSeries(detailedWorkouts);
  return {
    current,
    previous,
    bucketDays,
    volume: finalizeAdditiveSeries(volume, finalizeSeries(volume)),
    muscles: Array.from(
      muscles.values(),
      (entry) => finalizeAdditiveSeries(entry, muscleCoverage),
    ).sort(compareSeries),
    strength: Array.from(strength.values(), finalizeSeries).sort(compareSeries),
    measurements: Array.from(measurementSeries.values(), finalizeSeries).sort(compareSeries),
  };
}
