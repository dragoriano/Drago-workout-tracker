import type { Exercise } from '../types';
import { isWarmupSet } from './strength';

/** Text for the alert at the end of a rest. Prefers the given exercise, then the next one with sets left. */
export function describeNextSet(exercises: Exercise[], preferredExerciseId?: string | null): string {
  const start = Math.max(0, exercises.findIndex((exercise) => exercise.id === preferredExerciseId));
  const ordered = [...exercises.slice(start), ...exercises.slice(0, start)];
  for (const exercise of ordered) {
    const next = exercise.sets.find((set) => !set.completed);
    if (!next) continue;
    if (isWarmupSet(next)) return `Next: ${exercise.name}, warm-up set`;
    const working = exercise.sets.filter((set) => !isWarmupSet(set));
    return `Next: ${exercise.name}, set ${working.indexOf(next) + 1} of ${working.length}`;
  }
  return exercises.length > 0 ? 'All sets are done. Finish your workout when you’re ready.' : 'Time for your next set.';
}
