import { format } from 'date-fns';
import type { FormReview } from '../types';

export interface FormTrendPoint {
  id: string;
  date: number;
  label: string;
  exerciseName: string;
  score: number;
  avgRomPct: number;
  velocityDropPct: number;
  repCount: number;
}

export interface FormTrendSummary {
  exercises: string[];
  series: FormTrendPoint[];
  latestScore: number | null;
  scoreDelta: number | null;
  avgRomPct: number | null;
  totalReviews: number;
}

export interface FormComparisonResult {
  scoreDelta: number;
  romDelta: number;
  velocityDropDelta: number;
  repsDelta: number;
  eccentricDeltaSec: number;
  concentricDeltaSec: number;
  summary: string;
}

/**
 * Aggregates chronological Form Score, ROM %, and bar velocity loss across saved FormReview records.
 */
export function computeFormTrends(
  reviews: FormReview[],
  exerciseFilter?: string,
): FormTrendSummary {
  const exerciseSet = new Set<string>();
  for (const r of reviews) {
    if (r.exerciseName) exerciseSet.add(r.exerciseName);
  }
  const exercises = Array.from(exerciseSet).sort((a, b) => a.localeCompare(b));

  const filtered = (
    exerciseFilter && exerciseFilter !== 'ALL'
      ? reviews.filter((r) => r.exerciseName.toLowerCase() === exerciseFilter.toLowerCase())
      : reviews
  )
    .slice()
    .sort((a, b) => a.date - b.date);

  const series: FormTrendPoint[] = filtered.map((r) => ({
    id: r.id,
    date: r.date,
    label: format(r.date, 'MMM d'),
    exerciseName: r.exerciseName,
    score: r.overallScore,
    avgRomPct: r.avgRomPct,
    velocityDropPct: r.velocityDropPct,
    repCount: r.repCount,
  }));

  const count = series.length;
  const latestScore = count > 0 ? series[count - 1].score : null;
  const scoreDelta =
    count >= 2 ? series[count - 1].score - series[0].score : null;
  const avgRomPct =
    count > 0
      ? Math.round(series.reduce((sum, pt) => sum + pt.avgRomPct, 0) / count)
      : null;

  return {
    exercises,
    series,
    latestScore,
    scoreDelta,
    avgRomPct,
    totalReviews: count,
  };
}

/**
 * Computes side-by-side biomechanical deltas between Baseline (clipA) and Target (clipB).
 */
export function compareFormReviews(
  clipA: FormReview,
  clipB: FormReview,
): FormComparisonResult {
  const scoreDelta = clipB.overallScore - clipA.overallScore;
  const romDelta = clipB.avgRomPct - clipA.avgRomPct;
  const velocityDropDelta = clipB.velocityDropPct - clipA.velocityDropPct;
  const repsDelta = clipB.repCount - clipA.repCount;
  const eccentricDeltaSec =
    Math.round((clipB.avgEccentricSec - clipA.avgEccentricSec) * 10) / 10;
  const concentricDeltaSec =
    Math.round((clipB.avgConcentricSec - clipA.avgConcentricSec) * 10) / 10;

  let summary = 'Similar mechanics across both sets.';
  if (scoreDelta >= 5) {
    summary = `Form improved +${scoreDelta} pts (${romDelta >= 0 ? `+${romDelta}%` : `${romDelta}%`} ROM).`;
  } else if (scoreDelta <= -5) {
    summary = `Form dipped ${scoreDelta} pts under fatigue — review breakdown cues.`;
  } else if (romDelta >= 5) {
    summary = `Deeper range of motion (+${romDelta}% ROM) at steady technique.`;
  }

  return {
    scoreDelta,
    romDelta,
    velocityDropDelta,
    repsDelta,
    eccentricDeltaSec,
    concentricDeltaSec,
    summary,
  };
}
