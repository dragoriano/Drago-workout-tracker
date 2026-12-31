import type { CoachFeedback, ExerciseHistory, Set } from '../types';
import { getSetType, type WeightUnit } from './strength';
import { convertWeight } from './strengthStandards';
import { targetLoadDifferenceKg, WEIGHT_TOLERANCE_KG } from './workoutUnits';

export interface ProgressionProfile {
  sessions: number;
  successfulIncreases: number;
  missedIncreases: number;
  typicalStep: number | null;
  matched: number;
  lowered: number;
  raised: number;
  recentLowered: number;
  cleanAtLoad: number;
  plateau?: ProgressionPlateau;
}

export interface ProgressionPlateau {
  sessions: number;
  weight: number;
}

type TargetOutcome = 'met' | 'short' | 'exceeded';

export interface LiftResponse {
  latestFeedback?: CoachFeedback;
  latestOutcome: TargetOutcome | null;
  priorOutcome?: { feedback: CoachFeedback; outcome: TargetOutcome };
}

type LoadAdherence = 'matched' | 'lowered' | 'raised';

interface ComparableSession {
  date: number;
  weight: number;
  reps: number;
  setsAtLoad: Set[];
  metTargets: boolean;
  adherence: LoadAdherence | null;
  comparableReps: number | null;
  averageEffort: number | null;
}

const SESSION_LIMIT = 8;
const PLATEAU_MIN_SESSIONS = 4;
const DAY_MS = 24 * 60 * 60 * 1000;
function compareWeight(actual: number, reference: number, unit: WeightUnit): number {
  const difference = actual - reference;
  return compareDifferenceKg(convertWeight(difference, unit, 'kg'));
}

function compareDifferenceKg(differenceKg: number): number {
  return Math.abs(differenceKg) <= WEIGHT_TOLERANCE_KG ? 0 : Math.sign(differenceKg);
}

function validLoadAndReps(set: Pick<Set, 'weight' | 'reps'>): boolean {
  return Number.isFinite(set.weight) && set.weight > 0 && Number.isInteger(set.reps) && set.reps > 0;
}

function validTarget(set: Set): Set['coachTarget'] {
  const target = set.coachTarget;
  return target && validLoadAndReps(target) ? target : undefined;
}

export function isCoachFeedbackEligible(set: Set): boolean {
  return hasCompletedWorkingLoad(set) && Boolean(validTarget(set));
}

export function hasCompletedWorkingLoad(set: Set): boolean {
  return set.completed && getSetType(set) === 'working' && validLoadAndReps(set);
}

function readExposureResponse(entry: ExerciseHistory): {
  feedback?: CoachFeedback;
  feedbackAt?: number;
  outcome: TargetOutcome | null;
} {
  const prescribed = entry.sets.filter((set) => getSetType(set) === 'working' && validTarget(set));
  const ratings = new Set<CoachFeedback>();
  let feedbackAt: number | undefined;
  let short = false;
  let exceeded = false;
  for (const set of prescribed) {
    const target = validTarget(set)!;
    if (!isCoachFeedbackEligible(set)) {
      short = true;
      continue;
    }
    const feedback = target.feedback;
    if (feedback === 'helpful' || feedback === 'too_easy' || feedback === 'too_hard') {
      ratings.add(feedback);
      if (target.feedbackAt !== undefined && Number.isFinite(target.feedbackAt)) {
        feedbackAt = Math.max(feedbackAt ?? target.feedbackAt, target.feedbackAt);
      }
    }
    const loadChange = compareDifferenceKg(targetLoadDifferenceKg(set, entry.weightUnit ?? 'kg'));
    if (loadChange < 0 || set.reps < target.reps) short = true;
    if (loadChange > 0 || set.reps > target.reps) exceeded = true;
  }
  return {
    feedback: ratings.size === 1 ? [...ratings][0] : undefined,
    feedbackAt,
    outcome: prescribed.length === 0 ? null : short ? 'short' : exceeded ? 'exceeded' : 'met',
  };
}

/** Ratings are tied to one exposure. The next exposure provides one comparable outcome. */
export function liftResponse(history: readonly ExerciseHistory[]): LiftResponse {
  const logged = history.filter((entry) => entry.sets.some(hasCompletedWorkingLoad));
  const latest = logged.at(-1);
  if (!latest) return { latestOutcome: null };
  const current = readExposureResponse(latest);
  const prior = logged.slice(0, -1).reverse().find((entry) => entry.sessionId !== latest.sessionId);
  const previous = prior && readExposureResponse(prior);
  const precedesLatest = previous?.feedbackAt === undefined || previous.feedbackAt < (latest.startedAt ?? latest.date);
  return {
    latestFeedback: current.feedback,
    latestOutcome: current.outcome,
    priorOutcome: previous?.feedback && current.outcome && precedesLatest
      ? { feedback: previous.feedback, outcome: current.outcome }
      : undefined,
  };
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function summarizeSession(session: ExerciseHistory, unit: WeightUnit): ComparableSession | null {
  const working = session.sets.filter((set) => getSetType(set) === 'working');
  const completed = working.filter((set) => set.completed && validLoadAndReps(set));
  if (completed.length === 0) return null;

  completed.sort((a, b) => a.weight - b.weight);
  // Use a logged working weight and let the lighter work anchor a top-set/back-off tie.
  const weight = completed[Math.floor((completed.length - 1) / 2)].weight;
  const setsAtLoad = completed.filter((set) => compareWeight(set.weight, weight, unit) === 0);
  const differences: number[] = [];
  let metTargets = !working.some((set) => !set.completed && (validLoadAndReps(set) || validTarget(set)));
  for (const set of completed) {
    const target = validTarget(set);
    if (!target) continue;
    differences.push(compareDifferenceKg(targetLoadDifferenceKg(set, session.weightUnit ?? unit)));
    if (set.reps < target.reps) metTargets = false;
  }

  const lowered = differences.includes(-1);
  const raised = differences.includes(1);
  let adherence: LoadAdherence | null = null;
  if (differences.length > 0 && !(lowered && raised)) {
    adherence = lowered ? 'lowered' : raised ? 'raised' : 'matched';
  }

  const reps = setsAtLoad.map((set) => set.reps);
  const totalReps = reps.reduce((sum, repCount) => sum + repCount, 0);
  const sameWork = working.length === setsAtLoad.length;
  const efforts = setsAtLoad.map((set) => set.rpe ?? 0);
  const averageEffort = efforts.every((effort) => Number.isFinite(effort) && effort > 0 && effort <= 10)
    ? efforts.reduce((sum, effort) => sum + effort, 0) / efforts.length
    : null;
  return { date: session.date, weight, reps: median(reps), setsAtLoad, metTargets, adherence,
    comparableReps: sameWork ? totalReps : null, averageEffort };
}

function detectProgressionPlateau(recent: ComparableSession[], unit: WeightUnit): ProgressionPlateau | undefined {
  const latest = recent[0];
  if (latest.comparableReps === null || latest.adherence === 'lowered') return;
  const comparable = [latest];
  for (const session of recent.slice(1)) {
    const daysSince = (comparable.at(-1)!.date - session.date) / DAY_MS;
    if (daysSince < 1 || daysSince >= 21 || session.comparableReps !== latest.comparableReps || session.adherence === 'lowered' ||
        compareWeight(session.weight, latest.weight, unit) !== 0 || session.setsAtLoad.length !== latest.setsAtLoad.length) break;
    const earlierEffort = session.averageEffort;
    if (earlierEffort !== null && comparable.some((later) =>
      later.averageEffort !== null && earlierEffort - later.averageEffort >= 0.5)) break;
    comparable.push(session);
  }
  const daysStalled = (latest.date - comparable.at(-1)!.date) / DAY_MS;
  if (comparable.length >= PLATEAU_MIN_SESSIONS && daysStalled >= 10) {
    return { sessions: comparable.length, weight: latest.weight };
  }
}

/** Learns progression from recent completed weighted work in a common display unit. */
export function progressionProfile(history: readonly ExerciseHistory[]): ProgressionProfile | null {
  const sorted = history.filter((entry) => Number.isFinite(entry.date)).sort((a, b) => b.date - a.date);
  const unit = sorted.find((entry) => entry.weightUnit)?.weightUnit ?? 'kg';
  const seen = new Set<string>();
  const recent: ComparableSession[] = [];
  for (const entry of sorted) {
    if (seen.has(entry.sessionId)) continue;
    const session = summarizeSession(entry, unit);
    if (!session) continue;
    seen.add(entry.sessionId);
    recent.push(session);
    if (recent.length === SESSION_LIMIT) break;
  }
  if (recent.length < 3) return null;

  const profile: ProgressionProfile = {
    sessions: recent.length,
    successfulIncreases: 0,
    missedIncreases: 0,
    typicalStep: null,
    matched: 0,
    lowered: 0,
    raised: 0,
    recentLowered: recent.slice(0, 3).filter((session) => session.adherence === 'lowered').length,
    cleanAtLoad: 0,
  };
  const plateau = detectProgressionPlateau(recent, unit);
  if (plateau) profile.plateau = plateau;
  const successfulSteps: number[] = [];
  let baseline: ComparableSession | undefined;
  let lastClean: ComparableSession | undefined;
  let lighterSessions = 0;

  for (const session of recent.reverse()) {
    if (session.adherence) profile[session.adherence]++;
    const previousWeight = baseline?.weight ?? session.weight;
    const change = compareWeight(session.weight, previousWeight, unit);
    const sameCleanLoad = lastClean !== undefined && compareWeight(lastClean.weight, session.weight, unit) === 0;
    const reference = change >= 0 ? baseline : sameCleanLoad ? lastClean : undefined;
    const previousReps = reference?.reps ?? session.reps;
    // Recorded targets can legitimately reset reps when the prescribed load is used.
    const comparableReps = median(session.setsAtLoad.map((set) => {
      const target = validTarget(set);
      return target && compareDifferenceKg(targetLoadDifferenceKg(set, unit)) === 0 && set.reps >= target.reps
        ? Math.max(set.reps, previousReps)
        : set.reps;
    }));
    const clean = session.metTargets && comparableReps >= previousReps;

    if (!clean) {
      if (change > 0) profile.missedIncreases++;
      profile.cleanAtLoad = 0;
      lighterSessions = 0;
      continue;
    }

    profile.cleanAtLoad = sameCleanLoad ? profile.cleanAtLoad + 1 : 1;
    lastClean = session;
    if (change > 0) {
      successfulSteps.push(session.weight - previousWeight);
      profile.missedIncreases = 0;
    }
    // A brief back-off keeps the established load. Sustained lighter work sets a new baseline.
    lighterSessions = change < 0 ? lighterSessions + 1 : 0;
    if (change >= 0 || lighterSessions >= 3) {
      baseline = session;
      lighterSessions = 0;
    }
  }

  profile.successfulIncreases = successfulSteps.length;
  if (successfulSteps.length >= 2) profile.typicalStep = Number(median(successfulSteps).toFixed(3));
  return profile;
}
