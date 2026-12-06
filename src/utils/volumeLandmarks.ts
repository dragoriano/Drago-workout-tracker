import type {
  CustomExercise,
  Exercise,
  TrainingExperienceLevel,
  WorkoutSession,
} from '../types';
import {
  resolveExerciseBroadMuscles,
  TRACKED_MUSCLE_GROUPS,
  type BroadMuscleGroup,
} from './muscleRecovery';
import { isWarmupSet } from './strength';

export interface VolumeZoneThreshold {
  mv: number; // Maintenance Volume
  mev: number; // Minimum Effective Volume
  mavLow: number; // Optimal MAV lower bound
  mavHigh: number; // Optimal MAV upper bound
  mrv: number; // Max Recoverable Volume
}

export type VolumeZoneStatus =
  | 'below_mev'
  | 'optimal_mav'
  | 'near_mrv'
  | 'over_mrv';

export const EXPERIENCE_VOLUME_LANDMARKS: Record<
  TrainingExperienceLevel,
  Record<BroadMuscleGroup, VolumeZoneThreshold>
> = {
  beginner: {
    Chest: { mv: 4, mev: 6, mavLow: 8, mavHigh: 12, mrv: 15 },
    Back: { mv: 5, mev: 8, mavLow: 10, mavHigh: 14, mrv: 18 },
    Legs: { mv: 4, mev: 6, mavLow: 8, mavHigh: 12, mrv: 16 },
    Shoulders: { mv: 3, mev: 5, mavLow: 7, mavHigh: 11, mrv: 14 },
    Arms: { mv: 3, mev: 5, mavLow: 6, mavHigh: 10, mrv: 13 },
    Glutes: { mv: 3, mev: 4, mavLow: 6, mavHigh: 10, mrv: 13 },
    Core: { mv: 2, mev: 4, mavLow: 6, mavHigh: 9, mrv: 12 },
  },
  intermediate: {
    Chest: { mv: 6, mev: 10, mavLow: 12, mavHigh: 18, mrv: 22 },
    Back: { mv: 8, mev: 12, mavLow: 14, mavHigh: 20, mrv: 25 },
    Legs: { mv: 6, mev: 10, mavLow: 12, mavHigh: 18, mrv: 22 },
    Shoulders: { mv: 5, mev: 8, mavLow: 10, mavHigh: 16, mrv: 20 },
    Arms: { mv: 4, mev: 8, mavLow: 10, mavHigh: 15, mrv: 19 },
    Glutes: { mv: 4, mev: 6, mavLow: 9, mavHigh: 14, mrv: 18 },
    Core: { mv: 4, mev: 6, mavLow: 8, mavHigh: 12, mrv: 16 },
  },
  pro: {
    Chest: { mv: 8, mev: 12, mavLow: 16, mavHigh: 22, mrv: 26 },
    Back: { mv: 10, mev: 14, mavLow: 18, mavHigh: 25, mrv: 30 },
    Legs: { mv: 8, mev: 12, mavLow: 16, mavHigh: 22, mrv: 26 },
    Shoulders: { mv: 6, mev: 10, mavLow: 14, mavHigh: 20, mrv: 25 },
    Arms: { mv: 6, mev: 10, mavLow: 12, mavHigh: 18, mrv: 24 },
    Glutes: { mv: 6, mev: 8, mavLow: 12, mavHigh: 18, mrv: 22 },
    Core: { mv: 5, mev: 8, mavLow: 10, mavHigh: 16, mrv: 20 },
  },
};

export interface MuscleVolumeLandmarkItem {
  muscle: BroadMuscleGroup;
  effectiveSets: number;
  thresholds: VolumeZoneThreshold;
  zone: VolumeZoneStatus;
  fillPercent: number;
  statusLabel: string;
}

export interface WeeklyVolumeSummary {
  experienceLevel: TrainingExperienceLevel;
  muscles: MuscleVolumeLandmarkItem[];
  underTrainedMuscles: BroadMuscleGroup[];
  overreachingMuscles: BroadMuscleGroup[];
  totalEffectiveSets: number;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Computes trailing 7-day effective hard working sets (+1 primary, +0.5 unique secondary)
 * calibrated against experience-level MEV / MAV / MRV thresholds.
 */
export function computeWeeklyVolumeLandmarks(
  sessions: WorkoutSession[],
  options: {
    experienceLevel?: TrainingExperienceLevel | null;
    customExercises?: CustomExercise[];
    resolveFallbackMuscles?: (name: string) => string[];
    now?: number;
  } = {},
): WeeklyVolumeSummary {
  const experienceLevel: TrainingExperienceLevel =
    options.experienceLevel || 'intermediate';
  const now = options.now ?? Date.now();
  const windowStart = now - SEVEN_DAYS_MS;

  const setTotals: Record<BroadMuscleGroup, number> = {
    Chest: 0,
    Back: 0,
    Legs: 0,
    Shoulders: 0,
    Arms: 0,
    Glutes: 0,
    Core: 0,
  };

  for (const session of sessions) {
    if (!session.date || session.date < windowStart || session.date > now + 60_000) {
      continue;
    }
    for (const ex of session.exercisesSnapshot || []) {
      const completedWorking = (ex.sets || []).filter(
        (s) => s.completed && !isWarmupSet(s),
      ).length;
      if (completedWorking === 0) continue;

      const { primary, secondary } = resolveExerciseBroadMuscles(
        ex as Exercise,
        options.customExercises,
        options.resolveFallbackMuscles,
      );
      if (primary) {
        setTotals[primary] += completedWorking;
      }
      const seenSecondary = new Set<BroadMuscleGroup>();
      for (const sec of secondary) {
        if (sec !== primary && !seenSecondary.has(sec)) {
          seenSecondary.add(sec);
          setTotals[sec] += completedWorking * 0.5;
        }
      }
    }
  }

  const thresholdsMap = EXPERIENCE_VOLUME_LANDMARKS[experienceLevel];
  const underTrainedMuscles: BroadMuscleGroup[] = [];
  const overreachingMuscles: BroadMuscleGroup[] = [];
  let totalEffectiveSets = 0;

  const muscles: MuscleVolumeLandmarkItem[] = TRACKED_MUSCLE_GROUPS.map((muscle) => {
    const rawSets = setTotals[muscle];
    const effectiveSets = Math.round(rawSets * 2) / 2;
    totalEffectiveSets += effectiveSets;
    const t = thresholdsMap[muscle];

    let zone: VolumeZoneStatus;
    let statusLabel: string;
    if (effectiveSets < t.mev) {
      zone = 'below_mev';
      statusLabel = effectiveSets < t.mv ? 'Below MV' : 'Need +MEV';
      underTrainedMuscles.push(muscle);
    } else if (effectiveSets <= t.mavHigh) {
      zone = 'optimal_mav';
      statusLabel = 'Optimal MAV';
    } else if (effectiveSets <= t.mrv) {
      zone = 'near_mrv';
      statusLabel = 'Near MRV';
    } else {
      zone = 'over_mrv';
      statusLabel = 'Over MRV';
      overreachingMuscles.push(muscle);
    }

    const fillPercent = Math.min(100, Math.round((effectiveSets / Math.max(1, t.mrv)) * 100));

    return {
      muscle,
      effectiveSets,
      thresholds: t,
      zone,
      fillPercent,
      statusLabel,
    };
  });

  return {
    experienceLevel,
    muscles,
    underTrainedMuscles,
    overreachingMuscles,
    totalEffectiveSets: Math.round(totalEffectiveSets * 2) / 2,
  };
}
