import type { AppSettings, Exercise } from '../types';
import { isWarmupSet } from './strength';
import { roundSmartLoad } from './workoutCoach';

export function adjustPlateauSets(exercise: Exercise, action: 'micro_deload' | 'rep_shift', settings: AppSettings | null) {
  const factor = action === 'micro_deload' ? 0.9 : 0.93;
  const repBump = action === 'micro_deload' ? 2 : 3;
  return exercise.sets.map(set => {
    if (set.completed || isWarmupSet(set)) return set;
    const snapped = roundSmartLoad(set.weight * factor, exercise.name, settings, 'nearest', exercise.equipment);
    return {
      ...set,
      weight: set.weight > 0 ? Math.min(set.weight, snapped) : set.weight,
      reps: Math.max(1, (set.reps || 8) + repBump),
    };
  });
}

// The toast can stay open while a set is logged, removed or edited. Only undo
// the exact set objects this action produced, leaving all newer edits intact.
export function undoPlateauSets(current: Exercise['sets'], before: Exercise['sets'], adjusted: Exercise['sets']) {
  return current.map(set => {
    const index = adjusted.indexOf(set);
    return index < 0 ? set : before[index];
  });
}
