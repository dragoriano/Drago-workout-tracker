import type { ExerciseHistory, Set } from '../types';
import { getSetType } from './strength';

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
}

type LoadAdherence = 'matched' | 'lowered' | 'raised';

interface ComparableSession {
  weight: number;
  reps: number;
  setsAtLoad: Set[];
  metTargets: boolean;
  adherence: LoadAdherence | null;
}

const SESSION_LIMIT = 8;
// Unit conversions round stored weights to two decimal places.
const WEIGHT_TOLERANCE = 0.025;

function compareWeight(actual: number, reference: number): number {
  const difference = actual - reference;
  return Math.abs(difference) <= WEIGHT_TOLERANCE ? 0 : Math.sign(difference);
}

function validLoadAndReps(set: Pick<Set, 'weight' | 'reps'>): boolean {
  return Number.isFinite(set.weight) && set.weight > 0 && Number.isInteger(set.reps) && set.reps > 0;
}

function validTarget(set: Set): Set['coachTarget'] {
  const target = set.coachTarget;
  return target && validLoadAndReps(target) ? target : undefined;
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function summarizeSession(session: ExerciseHistory): ComparableSession | null {
  const working = session.sets.filter((set) => getSetType(set) === 'working');
  const completed = working.filter((set) => set.completed && validLoadAndReps(set));
  if (completed.length === 0) return null;

  completed.sort((a, b) => a.weight - b.weight);
  // Use a logged working weight and let the lighter work anchor a top-set/back-off tie.
  const weight = completed[Math.floor((completed.length - 1) / 2)].weight;
  const setsAtLoad = completed.filter((set) => compareWeight(set.weight, weight) === 0);
  const differences: number[] = [];
  let metTargets = !working.some((set) => !set.completed && (validLoadAndReps(set) || validTarget(set)));
  for (const set of completed) {
    const target = validTarget(set);
    if (!target) continue;
    differences.push(compareWeight(set.weight, target.weight));
    if (set.reps < target.reps) metTargets = false;
  }

  const lowered = differences.includes(-1);
  const raised = differences.includes(1);
  let adherence: LoadAdherence | null = null;
  if (differences.length > 0 && !(lowered && raised)) {
    adherence = lowered ? 'lowered' : raised ? 'raised' : 'matched';
  }

  return { weight, reps: median(setsAtLoad.map((set) => set.reps)), setsAtLoad, metTargets, adherence };
}

/** Learns progression from recent completed weighted work in a common display unit. */
export function progressionProfile(history: readonly ExerciseHistory[]): ProgressionProfile | null {
  const sorted = history.filter((entry) => Number.isFinite(entry.date)).sort((a, b) => b.date - a.date);
  const seen = new Set<string>();
  const recent: ComparableSession[] = [];
  for (const entry of sorted) {
    if (seen.has(entry.sessionId)) continue;
    const session = summarizeSession(entry);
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
  const successfulSteps: number[] = [];
  let baseline: ComparableSession | undefined;
  let lastClean: ComparableSession | undefined;
  let lighterSessions = 0;

  for (const session of recent.reverse()) {
    if (session.adherence) profile[session.adherence]++;
    const previousWeight = baseline?.weight ?? session.weight;
    const change = compareWeight(session.weight, previousWeight);
    const sameCleanLoad = lastClean !== undefined && compareWeight(lastClean.weight, session.weight) === 0;
    const reference = change >= 0 ? baseline : sameCleanLoad ? lastClean : undefined;
    const previousReps = reference?.reps ?? session.reps;
    // Recorded targets can legitimately reset reps when the prescribed load is used.
    const comparableReps = median(session.setsAtLoad.map((set) => {
      const target = validTarget(set);
      return target && compareWeight(set.weight, target.weight) === 0 && set.reps >= target.reps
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
