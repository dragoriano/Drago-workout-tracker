import type {
  ExerciseEquipment,
  ExerciseTrackingMode,
  GymEquipmentProfile,
  JointArea,
  WorkoutSession,
} from '../types';
import type { CatalogExerciseItem } from './customExercises';
import {
  getExerciseTrackingMode,
  inferTrackingModeFromName,
} from './exerciseModes';
import { inferExerciseEquipment } from './exerciseTechnique';
import { evaluateExerciseJointRisk } from './jointGuard';
import {
  computeMuscleRecovery,
  isTrackedMuscleGroup,
  mapToMuscleGroup,
  type BroadMuscleGroup,
} from './muscleRecovery';
import { calculateEstimated1RM, isWarmupSet } from './strength';

export interface ExerciseLibraryFilters {
  query?: string;
  muscle?: BroadMuscleGroup | 'All';
  equipment?: ExerciseEquipment | 'All';
  trackingMode?: ExerciseTrackingMode | 'All';
  customOnly?: boolean;
}

export interface ExerciseLibraryStats {
  sessionCount: number;
  bestWeight: number;
  bestReps: number;
  bestE1rm: number;
  lastDate: number | null;
}

export interface ExerciseSuggestion {
  item: CatalogExerciseItem;
  equipment: ExerciseEquipment;
  broadMuscle: BroadMuscleGroup | 'General';
  category: 'Weight Training' | 'Bodyweight';
  reason: string;
}

const PROFILE_ALLOWED_EQUIPMENT: Record<GymEquipmentProfile, ReadonlySet<ExerciseEquipment>> = {
  full_gym: new Set(['Barbell', 'Dumbbell', 'Machine', 'Cable', 'Bodyweight', 'Kettlebell', 'Other']),
  dumbbells_only: new Set(['Dumbbell', 'Bodyweight', 'Kettlebell']),
  home_gym: new Set(['Barbell', 'Dumbbell', 'Bodyweight', 'Kettlebell']),
  calisthenics: new Set(['Bodyweight']),
};

/**
 * Filters built-in and custom exercises by query, broad muscle group, equipment, tracking mode, and custom flag.
 */
export function filterExerciseLibrary(
  catalog: readonly CatalogExerciseItem[],
  filters: ExerciseLibraryFilters = {},
): CatalogExerciseItem[] {
  const q = (filters.query || '').trim().toLowerCase();
  const targetMuscle = filters.muscle && filters.muscle !== 'All' ? filters.muscle : null;
  const targetEq = filters.equipment && filters.equipment !== 'All' ? filters.equipment : null;
  const targetMode = filters.trackingMode && filters.trackingMode !== 'All' ? filters.trackingMode : null;

  return catalog.filter((item) => {
    if (filters.customOnly && !item.isCustom) return false;

    if (q) {
      const hay = `${item.name} ${item.primaryMuscle} ${item.muscleGroups.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    if (targetMuscle) {
      const broads = new Set<string>();
      const primaryBroad = mapToMuscleGroup(item.primaryMuscle || '');
      if (primaryBroad) broads.add(primaryBroad);
      for (const m of item.muscleGroups) {
        const b = mapToMuscleGroup(m);
        if (b) broads.add(b);
      }
      if (!broads.has(targetMuscle)) return false;
    }

    if (targetEq) {
      const eq = inferExerciseEquipment(item.name, item.equipment);
      if (eq !== targetEq) return false;
    }

    if (targetMode) {
      const mode = item.trackingMode ?? inferTrackingModeFromName(item.name, item.equipment);
      if (mode !== targetMode) return false;
    }

    return true;
  });
}

/**
 * Aggregates historical personal stats for an exercise across completed non-warmup sets.
 */
export function computeExerciseLibraryStats(
  exerciseName: string,
  sessions: readonly WorkoutSession[],
): ExerciseLibraryStats {
  const key = exerciseName.toLowerCase().trim();
  let sessionCount = 0;
  let bestWeight = 0;
  let bestReps = 0;
  let bestE1rm = 0;
  let lastDate: number | null = null;

  for (const session of sessions) {
    const match = (session.exercisesSnapshot || []).find(
      (ex) => ex.name.toLowerCase().trim() === key,
    );
    if (!match) continue;
    const working = (match.sets || []).filter((s) => s.completed && !isWarmupSet(s));
    if (working.length === 0) continue;

    sessionCount++;
    if (lastDate === null || session.date > lastDate) {
      lastDate = session.date;
    }

    const mode = getExerciseTrackingMode(match);
    for (const s of working) {
      if (s.weight > bestWeight) bestWeight = s.weight;
      if (s.reps > bestReps) bestReps = s.reps;
      if (mode === 'weight_reps' && s.weight > 0 && s.reps > 0) {
        const est = Math.round(calculateEstimated1RM(s.weight, s.reps));
        if (est > bestE1rm) bestE1rm = est;
      }
    }
  }

  return { sessionCount, bestWeight, bestReps, bestE1rm, lastDate };
}

/**
 * Recommends untried weight-training and bodyweight exercises tailored to under-trained muscles,
 * active gym equipment profile, and joint guard flags.
 */
export function computeExerciseSuggestions(params: {
  catalog: readonly CatalogExerciseItem[];
  sessions: readonly WorkoutSession[];
  equipmentProfile?: GymEquipmentProfile;
  flaggedJoints?: JointArea[];
  limit?: number;
}): ExerciseSuggestion[] {
  const {
    catalog,
    sessions,
    equipmentProfile = 'full_gym',
    flaggedJoints,
    limit = 6,
  } = params;

  const allowedEquipment = PROFILE_ALLOWED_EQUIPMENT[equipmentProfile] ?? PROFILE_ALLOWED_EQUIPMENT.full_gym;
  const practiced = new Set<string>();
  for (const s of sessions) {
    for (const ex of s.exercisesSnapshot || []) {
      practiced.add(ex.name.toLowerCase().trim());
    }
  }

  const recovery = computeMuscleRecovery([...sessions]);
  const weeklySetsByBroad = new Map<BroadMuscleGroup, number>();
  const readyByBroad = new Map<BroadMuscleGroup, number>();
  for (const r of recovery) {
    weeklySetsByBroad.set(r.muscle, r.effectiveSets);
    readyByBroad.set(r.muscle, r.recoveryPercent);
  }

  const CURATED_HIGHLIGHTS = new Set([
    'Trap Bar Deadlift',
    'Barbell Meadows Row',
    'Dumbbell Goblet Squat',
    'Dumbbell Lu Raise',
    'Chest-Supported Dumbbell Row',
    'Kettlebell Swing',
    'Egyptian Cable Lateral Raise',
    'Incline Dumbbell Curl',
    'Bulgarian Split Squat (BW)',
    'Australian Pull-Up',
    'Ring Push-Up',
    'Copenhagen Plank',
    'Reverse Nordic Curl',
    'Ab Wheel Rollout',
    'Pike Push-Up',
    'Dead Hang',
  ]);

  const candidates: Array<{ suggestion: ExerciseSuggestion; score: number }> = [];

  for (const item of catalog) {
    const eq = inferExerciseEquipment(item.name, item.equipment);
    if (!allowedEquipment.has(eq)) continue;
    if (evaluateExerciseJointRisk(item.name, flaggedJoints, item.equipment)) continue;

    const mapped = mapToMuscleGroup(item.primaryMuscle || '');
    const broad: BroadMuscleGroup | 'General' = isTrackedMuscleGroup(mapped) ? mapped : 'General';
    const isUntried = !practiced.has(item.name.toLowerCase().trim());
    const weeklySets = broad !== 'General' ? (weeklySetsByBroad.get(broad) ?? 0) : 5;
    const readiness = broad !== 'General' ? (readyByBroad.get(broad) ?? 100) : 85;

    let score = 0;
    if (isUntried) score += 25;
    if (CURATED_HIGHLIGHTS.has(item.name)) score += 18;
    score += Math.max(0, 12 - weeklySets);
    if (readiness >= 85) score += 8;

    const category: 'Weight Training' | 'Bodyweight' =
      eq === 'Bodyweight' ? 'Bodyweight' : 'Weight Training';

    const reason = !isUntried
      ? `Fresh stimulus (${broad})`
      : weeklySets === 0 && broad !== 'General'
        ? `Untried ${broad} · 0 sets (7d)`
        : `${eq} staple · ${broad}`;

    candidates.push({
      score,
      suggestion: {
        item,
        equipment: eq,
        broadMuscle: broad,
        category,
        reason,
      },
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  const selected: ExerciseSuggestion[] = [];
  const usedNames = new Set<string>();
  const usedMuscles = new Set<string>();

  // Ensure balanced mix of Weight Training and Bodyweight when allowed by profile
  const needsMix = equipmentProfile !== 'calisthenics';
  if (needsMix) {
    const topWeight = candidates.find((c) => c.suggestion.category === 'Weight Training');
    const topBw = candidates.find((c) => c.suggestion.category === 'Bodyweight');
    for (const pick of [topWeight, topBw]) {
      if (pick && selected.length < limit && !usedNames.has(pick.suggestion.item.name)) {
        selected.push(pick.suggestion);
        usedNames.add(pick.suggestion.item.name);
        usedMuscles.add(pick.suggestion.broadMuscle);
      }
    }
  }

  for (const c of candidates) {
    if (selected.length >= limit) break;
    if (usedNames.has(c.suggestion.item.name)) continue;
    // Prefer distinct broad muscles first, allow repeats if needed
    if (usedMuscles.has(c.suggestion.broadMuscle) && selected.length < limit - 1) continue;
    selected.push(c.suggestion);
    usedNames.add(c.suggestion.item.name);
    usedMuscles.add(c.suggestion.broadMuscle);
  }

  for (const c of candidates) {
    if (selected.length >= limit) break;
    if (usedNames.has(c.suggestion.item.name)) continue;
    selected.push(c.suggestion);
    usedNames.add(c.suggestion.item.name);
  }

  return selected;
}
