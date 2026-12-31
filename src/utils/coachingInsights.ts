import { differenceInCalendarDays } from 'date-fns';
import type { Goal, WorkoutSession, Exercise } from '../types';
import { getExerciseTrackingMode, supportsEstimated1RM } from './exerciseModes';
import { getBestSet1RM, getSetType, type WeightUnit } from './strength';
import { hasCompletedWorkingLoad } from './progressionProfile';
import {
  STRENGTH_TIER_LABELS,
  convertWeight,
  type StrengthStandardsSummary,
} from './strengthStandards';

export interface PlateauAlert {
  exerciseName: string;
  recentE1rms: number[];
  latestE1rm: number;
  sessionsStalled: number;
  prescriptionTitle: string;
  prescriptionDetail: string;
}

export interface StrengthGoalForecast {
  id: string;
  label: string;
  exerciseName: string;
  currentValue: number;
  targetValue: number;
  unit: string;
  weeklyGainRate: number;
  weeksToTarget: number;
  estimatedDate: number;
  source: 'goal' | 'tier';
}

interface ExercisePoint {
  date: number;
  e1rm: number;
  effort?: number;
  reps?: number;
  equipment?: Exercise['equipment'];
  gymId?: string;
}

function collectExerciseSeries(
  sessions: WorkoutSession[],
  unit: WeightUnit, now: number, plateauOnly = false,
): Map<string, { displayName: string; points: ExercisePoint[] }> {
  const byKey = new Map<string, { displayName: string; points: ExercisePoint[] }>();
  const sorted = [...sessions]
    .filter((s) => s.date > 0 && s.date <= now)
    .sort((a, b) => a.date - b.date);

  const seen = new Set<string>();
  for (const s of sorted) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    const sessionBests = new Map<string, ExercisePoint>();
    for (const ex of s.exercisesSnapshot || []) {
      if (!supportsEstimated1RM(getExerciseTrackingMode(ex))) continue;
      const working = plateauOnly ? ex.sets.filter(set => getSetType(set) === 'working') : ex.sets;
      const work = plateauOnly ? working.filter(set => set.reps <= 12) : working;
      const best = getBestSet1RM(work);
      const hasEstimate = best && best.e1rm > 0;
      // Keep a break in the plateau series when real work falls outside the rep cap.
      if (!hasEstimate && !(plateauOnly && working.some(hasCompletedWorkingLoad))) continue;

      const key = ex.name.toLowerCase().trim();
      let entry = byKey.get(key);
      if (!entry) {
        entry = { displayName: ex.name, points: [] };
        byKey.set(key, entry);
      } else {
        entry.displayName = ex.name;
      }
      const e1rm = hasEstimate ? Math.round(convertWeight(best.e1rm, s.weightUnit ?? unit, unit) * 10) / 10 : 0;
      if ((sessionBests.get(key)?.e1rm ?? -1) >= e1rm) continue;
      const effort = best && work.find(set => set.completed && set.weight === best.weight && set.reps === best.reps)?.rpe;
      sessionBests.set(key, { date: s.date, e1rm, effort: effort ?? undefined, reps: best?.reps, equipment: ex.equipment, gymId: s.gymId });
    }
    for (const [key, point] of sessionBests) byKey.get(key)!.points.push(point);
  }

  return byKey;
}

/**
 * Flags exercises that have gone >= 3 weighted sessions without beating the prior 2-session peak e1RM.
 */
export function detectLiftPlateaus(
  sessions: WorkoutSession[],
  options?: { minSessions?: number; unit?: WeightUnit; now?: number },
): PlateauAlert[] {
  const minSessions = Math.max(3, options?.minSessions ?? 3);
  const unit = options?.unit ?? 'kg';
  const now = options?.now ?? Date.now();
  const seriesMap = collectExerciseSeries(sessions, unit, now, true);
  const alerts: PlateauAlert[] = [];

  for (const entry of seriesMap.values()) {
    if (entry.points.length < minSessions) continue;

    const last = entry.points.at(-1)!;
    if (differenceInCalendarDays(now, last.date) >= 21) continue;
    const tail = entry.points.slice(-minSessions);
    if (tail.some((point, i) => {
      const gap = i ? differenceInCalendarDays(point.date, tail[i - 1].date) : 1;
      return point.e1rm <= 0 || gap < 1 || gap >= 21 || point.equipment !== last.equipment || point.gymId !== last.gymId;
    })) continue;
    const recent3 = tail.slice(-3);
    if (differenceInCalendarDays(last.date, recent3[0].date) < 7) continue;
    const earliestInTail = recent3[0].e1rm;
    const latest = recent3[recent3.length - 1].e1rm;
    const priorPeak = Math.max(...recent3.slice(0, -1).map((p) => p.e1rm));

    // Stalled if latest failed to exceed priorPeak * 1.005 AND overall tail didn't climb
    const isFlatOrDown = latest <= priorPeak * 1.005 && latest <= earliestInTail * 1.01;
    if (!isFlatOrDown) continue;

    // The same work at lower effort is still progress.
    if (last.effort && recent3[0].effort && last.effort <= recent3[0].effort - 0.5 &&
        last.reps === recent3[0].reps && latest >= earliestInTail * 0.995) continue;

    let prescriptionTitle = 'Rep-Range Undulation';
    let prescriptionDetail = `Rotate working sets (+2–3 reps @ -7% load) for 2 weeks before re-testing ${unit} top weight.`;

    if (latest < priorPeak * 0.96) {
      prescriptionTitle = 'Try a lighter session';
      prescriptionDetail =
        'Your estimated max dropped over 4%. Consider easing the load for one session before trying to progress again.';
    } else if (recent3.every((p) => Math.abs(p.e1rm - latest) <= latest * 0.005)) {
      prescriptionTitle = 'Add 1 Rep or Smart Swap';
      prescriptionDetail =
        'Your last three estimated maxes are within 0.5%. If recovered, try one extra rep or a familiar variation.';
    }

    alerts.push({
      exerciseName: entry.displayName,
      recentE1rms: recent3.map((p) => p.e1rm),
      latestE1rm: latest,
      sessionsStalled: recent3.length,
      prescriptionTitle,
      prescriptionDetail,
    });
  }

  return alerts.sort((a, b) => b.latestE1rm - a.latestE1rm).slice(0, 4);
}

function estimateWeeklySlope(points: ExercisePoint[]): number | null {
  if (points.length < 2) return null;
  const recent = points.slice(-8);
  const first = recent[0];
  const last = recent[recent.length - 1];
  const spanDays = differenceInCalendarDays(new Date(last.date), new Date(first.date));
  if (spanDays < 7) return null;

  // Simple ordinary least-squares slope in e1RM units per week
  const xs = recent.map((p) => (p.date - first.date) / (7 * 24 * 60 * 60 * 1000));
  const ys = recent.map((p) => p.e1rm);
  const meanX = xs.reduce((a, b) => a + b, 0) / xs.length;
  const meanY = ys.reduce((a, b) => a + b, 0) / ys.length;

  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - meanX;
    num += dx * (ys[i] - meanY);
    den += dx * dx;
  }

  if (den <= 0) return null;
  const slope = num / den;
  return slope > 0.08 ? Math.round(slope * 100) / 100 : null;
}

/**
 * Forecasts estimated arrival dates for active exercise Goals and upcoming Big 5 Strength Tiers
 * based on trailing positive linear progression rate.
 */
export function forecastStrengthGoals(
  sessions: WorkoutSession[],
  goals: Goal[],
  standards: StrengthStandardsSummary,
  options?: { unit?: WeightUnit; now?: number },
): StrengthGoalForecast[] {
  const unit = options?.unit ?? 'kg';
  const now = options?.now ?? Date.now();
  const seriesMap = collectExerciseSeries(sessions, unit, now);
  const forecasts: StrengthGoalForecast[] = [];

  // 1. User's explicit exercise_e1rm Goals
  for (const g of goals) {
    if (g.completed || g.trackingType !== 'exercise_e1rm' || !g.linkedExerciseName) continue;
    const entry = seriesMap.get(g.linkedExerciseName.toLowerCase().trim());
    if (!entry || entry.points.length < 2) continue;

    const latest = entry.points[entry.points.length - 1].e1rm;
    if (latest >= g.targetValue) continue;

    const slope = estimateWeeklySlope(entry.points);
    if (!slope) continue;

    const weeks = Math.max(1, Math.min(52, Math.ceil((g.targetValue - latest) / slope)));
    forecasts.push({
      id: `goal-${g.id}`,
      label: g.title,
      exerciseName: entry.displayName,
      currentValue: latest,
      targetValue: g.targetValue,
      unit: g.unit || unit,
      weeklyGainRate: Math.round(slope * 10) / 10,
      weeksToTarget: weeks,
      estimatedDate: now + weeks * 7 * 24 * 60 * 60 * 1000,
      source: 'goal',
    });
  }

  // 2. Next Big 5 Strength Tier ETAs
  for (const lift of standards.lifts) {
    if (
      !lift.matchedExerciseName ||
      lift.e1rm === null ||
      !lift.nextTier ||
      !lift.nextTierTarget ||
      lift.e1rm >= lift.nextTierTarget
    ) {
      continue;
    }

    const entry = seriesMap.get(lift.matchedExerciseName.toLowerCase().trim());
    if (!entry || entry.points.length < 2) continue;
    const slope = estimateWeeklySlope(entry.points);
    if (!slope) continue;

    const weeks = Math.max(1, Math.min(52, Math.ceil((lift.nextTierTarget - lift.e1rm) / slope)));
    forecasts.push({
      id: `tier-${lift.key}`,
      label: `${lift.shortLabel} → ${STRENGTH_TIER_LABELS[lift.nextTier]}`,
      exerciseName: lift.matchedExerciseName,
      currentValue: lift.e1rm,
      targetValue: lift.nextTierTarget,
      unit,
      weeklyGainRate: Math.round(slope * 10) / 10,
      weeksToTarget: weeks,
      estimatedDate: now + weeks * 7 * 24 * 60 * 60 * 1000,
      source: 'tier',
    });
  }

  return forecasts.sort((a, b) => a.weeksToTarget - b.weeksToTarget).slice(0, 5);
}
