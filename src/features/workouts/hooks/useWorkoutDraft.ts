import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import type {
  AppSettings, CustomExercise, Exercise, ReadinessCheckin, WorkoutDay, WorkoutProgram, WorkoutSession,
} from '../../../types';
import { getExerciseMuscleGroups } from '../../../data/exercises';
import { generateId } from '../../../utils/uuid';
import { DraftConflictError, openDraftGuard } from '../../../utils/draftGuard';
import { mirrorActiveGymToTopLevel, resolveActiveGym } from '../../../utils/gymInventory';
import { getDatabaseName, profileStorage } from '../../../storage/accountScope';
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
  program, day, sessions, customExercises, readinessCheckins, settings: appSettings, targetMuscles, sessionUnit, draftCacheKey,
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
  const [draftGuard] = useState(() => {
    let storage;
    try { storage = profileStorage(); } catch { /* Storage may be blocked. */ }
    return openDraftGuard(storage, cacheKey, getDatabaseName());
  });
  const [initialDraft] = useState(() => parseWorkoutDraft(draftGuard.raw ?? null));
  const [sessionId, setSessionId] = useState(() => initialDraft?.sessionId ?? generateId());
  const [draftConflict, setDraftConflict] = useState(false);
  const [sessionGymId, setSessionGymId] = useState(() => initialDraft?.gymId ?? resolveActiveGym(appSettings).id);
  const settings = useMemo(() => {
    if (!appSettings || resolveActiveGym(appSettings).id === sessionGymId) return appSettings;
    const gyms = appSettings.gyms ?? [];
    // Keep a deleted gym's identity for history filtering without adding it back to Settings.
    const sessionGyms = gyms.some(g => g.id === sessionGymId) ? gyms : [...gyms, {
      ...resolveActiveGym(appSettings), id: sessionGymId, name: initialDraft?.gymName || 'Previous gym',
    }];
    return mirrorActiveGymToTopLevel(appSettings, sessionGyms, sessionGymId);
  }, [appSettings, sessionGymId, initialDraft]);
  const activeGym = useMemo(() => resolveActiveGym(settings), [settings]);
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

  const coachContextForExercise = useMemo(() => {
    const mesocycle = computeMesocycleProgress(program, sessions);
    const readiness = getTodayReadinessCheckin(readinessCheckins);
    const recovery = computeMuscleRecovery(sessions, {
      readinessCheckins,
      customExercises,
      resolveFallbackMuscles: getExerciseMuscleGroups,
    });
    return (exercise: Exercise) => {
      const { primary } = resolveExerciseBroadMuscles(exercise, customExercises, getExerciseMuscleGroups);
      return {
        mesocycle,
        muscleReadiness: recovery.find((r) => r.muscle === primary) ?? null,
        todayReadinessScore: readiness?.score ?? null,
      };
    };
  }, [program, sessions, readinessCheckins, customExercises]);

  function newProgramExercises() {
    if (!day) return [];
    return day.exercises.map((ex) => {
      const exercise = withExerciseHistory({ ...ex, equipment: ex.equipment ?? equipmentFor(ex.name) }, sessions);
      return {
        ...exercise,
        sets: computeSmartSets(exercise, !!day.isDeloadDay, settings, coachContextForExercise(exercise)),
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
  const [startTime, updateStartTime] = useState(() => initialDraft?.startTime ?? Date.now());
  function setStartTime(time: number) {
    updateStartTime(time);
    setSessionId(generateId());
  }
  const [adjustmentHandled, setAdjustmentHandled] = useState(initialDraft?.adjustmentHandled ?? false);
  const [pendingReviewIds, setPendingReviewIds] = useState<string[]>(initialDraft?.pendingReviewIds ?? []);
  const isFinishingRef = useRef(false);
  const draftWarningShown = useRef(false);

  useEffect(() => {
    function checkRevision() {
      if (isFinishingRef.current) return;
      try {
        if (!draftGuard.current()) setDraftConflict(true);
      } catch { /* Retry on the next edit. */ }
    }
    window.addEventListener('storage', checkRevision);
    return () => window.removeEventListener('storage', checkRevision);
  }, [draftGuard]);

  useEffect(() => {
    if (isFinishingRef.current || showReplaceDraft || draftConflict) return;
    // Opening an unchanged draft in another unit must not round its original loads.
    const keepSource = initialDraft?.weightUnit && initialDraft.weightUnit !== sessionUnit &&
      exercises === initialWorkout.exercises;
    const next = exercises.length ? serializeWorkoutDraft({
      sessionId, gymId: activeGym.id, gymName: activeGym.name, startTime, adjustmentHandled,
      weightUnit: keepSource ? initialDraft.weightUnit : sessionUnit,
      workoutName: isFreestyle ? freestyleName : day?.name,
      exercises: keepSource ? initialDraft.exercises : exercises,
      pendingReviewIds,
      routeKey: repeatSession || routeState?.seedExercises?.length ? location.key : initialDraft?.routeKey ?? location.key,
    }) : null;
    void draftGuard.save(next).then(() => {
      draftWarningShown.current = false;
    }).catch(error => {
      if (error instanceof DraftConflictError) setDraftConflict(true);
      else if (!draftWarningShown.current) {
        toast.warning('Draft could not be saved. Keep this screen open until you finish.');
        draftWarningShown.current = true;
      }
    });
  }, [draftGuard, draftConflict, sessionId, activeGym, exercises, startTime, freestyleName, isFreestyle, day?.name,
    pendingReviewIds, location.key, repeatSession, routeState, showReplaceDraft, initialDraft, initialWorkout, sessionUnit, adjustmentHandled]);

  return {
    settings, activeGym, setSessionGymId, coachContextForExercise,
    sessionId, draftGuard, draftConflict, setDraftConflict, isFinishingRef, exercises, setExercises, freestyleName, setFreestyleName,
    startTime, setStartTime, pendingReviewIds, setPendingReviewIds, showReplaceDraft,
    setShowReplaceDraft, newFreestyle, newProgramExercises,
    adjustmentHandled, setAdjustmentHandled,
  };
}
