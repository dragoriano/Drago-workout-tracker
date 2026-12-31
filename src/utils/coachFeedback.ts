import type { CoachFeedback, Exercise, WorkoutSession } from '../types';
import { isCoachFeedbackEligible } from './progressionProfile';

export const feedbackLabels = {
  helpful: 'Helpful',
  too_easy: 'Too easy',
  too_hard: 'Too hard',
} as const;

export function rateableTargets(exercise: Exercise) {
  if (exercise.trackingMode && exercise.trackingMode !== 'weight_reps') return [];
  return exercise.sets.filter(isCoachFeedbackEligible);
}

// One rating for the exercise in this workout. Keep it with the actual targets
// so it follows the workout through history edits, sync and backup restores.
export function rateExerciseTargets(
  session: WorkoutSession, exerciseId: string, feedback: CoachFeedback | undefined,
): WorkoutSession {
  const matches = session.exercisesSnapshot?.filter(ex => ex.id === exerciseId);
  if (matches?.length !== 1 || !rateableTargets(matches[0]).length) {
    throw new Error('No matching completed coach targets.');
  }
  if (feedback !== undefined && !Object.hasOwn(feedbackLabels, feedback)) throw new Error('Unknown rating.');
  return {
    ...session,
    exercisesSnapshot: session.exercisesSnapshot!.map(ex => ex !== matches[0] ? ex : {
      ...ex,
      sets: ex.sets.map(set => {
        if (!set.coachTarget || !isCoachFeedbackEligible(set)) return set;
        const { feedback: oldFeedback, ...target } = set.coachTarget;
        return { ...set, coachTarget: feedback ? { ...target, feedback } : target };
      }),
    }),
  };
}
