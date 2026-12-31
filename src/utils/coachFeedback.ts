import type { CoachFeedback, CoachRating, Exercise, Set as WorkoutSet, WorkoutSession } from '../types';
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

function keepLatestRating(ratings: Map<string, CoachRating>, id: string, candidate: CoachRating) {
  const current = ratings.get(id);
  // A clear wins ties, then resolve simultaneous ratings in a stable order.
  if (!current || candidate.updatedAt > current.updatedAt ||
    (candidate.updatedAt === current.updatedAt && (
      (candidate.feedback ?? '') < (current.feedback ?? '') ||
      (candidate.feedback === current.feedback && (candidate.feedbackAt ?? 0) > (current.feedbackAt ?? 0))
    ))) {
    ratings.set(id, candidate);
  }
}

function collectRatings(...sessions: WorkoutSession[]): Map<string, CoachRating> {
  const ratings = new Map<string, CoachRating>();
  for (const session of sessions) {
    for (const [id, rating] of Object.entries(session.coachRatings ?? {})) {
      keepLatestRating(ratings, id, rating);
    }
    for (const exercise of session.exercisesSnapshot ?? []) {
      for (const { coachTarget } of exercise.sets) {
        if (!coachTarget) continue;
        const { feedback, feedbackAt } = coachTarget;
        if (!feedback && !feedbackAt) continue;
        // Also consider set votes written by older clients that do not update coachRatings.
        keepLatestRating(ratings, exercise.id, {
          updatedAt: feedbackAt ?? Math.max(1, session.date),
          ...(feedback && { feedback, ...(feedbackAt && { feedbackAt }) }),
        });
      }
    }
  }
  return ratings;
}

function stripSetRating(set: WorkoutSet): WorkoutSet {
  if (!set.coachTarget?.feedback && !set.coachTarget?.feedbackAt) return set;
  const { feedback, feedbackAt, ...coachTarget } = set.coachTarget;
  return { ...set, coachTarget };
}

/** Use only logged workout data when ranking concurrent workout edits. */
export function workoutForComparison(session: WorkoutSession) {
  const { coachRatings, workoutUpdatedAt, updatedAt, ...workout } = session;
  return {
    ...workout,
    exercisesSnapshot: workout.exercisesSnapshot?.map(exercise => ({
      ...exercise, sets: exercise.sets.map(stripSetRating),
    })),
  };
}

function projectRatings(workout: WorkoutSession, ratings: Map<string, CoachRating>): WorkoutSession {
  if (!ratings.size) return workout;
  return {
    ...workout,
    coachRatings: Object.fromEntries(ratings),
    exercisesSnapshot: workout.exercisesSnapshot?.map(exercise => {
      const rating = ratings.get(exercise.id);
      if (!rating) return exercise;
      const eligible = new Set(rateableTargets(exercise));
      // Older versions and the coach read votes on sets. Keep that representation in sync.
      const vote = rating.feedback
        ? { feedback: rating.feedback, ...(rating.feedbackAt !== undefined && { feedbackAt: rating.feedbackAt }) }
        : { feedbackAt: rating.updatedAt };
      return {
        ...exercise,
        sets: exercise.sets.map(set => {
          const logged = stripSetRating(set);
          return eligible.has(set) ? { ...logged, coachTarget: { ...logged.coachTarget!, ...vote } } : logged;
        }),
      };
    }),
  };
}

export function mergeWorkoutRatings(workout: WorkoutSession, other: WorkoutSession): WorkoutSession {
  const ratings = collectRatings(workout, other);
  const updatedAt = Math.max(getEditTimestamp(workout), getEditTimestamp(other));
  if (!ratings.size && updatedAt === getEditTimestamp(workout)) return workout;
  return projectRatings({
    ...workout, workoutUpdatedAt: workoutVersion(workout), updatedAt,
  }, ratings);
}

/** Reattach the exercise rating when an edit changes which sets are eligible. */
export function reconcileEditedTargets(session: WorkoutSession, previous?: WorkoutSession): WorkoutSession {
  return projectRatings(session, previous ? collectRatings(session, previous) : collectRatings(session));
}

/** A confirmed restore reasserts even an unrated exercise without changing when it was rated. */
export function restoreWorkoutRatings(session: WorkoutSession): WorkoutSession {
  const updatedAt = getEditTimestamp(session);
  const ratings = collectRatings(session);
  for (const { id } of session.exercisesSnapshot ?? []) {
    ratings.set(id, { ...ratings.get(id), updatedAt });
  }
  return projectRatings({ ...session, workoutUpdatedAt: updatedAt, updatedAt }, ratings);
}

export function rateExerciseTargets(
  session: WorkoutSession, exerciseId: string, feedback: CoachFeedback | undefined,
): WorkoutSession {
  const matches = session.exercisesSnapshot?.filter(ex => ex.id === exerciseId);
  if (matches?.length !== 1 || !rateableTargets(matches[0]).length) {
    throw new Error('No matching completed coach targets.');
  }
  if (feedback !== undefined && !Object.hasOwn(feedbackLabels, feedback)) throw new Error('Unknown rating.');
  const updatedAt = nextEditTimestamp(getEditTimestamp(session));
  const ratings = collectRatings(session);
  ratings.set(exerciseId, feedback ? { updatedAt, feedback, feedbackAt: updatedAt } : { updatedAt });
  return projectRatings({ ...session, workoutUpdatedAt: workoutVersion(session), updatedAt }, ratings);
}
