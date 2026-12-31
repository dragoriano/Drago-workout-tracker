import type { Exercise, Goal, Measurement, Set, WorkoutProgram, WorkoutSession } from '../types';
import { convertWeight, type WeightUnit } from './strengthStandards';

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

  const convertSet = (set: Set): Set => ({
    ...set,
    weight: displayWeight(set.weight, from, to),
    ...(set.coachTarget && {
      coachTarget: { ...set.coachTarget, weight: displayWeight(set.coachTarget.weight, from, to) },
    }),
  });
  return {
    ...exercise,
    sets: exercise.sets?.map(convertSet),
    history: exercise.history?.map((entry) => ({
      ...entry, ...(entry.weightUnit && { weightUnit: to }), sets: entry.sets?.map(convertSet),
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
