import type { Exercise, Goal, Measurement, Set, WorkoutProgram, WorkoutSession } from '../types';
import { convertWeight, type WeightUnit } from './strengthStandards';

// Preserve the same tolerance when a rounded display conversion is close to the boundary.
export const WEIGHT_TOLERANCE_KG = 0.025;

export function targetLoadDifferenceKg(set: Set, unit: WeightUnit): number {
  const { coachTarget } = set;
  if (!coachTarget) return 0;
  const source = coachTarget.sourceLoad;
  if (source?.actual === set.weight && source.target === coachTarget.weight && Number.isFinite(source.differenceKg)) {
    return source.differenceKg;
  }
  return convertWeight(set.weight - coachTarget.weight, unit, 'kg');
}

function displayWeight(value: number, from: WeightUnit, to: WeightUnit): number {
  if (from === to || !Number.isFinite(value)) return value;
  return Number(convertWeight(value, from, to).toFixed(2));
}

export function parseWeightUnit(unit: unknown): WeightUnit | undefined {
  if (typeof unit !== 'string') return undefined;
  const label = unit.trim();
  if (/^(kg|kgs|kilos?|kilograms?)$/i.test(label)) return 'kg';
  if (/^(lb|lbs|pounds?)$/i.test(label)) return 'lbs';
  return undefined;
}

export function exerciseInUnit(exercise: Exercise, from: WeightUnit, to: WeightUnit): Exercise {
  if (from === to) return exercise;

  const convertSet = (set: Set, sourceUnit = from): Set => {
    if (sourceUnit === to) return set;
    const weight = displayWeight(set.weight, sourceUnit, to);
    const converted: Set = { ...set, weight };
    if (set.gymAutofill) {
      converted.gymAutofill = {
        ...set.gymAutofill,
        weight: displayWeight(set.gymAutofill.weight, sourceUnit, to),
        ...(set.gymAutofill.plannedWeight !== undefined && {
          plannedWeight: displayWeight(set.gymAutofill.plannedWeight, sourceUnit, to),
        }),
      };
    }
    if (set.coachTarget) {
      const { sourceLoad: _previous, ...target } = set.coachTarget;
      const targetWeight = displayWeight(target.weight, sourceUnit, to);
      const differenceKg = targetLoadDifferenceKg(set, sourceUnit);
      const roundedDifference = convertWeight(weight - targetWeight, to, 'kg');
      // Rounding both loads can shift the difference by up to 0.01 kg.
      const nearTolerance = Number.isFinite(differenceKg) &&
        Math.abs(Math.abs(differenceKg) - WEIGHT_TOLERANCE_KG) <= 0.01;
      converted.coachTarget = {
        ...target,
        weight: targetWeight,
        ...(nearTolerance && differenceKg !== roundedDifference && {
          sourceLoad: { actual: weight, target: targetWeight, differenceKg },
        }),
      };
    }
    return converted;
  };
  return {
    ...exercise,
    sets: exercise.sets?.map((set) => convertSet(set)),
    history: exercise.history?.map((entry) => ({
      ...entry, ...(entry.weightUnit && { weightUnit: to }),
      sets: entry.sets?.map((set) => convertSet(set, parseWeightUnit(entry.weightUnit) ?? from)),
    })),
  };
}

export function sessionInUnit(session: WorkoutSession, unit: WeightUnit): WorkoutSession {
  if (session.weightUnit === unit) return session;
  const from = parseWeightUnit(session.weightUnit);
  if (!from || from === unit) return { ...session, weightUnit: unit };

  return {
    ...session,
    weightUnit: unit,
    totalVolume: displayWeight(session.totalVolume, from, unit),
    exercisesSnapshot: session.exercisesSnapshot?.map((exercise) => exerciseInUnit(exercise, from, unit)),
    PRs: session.PRs?.map((pr) => {
      if (pr.type !== 'weight' && pr.type !== '1rm' && pr.type !== 'volume') return pr;
      return {
        ...pr,
        value: displayWeight(pr.value, from, unit),
        previousValue: displayWeight(pr.previousValue, from, unit),
      };
    }),
  };
}

export function programInUnit(program: WorkoutProgram, unit: WeightUnit): WorkoutProgram {
  if (program.weightUnit === unit) return program;
  const from = parseWeightUnit(program.weightUnit);
  if (!from || from === unit) return { ...program, weightUnit: unit };

  return {
    ...program,
    weightUnit: unit,
    days: program.days.map((day) => ({
      ...day,
      exercises: day.exercises.map((exercise) => exerciseInUnit(exercise, from, unit)),
    })),
  };
}

export function goalInUnit(goal: Goal, unit: WeightUnit): Goal {
  const from = parseWeightUnit(goal.unit);
  if (!from || goal.unit === unit) return goal;

  return {
    ...goal,
    unit,
    targetValue: displayWeight(goal.targetValue, from, unit),
    currentValue: displayWeight(goal.currentValue, from, unit),
    ...(goal.startValue === undefined ? {} : { startValue: displayWeight(goal.startValue, from, unit) }),
  };
}

export function measurementInUnit(measurement: Measurement, unit: WeightUnit): Measurement {
  if (measurement.type !== 'weight' || measurement.unit === unit) return measurement;
  const from = parseWeightUnit(measurement.unit);
  if (!from) return measurement;

  return { ...measurement, unit, value: displayWeight(measurement.value, from, unit) };
}
