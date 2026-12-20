import type { EffortScale, ReadinessCheckin, WorkoutSession } from '../types';
import { computeReadiness7dAverage } from './readinessCoach';
import { formatEffortLabel, isWarmupSet } from './strength';
import type { WeeklyVolumeSummary } from './volumeLandmarks';

export interface ProactiveFatigueAdvisory {
  level: 'watch' | 'deload_recommended';
  headline: string;
  rationale: string;
  avg7dReadiness: number | null;
  recentAvgRpe: number | null;
  overreachingMuscles: string[];
  loadAdjustmentPct: number;
  setAdjustment: number;
}

const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;

function computeRecentSessionAvgRpe(
  sessions: WorkoutSession[],
  now: number,
): number | null {
  const recent = [...sessions]
    .filter((s) => s.date && s.date >= now - TEN_DAYS_MS && s.date <= now + 60_000)
    .sort((a, b) => b.date - a.date)
    .slice(0, 3);

  let sum = 0;
  let count = 0;
  for (const s of recent) {
    for (const ex of s.exercisesSnapshot || []) {
      for (const set of ex.sets || []) {
        if (
          set.completed &&
          !isWarmupSet(set) &&
          typeof set.rpe === 'number' &&
          Number.isFinite(set.rpe) &&
          set.rpe > 0
        ) {
          sum += set.rpe;
          count++;
        }
      }
    }
  }
  return count > 0 ? Math.round((sum / count) * 10) / 10 : null;
}

/**
 * Evaluates cumulative fatigue across 7-day readiness trend, recent session RPE/RIR,
 * and weekly MRV volume landmarks to recommend a proactive trim or early deload.
 */
export function evaluateProactiveFatigue(input: {
  sessions: WorkoutSession[];
  readinessCheckins: ReadinessCheckin[];
  volumeSummary?: WeeklyVolumeSummary | null;
  isDeloadWeek?: boolean;
  effortScale?: EffortScale;
  now?: number;
}): ProactiveFatigueAdvisory | null {
  if (input.isDeloadWeek) return null;

  const now = input.now ?? Date.now();
  const effortScale: EffortScale = input.effortScale || 'rpe';
  const avg7dReadiness = computeReadiness7dAverage(input.readinessCheckins, now);
  const recentAvgRpe = computeRecentSessionAvgRpe(input.sessions, now);
  const overreachingMuscles = input.volumeSummary?.overreachingMuscles ?? [];

  const signals: string[] = [];
  let signalCount = 0;

  if (avg7dReadiness !== null && avg7dReadiness < 52) {
    signalCount++;
    signals.push(`7d readiness ${avg7dReadiness}/100`);
  }
  if (recentAvgRpe !== null && recentAvgRpe >= 9.0) {
    signalCount++;
    signals.push(`recent avg ${formatEffortLabel(recentAvgRpe, effortScale)}`);
  }
  if (overreachingMuscles.length >= 2) {
    signalCount++;
    signals.push(`${overreachingMuscles.length} muscles over MRV`);
  }

  if (signalCount >= 2) {
    return {
      level: 'deload_recommended',
      headline: 'Early Deload Suggested (-10% · -1 Set)',
      rationale: `Stacked fatigue signals: ${signals.join(' · ')}. Take a recovery trim before performance dips.`,
      avg7dReadiness,
      recentAvgRpe,
      overreachingMuscles: [...overreachingMuscles],
      loadAdjustmentPct: -10,
      setAdjustment: -1,
    };
  }

  const moderateFatigue =
    (avg7dReadiness !== null && avg7dReadiness < 60) ||
    (recentAvgRpe !== null && recentAvgRpe >= 8.8);
  if (overreachingMuscles.length >= 1 && moderateFatigue) {
    const details: string[] = [`${overreachingMuscles.join(', ')} over MRV`];
    if (avg7dReadiness !== null && avg7dReadiness < 60) {
      details.push(`7d readiness ${avg7dReadiness}/100`);
    }
    if (recentAvgRpe !== null && recentAvgRpe >= 8.8) {
      details.push(`avg ${formatEffortLabel(recentAvgRpe, effortScale)}`);
    }
    return {
      level: 'watch',
      headline: 'Fatigue Watch (-5% Load)',
      rationale: `${details.join(' · ')}. Consider easing working loads ~5% today.`,
      avg7dReadiness,
      recentAvgRpe,
      overreachingMuscles: [...overreachingMuscles],
      loadAdjustmentPct: -5,
      setAdjustment: 0,
    };
  }

  return null;
}
