import type { CardioActivityType, CardioIntensity, CardioLog } from '../types/index.ts';

export type WarmupRoutineId = 'upper_push' | 'upper_pull' | 'lower_body' | 'full_body';

export interface WarmupDrill {
  name: string;
  durationSec: number;
  cue: string;
}

export interface WarmupRoutine {
  id: WarmupRoutineId;
  title: string;
  totalMinutes: number;
  drills: WarmupDrill[];
}

export const WARMUP_ROUTINES: readonly WarmupRoutine[] = [
  {
    id: 'upper_push',
    title: 'Upper Push Warm-Up',
    totalMinutes: 4,
    drills: [
      { name: 'Arm Circles & Cross Swings', durationSec: 45, cue: 'Open chest and warm anterior delts smoothly' },
      { name: 'Band Pull-Aparts / Wall Slides', durationSec: 50, cue: 'Retract scapulae down and back cleanly' },
      { name: 'Scapular Push-Ups', durationSec: 45, cue: 'Keep elbows locked, protract and retract shoulder blades' },
      { name: 'Thoracic Open-Book Rotations', durationSec: 50, cue: 'Follow hand with eyes to mobilize upper spine' },
      { name: 'Explosive Tempo Push-Ups', durationSec: 50, cue: 'Control 2s descent, crisp press lockout' },
    ],
  },
  {
    id: 'upper_pull',
    title: 'Upper Pull Warm-Up',
    totalMinutes: 4,
    drills: [
      { name: 'Cat-Cow Thoracic Flows', durationSec: 45, cue: 'Segmental spine flexion and extension' },
      { name: 'Dead Hang / Scapular Pull-Ups', durationSec: 50, cue: 'Depress shoulders away from ears cleanly' },
      { name: 'Prone Y-T-W Raises', durationSec: 50, cue: 'Squeeze mid-traps and rear delts with thumbs up' },
      { name: 'Band Face-Pull Activation', durationSec: 50, cue: 'Pull to forehead with external shoulder rotation' },
      { name: 'Forearm & Grip Wrist Prep', durationSec: 45, cue: 'Spread fingers wide and rotate wrists smoothly' },
    ],
  },
  {
    id: 'lower_body',
    title: 'Lower Body Mobility',
    totalMinutes: 5,
    drills: [
      { name: '90/90 Hip Switches', durationSec: 60, cue: 'Sit tall and rotate internal/external hip capsules' },
      { name: 'World’s Greatest Stretch', durationSec: 60, cue: 'Deep lunge + thoracic twist on each side' },
      { name: 'Knee-to-Wall Ankle Rocks', durationSec: 50, cue: 'Keep heel planted while driving knee over toes' },
      { name: 'Glute Bridges w/ 2s Pause', durationSec: 60, cue: 'Drive through heels without over-arching lower back' },
      { name: 'Bodyweight Prying Squats', durationSec: 70, cue: 'Hold bottom hole, gently press knees outward' },
    ],
  },
  {
    id: 'full_body',
    title: 'Full-Body Athletic Prep',
    totalMinutes: 5,
    drills: [
      { name: 'Jumping Jacks / Brisk March', durationSec: 50, cue: 'Raise core temperature steadily' },
      { name: 'Inchworms + Thoracic Twist', durationSec: 60, cue: 'Lengthen hamstrings and brace core at plank' },
      { name: 'World’s Greatest Stretch', durationSec: 60, cue: 'Alternate sides with steady nasal breathing' },
      { name: 'Band Pull-Aparts + Shoulder Cars', durationSec: 60, cue: 'Full pain-free shoulder range circles' },
      { name: 'Bodyweight Tempo Squats', durationSec: 70, cue: 'Smooth bottom depth and explosive stand' },
    ],
  },
] as const;

export function suggestWarmupRoutine(
  workoutName = '',
  primaryMuscles: string[] = [],
): WarmupRoutine {
  const haystack = `${workoutName} ${primaryMuscles.join(' ')}`.toLowerCase();
  if (/\bleg|squat|quad|hamstring|glute|calf|lower\b/.test(haystack)) {
    return WARMUP_ROUTINES.find((r) => r.id === 'lower_body')!;
  }
  if (/\bpull|back|lat|row|bicep|rear\b/.test(haystack)) {
    return WARMUP_ROUTINES.find((r) => r.id === 'upper_pull')!;
  }
  if (/\bpush|chest|bench|shoulder|ohp|tricep|dip|upper\b/.test(haystack)) {
    return WARMUP_ROUTINES.find((r) => r.id === 'upper_push')!;
  }
  return WARMUP_ROUTINES.find((r) => r.id === 'full_body')!;
}

export interface CardioActivityMeta {
  id: CardioActivityType;
  label: string;
  kcalPerMin: number;
}

export const CARDIO_ACTIVITY_META: readonly CardioActivityMeta[] = [
  { id: 'run', label: 'Run', kcalPerMin: 11 },
  { id: 'walk', label: 'Incline Walk', kcalPerMin: 6 },
  { id: 'cycle', label: 'Cycling', kcalPerMin: 8.5 },
  { id: 'row', label: 'Rowing', kcalPerMin: 9.5 },
  { id: 'hiit', label: 'HIIT / Sprints', kcalPerMin: 13 },
  { id: 'stairmaster', label: 'Stair Climber', kcalPerMin: 9.5 },
  { id: 'mobility', label: 'Mobility', kcalPerMin: 3.5 },
  { id: 'other', label: 'Conditioning', kcalPerMin: 7.5 },
] as const;

export function estimateCardioCalories(
  activity: CardioActivityType,
  durationMinutes: number,
  intensity: CardioIntensity,
): number {
  const safeMinutes = Math.max(0, Number.isFinite(durationMinutes) ? durationMinutes : 0);
  const meta = CARDIO_ACTIVITY_META.find((m) => m.id === activity) ?? CARDIO_ACTIVITY_META[7];
  const multiplier = intensity === 'hiit' ? 1.25 : intensity === 'zone2' ? 0.85 : 1.0;
  return Math.round(safeMinutes * meta.kcalPerMin * multiplier);
}

export interface WeeklyCardioSummary {
  totalMinutes: number;
  sessionCount: number;
  zone2Minutes: number;
  hiitMinutes: number;
  totalDistanceKm: number;
  totalCalories: number;
}

export function computeWeeklyCardioSummary(
  logs: CardioLog[],
  nowMs = Date.now(),
): WeeklyCardioSummary {
  const sevenDaysAgo = nowMs - 7 * 24 * 60 * 60 * 1000;
  let totalMinutes = 0;
  let sessionCount = 0;
  let zone2Minutes = 0;
  let hiitMinutes = 0;
  let totalDistanceKm = 0;
  let totalCalories = 0;

  for (const log of logs) {
    if (!log.date || log.date < sevenDaysAgo || log.date > nowMs + 60_000) continue;
    sessionCount++;
    totalMinutes += log.durationMinutes || 0;
    if (log.intensity === 'zone2') zone2Minutes += log.durationMinutes || 0;
    if (log.intensity === 'hiit') hiitMinutes += log.durationMinutes || 0;
    totalDistanceKm += log.distanceKm || 0;
    totalCalories +=
      log.caloriesBurned ??
      estimateCardioCalories(log.activity, log.durationMinutes || 0, log.intensity);
  }

  return {
    totalMinutes: Math.round(totalMinutes),
    sessionCount,
    zone2Minutes: Math.round(zone2Minutes),
    hiitMinutes: Math.round(hiitMinutes),
    totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
    totalCalories: Math.round(totalCalories),
  };
}
