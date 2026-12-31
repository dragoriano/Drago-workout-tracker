import { estimateRecoveryMargin, personalizeRecovery } from './recoveryMargin';
import type { MuscleRecoveryStatus } from './muscleRecovery';
import { evaluateProactiveFatigue } from './proactiveFatigue';
import { getTodayReadinessCheckin } from './readinessCoach';

export function forecastRecovery(input: Parameters<typeof evaluateProactiveFatigue>[0] & {
  now: number;
  recovery: MuscleRecoveryStatus[];
}) {
  const { sessions, readinessCheckins, now, recovery, isDeloadWeek } = input;
  const margin = estimateRecoveryMargin(sessions, readinessCheckins, now);
  const today = getTodayReadinessCheckin(readinessCheckins, now);
  const advisory = evaluateProactiveFatigue(input);
  const personalized = personalizeRecovery(recovery, margin.hours);
  const rows = personalized.flatMap(status => {
    if (status.lastTrainedAt === null) return [];
    const elapsed = status.hoursSinceTrained ?? 0;
    const needed = status.neededRecoveryHours;
    const hours = Math.max(0, Math.ceil(needed - elapsed));
    const at = (offset: number) => Math.min(100, Math.round(100 * (elapsed + offset) / needed));
    return [{ muscle: status.muscle, hours, current: status.recoveryPercent, tomorrow: at(24), later: at(48) }];
  }).sort((a, b) => b.hours - a.hours);
  const priority = Boolean(isDeloadWeek || advisory || (today && today.score < 60));
  return { rows, personalized, margin, today, advisory, priority, isDeloadWeek: Boolean(isDeloadWeek) };
}

export type RecoveryForecast = ReturnType<typeof forecastRecovery>;

// Choose at most one adjustment per draft, preferring the more conservative one.
export function selectSessionAdjustment(readinessPct: number, fatiguePct: number, deload: boolean) {
  if (deload) return null;
  if (fatiguePct < 0 && fatiguePct <= readinessPct) return 'fatigue';
  return readinessPct !== 0 ? 'readiness' : null;
}
