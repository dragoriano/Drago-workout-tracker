import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import type {
  AppSettings, CustomExercise, Exercise, ReadinessCheckin, WorkoutDay, WorkoutProgram, WorkoutSession,
} from '../../../types';
import { getExerciseMuscleGroups } from '../../../data/exercises';
import { profileStorage } from '../../../storage/accountScope';
import { parseWorkoutDraft, serializeWorkoutDraft } from '../../../utils/activeWorkoutDraft';
import { getSuggestedFreestyleTitle } from '../../../utils/anatomicalRecovery';
import { buildFreestyleExercise, type CatalogExerciseItem } from '../../../utils/customExercises';
import { computeMesocycleProgress } from '../../../utils/mesocycle';
import { computeMuscleRecovery, resolveExerciseBroadMuscles, type BroadMuscleGroup } from '../../../utils/muscleRecovery';
import { getTodayReadinessCheckin } from '../../../utils/readinessCoach';
import { buildRepeatedSessionExercises } from '../../../utils/repeatSession';
import { computeSmartSets } from '../../../utils/workoutCoach';
import { withExerciseHistory } from '../../../utils/workoutHistory';
import { exerciseInUnit } from '../../../utils/workoutUnits';

type SessionRouteState = {
  repeatSession?: WorkoutSession;
  seedExercises?: CatalogExerciseItem[];
  workoutName?: string;
};

interface DraftOptions {
  program?: WorkoutProgram;
  day?: WorkoutDay;
  sessions: WorkoutSession[];
  customExercises: CustomExercise[];
  readinessCheckins: ReadinessCheckin[];
  settings: AppSettings | null;
  targetMuscles: BroadMuscleGroup[];
  sessionUnit: 'kg' | 'lbs';
  draftCacheKey?: string;
}

/** Called only after hydration, in a subtree keyed by route and display unit. */
export function useWorkoutDraft({
  program, day, sessions, customExercises, readinessCheckins, settings, targetMuscles, sessionUnit, draftCacheKey,
}: DraftOptions) {
  const location = useLocation();
  const isFreestyle = !program;
  const routeState = location.state as SessionRouteState | null;
  const cacheKey = isFreestyle
    ? draftCacheKey ?? 'dragoriano_session_freestyle'
    : `dragoriano_session_${program?.id}_${day?.id}`;
  const repeatSession = sessions.find(s => s.id === routeState?.repeatSession?.id);
  const equipmentFor = (name: string) =>
    customExercises.find(e => e.name.trim().toLowerCase() === name.trim().toLowerCase())?.equipment;
  const [initialDraft] = useState(() => {
    try {
      return parseWorkoutDraft(profileStorage().getItem(cacheKey));
    } catch {
      // A blocked storage read must never be followed by an overwrite.
      return undefined;
    }
  });
  const [showReplaceDraft, setShowReplaceDraft] = useState(() => Boolean(
    initialDraft && isFreestyle && initialDraft.routeKey !== location.key &&
    (repeatSession || routeState?.seedExercises?.length)
  ));

  function newFreestyle() {
    if (repeatSession) {
      return {
        exercises: buildRepeatedSessionExercises(repeatSession, sessions).map(ex => ({
          ...ex, equipment: ex.equipment ?? equipmentFor(ex.name),
        })),
        name: repeatSession.workoutName || 'Repeated Workout',
      };
    }
    return {
      exercises: (routeState?.seedExercises ?? []).map((item) =>
        buildFreestyleExercise(item, sessions, settings, { trackingMode: item.trackingMode }),
      ),
      name: routeState?.workoutName ||
        (targetMuscles.length ? getSuggestedFreestyleTitle(targetMuscles) : 'Quick Workout'),
    };
  }

  function newProgramExercises() {
    if (!day) return [];
    const mesocycle = computeMesocycleProgress(program, sessions);
    const readiness = getTodayReadinessCheckin(readinessCheckins);
    const recovery = computeMuscleRecovery(sessions, {
      readinessCheckins,
      customExercises,
      resolveFallbackMuscles: getExerciseMuscleGroups,
    });
    return day.exercises.map((ex) => {
      const exercise = withExerciseHistory({ ...ex, equipment: ex.equipment ?? equipmentFor(ex.name) }, sessions);
      const { primary } = resolveExerciseBroadMuscles(exercise, customExercises, getExerciseMuscleGroups);
      return {
        ...exercise,
        sets: computeSmartSets(exercise, !!day.isDeloadDay, settings, {
          mesocycle,
          muscleReadiness: recovery.find((r) => r.muscle === primary) ?? null,
          todayReadinessScore: readiness?.score ?? null,
        }),
      };
    });
  }

  const [initialWorkout] = useState(() => {
    if (initialDraft) {
      return {
        exercises: initialDraft.exercises.map((ex) => {
          const converted = exerciseInUnit({ ...ex, history: [] }, initialDraft.weightUnit ?? sessionUnit, sessionUnit);
          return withExerciseHistory({ ...converted, equipment: ex.equipment ?? equipmentFor(ex.name) }, sessions);
        }),
        name: initialDraft.workoutName || 'Quick Workout',
      };
    }
    return isFreestyle ? newFreestyle() : { exercises: newProgramExercises(), name: 'Quick Workout' };
  });
  const [exercises, setExercises] = useState<Exercise[]>(initialWorkout.exercises);
  const [freestyleName, setFreestyleName] = useState(initialWorkout.name);
  const [startTime, setStartTime] = useState(() => initialDraft?.startTime ?? Date.now());
  const [adjustmentHandled, setAdjustmentHandled] = useState(initialDraft?.adjustmentHandled ?? false);
  const [pendingReviewIds, setPendingReviewIds] = useState<string[]>(initialDraft?.pendingReviewIds ?? []);
  const isFinishingRef = useRef(false);
  const draftWarningShown = useRef(false);

  useEffect(() => {
    if (isFinishingRef.current || showReplaceDraft) return;
    try {
      if (initialDraft === undefined) throw new Error('Draft storage unavailable');
      if (exercises.length) {
        // Opening an unchanged draft in another unit must not round its original loads.
        const keepSource = initialDraft?.weightUnit && initialDraft.weightUnit !== sessionUnit &&
          exercises === initialWorkout.exercises;
        profileStorage().setItem(cacheKey, serializeWorkoutDraft({
          startTime,
          adjustmentHandled,
          weightUnit: keepSource ? initialDraft.weightUnit : sessionUnit,
          workoutName: isFreestyle ? freestyleName : day?.name,
          exercises: keepSource ? initialDraft.exercises : exercises,
          pendingReviewIds,
          routeKey: location.key,
        }));
      } else {
        profileStorage().removeItem(cacheKey);
      }
      draftWarningShown.current = false;
    } catch {
      if (!draftWarningShown.current) {
        toast.warning('Draft could not be saved. Keep this screen open until you finish.');
        draftWarningShown.current = true;
      }
    }
  }, [cacheKey, exercises, startTime, freestyleName, isFreestyle, day?.name, pendingReviewIds, location.key, showReplaceDraft, initialDraft, initialWorkout, sessionUnit, adjustmentHandled]);

  return {
    cacheKey, isFinishingRef, exercises, setExercises, freestyleName, setFreestyleName,
    startTime, setStartTime, pendingReviewIds, setPendingReviewIds, showReplaceDraft,
    setShowReplaceDraft, newFreestyle, newProgramExercises,
    adjustmentHandled, setAdjustmentHandled,
  };
}
