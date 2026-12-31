import type { CoachFeedback, Exercise, WorkoutSession } from '../types';
import { isCoachFeedbackEligible } from './progressionProfile';
import { getEditTimestamp, nextEditTimestamp } from './editTimestamp';

export const feedbackLabels = {
  helpful: 'Helpful',
  too_easy: 'Too easy',
  too_hard: 'Too hard',
} as const;

export function rateableTargets(exercise: Exercise) {
  if (exercise.trackingMode && exercise.trackingMode !== 'weight_reps') return [];
  return exercise.sets.filter(isCoachFeedbackEligible);
}

export function workoutVersion(session: WorkoutSession) {
  return session.workoutUpdatedAt ?? getEditTimestamp(session);
}

// A clear needs a timestamp too. Otherwise an offline copy can restore the vote.
type Vote = { feedbackAt: number; feedback?: CoachFeedback };

function newestVote(exercise: Exercise): Vote | undefined {
  let latest: Vote | undefined;
  for (const { coachTarget } of exercise.sets) {
    if (!coachTarget?.feedbackAt) continue;
    const { feedbackAt, feedback } = coachTarget;
    // A clear wins ties, then resolve simultaneous votes in a stable order.
    if (!latest || feedbackAt > latest.feedbackAt ||
      (feedbackAt === latest.feedbackAt && (feedback ?? '') < (latest.feedback ?? ''))) {
      latest = feedback ? { feedbackAt, feedback } : { feedbackAt };
    }
  }
  return latest;
}

function applyVote(exercise: Exercise, vote: Vote): Exercise {
  return {
    ...exercise,
    sets: exercise.sets.map(set => {
      if (!set.coachTarget) return set;
      const { feedback, feedbackAt, ...target } = set.coachTarget;
      if (isCoachFeedbackEligible(set)) return { ...set, coachTarget: { ...target, ...vote } };
      // A temporarily hidden set must not carry an obsolete vote back into view.
      return feedback || feedbackAt ? { ...set, coachTarget: target } : set;
    }),
  };
}

/** Keep the chosen workout's data, applying only votes for lifts it still contains. */
export function mergeWorkoutRatings(workout: WorkoutSession, other: WorkoutSession): WorkoutSession {
  const previous = new Map(other.exercisesSnapshot?.map(ex => [ex.id, ex]));
  let changed = false;
  const exercisesSnapshot = workout.exercisesSnapshot?.map(ex => {
    const old = previous.get(ex.id);
    const vote = old && newestVote(old);
    const current = newestVote(ex);
    if (!vote || (current && (current.feedbackAt > vote.feedbackAt ||
      (current.feedbackAt === vote.feedbackAt && (current.feedback ?? '') <= (vote.feedback ?? ''))))) return ex;
    if (!rateableTargets(ex).length) return ex;
    changed = true;
    return applyVote(ex, vote);
  });
  if (!changed) return workout;
  return {
    ...workout, exercisesSnapshot, workoutUpdatedAt: workoutVersion(workout),
    updatedAt: Math.max(getEditTimestamp(workout), getEditTimestamp(other)),
  };
}

/** Reattach the single exercise vote when an edit changes set eligibility. */
export function reconcileEditedTargets(session: WorkoutSession): WorkoutSession {
  return {
    ...session,
    exercisesSnapshot: session.exercisesSnapshot.map(ex => {
      const vote = newestVote(ex);
      return vote && rateableTargets(ex).length ? applyVote(ex, vote) : ex;
    }),
  };
}

export function rateExerciseTargets(
  session: WorkoutSession, exerciseId: string, feedback: CoachFeedback | undefined,
): WorkoutSession {
  const matches = session.exercisesSnapshot?.filter(ex => ex.id === exerciseId);
  if (matches?.length !== 1 || !rateableTargets(matches[0]).length) {
    throw new Error('No matching completed coach targets.');
  }
  if (feedback !== undefined && !Object.hasOwn(feedbackLabels, feedback)) throw new Error('Unknown rating.');
  const feedbackAt = nextEditTimestamp(getEditTimestamp(session));
  const vote = feedback ? { feedbackAt, feedback } : { feedbackAt };
  return {
    ...session,
    workoutUpdatedAt: workoutVersion(session),
    updatedAt: feedbackAt,
    exercisesSnapshot: session.exercisesSnapshot.map(ex => ex !== matches[0] ? ex : applyVote(ex, vote)),
  };
}
