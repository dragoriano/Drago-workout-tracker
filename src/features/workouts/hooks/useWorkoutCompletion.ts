import { useEffect, useRef, useState, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { AppSettings, Exercise, GymProfile, WorkoutDay, WorkoutProgram, WorkoutSession } from '../../../types';
import { useAppStore } from '../../../store/useAppStore';
import { DraftConflictError, type DraftGuard } from '../../../utils/draftGuard';
import { buildProgramFromFreestyle, FREESTYLE_PROGRAM_ID } from '../../../utils/customExercises';
import { playPRFanfare, triggerHaptic } from '../../../utils/workoutAudio';
import { computeOverloadSpikePercent, detectSessionPRs } from '../../../utils/workoutCoach';

interface FinishOptions {
  program?: WorkoutProgram;
  day?: WorkoutDay;
  settings: AppSettings | null;
  activeGym: GymProfile;
  exercises: Exercise[];
  pendingReviewIds: string[];
  saveAsProgram: boolean;
  sessionId: string;
  draftGuard: DraftGuard;
  setDraftConflict: (stale: boolean) => void;
  startTime: number;
  freestyleName: string;
  isFinishingRef: RefObject<boolean>;
}

export function useWorkoutCompletion({
  program, day, settings, activeGym, exercises, pendingReviewIds, saveAsProgram,
  sessionId, draftGuard, setDraftConflict, startTime, freestyleName, isFinishingRef,
}: FinishOptions) {
  const navigate = useNavigate();
  const [showOverloadWarning, setShowOverloadWarning] = useState(false);
  const [overloadPercent, setOverloadPercent] = useState(0);
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const pendingSessionId = useRef<string | null>(null);
  const [isFinishing, setIsFinishing] = useState(false);
  const openedVersion = useRef(program?.updatedAt);
  const finishNavTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (finishNavTimeoutRef.current) clearTimeout(finishNavTimeoutRef.current);
  }, []);

  const handleFinishWorkout = async () => {
    if (isFinishingRef.current || !exercises.some(ex => ex.sets.some(s => s.completed))) return;
    isFinishingRef.current = true;
    setIsFinishing(true);
    setShowFinishConfirm(false);

    let overload = 0;
    try {
      const date = Date.now();
      const { sessions, programs } = useAppStore.getState();
      const { totalVolume, detectedPRs } = detectSessionPRs(exercises);
      const updatedExercises = exercises.map((ex) => {
        const sets = ex.sets.map(({ gymAutofill, ...set }) => set);
        return { ...ex, sets, history: [...ex.history, { sessionId, date, sets }] };
      });
      const finalTitle = freestyleName.trim() || 'Quick Workout';
      const session: WorkoutSession = {
        id: sessionId,
        programId: program?.id ?? FREESTYLE_PROGRAM_ID,
        dayId: day?.id ?? FREESTYLE_PROGRAM_ID,
        ...(!program ? { workoutName: finalTitle } : {}),
        date,
        totalVolume,
        PRs: detectedPRs,
        duration: Math.max(0, Math.floor((date - startTime) / 1000)),
        exercisesSnapshot: updatedExercises,
        gymId: activeGym.id,
        gymName: activeGym.name,
      };

      let updatedProgram: WorkoutProgram | undefined;
      if (program && day) {
        // The recorded session owns its recommendations. The next workout gets a fresh prescription.
        const templates = updatedExercises.map(({ generatedTimedTarget, ...ex }) => ({
          ...ex,
          ...(generatedTimedTarget && !ex.sets.some(s => s.completed && s.duration) &&
            { generatedTimedTarget: true }),
          sets: ex.sets.map(({ coachTarget, ...set }) => set),
        }));
        updatedProgram = {
          ...program,
          updatedAt: date,
          days: program.days.map(d => d.id === day.id ? { ...d, exercises: templates } : d),
        };
        if (settings?.overloadWarnings) {
          overload = computeOverloadSpikePercent(totalVolume, sessions.filter(s => s.dayId === day.id));
        }
      } else if (saveAsProgram) {
        const hasActiveProgram = programs.some((p) => p.status === 'active');
        updatedProgram = buildProgramFromFreestyle(finalTitle, updatedExercises, hasActiveProgram ? 'paused' : 'active');
      }

      // A resumed draft can predate the program loaded on this page.
      const expectedVersion = openedVersion.current !== undefined && openedVersion.current <= startTime
        ? openedVersion.current : undefined;
      const cleared = await draftGuard.finish(async () => {
        await useAppStore.getState().finishWorkout(session, updatedProgram, pendingReviewIds, expectedVersion);
      });
      if (!cleared) toast.warning('Workout saved. The old draft could not be cleared.');
    } catch (error) {
      isFinishingRef.current = false;
      setIsFinishing(false);
      if (error instanceof DraftConflictError || (error instanceof Error && error.name === 'ConstraintError')) {
        setDraftConflict(true);
        return;
      }
      console.warn('Could not save workout', error);
      toast.error('Could not save workout. Your sets are still here. Please try again.');
      return;
    }

    if (overload > 20) {
      pendingSessionId.current = sessionId;
      setOverloadPercent(overload);
      setShowOverloadWarning(true);
      return;
    }
    finishAndNavigate(sessionId);
  };

  const finishAndNavigate = (sessionId?: string) => {
    triggerHaptic('rest_done', Boolean(settings?.vibrateOnComplete));
    playPRFanfare(Boolean(settings?.soundEnabled));

    // Fire-and-forget sync
    Promise.all([
      import('../../../supabase/supabaseClient'),
      import('../../../storage/supabaseSync'),
    ]).then(async ([{ supabase }, { pushToSupabase }]) => {
      if (!supabase) return;
      const { data } = await supabase.auth.getSession();
      if (data.session?.user) {
        await pushToSupabase(data.session.user.id);
      }
    }).catch(err => console.error('Auto-sync failed:', err));

    finishNavTimeoutRef.current = setTimeout(() => {
      navigate(`/workout/summary/${sessionId || ''}`);
    }, 2000);
  };

  function acknowledgeOverload() {
    setShowOverloadWarning(false);
    finishAndNavigate(pendingSessionId.current ?? undefined);
  }

  return {
    isFinishing, showFinishConfirm, setShowFinishConfirm, handleFinishWorkout,
    showOverloadWarning, overloadPercent, acknowledgeOverload,
  };
}
