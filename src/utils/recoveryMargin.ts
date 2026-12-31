import { startOfDay, subDays } from 'date-fns';
import type { ReadinessCheckin, WorkoutSession } from '../types';
import type { MuscleRecoveryStatus } from './muscleRecovery';
import { isWarmupSet } from './strength';

// Compare distinct mornings after training with other check-in days. A sparse
// sample should never inflate readiness or give the impression of precision.
export function estimateRecoveryMargin(sessions: WorkoutSession[], checkins: ReadinessCheckin[], now: number) {
  const start = startOfDay(subDays(now, 41)).getTime();
  const previous = (date: number) => startOfDay(subDays(date, 1)).getTime();
  const trained = new Set<number>();
  const cutoff = previous(start);
  for (const session of sessions) {
    if (!(session.date >= cutoff && session.date <= now)) continue;
    if (session.exercisesSnapshot?.some(ex => ex.sets?.some(s => s.completed && !isWarmupSet(s)))) {
      trained.add(startOfDay(session.date).getTime());
    }
  }
  const latest = new Map<number, ReadinessCheckin>();
  for (const check of checkins) {
    if (!(check.date >= start && check.date <= now && Number.isFinite(check.score) &&
        check.score >= 0 && check.score <= 100)) continue;
    const day = startOfDay(check.date).getTime();
    if ((latest.get(day)?.date ?? 0) < check.date) latest.set(day, check);
  }
  const after: number[] = [];
  const other: number[] = [];
  for (const [day, check] of latest) (trained.has(previous(day)) ? after : other).push(check.score);
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const gap = after.length >= 3 && other.length >= 3 ? Math.round(mean(other) - mean(after)) : null;
  const hours = gap !== null && gap >= 10 ? (gap >= 20 ? 12 : 6) : 0;
  return { hours, gap, after: after.length, other: other.length };
}

export function personalizeRecovery(recovery: MuscleRecoveryStatus[], marginHours: number): MuscleRecoveryStatus[] {
  if (!marginHours) return recovery;
  return recovery.map(status => {
    if (status.hoursSinceTrained === null) return status;
    const neededRecoveryHours = status.neededRecoveryHours + marginHours;
    const recoveryPercent = Math.min(100, Math.round(100 * status.hoursSinceTrained / neededRecoveryHours));
    return { ...status, neededRecoveryHours, recoveryPercent,
      readiness: recoveryPercent >= 85 ? 'ready' : recoveryPercent >= 50 ? 'recovering' : 'fatigued' };
  });
}
