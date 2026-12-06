import type { DailyFuelLog } from '../types/index.ts';
import { toLocalDateKey } from './weeklySchedule.ts';

export interface FuelPatchDelta {
  waterMlDelta?: number;
  proteinGramsDelta?: number;
  caloriesDelta?: number;
  creatineTaken?: boolean;
}

export interface FuelStreakSummary {
  hydrationStreakDays: number;
  creatineStreakDays: number;
  avgWater7dMl: number;
  avgProtein7dGrams: number;
}

export function createEmptyFuelLog(now: Date | number = new Date()): DailyFuelLog {
  const d = typeof now === 'number' ? new Date(now) : now;
  return {
    dateKey: toLocalDateKey(d),
    date: d.getTime(),
    waterMl: 0,
    proteinGrams: 0,
    calories: 0,
    creatineTaken: false,
    updatedAt: d.getTime(),
  };
}

export function getTodayFuelLog(
  logs: DailyFuelLog[],
  now: Date | number = new Date(),
): DailyFuelLog {
  const key = toLocalDateKey(now);
  return logs.find((l) => l.dateKey === key) ?? createEmptyFuelLog(now);
}

export function applyFuelPatch(
  current: DailyFuelLog,
  delta: FuelPatchDelta,
  nowMs = Date.now(),
): DailyFuelLog {
  return {
    ...current,
    waterMl: Math.max(0, Math.round(current.waterMl + (delta.waterMlDelta ?? 0))),
    proteinGrams: Math.max(0, Math.round(current.proteinGrams + (delta.proteinGramsDelta ?? 0))),
    calories: Math.max(0, Math.round(current.calories + (delta.caloriesDelta ?? 0))),
    creatineTaken:
      delta.creatineTaken !== undefined ? delta.creatineTaken : current.creatineTaken,
    updatedAt: nowMs,
  };
}

export function computeFuelStreaks(
  logs: DailyFuelLog[],
  hydrationGoalMl = 3000,
  now: Date | number = new Date(),
): FuelStreakSummary {
  const ref = typeof now === 'number' ? new Date(now) : new Date(now.getTime());
  const byKey = new Map<string, DailyFuelLog>();
  for (const log of logs) {
    byKey.set(log.dateKey, log);
  }

  let hydrationStreakDays = 0;
  for (let offset = 0; offset < 60; offset++) {
    const d = new Date(ref.getTime());
    d.setDate(ref.getDate() - offset);
    const entry = byKey.get(toLocalDateKey(d));
    const hit = Boolean(entry && entry.waterMl >= hydrationGoalMl);
    if (hit) {
      hydrationStreakDays++;
    } else if (offset === 0) {
      // Allow today not finished yet when checking yesterday's ongoing streak
      continue;
    } else {
      break;
    }
  }

  let creatineStreakDays = 0;
  for (let offset = 0; offset < 60; offset++) {
    const d = new Date(ref.getTime());
    d.setDate(ref.getDate() - offset);
    const entry = byKey.get(toLocalDateKey(d));
    if (entry?.creatineTaken) {
      creatineStreakDays++;
    } else if (offset === 0) {
      continue;
    } else {
      break;
    }
  }

  let waterSum = 0;
  let proteinSum = 0;
  let activeDays = 0;
  for (let offset = 0; offset < 7; offset++) {
    const d = new Date(ref.getTime());
    d.setDate(ref.getDate() - offset);
    const entry = byKey.get(toLocalDateKey(d));
    if (entry && (entry.waterMl > 0 || entry.proteinGrams > 0 || entry.calories > 0)) {
      activeDays++;
      waterSum += entry.waterMl;
      proteinSum += entry.proteinGrams;
    }
  }

  return {
    hydrationStreakDays,
    creatineStreakDays,
    avgWater7dMl: activeDays > 0 ? Math.round(waterSum / activeDays) : 0,
    avgProtein7dGrams: activeDays > 0 ? Math.round(proteinSum / activeDays) : 0,
  };
}
