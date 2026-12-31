import type {
  AppSettings,
  Exercise,
  ExerciseEquipment,
  ExerciseTrackingMode,
  MesocycleFocus,
  PR,
  Set,
  WorkoutDay,
  WorkoutSession,
} from '../types';
import {
  calculateSetWorkingVolume,
  getExerciseTrackingMode,
} from './exerciseModes';
import {
  formatMesocycleTargetEffort,
  type MesocycleProgressSummary,
} from './mesocycle';
import { getEstimatedReadyLabel } from './anatomicalRecovery';
import {
  resolveExerciseBroadMuscles,
  type BroadMuscleGroup,
  type MuscleRecoveryStatus,
} from './muscleRecovery';
import {
  calculateEstimated1RM,
  DEFAULT_PLATES,
  formatEffortLabel,
  getSetType,
  isWarmupSet,
  isWorkingSet,
  resolveBarbellWeight,
  type WeightUnit,
} from './strength';
import { computeSupersetMap } from './supersets';
import { generateId } from './uuid';
import {
  classifyExerciseLoadSource,
  getGymLoadMax,
  hasExplicitGymInventory,
  resolveActiveGym,
  snapWeightToGym,
  stepWeightInGym,
  type SnapDirection,
} from './gymInventory';
import { getSmallestWeightIncrement, roundToIncrement } from './warmupGenerator';
import {
  hasCompletedWorkingLoad,
  liftResponse,
  progressionProfile,
  type ProgressionPlateau,
  type ProgressionProfile,
} from './progressionProfile';
import { exerciseHistoryEntry, usesGymSpecificLoads } from './workoutHistory';

export type CoachStatus =
  | 'deload_day'
  | 'first_session'
  | 'layoff_ramp'
  | 'auto_deload'
  | 'retry'
  | 'fatigue_hold'
  | 'rpe_hold'
  | 'overload'
  | 'maintain';

export type LiftProgressionClass =
  | 'compound_lower'
  | 'compound_upper'
  | 'dumbbell_isolation';

export type ProgressionKind =
  | 'load'
  | 'double_reps'
  | 'double_weight_reset'
  | 'duration'
  | 'hold'
  | 'deload'
  | 'ramp_in';

export interface SmartCoachContext {
  /** A live card is displaying a prefilled prescription, not a new program template. */
  previewGenerated?: boolean;
  now?: number;
  mesocycle?: MesocycleProgressSummary | null;
  muscleReadiness?: MuscleRecoveryStatus | null;
  todayReadinessScore?: number | null;
}

export interface CoachEvaluation {
  profile?: ProgressionProfile;
  plateau?: ProgressionPlateau;
  repeatLastReps?: boolean;
  firstWorkingRepsModifier?: number;
  status: CoachStatus;
  trackingMode: ExerciseTrackingMode;
  liftClass: LiftProgressionClass;
  progressionKind: ProgressionKind;
  targetWeight: number;
  targetReps: number;
  targetDuration: number;
  weightMultiplier: number;
  weightModifier: number;
  repsModifier: number;
  durationModifier: number;
  consecutiveFails: number;
  deloadReductionPct: number;
  avgRecentRpe: number | null;
  fastTracked: boolean;
  daysSinceLastSession: number | null;
  resetTargetReps?: number;
  rationale: string;
}

export interface LiveSetAutoregulation {
  kind?: 'autoregulate' | 'backoff';
  direction: 'drop' | 'bump';
  nextSetId: string;
  nextSetIndex: number;
  remainingPendingSetIds: string[];
  currentWeight: number;
  suggestedWeight: number;
  deltaWeight: number;
  reason: string;
}

export interface DebriefExerciseProjection {
  exerciseName: string;
  trackingMode: ExerciseTrackingMode;
  status: CoachStatus;
  nextTargetSummary: string;
  rationale: string;
}

export interface PostWorkoutCoachDebrief {
  avgSessionRpe: number | null;
  overloadReady: DebriefExerciseProjection[];
  holdOrConsolidate: DebriefExerciseProjection[];
  deloadOrRetry: DebriefExerciseProjection[];
  recoveryNote: string | null;
}

export function isDumbbellLift(exerciseName: string): boolean {
  return /\b(dumbbell|dumbbells|db|goblet)\b/i.test(exerciseName);
}

export function isBarbellLift(exerciseName: string): boolean {
  const lower = exerciseName.toLowerCase();
  if (isDumbbellLift(lower)) return false;
  if (/\b(cable|machine|smith|band|assisted|pec\s*deck|crossover|leg\s*press|hack\s*squat|leg\s*curl|leg\s*extension|pulldown|pushdown|bodyweight)\b/.test(lower)) {
    return false;
  }
  return /\b(barbell|bb|bench\s*press|back\s*squat|front\s*squat|squat|deadlift|trap\s*bar|overhead\s*press|ohp|military\s*press|incline\s*press|decline\s*press|larsen\s*press|pendlay|meadows|bent[\s-]over\s*row|barbell\s*row|hip\s*thrust|good\s*morning|rdl|romanian\s*deadlift|ez[\s-]*bar)\b/.test(
    lower,
  );
}

export function classifyLiftForProgression(exerciseName: string): LiftProgressionClass {
  const lower = exerciseName.toLowerCase();
  // Classify explicit lower-body compounds BEFORE generic dumbbell/cable checks.
  if (
    /\b(squat|deadlift|rdl|lunge|split\s*squat|leg\s*press|hack\s*squat|hip\s*thrust|step[\s-]*up|good\s*morning)\b/.test(
      lower,
    )
  ) {
    return 'compound_lower';
  }
  // Explicit isolation movements always use double progression (8-12 rep range).
  if (
    /\b(curl|raise|fly|flies|pushdown|extension|kickback|face\s*pull|shrug|calf|calves|pec\s*deck|crossover|preacher|hammer|adductor|abductor|wrist|reverse\s*curl)\b/.test(
      lower,
    )
  ) {
    return 'dumbbell_isolation';
  }
  // Upper-body compounds (including Dumbbell Bench Press, Dumbbell Row, Cable Row, Lat Pulldown).
  if (/\b(press|row|pulldown|pull[\s-]*down|pull[\s-]*up|chin[\s-]*up|dip|pullover)\b/.test(lower)) {
    return 'compound_upper';
  }
  if (/\b(dumbbell|dumbbells|db|cable)\b/.test(lower)) {
    return 'dumbbell_isolation';
  }
  return 'compound_upper';
}

export function getTargetRepRange(
  liftClass: LiftProgressionClass,
  mesocycleFocus?: MesocycleFocus | null,
): { min: number; max: number } {
  if (liftClass === 'dumbbell_isolation') {
    return { min: 8, max: 12 };
  }
  if (mesocycleFocus === 'strength') return { min: 4, max: 6 };
  if (mesocycleFocus === 'recomp') return { min: 5, max: 8 };
  return { min: 6, max: 10 };
}

export function computeSmartWeightIncrement(
  exerciseName: string,
  settings: AppSettings | null,
  currentWeight = 0,
  explicitEquipment?: ExerciseEquipment,
): number {
  const unit: WeightUnit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
  const liftClass = classifyLiftForProgression(exerciseName);

  if (hasExplicitGymInventory(settings)) {
    const gym = resolveActiveGym(settings);
    const source = classifyExerciseLoadSource(exerciseName, explicitEquipment);
    const next = stepWeightInGym(currentWeight, 1, exerciseName, gym, unit, explicitEquipment);
    if (source === 'dumbbell' || source === 'cable' || source === 'pin_machine') {
      return Math.max(0, Math.round((next - currentWeight) * 1000) / 1000);
    }

    const defaultStep = unit === 'lbs' ? 5 : 2.5;
    if (source === 'barbell' || source === 'plate_loaded_machine') {
      // Align the planned increment with a real plate combination, including loads between
      // nominal steps when the plate sizes are not multiples of the smallest plate.
      const desired = liftClass === 'compound_lower' ? defaultStep * 2 : defaultStep;
      const result = snapWeightToGym(currentWeight + desired, exerciseName, gym, unit, { explicitEquipment });
      return Math.round((Math.max(result.weight, next) - currentWeight) * 1000) / 1000;
    }
    return defaultStep;
  }

  if (isDumbbellLift(exerciseName)) {
    if (unit === 'lbs') {
      return currentWeight > 0 && currentWeight < 25 ? 2.5 : 5;
    }
    return currentWeight > 0 && currentWeight < 15 ? 1 : 2;
  }
  if (liftClass === 'compound_lower') {
    return unit === 'lbs' ? 10 : 5;
  }
  if (liftClass === 'dumbbell_isolation') {
    if (unit === 'lbs') {
      return currentWeight > 0 && currentWeight < 25 ? 2.5 : 5;
    }
    return currentWeight > 0 && currentWeight < 15 ? 1 : 2;
  }
  return unit === 'lbs' ? 5 : 2.5;
}

/**
 * Rounds weights to equipment-loadable steps (active gym inventory when configured,
 * otherwise legacy barbell plates / dumbbell steps, or nearest 0.5).
 */
export function roundSmartLoad(
  weight: number,
  exerciseName: string,
  settings: AppSettings | null,
  direction: SnapDirection = 'nearest',
  explicitEquipment?: ExerciseEquipment,
): number {
  if (!Number.isFinite(weight) || weight <= 0) return 0;

  const unit: WeightUnit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';

  if (hasExplicitGymInventory(settings)) {
    const gym = resolveActiveGym(settings);
    return snapWeightToGym(weight, exerciseName, gym, unit, { direction, explicitEquipment }).weight;
  }

  const hasEquipmentConfig = Boolean(
    (settings?.availablePlates && settings.availablePlates.length > 0) ||
      (typeof settings?.barbellWeight === 'number' && settings.barbellWeight > 0),
  );
  if (!hasEquipmentConfig) {
    return roundToHalf(weight);
  }

  if (isDumbbellLift(exerciseName)) {
    const step = unit === 'lbs' ? (weight < 25 ? 2.5 : 5) : weight < 15 ? 1 : 2;
    return roundToIncrement(weight, step, 0);
  }

  if (isBarbellLift(exerciseName)) {
    const plates =
      settings?.availablePlates && settings.availablePlates.length > 0
        ? settings.availablePlates
        : DEFAULT_PLATES[unit];
    const step = getSmallestWeightIncrement(plates, unit);
    const bar = resolveBarbellWeight(settings?.barbellWeight, unit);
    if (weight >= bar && step > 0) {
      const snapped = bar + Math.round((weight - bar) / step) * step;
      return Math.max(0, Math.round(snapped * 100) / 100);
    }
    return roundToIncrement(weight, step, 0);
  }

  return roundToHalf(weight);
}

/**
 * Detects whether a session met target completion & reps while ignoring trailing
 * unchecked bonus sets beyond the planned set count.
 */
function didSessionMeetTargets(
  sessionSets: Set[],
  plannedWorkingSets: Set[],
  trackingMode: ExerciseTrackingMode,
): boolean {
  const working = getRelevantSetsForCoach(sessionSets);
  if (working.length === 0) return false;

  const requiredCount =
    plannedWorkingSets.length > 0 && working.length > plannedWorkingSets.length
      ? plannedWorkingSets.length
      : working.length;

  for (let i = 0; i < requiredCount; i++) {
    const set = working[i];
    if (!set.completed) return false;

    const planned = plannedWorkingSets[i];
    if (!planned) continue;

    if (trackingMode === 'timed') {
      const plannedDur = planned.duration ?? 0;
      if (plannedDur > 0 && (set.duration ?? 0) < plannedDur) {
        return false;
      }
      continue;
    }

    const original = trackingMode === 'weight_reps' ? set.coachTarget : undefined;
    const plannedReps = original?.reps ?? planned.reps;
    const plannedWeight = original?.weight ?? planned.weight;
    // Skip rep-miss check on unconfigured placeholder sets (e.g. freestyle default reps with weight 0)
    // and allow heavier low-rep top sets to pass without triggering a false rep miss.
    const hasConfiguredTarget = trackingMode !== 'weight_reps' || plannedWeight > 0;
    const isSignificantlyHeavier = plannedWeight > 0 && set.weight > plannedWeight * 1.05;
    if (
      hasConfiguredTarget &&
      plannedReps > 0 &&
      !isSignificantlyHeavier &&
      (original || set.reps > 0) &&
      set.reps < plannedReps
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Detects a heavy top-set + lighter higher-rep back-off pattern.
 */
export function detectTopSetBackoffPattern(workingSets: Set[]): boolean {
  if (workingSets.length < 2) return false;
  const s0 = workingSets[0];
  const s1 = workingSets[1];
  return (
    s0.weight > 0 &&
    s1.weight > 0 &&
    s0.weight >= s1.weight * 1.08 &&
    s0.reps > 0 &&
    s1.reps >= s0.reps + 2
  );
}

function getRelevantSetsForCoach(sets: Set[]): Set[] {
  const working = sets.filter(isWorkingSet);
  return working.length > 0 ? working : sets;
}

function getAverageWorkingRpe(sets: Set[]): number | null {
  let sum = 0;
  let count = 0;
  for (const s of sets) {
    if (!s.completed || isWarmupSet(s)) continue;
    if (typeof s.rpe === 'number' && Number.isFinite(s.rpe) && s.rpe > 0) {
      sum += s.rpe;
      count++;
    }
  }
  return count > 0 ? Math.round((sum / count) * 10) / 10 : null;
}

function getMedianWorkingReps(sets: Set[]): number {
  const working = getRelevantSetsForCoach(sets)
    .map((s) => s.reps)
    .filter((r) => Number.isFinite(r) && r > 0)
    .sort((a, b) => a - b);
  if (working.length === 0) return 8;
  return working[Math.floor(working.length / 2)];
}

function roundToHalf(value: number): number {
  return Math.max(0, Math.round(value * 2) / 2);
}

function computeExerciseTargetLoad(
  weight: number,
  exercise: Exercise,
  settings: AppSettings | null,
  evaluation: CoachEvaluation,
): number {
  const { weightMultiplier, weightModifier, trackingMode } = evaluation;
  if (evaluation.profile && weightModifier === 0) {
    return roundSmartLoad(weight, exercise.name, settings, 'down', exercise.equipment);
  }
  if (evaluation.profile && weightModifier > 0) {
    const step = Math.min(weightModifier, computeSmartWeightIncrement(exercise.name, settings, weight, exercise.equipment));
    return roundSmartLoad(weight + step, exercise.name, settings, 'nearest', exercise.equipment);
  }
  if (!hasExplicitGymInventory(settings)) {
    return Math.max(0, roundSmartLoad(weight * weightMultiplier, exercise.name, settings) + weightModifier);
  }

  if (trackingMode === 'timed' || trackingMode === 'bodyweight_reps') {
    return roundToHalf(weight * weightMultiplier + weightModifier);
  }

  const equipment = exercise.equipment ?? (trackingMode === 'assisted_reps' ? 'Machine' : undefined);
  if (weightModifier > 0) {
    const increment = computeSmartWeightIncrement(exercise.name, settings, weight, equipment);
    return roundSmartLoad(weight + increment, exercise.name, settings, 'nearest', equipment);
  }
  if (trackingMode === 'assisted_reps' && weightModifier < 0) {
    const unit: WeightUnit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
    const gym = resolveActiveGym(settings);
    const lower = stepWeightInGym(weight, -1, exercise.name, gym, unit, equipment);
    if (lower > 0) return lower;
  }
  return roundSmartLoad(weight * weightMultiplier, exercise.name, settings, 'nearest', equipment);
}

function roundDurationSeconds(value: number): number {
  return Math.max(5, Math.round(value / 5) * 5);
}

export function coachHistory(exercise: Exercise, settings: AppSettings | null): Exercise['history'] {
  const mode = getExerciseTrackingMode(exercise);
  const logged = mode === 'weight_reps' || mode === 'timed'
    ? exercise.history.filter((entry) => entry.sets.some(set =>
      !isWarmupSet(set) && (set.completed || (mode === 'weight_reps' && (set.rpe ?? 0) > 0)),
    ))
    : exercise.history;
  if (!usesGymSpecificLoads(exercise) || !logged.some(entry => entry.gymId)) return logged;
  const gymId = hasExplicitGymInventory(settings)
    ? resolveActiveGym(settings).id
    : settings?.activeGymId ?? logged.at(-1)?.gymId;
  return logged.filter((entry) => entry.gymId === gymId);
}

function hasOtherGymLoads(exercise: Exercise, history: Exercise['history']): boolean {
  if (!usesGymSpecificLoads(exercise)) return false;
  const currentGymId = history.at(-1)?.gymId;
  return exercise.history.some((entry) =>
    entry.gymId && entry.gymId !== currentGymId && entry.sets.some((set) => set.completed && set.weight > 0),
  );
}

function prescribedHoldDuration(set: Set | undefined, exercise: Exercise, settings: AppSettings | null): number | undefined {
  const duration = set?.duration;
  if (duration && Number.isFinite(duration) && duration > 0 &&
      (exercise.generatedTimedTarget || !settings?.smartSuggestions)) return duration;
}

export function evaluateExerciseCoach(
  ex: Exercise,
  isDeload: boolean,
  settings: AppSettings | null,
  context?: SmartCoachContext,
): CoachEvaluation {
  const history = coachHistory(ex, settings);
  const sets = !history.length && hasOtherGymLoads(ex, history) ? ex.sets.map((set) => ({ ...set, weight: 0 })) : ex.sets;
  return evaluateCoach({ ...ex, sets, history }, isDeload, settings, context);
}

function evaluateCoach(
  ex: Exercise,
  isDeload: boolean,
  settings: AppSettings | null,
  context?: SmartCoachContext,
): CoachEvaluation {
  const base = evaluateBaseCoach(ex, isDeload, settings, context);
  if (!settings?.smartSuggestions || base.trackingMode !== 'weight_reps') return base;
  const reference = ex.history.at(-1)?.sets.find(hasCompletedWorkingLoad);
  if (!reference) return base;
  const profile = progressionProfile(ex.history);
  const personalized = profile ? evaluateProfileCoach(base, profile, reference, ex, settings, context) : base;
  const response = liftResponse(ex.history);
  const feedbackLabel = { helpful: 'Helpful', too_easy: 'Too easy', too_hard: 'Too hard' };
  const outcomeText = { met: 'met', short: 'fell short of', exceeded: 'went beyond' };
  const followUp = response.priorOutcome
    ? ` After your “${feedbackLabel[response.priorOutcome.feedback]}” rating, you ${outcomeText[response.priorOutcome.outcome]} the next logged target.`
    : '';
  const plateau = profile?.plateau;
  const holdWeight = roundSmartLoad(reference.weight, ex.name, settings, 'down', ex.equipment);
  const normalDay = base.status === 'overload' || base.status === 'maintain';
  const ready = context?.muscleReadiness?.readiness !== 'fatigued' &&
    (context?.todayReadinessScore ?? 100) >= 40;
  const matchingLoad = Math.abs(holdWeight - reference.weight) <= 0.025;
  const canAdjust = normalDay && ready && matchingLoad;
  const repRange = getTargetRepRange(base.liftClass, context?.mesocycle?.config?.goalFocus);
  const effortAllowsMore = base.avgRecentRpe === null || base.avgRecentRpe < 8.5;
  const atRepCeiling = reference.reps >= repRange.max;
  const plateauNote = plateau ? `Plateau across ${plateau.sessions} comparable workouts. ` : '';

  const adjustReps = (direction: 'more' | 'less' | 'same', reason: string): CoachEvaluation => {
    const addRep = direction === 'more';
    const repChange = direction === 'less' ? -1 : 0;
    return {
      ...personalized,
      plateau,
      status: addRep ? 'overload' : 'maintain',
      progressionKind: addRep ? 'double_reps' : 'hold',
      weightModifier: 0,
      repsModifier: repChange,
      firstWorkingRepsModifier: addRep ? 1 : undefined,
      repeatLastReps: repChange === 0,
      resetTargetReps: undefined,
      fastTracked: false,
      targetWeight: holdWeight,
      targetReps: Math.max(1, reference.reps + (addRep ? 1 : repChange)),
      rationale: `${plateauNote}${reason}${followUp}`,
    };
  };

  if (canAdjust && response.latestFeedback === 'too_hard') {
    if (reference.reps <= 1) return adjustReps('same', 'You rated the last target “Too hard”. Hold the single instead of increasing the load.');
    return adjustReps('less', 'You rated the last target “Too hard”. Keep the load and aim for one fewer rep per set.');
  }
  const progressionRestricted = profile && (profile.recentLowered >= 2 || profile.missedIncreases >= 2);
  if (canAdjust && !progressionRestricted && effortAllowsMore && !atRepCeiling &&
      response.latestFeedback === 'too_easy' && response.latestOutcome !== 'short' &&
      (personalized.status === 'maintain' || plateau)) {
    return adjustReps('more', 'You rated the last target “Too easy”. Add one rep to the first working set at the same load.');
  }
  const recentOutcome = response.priorOutcome;
  if (canAdjust && !response.latestFeedback && recentOutcome && personalized.status === 'overload' &&
      ((recentOutcome.feedback === 'too_hard' && recentOutcome.outcome === 'met') ||
        (recentOutcome.feedback === 'too_easy' && recentOutcome.outcome === 'short'))) {
    return adjustReps('same', 'Repeat the load and reps from your last workout before attempting another increase.');
  }
  if (canAdjust && plateau && !response.latestFeedback && !progressionRestricted) {
    if (effortAllowsMore && !atRepCeiling) {
      return adjustReps('more', 'Add one rep to the first working set at the same load.');
    }
    if (reference.reps > repRange.min) {
      return adjustReps('less', 'Try one easier session at the same load with one fewer rep per set, then rebuild.');
    }
    return adjustReps('same', 'Repeat the load and reps and allow a longer rest between working sets.');
  }

  const feedbackText = response.latestFeedback === 'helpful'
    ? 'You rated the last target “Helpful”. The usual progression rules still apply. '
    : response.latestFeedback ? `You rated the last target “${feedbackLabel[response.latestFeedback]}”. ` : '';
  return {
    ...personalized,
    plateau,
    rationale: `${plateauNote}${feedbackText}${personalized.rationale}${followUp}`,
  };
}

function evaluateProfileCoach(
  base: CoachEvaluation,
  profile: ProgressionProfile,
  reference: Set,
  ex: Exercise,
  settings: AppSettings,
  context?: SmartCoachContext,
): CoachEvaluation {
  const repeatedMisses = profile.missedIncreases >= 2;
  // Deloads, recovery holds, missed sessions and return-from-break rules take priority.
  if (base.status !== 'overload' && base.status !== 'maintain') {
    if (repeatedMisses && (base.status === 'auto_deload' || base.status === 'retry')) {
      return { ...base, rationale: `${profile.missedIncreases} heavier attempts fell short. ${base.rationale}` };
    }
    return base;
  }

  const result = { ...base, profile };
  const unit = settings.weightUnit ?? 'kg';
  const holdWeight = roundSmartLoad(reference.weight, ex.name, settings, 'down', ex.equipment);
  const stayAtLoad = (reason: string, addRep = false): CoachEvaluation => ({
    ...result, status: addRep ? 'overload' : 'maintain', progressionKind: addRep ? 'double_reps' : 'hold',
    weightModifier: 0, repsModifier: addRep ? 1 : 0, resetTargetReps: undefined, fastTracked: false,
    targetWeight: holdWeight, targetReps: reference.reps + (addRep ? 1 : 0), repeatLastReps: !addRep, rationale: reason,
  });
  if (Math.abs(holdWeight - reference.weight) > 0.025) {
    return stayAtLoad(holdWeight > reference.weight
      ? 'Your previous weight is below this gym’s minimum. Check the equipment or swap this exercise.'
      : 'Your previous weight is unavailable here. Check this gym’s closest lower load before starting.');
  }
  if (profile.recentLowered >= 2) {
    return stayAtLoad('You chose a lighter load in two or more recent workouts. Repeat your last working load.');
  }
  if (base.status === 'maintain') return result;
  const maxReps = getTargetRepRange(base.liftClass, context?.mesocycle?.config?.goalFocus).max;
  if (repeatedMisses && profile.cleanAtLoad < 3) {
    const addRep = profile.cleanAtLoad > 0 && reference.reps < maxReps;
    return stayAtLoad(`${profile.missedIncreases} heavier attempts fell short. ${addRep
      ? 'Build one more rep before increasing the load.' : 'Repeat this load before the next increase.'}`, addRep);
  }
  if (base.weightModifier <= 0) return result;
  // Learn the size of a successful jump without exceeding the normal step for this lift.
  const step = Math.min(profile.typicalStep ?? base.weightModifier, base.weightModifier);
  const personalized = { ...result, weightModifier: step };
  const weight = computeExerciseTargetLoad(reference.weight, ex, settings, personalized);
  if (weight <= holdWeight || (profile.typicalStep !== null && weight - holdWeight > profile.typicalStep + 0.05)) {
    const addRep = reference.reps < maxReps;
    return stayAtLoad(addRep
      ? 'The next available load exceeds your usual increase. Add one rep at this load.'
      : 'Your usual increase is unavailable here. Keep the current load and reps.', addRep);
  }
  const delta = Number((weight - holdWeight).toFixed(2));
  return {
    ...personalized, targetWeight: weight,
    rationale: profile.typicalStep !== null
      ? `Based on ${profile.successfulIncreases} successful increases, try adding ${delta} ${unit}${base.resetTargetReps ? ` and reset to ${base.resetTargetReps} reps` : ''}.`
      : base.rationale,
  };
}

function evaluateBaseCoach(
  ex: Exercise,
  isDeload: boolean,
  settings: AppSettings | null,
  context?: SmartCoachContext,
): CoachEvaluation {
  const trackingMode = getExerciseTrackingMode(ex);
  const liftClass = classifyLiftForProgression(ex.name);
  const unit: WeightUnit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
  const unitLabel = unit;
  const effortScale = settings?.effortScale || 'rpe';
  const history = ex.history;
  const lastSession = history[history.length - 1];
  const secondLastSession = history[history.length - 2];

  const lastWorkingSets = lastSession ? getRelevantSetsForCoach(lastSession.sets) : [];
  // Do not compare older sessions to the extra rep we just suggested in the live form.
  const plannedWorkingSets = ex.sets.filter(isWorkingSet).map((set, i) =>
    context?.previewGenerated && set.coachTarget && lastWorkingSets[i] ? lastWorkingSets[i] : set,
  );
  const fallbackSet = plannedWorkingSets[0] ?? ex.sets[0];
  const refSet = lastWorkingSets.find((set) => getSetType(set) === 'working') ?? lastWorkingSets[0] ?? fallbackSet;
  const targetWeight = refSet?.weight || 0;
  const suggestedReps = context?.previewGenerated
    ? ex.sets.find((set) => getSetType(set) === 'working')?.coachTarget?.reps
    : undefined;
  const targetReps = suggestedReps || fallbackSet?.reps || refSet?.reps || 8;
  const explicitHold = trackingMode === 'timed' ? prescribedHoldDuration(fallbackSet, ex, settings) : undefined;
  const targetDuration = explicitHold ?? refSet?.duration ?? fallbackSet?.duration ?? 45;

  const mesocycleDeload = Boolean(
    context?.mesocycle &&
      !context.mesocycle.isCompleted &&
      context.mesocycle.currentWeekSpec.isDeload,
  );
  const effectiveDeload = isDeload || mesocycleDeload;

  const now = context?.now ?? Date.now();
  const daysSinceLastSession =
    lastSession && lastSession.date > 1_000_000_000_000 && now >= lastSession.date
      ? Math.floor((now - lastSession.date) / (24 * 60 * 60 * 1000))
      : null;

  const baseFields = {
    trackingMode,
    liftClass,
    targetWeight,
    targetReps,
    targetDuration,
    repsModifier: 0,
    durationModifier: 0,
    fastTracked: false,
    daysSinceLastSession,
  };

  const withComputedTargets = (ev: CoachEvaluation): CoachEvaluation => {
    if (ev.status === 'first_session') return ev;
    const computedWeight =
      trackingMode === 'timed'
        ? roundToHalf(targetWeight * (ev.status === 'deload_day' ? 0.6 : 1))
        : computeExerciseTargetLoad(targetWeight, ex, settings, ev);
    const computedReps = nextWorkingReps(ev, refSet, targetReps);
    const computedDuration =
      trackingMode === 'timed'
        ? ev.status === 'deload_day'
          ? roundDurationSeconds(targetDuration * 0.6)
          : ev.status === 'auto_deload'
            ? roundDurationSeconds(targetDuration * (ev.deloadReductionPct >= 15 ? 0.85 : 0.9))
            : Math.max(5, Math.round(targetDuration + ev.durationModifier))
        : targetDuration;
    return {
      ...ev,
      targetWeight: computedWeight,
      targetReps: computedReps,
      targetDuration: computedDuration,
    };
  };

  if (effectiveDeload) {
    return withComputedTargets({
      ...baseFields,
      status: 'deload_day',
      progressionKind: 'deload',
      weightMultiplier: trackingMode === 'assisted_reps' ? 1.2 : 0.6,
      weightModifier: 0,
      consecutiveFails: 0,
      deloadReductionPct: 40,
      avgRecentRpe: null,
      rationale: mesocycleDeload
        ? `Week ${context!.mesocycle!.currentWeek} Deload — submaximal recovery loads.`
        : 'Scheduled deload day — 60% load to clear accumulated fatigue.',
    });
  }

  if (!lastSession || lastSession.sets.length === 0) {
    return {
      ...baseFields,
      status: 'first_session',
      progressionKind: 'hold',
      weightMultiplier: 1,
      weightModifier: 0,
      consecutiveFails: 0,
      deloadReductionPct: 0,
      avgRecentRpe: null,
      rationale: 'No prior logs yet — build a clean technical baseline.',
    };
  }

  if (explicitHold !== undefined) {
    return {
      ...baseFields,
      status: 'maintain',
      progressionKind: 'hold',
      weightMultiplier: 1,
      weightModifier: 0,
      consecutiveFails: 0,
      deloadReductionPct: 0,
      avgRecentRpe: null,
      rationale: 'Follow the prescribed hold duration.',
    };
  }

  // Layoff / Detraining Guard (3+ weeks away on real epoch timestamps)
  if (
    daysSinceLastSession !== null &&
    daysSinceLastSession >= 21 &&
    trackingMode === 'weight_reps'
  ) {
    const pct = daysSinceLastSession >= 42 ? 15 : 10;
    const multiplier = daysSinceLastSession >= 42 ? 0.85 : 0.9;
    return withComputedTargets({
      ...baseFields,
      status: 'layoff_ramp',
      progressionKind: 'ramp_in',
      weightMultiplier: multiplier,
      weightModifier: 0,
      consecutiveFails: 0,
      deloadReductionPct: pct,
      avgRecentRpe: getAverageWorkingRpe(lastSession.sets),
      rationale: `${daysSinceLastSession}d since last logged — -${pct}% welcome-back ramp to guard joints & DOMS.`,
    });
  }

  let consecutiveFails = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    // Only compare history against planned working rep targets when not inside a live-edited session check.
    const met = didSessionMeetTargets(history[i].sets, plannedWorkingSets, trackingMode);
    if (!met) consecutiveFails++;
    else break;
  }

  const lastAllCompleted = didSessionMeetTargets(lastSession.sets, plannedWorkingSets, trackingMode);
  const prevAllCompleted = secondLastSession
    ? didSessionMeetTargets(secondLastSession.sets, plannedWorkingSets, trackingMode)
    : false;
  const avgRecentRpe = getAverageWorkingRpe(lastSession.sets);
  const avgEffortLabel = avgRecentRpe !== null ? formatEffortLabel(avgRecentRpe, effortScale) : '';
  const easyThresholdLabel = effortScale === 'rir' ? 'RIR ≥ 3' : 'RPE ≤ 7.0';

  if (consecutiveFails >= 2) {
    if (settings?.autoDeload) {
      const reductionPct = consecutiveFails >= 3 ? 15 : 10;
      const weightMultiplier =
        trackingMode === 'assisted_reps'
          ? consecutiveFails >= 3
            ? 1.15
            : 1.1
          : consecutiveFails >= 3
            ? 0.85
            : 0.9;
      return withComputedTargets({
        ...baseFields,
        status: 'auto_deload',
        progressionKind: 'deload',
        weightMultiplier,
        weightModifier: 0,
        consecutiveFails,
        deloadReductionPct: reductionPct,
        avgRecentRpe,
        rationale: `${consecutiveFails} consecutive misses — Auto-Deload ${reductionPct}% to rebuild momentum.`,
      });
    }

    return withComputedTargets({
      ...baseFields,
      status: 'retry',
      progressionKind: 'hold',
      weightMultiplier: 1,
      weightModifier: 0,
      consecutiveFails,
      deloadReductionPct: 0,
      avgRecentRpe,
      rationale: `${consecutiveFails} consecutive misses — hold target until every working set lands.`,
    });
  }

  if (!lastAllCompleted) {
    return withComputedTargets({
      ...baseFields,
      status: 'retry',
      progressionKind: 'hold',
      weightMultiplier: 1,
      weightModifier: 0,
      consecutiveFails,
      deloadReductionPct: 0,
      avgRecentRpe,
      rationale: 'Missed target reps last session — repeat load & finish every working set cleanly.',
    });
  }

  // Easy-Session Fast-Track: RPE <= 7.0 (RIR >= 3) unlocks progression after 1 clean session
  const fastTracked = Boolean(
    lastAllCompleted &&
      !prevAllCompleted &&
      avgRecentRpe !== null &&
      avgRecentRpe <= 7.0,
  );
  const eligibleToOverload = Boolean(
    settings?.smartSuggestions && lastAllCompleted && (prevAllCompleted || fastTracked),
  );

  if (eligibleToOverload) {
    if (avgRecentRpe !== null && avgRecentRpe >= 9.5) {
      return withComputedTargets({
        ...baseFields,
        status: 'rpe_hold',
        progressionKind: 'hold',
        weightMultiplier: 1,
        weightModifier: 0,
        consecutiveFails: 0,
        deloadReductionPct: 0,
        avgRecentRpe,
        rationale: `Last session averaged ${avgEffortLabel} — consolidate load before jumping weight.`,
      });
    }

    if (
      context?.mesocycle &&
      !context.mesocycle.isCompleted &&
      context.mesocycle.currentWeekSpec.phase === 'accumulation' &&
      avgRecentRpe !== null &&
      avgRecentRpe >= 9.0
    ) {
      const capLabel = formatMesocycleTargetEffort(
        context.mesocycle.currentWeekSpec.targetRpeRange,
        effortScale,
      );
      return withComputedTargets({
        ...baseFields,
        status: 'rpe_hold',
        progressionKind: 'hold',
        weightMultiplier: 1,
        weightModifier: 0,
        consecutiveFails: 0,
        deloadReductionPct: 0,
        avgRecentRpe,
        rationale: `Accumulation cap (${capLabel}) reached at ${avgEffortLabel} — hold load.`,
      });
    }

    if (context?.muscleReadiness?.readiness === 'fatigued') {
      return withComputedTargets({
        ...baseFields,
        status: 'fatigue_hold',
        progressionKind: 'hold',
        weightMultiplier: 1,
        weightModifier: 0,
        consecutiveFails: 0,
        deloadReductionPct: 0,
        avgRecentRpe,
        rationale: `${context.muscleReadiness.muscle} still fatigued (${context.muscleReadiness.recoveryPercent}% ready) — holding target to protect recovery.`,
      });
    }

    if (typeof context?.todayReadinessScore === 'number' && context.todayReadinessScore < 40) {
      return withComputedTargets({
        ...baseFields,
        status: 'fatigue_hold',
        progressionKind: 'hold',
        weightMultiplier: 1,
        weightModifier: 0,
        consecutiveFails: 0,
        deloadReductionPct: 0,
        avgRecentRpe,
        rationale: `Low daily readiness (${context.todayReadinessScore}/100) — holding load today to protect recovery.`,
      });
    }

    if (trackingMode === 'timed') {
      return withComputedTargets({
        ...baseFields,
        status: 'overload',
        progressionKind: 'duration',
        weightMultiplier: 1,
        weightModifier: 0,
        durationModifier: 5,
        consecutiveFails: 0,
        deloadReductionPct: 0,
        avgRecentRpe,
        fastTracked,
        rationale: fastTracked
          ? `Easy timed hold (${avgEffortLabel}) — fast-tracked +5s target.`
          : '2 clean hold sessions — adding +5s duration overload.',
      });
    }

    if (trackingMode === 'assisted_reps') {
      let assistStep = unit === 'lbs' ? 5 : 2.5;
      if (hasExplicitGymInventory(settings)) {
        const gym = resolveActiveGym(settings);
        const equipment = ex.equipment ?? 'Machine';
        const lower = stepWeightInGym(targetWeight, -1, ex.name, gym, unit, equipment);
        if (lower === 0) {
          return withComputedTargets({
            ...baseFields,
            status: 'overload',
            progressionKind: 'double_reps',
            weightMultiplier: 1,
            weightModifier: 0,
            repsModifier: 1,
            consecutiveFails: 0,
            deloadReductionPct: 0,
            avgRecentRpe,
            fastTracked,
            rationale: `At the minimum assistance for ${gym.name}, adding +1 rep.`,
          });
        }
        assistStep = Math.round((targetWeight - lower) * 1000) / 1000;
      }
      return withComputedTargets({
        ...baseFields,
        status: 'overload',
        progressionKind: 'load',
        weightMultiplier: 1,
        weightModifier: -assistStep,
        consecutiveFails: 0,
        deloadReductionPct: 0,
        avgRecentRpe,
        fastTracked,
        rationale: fastTracked
          ? `Low effort (${avgEffortLabel}) — fast-tracked -${assistStep} ${unitLabel} less assistance.`
          : `2 clean sessions — reducing assistance by ${assistStep} ${unitLabel}.`,
      });
    }

    if (trackingMode === 'bodyweight_reps') {
      const bwStep = unit === 'lbs' ? 5 : 2.5;
      const usesAddedLoad = lastWorkingSets.some((s) => (s.weight || 0) > 0);
      return withComputedTargets({
        ...baseFields,
        status: 'overload',
        progressionKind: usesAddedLoad ? 'load' : 'double_reps',
        weightMultiplier: 1,
        weightModifier: usesAddedLoad ? bwStep : 0,
        repsModifier: usesAddedLoad ? 0 : 1,
        consecutiveFails: 0,
        deloadReductionPct: 0,
        avgRecentRpe,
        fastTracked,
        rationale: usesAddedLoad
          ? `Clean weighted bodyweight work — adding +${bwStep} ${unitLabel}.`
          : 'Clean bodyweight sets — +1 rep progression across working sets.',
      });
    }

    // Standard weighted lift: Equipment-Aware Double Progression
    const lastWeightRef =
      lastWorkingSets.length > 0
        ? Math.max(...lastWorkingSets.map((s) => s.weight || 0))
        : targetWeight;
    const hasInventory = hasExplicitGymInventory(settings);
    const inc = computeSmartWeightIncrement(ex.name, settings, hasInventory ? targetWeight : lastWeightRef, ex.equipment);
    const lastMedianReps = getMedianWorkingReps(lastSession.sets);
    const repRange = getTargetRepRange(liftClass, context?.mesocycle?.config?.goalFocus);

    // Ceiling Auto-Pivot: if active gym's max DB / cable / pin-machine weight is already reached,
    // pivot overload cleanly to +1 rep instead of recommending an unavailable weight.
    if (hasInventory && lastWeightRef > 0) {
      const activeGym = resolveActiveGym(settings);
      const maxWeight = getGymLoadMax(ex.name, activeGym, ex.equipment);
      if (maxWeight !== null && lastWeightRef >= maxWeight - 1e-6) {
        return withComputedTargets({
          ...baseFields,
          status: 'overload',
          progressionKind: 'double_reps',
          weightMultiplier: 1,
          weightModifier: 0,
          repsModifier: 1,
          consecutiveFails: 0,
          deloadReductionPct: 0,
          avgRecentRpe,
          fastTracked,
          rationale: `At ${activeGym.name} max (${maxWeight} ${unitLabel}) — progressing +1 rep instead.`,
        });
      }
    }

    if (liftClass === 'dumbbell_isolation' && lastMedianReps >= 5) {
      if (lastMedianReps < repRange.max) {
        const nextRepGoal = lastMedianReps + 1;
        return withComputedTargets({
          ...baseFields,
          status: 'overload',
          progressionKind: 'double_reps',
          weightMultiplier: 1,
          weightModifier: 0,
          repsModifier: 1,
          consecutiveFails: 0,
          deloadReductionPct: 0,
          avgRecentRpe,
          fastTracked,
          rationale: `Double progression: keep ${lastWeightRef} ${unitLabel} and climb ${lastMedianReps} → ${nextRepGoal} reps (bump weight at ${repRange.max}).`,
        });
      }

      // Hit top of rep range -> bump load + reset uniformly to range floor
      const resetTargetReps = repRange.min;
      const resetDelta = resetTargetReps - lastMedianReps;
      return withComputedTargets({
        ...baseFields,
        status: 'overload',
        progressionKind: 'double_weight_reset',
        weightMultiplier: 1,
        weightModifier: inc,
        repsModifier: resetDelta,
        resetTargetReps,
        consecutiveFails: 0,
        deloadReductionPct: 0,
        avgRecentRpe,
        fastTracked,
        rationale: `Hit ${lastMedianReps} reps top-of-range! Bumping +${inc} ${unitLabel} and resetting to ${resetTargetReps} reps.`,
      });
    }

    const rpeText = avgRecentRpe !== null ? ` at avg ${avgEffortLabel}` : '';
    return withComputedTargets({
      ...baseFields,
      status: 'overload',
      progressionKind: 'load',
      weightMultiplier: 1,
      weightModifier: inc,
      consecutiveFails: 0,
      deloadReductionPct: 0,
      avgRecentRpe,
      fastTracked,
      rationale: fastTracked
        ? `Fast-tracked (${avgEffortLabel}, ${easyThresholdLabel}) — stepping +${inc} ${unitLabel}.`
        : `2 clean sessions${rpeText} — +${inc} ${unitLabel} progressive overload.`,
    });
  }

  return withComputedTargets({
    ...baseFields,
    status: 'maintain',
    progressionKind: 'hold',
    weightMultiplier: 1,
    weightModifier: 0,
    consecutiveFails: 0,
    deloadReductionPct: 0,
    avgRecentRpe,
    rationale: `1 clean session banked — repeat load once more (or hit ${easyThresholdLabel}) to unlock overload.`,
  });
}

function nextWorkingReps(evaluation: CoachEvaluation, previous: Set | undefined, planned: number, firstWorking = true): number {
  if (evaluation.firstWorkingRepsModifier && firstWorking) {
    return Math.max(1, (previous?.reps || planned || 8) + evaluation.firstWorkingRepsModifier);
  }
  if (evaluation.repeatLastReps && previous) return previous.reps;
  if (evaluation.resetTargetReps !== undefined) return evaluation.resetTargetReps;
  if (evaluation.repsModifier !== 0) {
    return Math.max(1, (previous?.reps || planned || 8) + evaluation.repsModifier);
  }
  // A missed set can become the next program template. Retain the goal that was missed.
  if (evaluation.status === 'retry' && previous?.coachTarget &&
      previous.reps < previous.coachTarget.reps && previous.weight === previous.coachTarget.weight) {
    return previous.coachTarget.reps;
  }
  return planned;
}

export function computeSmartSets(
  ex: Exercise,
  isDeload: boolean,
  settings: AppSettings | null,
  context?: SmartCoachContext,
): Set[] {
  const history = coachHistory(ex, settings);
  const hasCrossGymLoads = hasOtherGymLoads(ex, history);
  let newSets = !history.length && hasCrossGymLoads ? ex.sets.map((set) => ({ ...set, weight: 0 })) : [...ex.sets];
  const lastSession = history[history.length - 1];
  const evaluation = evaluateCoach({ ...ex, sets: newSets, history }, isDeload, settings, context);
  const mode = evaluation.trackingMode;

  if (evaluation.status === 'deload_day') {
    const baseSession = lastSession || null;
    if (baseSession && baseSession.sets.length > 0) {
      newSets = newSets.map((s, i) => {
        const ls = baseSession.sets[i] || baseSession.sets[baseSession.sets.length - 1];
        if (mode === 'timed') {
          const baseDuration = prescribedHoldDuration(s, ex, settings) ?? ls.duration ?? s.duration ?? 45;
          return {
            ...s,
            id: s.id || generateId(),
            weight: roundToHalf((ls.weight || 0) * 0.6),
            reps: s.reps,
            duration: roundDurationSeconds(baseDuration * 0.6),
            completed: false,
            rpe: undefined,
          };
        }
        return {
          ...s,
          id: s.id || generateId(),
          weight: computeExerciseTargetLoad(ls.weight, ex, settings, evaluation),
          reps: s.reps,
          completed: false,
          rpe: undefined,
        };
      });
    } else {
      newSets = newSets.map((s) => ({
        ...s,
        weight: computeExerciseTargetLoad(s.weight, ex, settings, evaluation),
        ...(mode === 'timed'
          ? { duration: roundDurationSeconds((s.duration ?? 45) * 0.6) }
          : {}),
        completed: false,
        rpe: undefined,
      }));
    }
  } else if (lastSession && lastSession.sets.length > 0) {
    const lastWarmups = lastSession.sets.filter(isWarmupSet);
    const lastWorking = lastSession.sets.filter(isWorkingSet);
    const firstOrdinary = newSets.findIndex((set) => getSetType(set) === 'working');
    const priorOrdinary = lastWorking.find(hasCompletedWorkingLoad);
    const ordinarySets = lastWorking.filter((set) => getSetType(set) === 'working');
    let warmupIdx = 0;
    let workingIdx = 0;
    let ordinaryIdx = 0;

    newSets = newSets.map((s, i) => {
      if (isWarmupSet(s)) {
        const prevWarmup = lastWarmups[warmupIdx];
        warmupIdx++;
        return {
          ...s,
          id: s.id || generateId(),
          weight: prevWarmup?.weight ?? (hasCrossGymLoads ? 0 : s.weight),
          reps: s.reps,
          ...(mode === 'timed'
            ? { duration: prescribedHoldDuration(s, ex, settings) ?? prevWarmup?.duration ?? s.duration ?? 30 }
            : {}),
          completed: false,
          setType: 'warmup',
          rpe: undefined,
        };
      }

      const ordinary = getSetType(s) === 'working' && ordinarySets.length
        ? ordinarySets[ordinaryIdx++] ?? ordinarySets[ordinarySets.length - 1]
        : undefined;
      const ls = ordinary ?? (
        lastWorking[workingIdx] ||
        lastWorking[lastWorking.length - 1] ||
        lastSession.sets[i] ||
        lastSession.sets[lastSession.sets.length - 1]);
      workingIdx++;

      if (mode === 'timed') {
        const baseDuration = ls.duration ?? s.duration ?? 45;
        let nextDuration = baseDuration;
        if (evaluation.status === 'auto_deload') {
          const factor = evaluation.deloadReductionPct >= 15 ? 0.85 : 0.9;
          nextDuration = roundDurationSeconds(baseDuration * factor);
        } else {
          nextDuration = Math.max(5, Math.round(baseDuration + evaluation.durationModifier));
        }

        return {
          ...s,
          id: s.id || generateId(),
          weight: ls.weight ?? s.weight,
          reps: s.reps,
          duration: prescribedHoldDuration(s, ex, settings) ?? nextDuration,
          completed: false,
          rpe: undefined,
        };
      }

      const firstWorking = i === firstOrdinary;
      const reference = (firstWorking && evaluation.firstWorkingRepsModifier ? priorOrdinary : undefined) ?? ls;
      const newWeight = computeExerciseTargetLoad(reference.weight, ex, settings, evaluation);
      const nextReps = nextWorkingReps(evaluation, reference, s.reps, firstWorking);

      return {
        ...s,
        id: s.id || generateId(),
        weight: newWeight,
        reps: nextReps,
        completed: false,
        rpe: undefined,
      };
    });
  } else {
    newSets = newSets.map((set) => ({
      ...set,
      ...(mode === 'timed' ? { duration: set.duration ?? 45 } : {}),
      completed: false,
      rpe: undefined,
    }));
  }

  const track = settings?.smartSuggestions && mode === 'weight_reps' &&
    ['overload', 'maintain', 'retry'].includes(evaluation.status);
  const gymSpecific = usesGymSpecificLoads(ex) && (mode === 'weight_reps' || mode === 'assisted_reps');
  return newSets.map(({ coachTarget: _old, gymAutofill: _previous, ...set }, index) => {
    const target = { weight: set.weight, reps: set.reps };
    return {
      ...set,
      ...(gymSpecific && { gymAutofill: { ...target, plannedWeight: ex.sets[index].weight, plannedReps: ex.sets[index].reps } }),
      ...(track && getSetType(set) === 'working' && set.weight > 0 && set.reps > 0 && { coachTarget: target }),
    };
  });
}

/** Refresh machine prescriptions while retaining inputs the user changed in the draft. */
export function refreshGymCoachSets(
  exercise: Exercise,
  isDeload: boolean,
  settings: AppSettings | null,
  context?: SmartCoachContext,
): Exercise {
  if (!usesGymSpecificLoads(exercise) || exercise.sets.some((set) => set.completed)) return exercise;
  const previousTargets = exercise.sets.map((set) => set.gymAutofill ?? set.coachTarget);
  if (!previousTargets.some(Boolean)) return exercise;

  const fresh = computeSmartSets({
    ...exercise,
    sets: exercise.sets.map((set) => ({
      ...set,
      weight: set.gymAutofill?.plannedWeight ?? set.weight,
      reps: set.gymAutofill?.plannedReps ?? set.reps,
    })),
  }, isDeload, settings, context);

  return {
    ...exercise,
    sets: exercise.sets.map((set, index) => {
      const previous = previousTargets[index];
      if (!previous) return set;
      const next = fresh[index];
      const keepWeight = set.weight !== previous.weight;
      const keepReps = set.reps !== previous.reps;
      return {
        ...set,
        weight: keepWeight ? set.weight : next.weight,
        reps: keepReps ? set.reps : next.reps,
        coachTarget: next.coachTarget,
        gymAutofill: next.gymAutofill && {
          ...next.gymAutofill,
          weight: keepWeight ? previous.weight : next.weight,
          reps: keepReps ? previous.reps : next.reps,
        },
      };
    }),
  };
}

/**
 * Evaluates the most recently completed working set vs the next pending working set
 * to suggest real-time mid-session autoregulation (-5% when near failure, +5% when easy).
 */
export function evaluateLiveSetAutoregulation(
  exercise: Exercise,
  settings: AppSettings | null,
): LiveSetAutoregulation | null {
  const mode = getExerciseTrackingMode(exercise);
  if (mode !== 'weight_reps' || !settings?.smartSuggestions) return null;

  const workingPairs = exercise.sets
    .map((set, index) => ({ set, index }))
    .filter(({ set }) => !isWarmupSet(set));

  let lastDoneIdx = -1;
  for (let i = 0; i < workingPairs.length; i++) {
    if (workingPairs[i].set.completed) lastDoneIdx = i;
  }
  if (lastDoneIdx === -1) return null;

  const pendingPairs = workingPairs.slice(lastDoneIdx + 1).filter(({ set }) => !set.completed);
  const nextPending = pendingPairs[0];
  if (!nextPending || nextPending.set.weight <= 0) return null;
  const remainingPendingSetIds = pendingPairs.map(({ set }) => set.id);

  const lastDone = workingPairs[lastDoneIdx].set;
  const baseWeight = lastDone.weight > 0 ? lastDone.weight : nextPending.set.weight;
  if (baseWeight <= 0) return null;
  const currentWeight = nextPending.set.weight;
  const rpe = typeof lastDone.rpe === 'number' && Number.isFinite(lastDone.rpe) ? lastDone.rpe : null;
  const effortLabel = rpe !== null ? formatEffortLabel(rpe, settings?.effortScale || 'rpe') : '';
  const unitLabel = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';

  // Top-set + back-off detection: calibrate back-off sets at -12% of completed top set.
  const allWorkingSets = workingPairs.map((p) => p.set);
  const isTopToBackoff =
    lastDoneIdx === 0 &&
    (detectTopSetBackoffPattern(allWorkingSets) ||
      (lastDone.weight >= nextPending.set.weight * 1.08 &&
        lastDone.reps > 0 &&
        nextPending.set.reps >= lastDone.reps + 2));
  if (isTopToBackoff) {
    const backoffPct = rpe !== null && rpe >= 9.5 ? 15 : 12;
    const backoffFactor = 1 - backoffPct / 100;
    const backoffWeight = roundSmartLoad(lastDone.weight * backoffFactor, exercise.name, settings, 'nearest', exercise.equipment);
    if (rpe !== null && rpe >= 9.5 && backoffWeight >= currentWeight) {
      return null;
    }
    if (
      backoffWeight > 0 &&
      backoffWeight < lastDone.weight &&
      Math.abs(backoffWeight - currentWeight) >= 1
    ) {
      return {
        kind: 'backoff',
        direction: backoffWeight > currentWeight ? 'bump' : 'drop',
        nextSetId: nextPending.set.id,
        nextSetIndex: nextPending.index,
        remainingPendingSetIds,
        currentWeight,
        suggestedWeight: backoffWeight,
        deltaWeight: Math.round((backoffWeight - currentWeight) * 10) / 10,
        reason: `Top set ${lastDone.weight}${unitLabel} logged — calibrate back-off sets (-${backoffPct}%) to ${backoffWeight}${unitLabel}.`,
      };
    }
    return null;
  }

  // Skip rep-delta comparisons across ascending pyramid transitions (heavier fewer reps planned).
  const isAscendingPyramid =
    nextPending.set.weight > lastDone.weight * 1.05 &&
    nextPending.set.reps > 0 &&
    lastDone.reps > nextPending.set.reps;

  let factor = 1;
  let direction: 'drop' | 'bump' | null = null;
  let reason = '';

  if (rpe !== null && rpe >= 9.5) {
    factor = 0.95;
    direction = 'drop';
    reason = `Set ${lastDoneIdx + 1} hit ${effortLabel} — trim -5% from ${baseWeight}${unitLabel} to stay in target reps cleanly.`;
  } else if (!isAscendingPyramid && lastDone.reps > 0 && lastDone.reps <= nextPending.set.reps - 2) {
    factor = 0.95;
    direction = 'drop';
    reason = `Reps dipped on Set ${lastDoneIdx + 1} — drop -5% from ${baseWeight}${unitLabel} on next set for quality volume.`;
  } else if (rpe !== null && rpe <= 6.5) {
    factor = 1.05;
    direction = 'bump';
    reason = `Set ${lastDoneIdx + 1} felt light (${effortLabel}) — bump +5% from ${baseWeight}${unitLabel} on next set.`;
  } else if (!isAscendingPyramid && lastDone.reps >= nextPending.set.reps + 3) {
    factor = 1.05;
    direction = 'bump';
    reason = `Crushed +${lastDone.reps - nextPending.set.reps} extra reps at ${baseWeight}${unitLabel} — nudge +5% on next set.`;
  }

  if (!direction) return null;
  // Coarse equipment can make the closest load to a 5% adjustment the current weight.
  const suggestedWeight = roundSmartLoad(baseWeight * factor, exercise.name, settings, 'nearest', exercise.equipment);
  if (direction === 'bump' && (suggestedWeight <= baseWeight || suggestedWeight <= currentWeight)) {
    return null;
  }
  if (direction === 'drop' && (suggestedWeight >= baseWeight || suggestedWeight >= currentWeight)) {
    return null;
  }
  const deltaWeight = Math.round((suggestedWeight - currentWeight) * 10) / 10;
  if (deltaWeight === 0) return null;

  return {
    kind: 'autoregulate',
    direction,
    nextSetId: nextPending.set.id,
    nextSetIndex: nextPending.index,
    remainingPendingSetIds,
    currentWeight,
    suggestedWeight,
    deltaWeight,
    reason,
  };
}

/**
 * Generates a post-workout debrief projecting next-session targets across every exercise trained.
 */
export function buildPostWorkoutCoachDebrief(
  session: WorkoutSession,
  settings: AppSettings | null,
  muscleRecovery: MuscleRecoveryStatus[] = [],
  mesocycle?: MesocycleProgressSummary | null,
): PostWorkoutCoachDebrief {
  const unitLabel = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
  const overloadReady: DebriefExerciseProjection[] = [];
  const holdOrConsolidate: DebriefExerciseProjection[] = [];
  const deloadOrRetry: DebriefExerciseProjection[] = [];

  let rpeSum = 0;
  let rpeCount = 0;
  const trainedMuscles = new Set<BroadMuscleGroup>();

  for (const ex of session.exercisesSnapshot || []) {
    const mode = getExerciseTrackingMode(ex);
    const { primary } = resolveExerciseBroadMuscles(ex);
    if (primary) trainedMuscles.add(primary);
    const muscleReadiness = primary
      ? muscleRecovery.find((m) => m.muscle === primary) ?? null
      : null;

    for (const s of ex.sets || []) {
      if (s.completed && !isWarmupSet(s) && typeof s.rpe === 'number' && s.rpe > 0) {
        rpeSum += s.rpe;
        rpeCount++;
      }
    }

    // Deduplicate current session ID before appending to simulate NEXT session's recommendation.
    const priorHistory = (ex.history || []).filter((h) => h.sessionId !== session.id);
    const simulatedEx: Exercise = {
      ...ex,
      ...(ex.generatedTimedTarget && ex.sets.some(set => set.completed && set.duration)
        ? { generatedTimedTarget: undefined }
        : {}),
      history: [
        ...priorHistory,
        exerciseHistoryEntry(session, ex.sets),
      ],
    };

    const nextContext: SmartCoachContext = {
      now: session.date,
      mesocycle,
      muscleReadiness,
    };
    const nextEval = evaluateExerciseCoach(simulatedEx, false, settings, nextContext);
    const nextSets = computeSmartSets(simulatedEx, false, settings, nextContext);
    const nextWorking = nextSets.find(isWorkingSet) ?? nextSets[0];

    let nextTargetSummary = 'Keep building';
    if (nextWorking) {
      if (mode === 'timed') {
        nextTargetSummary = `${nextWorking.duration ?? 45}s`;
      } else if (mode === 'assisted_reps') {
        nextTargetSummary = `-${nextWorking.weight}${unitLabel} × ${nextWorking.reps}`;
      } else if (mode === 'bodyweight_reps' && nextWorking.weight === 0) {
        nextTargetSummary = `BW × ${nextWorking.reps}`;
      } else {
        nextTargetSummary = `${nextWorking.weight} ${unitLabel} × ${nextWorking.reps}`;
      }
    }

    const projection: DebriefExerciseProjection = {
      exerciseName: ex.name,
      trackingMode: mode,
      status: nextEval.status,
      nextTargetSummary,
      rationale: nextEval.rationale,
    };

    if (nextEval.status === 'overload') {
      overloadReady.push(projection);
    } else if (nextEval.status === 'auto_deload' || nextEval.status === 'retry') {
      deloadOrRetry.push(projection);
    } else {
      holdOrConsolidate.push(projection);
    }
  }

  let recoveryNote: string | null = null;
  if (muscleRecovery.length > 0 && trainedMuscles.size > 0) {
    const lowest = muscleRecovery
      .filter((m) => trainedMuscles.has(m.muscle))
      .sort((a, b) => a.recoveryPercent - b.recoveryPercent)[0];
    if (lowest) {
      recoveryNote = `${lowest.muscle} (${lowest.recoveryPercent}%) — ${getEstimatedReadyLabel(lowest)}`;
    }
  }

  return {
    avgSessionRpe: rpeCount > 0 ? Math.round((rpeSum / rpeCount) * 10) / 10 : null,
    overloadReady,
    holdOrConsolidate,
    deloadOrRetry,
    recoveryNote,
  };
}

export function estimateWorkoutDurationMinutes(
  day: WorkoutDay | null,
): { min: number; max: number } | null {
  if (!day || day.exercises.length === 0) return null;

  let minSec = 300;
  let maxSec = 300;
  const supersetMap = computeSupersetMap(day.exercises);
  const processedGroupIds = new Set<string>();

  for (const ex of day.exercises) {
    const setsCount = Math.max(ex.sets.length, 1);
    const meta = supersetMap.get(ex.id);

    if (meta) {
      minSec += setsCount * 35 + 40;
      maxSec += setsCount * 50 + 60;
      if (!processedGroupIds.has(meta.groupId)) {
        processedGroupIds.add(meta.groupId);
        const members = day.exercises.filter((m) => meta.memberIds.includes(m.id));
        const maxSetsInBlock = Math.max(1, ...members.map((m) => Math.max(m.sets.length, 1)));
        const sharedRest = meta.sharedRestSeconds || 90;
        const totalRestSec = Math.max(maxSetsInBlock - 1, 0) * sharedRest;
        minSec += totalRestSec;
        maxSec += totalRestSec;
      }
      continue;
    }

    const restSec = ex.restTimerConfig ?? 90;
    const totalRestSec = Math.max(setsCount - 1, 0) * restSec;
    minSec += setsCount * 35 + totalRestSec + 60;
    maxSec += setsCount * 50 + totalRestSec + 90;
  }

  const roundTo5 = (sec: number) => Math.round(sec / 60 / 5) * 5;
  const min = Math.max(10, roundTo5(minSec));
  const max = Math.max(min + 5, roundTo5(maxSec));

  return { min, max };
}

export function detectSessionPRs(exercises: Exercise[]): {
  totalVolume: number;
  detectedPRs: PR[];
} {
  let totalVolume = 0;
  const detectedPRs: PR[] = [];

  for (const ex of exercises) {
    const mode = getExerciseTrackingMode(ex);
    let maxWeightThisSession = 0;
    let maxE1RMThisSession = 0;
    let maxRepsThisSession = 0;
    let maxDurationThisSession = 0;

    for (const set of ex.sets) {
      if (!set.completed || isWarmupSet(set)) continue;
      totalVolume += calculateSetWorkingVolume(set, mode);

      if (set.weight > maxWeightThisSession) {
        maxWeightThisSession = set.weight;
      }
      if (set.reps > maxRepsThisSession) {
        maxRepsThisSession = set.reps;
      }
      const dur = set.duration ?? 0;
      if (dur > maxDurationThisSession) {
        maxDurationThisSession = dur;
      }
      if (mode === 'weight_reps') {
        const e1rm = calculateEstimated1RM(set.weight, set.reps);
        if (e1rm > maxE1RMThisSession) {
          maxE1RMThisSession = e1rm;
        }
      }
    }

    let previousMaxWeight = 0;
    let previousMaxE1RM = 0;
    let previousMaxReps = 0;
    let previousMaxDuration = 0;

    for (const hist of ex.history) {
      for (const set of hist.sets) {
        if (!set.completed || isWarmupSet(set)) continue;
        if (set.weight > previousMaxWeight) {
          previousMaxWeight = set.weight;
        }
        if (set.reps > previousMaxReps) {
          previousMaxReps = set.reps;
        }
        const dur = set.duration ?? 0;
        if (dur > previousMaxDuration) {
          previousMaxDuration = dur;
        }
        if (mode === 'weight_reps') {
          const e1rm = calculateEstimated1RM(set.weight, set.reps);
          if (e1rm > previousMaxE1RM) {
            previousMaxE1RM = e1rm;
          }
        }
      }
    }

    if (mode === 'timed') {
      if (maxDurationThisSession > previousMaxDuration && maxDurationThisSession > 0) {
        detectedPRs.push({
          exerciseId: ex.id,
          exerciseName: ex.name,
          type: 'duration',
          value: maxDurationThisSession,
          previousValue: previousMaxDuration,
        });
      }
      continue;
    }

    if (mode === 'assisted_reps') {
      if (maxRepsThisSession > previousMaxReps && maxRepsThisSession > 0) {
        detectedPRs.push({
          exerciseId: ex.id,
          exerciseName: ex.name,
          type: 'reps',
          value: maxRepsThisSession,
          previousValue: previousMaxReps,
        });
      }
      continue;
    }

    if (mode === 'bodyweight_reps') {
      if (maxWeightThisSession > previousMaxWeight && maxWeightThisSession > 0) {
        detectedPRs.push({
          exerciseId: ex.id,
          exerciseName: ex.name,
          type: 'weight',
          value: maxWeightThisSession,
          previousValue: previousMaxWeight,
        });
      }
      if (maxRepsThisSession > previousMaxReps && maxRepsThisSession > 0) {
        detectedPRs.push({
          exerciseId: ex.id,
          exerciseName: ex.name,
          type: 'reps',
          value: maxRepsThisSession,
          previousValue: previousMaxReps,
        });
      }
      continue;
    }

    if (maxWeightThisSession > previousMaxWeight && maxWeightThisSession > 0) {
      detectedPRs.push({
        exerciseId: ex.id,
        exerciseName: ex.name,
        type: 'weight',
        value: maxWeightThisSession,
        previousValue: previousMaxWeight,
      });
    }

    if (maxE1RMThisSession > previousMaxE1RM && maxE1RMThisSession > 0) {
      detectedPRs.push({
        exerciseId: ex.id,
        exerciseName: ex.name,
        type: '1rm',
        value: maxE1RMThisSession,
        previousValue: previousMaxE1RM,
      });
    }
  }

  return { totalVolume, detectedPRs };
}

export function computeOverloadSpikePercent(
  totalVolume: number,
  sameDaySessions: WorkoutSession[],
): number {
  const recent = [...sameDaySessions].sort((a, b) => b.date - a.date).slice(0, 3);
  if (recent.length === 0) return 0;

  const avgVolume = recent.reduce((sum, s) => sum + s.totalVolume, 0) / recent.length;
  return avgVolume > 0 ? Math.round(((totalVolume - avgVolume) / avgVolume) * 100) : 0;
}
