import { differenceInCalendarDays, subDays } from 'date-fns';
import { EXERCISE_DATABASE, getExerciseMuscleGroups } from '../data/exercises';
import type { AppSettings, CustomExercise, Exercise, Set as WorkoutSet, WorkoutDay, WorkoutProgram, WorkoutSession } from '../types';
import { mergeExerciseCatalog, type CatalogExerciseItem } from './customExercises';
import { isExerciseCompatibleWithProfile } from './equipmentAdapter';
import { getExerciseTrackingMode, inferTrackingModeFromName } from './exerciseModes';
import { inferExerciseEquipment, inferMovementPattern } from './exerciseTechnique';
import { hasExplicitGymInventory, resolveActiveGym } from './gymInventory';
import { evaluateExerciseJointRisk } from './jointGuard';
import { buildMesocycleWeeks } from './mesocycle';
import { resolveExerciseBroadMuscles } from './muscleRecovery';
import { isWorkingSet } from './strength';
import { cleanupOrphanSupersets } from './supersets';
import { generateId } from './uuid';
import { getMondayOfWeek, toLocalDateKey, WEEKDAYS_MON_FIRST } from './weeklySchedule';
import { parseWeightUnit, sessionInUnit } from './workoutUnits';

interface AdaptiveProgramInput {
  program: WorkoutProgram;
  sessions: WorkoutSession[];
  customExercises: CustomExercise[];
  settings: AppSettings;
  recoveryPriority?: boolean;
  now?: number;
}

export interface AdaptiveProgramChange {
  title: string;
  reason: string;
}

export interface AdaptiveProgramPreview {
  days: WorkoutDay[];
  weekdaySchedule: WorkoutProgram['weekdaySchedule'];
  hasWeekdaySchedule: boolean;
  beforeDays: number;
  afterDays: number;
  beforeSets: number;
  afterSets: number;
  changes: AdaptiveProgramChange[];
  blockers: string[];
  notes: string[];
}

type TrackingMode = ReturnType<typeof getExerciseTrackingMode>;
type Schedule = NonNullable<WorkoutProgram['weekdaySchedule']>;
type ExerciseIdentity = Pick<Exercise, 'name' | 'equipment' | 'trackingMode'>;

const RECENT_DAYS = 28;
const FREQUENCY_WEEKS = 4;
const MIN_EXPOSURES = 2;
const MAX_EXPOSURES = 3;

function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

function exerciseKey(exercise: ExerciseIdentity): string {
  return JSON.stringify([
    nameKey(exercise.name),
    inferExerciseEquipment(exercise.name, exercise.equipment),
    getExerciseTrackingMode(exercise),
  ]);
}

function completedSets(exercise: Exercise): WorkoutSet[] {
  return (exercise.sets ?? []).filter((set) => set.completed === true && isWorkingSet(set)
    && Number.isFinite(set.weight) && set.weight >= 0 && (
    getExerciseTrackingMode(exercise) === 'timed'
      ? Number.isFinite(set.duration) && (set.duration ?? 0) > 0
      : Number.isInteger(set.reps) && set.reps > 0
  ));
}

function shortOfTarget(set: WorkoutSet, mode: TrackingMode): boolean {
  const target = set.coachTarget;
  if (!target || mode === 'timed') return false;
  const missedReps = target.reps > 0 && set.reps < target.reps;
  if (!Number.isFinite(set.weight) || !Number.isFinite(target.weight)) return missedReps;
  return missedReps || (mode === 'assisted_reps' ? set.weight > target.weight : set.weight < target.weight);
}

function isHard(set: WorkoutSet, mode: TrackingMode): boolean {
  return set.setType === 'failure' || (typeof set.rpe === 'number' && set.rpe >= 9 && set.rpe <= 10)
    || shortOfTarget(set, mode);
}

function isComfortable(set: WorkoutSet, mode: TrackingMode): boolean {
  return (set.setType === 'working' || set.setType === undefined)
    && typeof set.rpe === 'number' && set.rpe >= 6 && set.rpe <= 8 && !shortOfTarget(set, mode);
}

function meetsPrescription(actual: WorkoutSet, planned: WorkoutSet, mode: TrackingMode): boolean {
  const meetsLoad = mode === 'assisted_reps' ? actual.weight <= planned.weight : actual.weight >= planned.weight;
  const meetsTarget = mode === 'timed' ? (actual.duration ?? 0) >= (planned.duration ?? 0) : actual.reps >= planned.reps;
  return meetsLoad && meetsTarget && isComfortable(actual, mode);
}

function validSchedule(program: WorkoutProgram): Schedule {
  const dayIds = new Set(program.days.map((day) => day.id));
  const schedule: Schedule = {};
  for (const { index } of WEEKDAYS_MON_FIRST) {
    const dayId = program.weekdaySchedule?.[index];
    if (dayId && dayIds.has(dayId)) schedule[index] = dayId;
  }
  return schedule;
}

function planTotals(days: WorkoutDay[], schedule: Schedule) {
  const dayMap = new Map(days.map((day) => [day.id, day]));
  const pins = Object.values(schedule);
  const regularDays = (pins.length > 0 ? pins.map((id) => dayMap.get(id)) : days).filter(
    (day): day is WorkoutDay => Boolean(day && !day.isDeloadDay && day.exercises.length > 0),
  );
  return {
    days: regularDays.length,
    sets: regularDays.reduce((total, day) => total + day.exercises.reduce(
      (count, exercise) => count + exercise.sets.filter(isWorkingSet).length, 0,
    ), 0),
  };
}

function completedTrainingDays(sessions: WorkoutSession[], dayIds: Set<string>): WorkoutSession[] {
  return sessions.filter((session) => dayIds.has(session.dayId)
    && (session.exercisesSnapshot ?? []).some((exercise) => completedSets(exercise).length > 0));
}

function recentFrequency(sessions: WorkoutSession[], now: number): number[] {
  const monday = getMondayOfWeek(now);
  return Array.from({ length: FREQUENCY_WEEKS }, (_, week) => {
    const start = subDays(monday, (week + 1) * 7).getTime();
    const end = subDays(monday, week * 7).getTime();
    return new Set(sessions.filter((session) => session.date >= start && session.date < end)
      .map((session) => toLocalDateKey(session.date))).size;
  });
}

function underusedPin(days: WorkoutDay[], schedule: Schedule, logs: WorkoutSession[], now: number) {
  const dayById = new Map(days.map((day) => [day.id, day]));
  const priorMonday = subDays(getMondayOfWeek(now), FREQUENCY_WEEKS * 7).getTime();
  const currentMonday = getMondayOfWeek(now).getTime();
  const weeks = recentFrequency(logs, now);
  const planned = planTotals(days, schedule).days;
  if (!weeks.every((count) => count > 0 && count < planned)) return null;

  const eligible = WEEKDAYS_MON_FIRST.flatMap((weekday) => {
    const dayId = schedule[weekday.index];
    const day = dayId ? dayById.get(dayId) : undefined;
    if (!day || day.isDeloadDay || day.exercises.length === 0) return [];
    const restSchedule = { ...schedule };
    delete restSchedule[weekday.index];
    const remaining = new Set(Object.values(restSchedule));
    const covered = new Set(days.filter((other) => remaining.has(other.id) && !other.isDeloadDay)
      .flatMap((other) => other.exercises.map(exerciseKey)));
    if (!day.exercises.every((exercise) => covered.has(exerciseKey(exercise)))) return [];
    const attended = new Set(logs.filter((session) => session.dayId === day.id && session.date >= priorMonday
      && session.date < currentMonday && new Date(session.date).getDay() === weekday.index)
      .map((session) => toLocalDateKey(session.date))).size;
    return attended <= 1 ? [{ weekday, attended }] : [];
  });
  return eligible.sort((first, second) => first.attended - second.attended)[0] ?? null;
}

function describeRecentTraining(sessions: WorkoutSession[], now: number): string {
  const counts = recentFrequency(sessions, now).reverse();
  return `Training days in the last four completed weeks (${counts.join(', ')}).`;
}

export function previewAdaptiveProgram({
  program, sessions, customExercises, settings, recoveryPriority = false, now = Date.now(),
}: AdaptiveProgramInput): AdaptiveProgramPreview {
  const schedule = validSchedule(program);
  const before = planTotals(program.days, schedule);
  const changes: AdaptiveProgramChange[] = [];
  const blockers: string[] = [];
  const notes: string[] = [];
  const hasWeekdaySchedule = Object.keys(schedule).length > 0;
  const result = (days: WorkoutDay[], nextSchedule: Schedule): AdaptiveProgramPreview => {
    const after = planTotals(days, nextSchedule);
    return {
      days, weekdaySchedule: program.weekdaySchedule ? nextSchedule : undefined,
      hasWeekdaySchedule, beforeDays: before.days, afterDays: after.days,
      beforeSets: before.sets, afterSets: after.sets, changes, blockers, notes,
    };
  };

  const block = program.mesocycle;
  if (block && !block.completedAt) {
    const blockDay = differenceInCalendarDays(now, block.startDate);
    if (blockDay >= 0 && buildMesocycleWeeks(block)[Math.floor(blockDay / 7)]?.isDeload) {
      notes.push('The program is in a deload week. Review adaptations after the deload.');
      return result(program.days, schedule);
    }
  }

  const regularDayIds = new Set(program.days.filter((day) => !day.isDeloadDay).map((day) => day.id));
  const deloadDayIds = new Set(program.days.filter((day) => day.isDeloadDay).map((day) => day.id));
  if (deloadDayIds.size > 0) notes.push('Deload workouts keep their planned targets.');
  const unit = parseWeightUnit(program.weightUnit) ?? settings.weightUnit ?? 'kg';
  const exposureStart = subDays(now, RECENT_DAYS).getTime();
  const frequencyStart = subDays(getMondayOfWeek(now), FREQUENCY_WEEKS * 7).getTime();
  const availableSessions = sessions.filter((session) => session.date >= Math.min(exposureStart, frequencyStart) && session.date <= now)
    .sort((first, second) => second.date - first.date);
  const recentByExercise = new Map<string, WorkoutSet[][]>();
  const seenSessions = new Set<string>();
  for (const session of availableSessions) {
    if (session.date < exposureStart) break;
    if (seenSessions.has(session.id) || (session.programId === program.id && deloadDayIds.has(session.dayId))) continue;
    seenSessions.add(session.id);
    const perSession = new Map<string, WorkoutSet[]>();
    for (const exercise of sessionInUnit(session, unit).exercisesSnapshot ?? []) {
      const sets = completedSets(exercise);
      if (!sets.length) continue;
      const key = exerciseKey(exercise);
      perSession.set(key, [...(perSession.get(key) ?? []), ...sets]);
    }
    for (const [key, sets] of perSession) {
      const exposures = recentByExercise.get(key) ?? [];
      if (exposures.length < MAX_EXPOSURES) recentByExercise.set(key, [...exposures, sets]);
    }
  }

  const logs = completedTrainingDays(availableSessions.filter((session) => session.programId === program.id), regularDayIds);
  const pinForRest = hasWeekdaySchedule ? underusedPin(program.days, schedule, logs, now) : null;
  if (pinForRest) {
    delete schedule[pinForRest.weekday.index];
    changes.push({
      title: `Use ${pinForRest.weekday.full} for rest`,
      reason: `${describeRecentTraining(logs, now)} You logged this slot ${pinForRest.attended} of 4 times. Its exercises are still on other scheduled days.`,
    });
  } else if (!hasWeekdaySchedule && before.days > 0) {
    notes.push('Pin workout days to compare weekly frequency with your recent training.');
  }

  const equipmentProfile = hasExplicitGymInventory(settings)
    ? resolveActiveGym(settings).equipmentPreset
    : settings.gymEquipmentProfile ?? program.equipmentProfile ?? 'full_gym';
  const conflicts = (exercise: ExerciseIdentity) => evaluateExerciseJointRisk(exercise.name, settings.flaggedJoints, exercise.equipment)
    || !isExerciseCompatibleWithProfile(exercise.name, equipmentProfile, exercise.equipment);
  const primary = (exercise: Pick<Exercise, 'name' | 'muscleGroup' | 'primaryMuscle' | 'secondaryMuscles'>) =>
    resolveExerciseBroadMuscles(exercise, customExercises, getExerciseMuscleGroups).primary;
  const catalog = mergeExerciseCatalog(EXERCISE_DATABASE, customExercises);
  const familiar = catalog.flatMap((item) => {
    const trackingMode = item.trackingMode ?? inferTrackingModeFromName(item.name, item.equipment);
    const exercise = { ...item, trackingMode };
    const exposures = recentByExercise.get(exerciseKey(exercise));
    if (!exposures || exposures.length < MIN_EXPOSURES || conflicts(exercise)) return [];
    if (!exposures.every((sets) => sets.every((set) => isComfortable(set, trackingMode)))) return [];
    return [{ exercise, exposures, primary: primary(exercise), pattern: inferMovementPattern(item.name) }];
  });

  const hasRecentStrain = program.days.some((day) => !day.isDeloadDay && day.exercises.some((exercise) =>
    recentByExercise.get(exerciseKey(exercise))?.some((sets) => sets.some((set) => isHard(set, getExerciseTrackingMode(exercise)))),
  ));
  const experience = settings.trainingExperience ?? program.experienceLevel ?? 'beginner';
  let mayIncrease = !recoveryPriority && program.experienceLevel !== 'beginner'
    && experience !== 'beginner' && !hasRecentStrain && !pinForRest;
  if (recoveryPriority) notes.push('Recovery is a priority. This plan avoids adding sets.');

  const days = program.days.map((day) => {
    if (day.isDeloadDay) return day;
    const names = new Set(day.exercises.map((exercise) => nameKey(exercise.name)));
    const pinCount = Object.values(schedule).filter((id) => id === day.id).length;
    const exercises = day.exercises.map((exercise) => {
      const mode = getExerciseTrackingMode(exercise);
      const exposures = recentByExercise.get(exerciseKey(exercise)) ?? [];
      const hardExposures = exposures.filter((sets) => sets.some((set) => isHard(set, mode))).length;
      const repeatedStrain = hardExposures >= MIN_EXPOSURES;
      const conflict = conflicts(exercise);
      const workingSets = exercise.sets.filter(isWorkingSet);
      const exercisePrimary = primary(exercise);
      const pattern = inferMovementPattern(exercise.name);
      if ((conflict || repeatedStrain) && !exercise.supersetId && exercisePrimary && pattern !== 'general' && workingSets.length) {
        const replacement = familiar.find((candidate) => candidate.primary === exercisePrimary
          && candidate.pattern === pattern && candidate.exercise.trackingMode === mode
          && !names.has(nameKey(candidate.exercise.name)));
        if (replacement) {
          names.add(nameKey(replacement.exercise.name));
          changes.push({
            title: `${day.name} · ${exercise.name} → ${replacement.exercise.name}`,
            reason: `${conflict ? 'Your joint flags or gym equipment limit this exercise.' : `${hardExposures} recent workouts had high effort or missed targets.`} You logged the replacement at manageable effort in ${replacement.exposures.length} recent workouts.`,
          });
          return replaceExercise(exercise, replacement.exercise, replacement.exposures, mode, repeatedStrain);
        }
      }
      if (conflict) {
        blockers.push(`${day.name} · Review ${exercise.name} against your joint flags and gym equipment.`);
        return exercise;
      }
      if (repeatedStrain && workingSets.length >= 2 && !exercise.supersetId) {
        const last = workingSets[workingSets.length - 1];
        changes.push({
          title: `${day.name} · Remove one ${exercise.name} set`,
          reason: `${hardExposures} recent workouts had high effort or missed targets. The remaining targets stay the same.`,
        });
        return { ...exercise, sets: exercise.sets.filter((set) => set !== last) };
      }
      if (mayIncrease && (!hasWeekdaySchedule || pinCount === 1) && !exercise.supersetId
        && workingSets.length >= 1 && workingSets.length < 5 && exposures.length >= MIN_EXPOSURES
        && workingSets.every((set) => set.setType === 'working' || !set.setType)
        && exposures.every((sets) => workingSets.every((set, index) => sets[index] && meetsPrescription(sets[index], set, mode)))) {
        mayIncrease = false;
        const extra = workingSets[workingSets.length - 1];
        changes.push({
          title: `${day.name} · Add one ${exercise.name} set`,
          reason: `You met the current set targets at manageable effort in ${exposures.length} recent workouts. The load stays the same.`,
        });
        return { ...exercise, sets: [...exercise.sets, extra] };
      }
      return exercise;
    });
    return { ...day, exercises };
  });

  if (changes.length === 0 && blockers.length === 0) {
    notes.unshift('Your recent logs do not support changing this plan yet.');
  }
  return result(days, schedule);
}

function replaceExercise(
  exercise: Exercise,
  item: CatalogExerciseItem,
  exposures: WorkoutSet[][],
  mode: TrackingMode,
  reduceSets: boolean,
): Exercise {
  const count = Math.max(1, Math.min(
    ...exposures.map((sets) => sets.length),
    exercise.sets.filter(isWorkingSet).length - Number(reduceSets),
  ));
  // Each new set uses a target the lifter has already completed with this replacement.
  const sets = Array.from({ length: count }, (_, index): WorkoutSet => {
    const examples = exposures.map((session) => session[index]);
    return {
      id: exercise.sets[index].id,
      weight: (mode === 'assisted_reps' ? Math.max : Math.min)(...examples.map((set) => set.weight)),
      reps: Math.min(...examples.map((set) => set.reps)),
      ...(mode === 'timed' ? { duration: Math.min(...examples.map((set) => set.duration ?? 0)) } : {}),
      setType: 'working',
      completed: false,
    };
  });
  return {
    ...exercise,
    name: item.name,
    equipment: item.equipment ?? inferExerciseEquipment(item.name),
    trackingMode: mode,
    muscleGroup: [...item.muscleGroups],
    primaryMuscle: item.primaryMuscle,
    secondaryMuscles: [...item.secondaryMuscles],
    restTimerConfig: item.defaultRestTimer ?? exercise.restTimerConfig,
    notes: item.notes ?? '',
    tempo: undefined,
    history: [],
    sets,
  };
}

export function createAdaptiveProgramCopy(
  program: WorkoutProgram,
  preview: AdaptiveProgramPreview,
  { now = Date.now(), makeId = generateId }: { now?: number; makeId?: () => string } = {},
): WorkoutProgram {
  const dayIds = new Map<string, string>();
  const days = preview.days.map((day) => {
    const id = makeId();
    dayIds.set(day.id, id);
    const supersetIds = new Map<string, string>();
    const exercises = cleanupOrphanSupersets(day.exercises).map((exercise) => {
      if (exercise.supersetId && !supersetIds.has(exercise.supersetId)) supersetIds.set(exercise.supersetId, makeId());
      return {
        ...exercise,
        id: makeId(),
        supersetId: exercise.supersetId ? supersetIds.get(exercise.supersetId) : undefined,
        muscleGroup: exercise.muscleGroup?.slice(),
        secondaryMuscles: exercise.secondaryMuscles?.slice(),
        history: [],
        lastUpdated: now,
        sets: exercise.sets.map((set): WorkoutSet => ({
          id: makeId(), weight: set.weight, reps: set.reps, duration: set.duration, setType: set.setType, completed: false,
        })),
      };
    });
    return { ...day, id, exercises };
  });

  const weekdaySchedule: Schedule = {};
  for (const { index } of WEEKDAYS_MON_FIRST) {
    const sourceId = preview.weekdaySchedule?.[index];
    const id = sourceId ? dayIds.get(sourceId) : undefined;
    if (id) weekdaySchedule[index] = id;
  }
  return {
    ...program,
    id: makeId(),
    name: `${program.name} (Adaptive)`,
    status: 'paused',
    createdAt: now,
    updatedAt: now,
    days,
    weekdaySchedule: preview.weekdaySchedule ? weekdaySchedule : undefined,
    mesocycle: program.mesocycle ? { ...program.mesocycle, startDate: now, completedAt: undefined } : undefined,
  };
}
