import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { Calculator, ChevronLeft, RotateCcw, Dumbbell, CheckCircle2, Trophy, X, Edit2, Plus, Zap, Sparkles, Timer, Flame, Check, Pencil } from 'lucide-react';
import type { Exercise, ExerciseTrackingMode, FormReview, Set, WorkoutDay, WorkoutProgram } from '../../types';
import { db } from '../../storage/db';
import { profileStorage } from '../../storage/accountScope';
import { useWorkoutDraft } from './hooks/useWorkoutDraft';
import { findRecoveredWorkoutKey } from '../../utils/activeWorkoutDraft';
import { selectSessionAdjustment } from '../../utils/recoveryForecast';
import { adjustPlateauSets, undoPlateauSets } from '../../utils/plateauAdjustment';
import { useWorkoutCompletion } from './hooks/useWorkoutCompletion';
import { useSessionGym } from './hooks/useSessionGym';
import { useSessionCoaching } from './hooks/useSessionCoaching';
import { convertWeight } from '../../utils/strengthStandards';
import { motion, AnimatePresence, Reorder } from 'framer-motion';
import confetti from 'canvas-confetti';
import { toast } from 'sonner';
import { PromptModal } from '../../components/ui/PromptModal';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { Button } from '../../components/ui/Button';
import { Progress } from '../../components/ui/Progress';
import { SwapModal } from '../../components/ui/SwapModal';
import { AppDialog } from '../../components/ui/Dialog';
import { GymProfileModal } from '../../components/ui/GymProfileModal';
import { PlateCalculatorModal } from '../../components/ui/PlateCalculatorModal';
import { formatGymSummary } from '../../utils/gymInventory';
import { EXERCISE_DATABASE, getExerciseMuscleGroups } from '../../data/exercises';
import { generateId } from '../../utils/uuid';
import { withExerciseHistory } from '../../utils/workoutHistory';
import { useAppStore } from '../../store/useAppStore';
import {
  calculateSetWorkingVolume,
  formatDurationCompact,
  getExerciseTrackingMode,
} from '../../utils/exerciseModes';
import {
  computeSupersetMap,
  cleanupOrphanSupersets,
  resolveSupersetSetCompletion,
  toggleSupersetLink,
} from '../../utils/supersets';
import { computeSmartSets } from '../../utils/workoutCoach';
import { buildExerciseSwap, buildFreestyleExercise, type CatalogExerciseItem } from '../../utils/customExercises';
import { isTrackedMuscleGroup, type BroadMuscleGroup } from '../../utils/muscleRecovery';
import { getSuggestedFreestyleTitle, pickRecommendedExercisesForMuscles } from '../../utils/anatomicalRecovery';
import { evaluateLiveSetPR } from '../../utils/liveSessionPR';
import { formatMesocycleTargetEffort } from '../../utils/mesocycle';

const CameraFormCoachModal = React.lazy(() =>
  import('./components/CameraFormCoachModal').then((m) => ({
    default: m.CameraFormCoachModal,
  })),
);
const FormReviewModal = React.lazy(() =>
  import('./components/FormReviewModal').then((m) => ({
    default: m.FormReviewModal,
  })),
);
const VideoUploadFormModal = React.lazy(() =>
  import('./components/VideoUploadFormModal').then((m) => ({
    default: m.VideoUploadFormModal,
  })),
);
import { scaleExerciseSetsForReadiness } from '../../utils/readinessCoach';
import { playPRFanfare, playSetCompleteCue, triggerHaptic } from '../../utils/workoutAudio';
import { acquireWorkoutWakeLock, releaseWorkoutWakeLock } from '../../utils/nativeHardware';
import {
  isWarmupSet,
  type WeightUnit,
} from '../../utils/strength';
import { applyWarmupSets, generateWarmupSets } from '../../utils/warmupGenerator';
import { getUiVisibility } from '../../utils/uiMode';
import { suggestWarmupRoutine } from '../../utils/conditioning';
import type { ParsedVoiceCommand } from '../../utils/voiceSetParser';
import { WorkoutBlock } from './components/SessionExerciseCard';
import { describeNextSet } from '../../utils/nextSet';
import { SessionRestTimer, type RestTimerHandle } from './components/SessionRestTimer';
import { QuickAddExerciseModal } from './components/QuickAddExerciseModal';
import { VoiceLogButton } from './components/VoiceLogButton';
import { ReportBugButton } from '../feedback/ReportBugButton';
import { WarmupMobilityModal } from './components/WarmupMobilityModal';
import { SessionHeaderClock } from './components/SessionHeaderClock';

export { computeSmartSets };

const ExerciseChartModal = React.lazy(() =>
  import('../../components/ui/ExerciseChartModal').then((m) => ({ default: m.ExerciseChartModal })),
);
const ExerciseTechniqueModal = React.lazy(() =>
  import('../../components/ui/ExerciseTechniqueModal').then((m) => ({
    default: m.ExerciseTechniqueModal,
  })),
);

export function WorkoutSessionPage() {
  const { programId, dayId } = useParams();
  const location = useLocation();
  const isHydrated = useAppStore(s => s.isHydrated);
  const unit = useAppStore(s => s.settings?.weightUnit ?? 'kg');
  const program = useAppStore(s => s.programs.find(p => p.id === programId));
  const day = program?.days.find(d => d.id === dayId);

  if (!isHydrated) {
    return <div className="p-4 flex justify-center items-center h-full text-muted">Loading...</div>;
  }
  if ((programId || dayId) && (!program || !day)) {
    return <UnavailableWorkout message="Workout day or program not found." />;
  }

  // Never mount draft autosave before hydration or reuse state across workout routes.
  const workoutKey = location.key + unit;
  const recoveryId = !program ? new URLSearchParams(location.search).get('recovered') : null;
  return recoveryId !== null
    ? <RecoveredWorkout key={workoutKey} recoveryId={recoveryId} />
    : <ActiveWorkout key={workoutKey} program={program} day={day} />;
}

function UnavailableWorkout({ message, reload }: { message: string; reload?: boolean }) {
  const navigate = useNavigate();
  return (
    <div className="p-8 flex flex-col items-center justify-center h-[100dvh] bg-page text-content gap-4 text-center">
      <p className="text-lg font-bold text-red-500">{message}</p>
      <button
        onClick={() => reload ? window.location.replace(import.meta.env.BASE_URL) : navigate('/')}
        className="rounded-xl bg-primary-500 px-6 py-2 font-bold text-white hover:bg-primary-400"
      >
        Go Back Home
      </button>
    </div>
  );
}

function RecoveredWorkout({ recoveryId }: { key?: React.Key; recoveryId: string }) {
  const [draftCacheKey] = useState(() => {
    try {
      return findRecoveredWorkoutKey(profileStorage(), recoveryId);
    } catch {
      return null;
    }
  });
  return draftCacheKey
    ? <ActiveWorkout draftCacheKey={draftCacheKey} />
    : <UnavailableWorkout message="This workout draft is no longer available." />;
}

function ActiveWorkout({ program, day, draftCacheKey }: {
  key?: React.Key;
  program?: WorkoutProgram;
  day?: WorkoutDay;
  draftCacheKey?: string;
}) {
  const programId = program?.id;
  const dayId = day?.id;
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isFreestyle = !program;

  const targetMuscles = React.useMemo<BroadMuscleGroup[]>(() => {
    const raw = searchParams.get('muscles');
    if (!raw) return [];
    return raw
      .split(',')
      .map((m) => m.trim())
      .filter((m): m is BroadMuscleGroup => isTrackedMuscleGroup(m));
  }, [searchParams]);

  const sessions = useAppStore(s => s.sessions);
  const customExercises = useAppStore(s => s.customExercises);
  const readinessCheckins = useAppStore(s => s.readinessCheckins);
  const appSettings = useAppStore(s => s.settings);
  const sessionUnit: WeightUnit = appSettings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
  const {
    settings, activeGym, setSessionGymId, coachContextForExercise,
    sessionId, draftGuard, draftConflict, setDraftConflict,
    isFinishingRef, exercises, setExercises, freestyleName, setFreestyleName,
    startTime, setStartTime, pendingReviewIds, setPendingReviewIds, showReplaceDraft,
    setShowReplaceDraft, newFreestyle, newProgramExercises,
    adjustmentHandled, setAdjustmentHandled,
  } = useWorkoutDraft({
    program, day, draftCacheKey, sessions, customExercises, readinessCheckins, settings: appSettings, targetMuscles, sessionUnit,
  });
  const ui = getUiVisibility(settings);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [isAddExerciseOpen, setIsAddExerciseOpen] = useState(false);
  const [saveAsProgram, setSaveAsProgram] = useState(false);
  const restTimerRef = useRef<RestTimerHandle>(null);
  const startRestTimer = React.useCallback((seconds: number, label?: string, nextUp?: string) => {
    restTimerRef.current?.start(seconds, label, nextUp);
  }, []);
  const [activeSupersetFocusId, setActiveSupersetFocusId] = useState<string | null>(null);
  const [supersetBanner, setSupersetBanner] = useState<{
    groupLabel: string;
    nextLabel: string;
    nextExerciseName: string;
    targetExerciseId: string;
  } | null>(null);
  const supersetBannerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDeloadDay = !!day?.isDeloadDay;
  const [expandedExercises, setExpandedExercises] = useState<Record<string, boolean>>(() =>
    exercises.length ? { [exercises[0].id]: true } : {},
  );

  const [noteConfig, setNoteConfig] = useState<{isOpen: boolean, exerciseId: string, initialValue: string} | null>(null);
  const [isWarmupModalOpen, setIsWarmupModalOpen] = useState(false);
  const {
    isGymSwitcherOpen, setIsGymSwitcherOpen, gymEditorOpen, editingGym, showSnapBanner,
    setShowSnapBanner, savedGyms, fullCatalog, equipmentMismatches, unsnappedSummary,
    handleSelectGym, handleOpenGymEditor, handleCloseGymEditor, handleSaveGymFromSession,
    handleDeleteGymFromSession, handleSnapLoadsToGym, handleAdaptAllToProfile,
  } = useSessionGym({
    setSessionGymId, coachContextForExercise,
    exercises, setExercises, sessions, customExercises, settings, activeGym, sessionUnit, isDeloadDay,
  });
  const [techniqueExerciseId, setTechniqueExerciseId] = useState<string | null>(null);
  const [swapConfig, setSwapConfig] = useState<{isOpen: boolean, exercise: Exercise} | null>(null);
  const [chartConfig, setChartConfig] = useState<{isOpen: boolean, exercise: Exercise | null}>({isOpen: false, exercise: null});
  const [plateCalcConfig, setPlateCalcConfig] = useState<{
    isOpen: boolean;
    exerciseId?: string;
    exerciseName?: string;
    weight: number;
  }>({ isOpen: false, weight: 0 });
  const {
    isFinishing, showFinishConfirm, setShowFinishConfirm, handleFinishWorkout,
    showOverloadWarning, overloadPercent, acknowledgeOverload,
  } = useWorkoutCompletion({
    program, day, settings, activeGym, exercises, pendingReviewIds, saveAsProgram,
    sessionId, draftGuard, setDraftConflict, startTime, freestyleName, isFinishingRef,
  });
  const [prNotification, setPrNotification] = useState<{
    exerciseName: string;
    headline: string;
    valueLabel: string;
    deltaLabel: string | null;
    secondaryTags: string[];
  } | null>(null);
  const prToastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);
  const latestExercises = useRef(exercises);
  useEffect(() => { latestExercises.current = exercises; }, [exercises]);
  const [formCamExercise, setFormCamExercise] = useState<Exercise | null>(null);
  const [uploadFormExercise, setUploadFormExercise] = useState<Exercise | null>(null);
  const [activeFormReview, setActiveFormReview] = useState<{
    review: FormReview;
    exercise: Exercise;
  } | null>(null);

  useEffect(() => {
    if (settings?.keepAwakeDuringWorkout === false) {
      releaseWorkoutWakeLock();
      return;
    }

    acquireWorkoutWakeLock();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        acquireWorkoutWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      releaseWorkoutWakeLock();
    };
  }, [settings?.keepAwakeDuringWorkout]);

  useEffect(() => () => {
    if (prToastTimeoutRef.current) clearTimeout(prToastTimeoutRef.current);
  }, []);

  const toggleExercise = (id: string) => {
    setExpandedExercises(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const handleAddSet = (exerciseId: string) => {
    setExercises(prev => prev.map(ex => {
      if (ex.id === exerciseId) {
        const mode = getExerciseTrackingMode(ex);
        const workingSets = ex.sets.filter(s => !isWarmupSet(s));
        const refSet = workingSets[workingSets.length - 1] ?? ex.sets[ex.sets.length - 1];
        return {
          ...ex,
          sets: [...ex.sets, {
            id: generateId(),
            weight: refSet ? refSet.weight : 0,
            reps: mode === 'timed' ? 1 : (refSet ? refSet.reps : 0),
            ...(mode === 'timed' ? { duration: refSet?.duration ?? 45 } : {}),
            completed: false,
            setType: 'working',
          }]
        };
      }
      return ex;
    }));
  };

  const handleUpdateTrackingMode = (exerciseId: string, mode: ExerciseTrackingMode) => {
    setExercises((prev) =>
      prev.map((ex) => {
        if (ex.id !== exerciseId) return ex;
        if (getExerciseTrackingMode(ex) === mode) return ex;
        const sets = ex.sets.map(({ coachTarget, ...set }) => set);
        return withExerciseHistory({
          ...ex,
          trackingMode: mode,
          sets:
            mode === 'timed'
              ? sets.map((s) => ({
                  ...s,
                  duration: s.duration ?? 45,
                  reps: s.reps || 1,
                }))
              : sets,
        }, sessions);
      }),
    );
  };

  const handleUpdateGroupRestTimer = (groupId: string, seconds: number) => {
    setExercises((prev) =>
      prev.map((ex) => (ex.supersetId === groupId ? { ...ex, restTimerConfig: seconds } : ex)),
    );
  };

  const handleUpdateTempo = (exerciseId: string, tempo: string | undefined) => {
    setExercises((prev) =>
      prev.map((ex) => (ex.id === exerciseId ? { ...ex, tempo } : ex)),
    );
  };

  const handleApplySetsWeight = (exerciseId: string, setIds: string[], weight: number) => {
    const idSet = new Set(setIds);
    setExercises((prev) =>
      prev.map((ex) =>
        ex.id === exerciseId
          ? {
              ...ex,
              sets: ex.sets.map((s) => (idSet.has(s.id) && !s.completed ? { ...s, weight } : s)),
            }
          : ex,
      ),
    );
    toast.success(`Updated ${setIds.length} remaining sets to ${weight}${settings?.weightUnit || 'kg'}`);
  };

  const handleApplyPlateauAction = (
    exerciseId: string,
    action: 'micro_deload' | 'rep_shift',
  ) => {
    const snapshot = exercises.find((e) => e.id === exerciseId);
    if (!snapshot) return;
    const previousSets = snapshot.sets;

    const adjustedSets = adjustPlateauSets(snapshot, action, settings);
    setExercises(prev => prev.map(ex => ex === snapshot ? { ...ex, sets: adjustedSets } : ex));

    toast(
      action === 'micro_deload'
        ? 'Applied Micro-Deload (-10% · +2 reps)'
        : 'Applied Rep Shift (-7% · +3 reps)',
      {
        duration: 5000,
        action: {
          label: 'Undo',
          onClick: () => {
            setExercises((prev) =>
              prev.map((ex) => (ex.id === exerciseId
                ? { ...ex, sets: undoPlateauSets(ex.sets, previousSets, adjustedSets) } : ex)),
            );
          },
        },
      },
    );
  };

  const handleDeleteSet = (exerciseId: string, setId: string) => {
    let deletedEntry: { set: Set; idx: number } | null = null;
    setExercises((prev) =>
      prev.map((ex) => {
        if (ex.id !== exerciseId) return ex;
        const idx = ex.sets.findIndex((s) => s.id === setId);
        if (idx !== -1) {
          deletedEntry = { set: ex.sets[idx], idx };
        }
        return {
          ...ex,
          sets: ex.sets.filter((s) => s.id !== setId),
        };
      }),
    );
    if (deletedEntry) {
      const captured = deletedEntry as { set: Set; idx: number };
      toast('Set removed', {
        duration: 5000,
        action: {
          label: 'Undo',
          onClick: () => {
            setExercises((prev) =>
              prev.map((ex) => {
                if (ex.id !== exerciseId) return ex;
                if (ex.sets.some((s) => s.id === captured.set.id)) return ex;
                const copy = [...ex.sets];
                copy.splice(Math.min(captured.idx, copy.length), 0, captured.set);
                return { ...ex, sets: copy };
              }),
            );
          },
        },
      });
    }
  };

  const handleUpdateSet = (
    exerciseId: string,
    setId: string,
    field: keyof Set,
    value: Set[keyof Set],
  ) => {
    setExercises(prev => prev.map(ex => {
      if (ex.id !== exerciseId) return ex;
      return {
        ...ex,
        sets: ex.sets.map(s => {
          if (s.id !== setId) return s;
          if (field === 'setType' && value === 'warmup') {
            return { ...s, setType: 'warmup', rpe: undefined, coachTarget: undefined };
          }
          if (field === 'setType' && value !== 'working') return { ...s, [field]: value, coachTarget: undefined };
          return { ...s, [field]: value };
        })
      };
    }));
  };

  const handleUpdateRestTimer = (exerciseId: string, seconds: number) => {
    setExercises(prev =>
      prev.map(ex => (ex.id === exerciseId ? { ...ex, restTimerConfig: seconds } : ex)),
    );
  };

  const handleGenerateWarmup = (exerciseId: string) => {
    setExercises(prev =>
      prev.map(ex => {
        if (ex.id !== exerciseId) return ex;
        const firstWorking = ex.sets.find(s => !isWarmupSet(s));
        const workingWeight = firstWorking?.weight ?? 0;
        if (!Number.isFinite(workingWeight) || workingWeight <= 0) return ex;

        const warmups = generateWarmupSets(workingWeight, {
          barbellWeight: activeGym.barbellWeight,
          availablePlates: activeGym.availablePlates,
          unit: sessionUnit,
          exerciseName: ex.name,
          explicitEquipment: ex.equipment,
          gym: activeGym,
        });
        if (warmups.length === 0) return ex;

        return {
          ...ex,
          sets: applyWarmupSets(ex.sets, warmups),
        };
      }),
    );
  };

  const handleToggleSet = (
    exerciseId: string,
    setId: string,
    extraPatch?: Partial<Set>,
  ) => {
    const targetEx = exercises.find((ex) => ex.id === exerciseId);
    const prevSet = targetEx?.sets.find((s) => s.id === setId);
    if (!targetEx || !prevSet) return;

    const willComplete = extraPatch ? true : !prevSet.completed;
    const nextExercises = exercises.map((ex) => {
      if (ex.id !== exerciseId) return ex;
      return {
        ...ex,
        sets: ex.sets.map((s) =>
          s.id === setId ? { ...s, ...(extraPatch ?? {}), completed: willComplete } : s,
        ),
      };
    });

    setExercises(nextExercises);

    if (!willComplete) return;

    triggerHaptic('set', Boolean(settings?.vibrateOnComplete));
    playSetCompleteCue(Boolean(settings?.soundEnabled));

    const updatedEx = nextExercises.find((ex) => ex.id === exerciseId)!;
    const toggledSet = updatedEx.sets.find((s) => s.id === setId)!;
    const isWarmup = isWarmupSet(toggledSet);
    const outcome = resolveSupersetSetCompletion(nextExercises, exerciseId, setId);

    if (outcome.shouldStartRest) {
      const restLabel = outcome.roundCompleted && outcome.groupLabel
        ? `${outcome.groupLabel} · Round ${outcome.roundNumber}/${outcome.totalRounds} done`
        : 'Recovery';
      startRestTimer(outcome.restSeconds, restLabel, describeNextSet(nextExercises, outcome.nextExerciseId ?? exerciseId));
      setSupersetBanner(null);
      setActiveSupersetFocusId(outcome.nextExerciseId);
    } else if (outcome.nextExerciseId && outcome.nextLabel && outcome.nextExerciseName) {
      setExpandedExercises((prev) => ({
        ...prev,
        [outcome.nextExerciseId!]: true,
      }));
      setActiveSupersetFocusId(outcome.nextExerciseId);
      setSupersetBanner({
        groupLabel: outcome.groupLabel || 'Superset',
        nextLabel: outcome.nextLabel,
        nextExerciseName: outcome.nextExerciseName,
        targetExerciseId: outcome.nextExerciseId,
      });
      if (supersetBannerTimeoutRef.current) {
        clearTimeout(supersetBannerTimeoutRef.current);
      }
      supersetBannerTimeoutRef.current = setTimeout(() => {
        setSupersetBanner(null);
      }, 3500);
      setTimeout(() => {
        document
          .getElementById(`exercise-card-${outcome.nextExerciseId}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 120);
    }

    // Live Multi-Metric PR Detection (Weight / Est. 1RM / Set Volume / Reps / Hold)
    if (!isWarmup) {
      const unitLabel: WeightUnit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
      const liveHit = evaluateLiveSetPR(updatedEx, toggledSet, unitLabel);
      if (liveHit) {
        setPrNotification({
          exerciseName: updatedEx.name,
          headline: liveHit.headline,
          valueLabel: liveHit.valueLabel,
          deltaLabel: liveHit.deltaLabel,
          secondaryTags: liveHit.secondaryTags,
        });
        playPRFanfare(Boolean(settings?.soundEnabled));
        triggerHaptic('pr', Boolean(settings?.vibrateOnComplete));
        const prefersReducedMotion =
          typeof window !== 'undefined' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!prefersReducedMotion) {
          confetti({ particleCount: 95, spread: 72, origin: { y: 0.28 }, zIndex: 100 });
        }
        if (prToastTimeoutRef.current) {
          clearTimeout(prToastTimeoutRef.current);
        }
        prToastTimeoutRef.current = setTimeout(() => {
          setPrNotification(null);
        }, 4500);
      }
    }
  };

  const handleOpenNotes = (e: React.MouseEvent, ex: Exercise) => {
    e.stopPropagation();
    setNoteConfig({ isOpen: true, exerciseId: ex.id, initialValue: ex.notes || '' });
  };

  const handleSaveNotes = (val: string) => {
    if (!noteConfig) return;
    setExercises(prev => prev.map(ex => ex.id === noteConfig.exerciseId ? { ...ex, notes: val } : ex));
    setNoteConfig(null);
  };

  const handleOpenSwap = (e: React.MouseEvent, ex: Exercise) => {
    e.stopPropagation();
    const muscleGroup = (ex.muscleGroup && ex.muscleGroup.length > 0) ? ex.muscleGroup : getExerciseMuscleGroups(ex.name);
    setSwapConfig({ isOpen: true, exercise: { ...ex, muscleGroup } });
  };

  const handleOpenTechnique = (e: React.MouseEvent, ex: Exercise) => {
    e.stopPropagation();
    setTechniqueExerciseId(ex.id);
  };

  const handleSaveInlineNotes = (exerciseId: string, notes: string) => {
    setExercises((prev) =>
      prev.map((ex) => (ex.id === exerciseId ? { ...ex, notes } : ex)),
    );
  };

  const handleOpenFormCam = (e: React.MouseEvent, ex: Exercise) => {
    e.stopPropagation();
    setFormCamExercise(ex);
  };

  const handleOpenFormReview = async (reviewId: string, ex: Exercise) => {
    try {
      const review = await db.getFormReview(reviewId);
      if (review) setActiveFormReview({ review, exercise: ex });
      else toast.error('Form review not found on this device');
    } catch {
      toast.error('Could not load the form review. Please try again.');
    }
  };

  const handleApplyFormReviewToSet = async (review: FormReview, applyEstRpe: boolean) => {
    const liveEx = exercises.find((e) => e.id === review.exerciseId);
    if (!liveEx || liveEx.sets.length === 0) {
      setActiveFormReview(null);
      return;
    }
    const targetSet =
      liveEx.sets.find((s) => !s.completed && s.setType !== 'warmup') ??
      liveEx.sets.find((s) => !s.completed) ??
      liveEx.sets[liveEx.sets.length - 1];

    const patch: Partial<Set> = {
      formReviewId: review.id,
      formScore: review.overallScore,
      ...(review.repCount > 0 ? { reps: review.repCount } : {}),
      ...(applyEstRpe && review.estimatedRpe !== null ? { rpe: review.estimatedRpe } : {}),
    };

    handleToggleSet(liveEx.id, targetSet.id, patch);
    await useAppStore.getState().saveFormReview({ ...review, setId: targetSet.id });
    setActiveFormReview(null);
    toast.success(`Logged Form ${review.overallScore}% (${review.repCount} reps)`);
  };

  const handleVoiceCommand = (cmd: ParsedVoiceCommand) => {
    if (cmd.kind === 'start_rest') {
      const activeEx = exercises.find((e) => expandedExercises[e.id]) ?? exercises[0];
      startRestTimer(cmd.seconds, activeEx?.name || 'Recovery', describeNextSet(exercises, activeEx?.id));
      toast.success(cmd.summary);
      return;
    }

    const activeEx =
      exercises.find((e) => expandedExercises[e.id] && e.sets.some((s) => !s.completed)) ??
      exercises.find((e) => e.sets.some((s) => !s.completed)) ??
      exercises[0];

    if (!activeEx) {
      toast.info('Add an exercise first before logging a set.');
      return;
    }

    const targetSet = activeEx.sets.find((s) => !s.completed) ?? activeEx.sets[activeEx.sets.length - 1];
    if (!targetSet) return;

    if (cmd.kind === 'complete_set') {
      handleToggleSet(activeEx.id, targetSet.id);
      toast.success(`${activeEx.name}: ${cmd.summary}`);
      return;
    }

    if (cmd.kind === 'log_set') {
      const patch: Partial<Set> = {};
      if (cmd.weight !== undefined) {
        patch.weight = Math.round(convertWeight(cmd.weight, cmd.unit ?? sessionUnit, sessionUnit) * 100) / 100;
      }
      if (cmd.reps !== undefined) patch.reps = cmd.reps;
      if (cmd.rpe !== undefined && ui.showEffortColumn) patch.rpe = cmd.rpe;
      handleToggleSet(activeEx.id, targetSet.id, patch);
      toast.success(`${activeEx.name}: Logged ${cmd.summary}`);
    }
  };

  const handleOpenPlateCalc = (e: React.MouseEvent, ex: Exercise) => {
    e.stopPropagation();
    const nextWorking = ex.sets.find((s) => !s.completed && !isWarmupSet(s) && s.weight > 0);
    const nextUncompleted = ex.sets.find((s) => !s.completed && s.weight > 0);
    const firstWorking = ex.sets.find((s) => !isWarmupSet(s) && s.weight > 0);
    const firstWeighted = ex.sets.find((s) => s.weight > 0);
    setPlateCalcConfig({
      isOpen: true,
      exerciseId: ex.id,
      exerciseName: ex.name,
      weight: nextWorking?.weight ?? nextUncompleted?.weight ?? firstWorking?.weight ?? firstWeighted?.weight ?? 0,
    });
  };

  const swapExerciseByTarget = (
    targetExercise: Exercise,
    newName: string,
    newMuscleGroups?: string[],
    primary?: string,
    secondary?: string[],
  ) => {
    const current = exercises.find(ex => ex.id === targetExercise.id);
    if (!current) return;
    const replacement = fullCatalog.find(item => item.name.toLowerCase() === newName.toLowerCase()) ?? {
      name: newName,
      muscleGroups: newMuscleGroups || [],
      primaryMuscle: primary || '',
      secondaryMuscles: secondary || [],
    };
    const next = buildExerciseSwap(current, replacement, sessions, settings, isDeloadDay, {
      mesocycle: mesocycleProgress,
      muscleReadiness: muscleReadinessMap[targetExercise.id] ?? null,
      todayReadinessScore: todayReadiness?.score ?? null,
    });
    if (next === current) {
      toast.info('This lift has logged sets. Add the new exercise separately to keep them.');
      return;
    }
    setExercises(prev => prev.map(ex => ex === current ? next : ex));
    setShowSnapBanner(true);
  };

  const handleApplySwap = async (
    newName: string,
    newMuscleGroups?: string[],
    primary?: string,
    secondary?: string[],
  ) => {
    if (!swapConfig) return;
    swapExerciseByTarget(swapConfig.exercise, newName, newMuscleGroups, primary, secondary);
    setSwapConfig(null);
  };

  const handleToggleSuperset = async (index: number) => {
    setExercises((prev) => toggleSupersetLink(prev, index, generateId));
  };

  const supersetMap = React.useMemo(() => computeSupersetMap(exercises), [exercises]);

  const blocks = React.useMemo(() => {
    const result: { id: string; exercises: Exercise[] }[] = [];
    let currentSupersetId: string | undefined = undefined;

    exercises.forEach((ex) => {
      const activeMeta = supersetMap.get(ex.id);
      if (activeMeta && activeMeta.groupId === currentSupersetId) {
        result[result.length - 1].exercises.push(ex);
      } else {
        currentSupersetId = activeMeta?.groupId;
        result.push({
          id: activeMeta?.groupId || ex.id,
          exercises: [ex]
        });
      }
    });
    return result;
  }, [exercises, supersetMap]);

  const handleReorderBlocks = (newBlocks: typeof blocks) => {
    const flattened = cleanupOrphanSupersets(newBlocks.flatMap((b) => b.exercises));
    setExercises(flattened);
  };
  const handleAddSessionExercise = (
    meta: CatalogExerciseItem,
    setsCount: number,
    repsOrDuration: number,
    trackingMode?: ExerciseTrackingMode,
  ) => {
    const newEx = buildFreestyleExercise(meta, sessions, settings, {
      setsCount,
      defaultReps: trackingMode === 'timed' ? 1 : repsOrDuration,
      defaultDuration: trackingMode === 'timed' ? repsOrDuration : 45,
      trackingMode,
      isDeload: isDeloadDay,
    });
    setExercises((prev) => [...prev, newEx]);
    setExpandedExercises((prev) => ({ ...prev, [newEx.id]: true }));
  };

  const handleAutoPopulateTargetedMuscles = () => {
    if (targetMuscles.length === 0) return;
    const perMuscle = targetMuscles.length === 1 ? 3 : 2;
    const recs = pickRecommendedExercisesForMuscles(
      targetMuscles,
      EXERCISE_DATABASE,
      customExercises,
      perMuscle,
    );
    if (recs.length === 0) {
      setIsAddExerciseOpen(true);
      return;
    }
    const built = recs.map((meta) =>
      buildFreestyleExercise(meta, sessions, settings, {
        setsCount: 3,
        defaultReps: meta.trackingMode === 'timed' ? 1 : 10,
        defaultDuration: 45,
        trackingMode: meta.trackingMode,
        isDeload: isDeloadDay,
      }),
    );
    setExercises(built);
    setExpandedExercises({ [built[0].id]: true });
  };

  const handleRemoveExercise = (exId: string) => {
    setExercises((prev) => cleanupOrphanSupersets(prev.filter((ex) => ex.id !== exId)));
  };

  const {
    muscleRecovery, muscleReadinessMap, plateauByExerciseName,
    mesocycleProgress, todayReadiness, readinessPrescription, proactiveFatigue,
  } = useSessionCoaching({
    exercises, sessions, customExercises, readinessCheckins, settings, program, isDeloadDay,
  });
  const adjustment = adjustmentHandled ? null : selectSessionAdjustment(
    readinessPrescription?.loadAdjustmentPct ?? 0, proactiveFatigue?.loadAdjustmentPct ?? 0,
    isDeloadDay || Boolean(mesocycleProgress && !mesocycleProgress.isCompleted && mesocycleProgress.currentWeekSpec.isDeload),
  );
  const collapseAll = () => setExpandedExercises({});
  const totalSets = exercises.reduce((acc, ex) => acc + ex.sets.length, 0);
  const completedSets = exercises.reduce((acc, ex) => acc + ex.sets.filter(s => s.completed).length, 0);
  const totalVolume = exercises.reduce(
    (acc, ex) => {
      const mode = getExerciseTrackingMode(ex);
      return acc + ex.sets.reduce((sum, s) => sum + calculateSetWorkingVolume(s, mode), 0);
    },
    0,
  );
  const progressPercent = totalSets > 0 ? Math.round((completedSets / totalSets) * 100) : 0;

  if (draftConflict) {
    return <UnavailableWorkout reload message="This workout changed in another tab. Go Home to resume the latest draft or view the saved workout." />;
  }

  return (
    <div className="flex h-[100dvh] w-full justify-center bg-transparent font-sans text-content overflow-x-hidden">
      <div inert={isFinishing} aria-busy={isFinishing} className="relative flex h-full w-full max-w-[460px] flex-col bg-transparent sm:border-x sm:border-content/10 sm:shadow-2xl">
        <header className="liquid-glass-strong sticky top-0 z-40 border-x-0 border-t-0">
          <div className="w-full space-y-2 px-4 pb-2.5 pt-safe">
            {/* Row 1: Back button, full unobstructed workout title, elapsed timer */}
            <div className="flex w-full items-center gap-2.5">
              <button
                onClick={() => navigate(-1)}
                aria-label="Back"
                className="liquid-btn-glass flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-content transition-colors cursor-pointer"
              >
                <ChevronLeft size={19} />
              </button>
              <div className="min-w-0 flex-1 text-left">
                {isFreestyle ? (
                  isEditingTitle ? (
                    <input
                      type="text"
                      autoFocus
                      value={freestyleName}
                      onChange={(e) => setFreestyleName(e.target.value)}
                      onBlur={() => setIsEditingTitle(false)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === 'Escape') setIsEditingTitle(false);
                      }}
                      className="liquid-input w-full rounded-xl px-2.5 py-1 text-left text-base font-extrabold tracking-tight outline-none"
                      aria-label="Workout name"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsEditingTitle(true)}
                      className="inline-flex max-w-full items-center gap-1.5 text-base font-extrabold tracking-tight hover:text-primary-400 transition-colors cursor-pointer"
                    >
                      <span className="truncate">{freestyleName || 'Quick Workout'}</span>
                      <Edit2 size={13} className="shrink-0 text-muted" />
                    </button>
                  )
                ) : (
                  <h1 className="truncate text-base font-extrabold tracking-tight">{day!.name}</h1>
                )}
              </div>
              <SessionHeaderClock startTime={startTime} />
            </div>

            {/* Row 2: Exercise/set telemetry + compact action buttons */}
            <div className="flex w-full items-center justify-between gap-2">
              <p className="min-w-0 truncate font-mono text-[11px] font-semibold text-muted tabular-nums">
                {exercises.length} {exercises.length === 1 ? 'exercise' : 'exercises'} · {completedSets}/{totalSets} sets
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                <ReportBugButton />
                <VoiceLogButton
                  defaultUnit={settings?.weightUnit === 'lbs' ? 'lbs' : 'kg'}
                  allowEffort={ui.showEffortColumn}
                  onCommand={handleVoiceCommand}
                />
                <button
                  type="button"
                  onClick={() => {
                    const activeEx = exercises.find((e) => expandedExercises[e.id]) ?? exercises[0];
                    startRestTimer(activeEx?.restTimerConfig || 90, activeEx?.name || 'Rest Timer', describeNextSet(exercises, activeEx?.id));
                  }}
                  className="liquid-btn-glass flex h-9 w-9 items-center justify-center rounded-xl text-muted hover:text-primary-400 transition-colors cursor-pointer"
                  title="Start Rest Timer"
                  aria-label="Start Rest Timer"
                >
                  <Timer size={16} />
                </button>
                <button
                  onClick={() => setPlateCalcConfig({ isOpen: true, weight: 0 })}
                  className="liquid-btn-glass flex h-9 w-9 items-center justify-center rounded-xl text-muted hover:text-primary-400 transition-colors cursor-pointer"
                  title="Plate Calculator"
                  aria-label="Plate Calculator"
                >
                  <Calculator size={16} />
                </button>
                <button
                  onClick={() => setShowRestartConfirm(true)}
                  className="liquid-btn-danger flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer"
                  title="Restart Workout"
                  aria-label="Restart Workout"
                >
                  <RotateCcw size={15} />
                </button>
              </div>
            </div>
          </div>
          <Progress value={progressPercent} className="h-[3px] rounded-none border-0 bg-content/10" />
        </header>

        {isDeloadDay ? (
          <div className="border-b border-sky-500/20 bg-sky-500/12 px-4 py-2 text-center backdrop-blur-md">
            <p className="text-xs font-bold text-sky-400">
              Deload Day — Lighter targets focused on form &amp; recovery
            </p>
          </div>
        ) : ui.showMesocycleHeaderBanner && mesocycleProgress && !mesocycleProgress.isCompleted ? (
          <div
            className={
              mesocycleProgress.currentWeekSpec.isDeload
                ? 'border-b border-amber-500/25 bg-amber-500/12 px-4 py-1.5 text-center backdrop-blur-md'
                : 'border-b border-primary-500/20 bg-primary-500/10 px-4 py-1.5 text-center backdrop-blur-md'
            }
          >
            <p
              className={
                mesocycleProgress.currentWeekSpec.isDeload
                  ? 'text-[11px] font-bold text-amber-800 dark:text-amber-300 tabular-nums'
                  : 'text-[11px] font-bold text-primary-700 dark:text-primary-300 tabular-nums'
              }
            >
              W{mesocycleProgress.currentWeek}/{mesocycleProgress.config.totalWeeks} ·{' '}
              {mesocycleProgress.currentWeekSpec.phaseLabel} ·{' '}
              {formatMesocycleTargetEffort(
                mesocycleProgress.currentWeekSpec.targetRpeRange,
                settings?.effortScale || 'rpe',
              )}
            </p>
          </div>
        ) : null}

        {ui.showReadinessAutoTune && todayReadiness && readinessPrescription && adjustment === 'readiness' && exercises.length > 0 && (
          <div className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-1.5 flex items-center justify-between gap-2 backdrop-blur-md">
            <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 truncate">
              Readiness {todayReadiness.score}/100 · {readinessPrescription.headline}
            </span>
            <button
              type="button"
              onClick={() => {
                setExercises((prev) =>
                  scaleExerciseSetsForReadiness(
                    prev,
                    readinessPrescription.loadAdjustmentPct,
                    readinessPrescription.setAdjustment,
                    settings,
                  ),
                );
                setAdjustmentHandled(true);
                toast.success(`Scaled uncompleted loads (${readinessPrescription.loadAdjustmentPct > 0 ? '+' : ''}${readinessPrescription.loadAdjustmentPct}%)`);
              }}
              className="shrink-0 rounded-lg border border-amber-500/35 bg-amber-500/20 px-2.5 py-1 text-[10px] font-black uppercase text-amber-800 dark:text-amber-300 hover:bg-amber-500/30 transition-colors cursor-pointer"
            >
                Auto-Tune Sets
            </button>
          </div>
        )}

        {ui.showReadinessAutoTune &&
          adjustment === 'fatigue' && proactiveFatigue &&
          exercises.length > 0 && (
            <div className="border-b border-rose-500/20 bg-rose-500/10 px-4 py-1.5 flex items-center justify-between gap-2 backdrop-blur-[8px]">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 truncate">
                  {proactiveFatigue.headline}
                </p>
                <p className="text-[10px] text-rose-700/80 dark:text-rose-300/80 truncate">
                  {proactiveFatigue.rationale}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const snapshot = exercises;
                    const adjusted = scaleExerciseSetsForReadiness(
                      snapshot, proactiveFatigue.loadAdjustmentPct, proactiveFatigue.setAdjustment, settings,
                    );
                    setExercises(adjusted);
                    setAdjustmentHandled(true);
                    toast('Applied recovery trim', {
                      duration: 5000,
                      action: {
                        label: 'Undo',
                        onClick: () => {
                          if (latestExercises.current !== adjusted) {
                            toast('Sets have changed since the trim. Your edits were kept.');
                            return;
                          }
                          setExercises(snapshot);
                          setAdjustmentHandled(false);
                        },
                      },
                    });
                  }}
                  className="rounded-lg border border-rose-500/35 bg-rose-500/20 px-2.5 py-1 text-[10px] font-black uppercase text-rose-700 dark:text-rose-200 hover:bg-rose-500/30 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Recovery Trim
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustmentHandled(true)}
                  aria-label="Dismiss fatigue advisory"
                  className="flex h-6 w-6 items-center justify-center rounded-md text-rose-700/80 dark:text-rose-300/80 hover:bg-rose-500/20 cursor-pointer"
                >
                  <X size={12} />
                </button>
              </div>
            </div>
          )}

        <main className="w-full flex-1 overflow-y-auto overscroll-y-contain overflow-x-hidden p-4 pb-44">
        {exercises.length > 0 && (
          <div className="mb-3 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setIsWarmupModalOpen(true)}
                className="liquid-glass liquid-glass-interactive inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300 cursor-pointer"
              >
                <Flame size={13} className="text-amber-500" />
                <span>5-Min Mobility Warm-Up</span>
              </button>
              <button
                type="button"
                onClick={() => setIsGymSwitcherOpen(true)}
                title="Switch active gym & available weights"
                className="liquid-btn-glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold text-sky-700 dark:text-sky-300 cursor-pointer"
              >
                <Dumbbell size={12} />
                <span>Gear: {activeGym.name}</span>
              </button>
            </div>

            {equipmentMismatches.length > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-sky-500/35 bg-sky-500/12 px-3 py-2 text-xs">
                <p className="min-w-0 font-semibold text-sky-800 dark:text-sky-300 truncate">
                  {equipmentMismatches.length}{' '}
                  {equipmentMismatches.length === 1 ? 'lift exceeds' : 'lifts exceed'}{' '}
                  {activeGym.name}
                </p>
                <button
                  type="button"
                  onClick={handleAdaptAllToProfile}
                  className="shrink-0 rounded-lg border border-sky-500/40 bg-sky-500/20 px-2.5 py-1 text-[10px] font-black uppercase text-sky-800 dark:text-sky-200 hover:bg-sky-500/30 transition-colors cursor-pointer"
                >
                  Adapt All
                </button>
              </div>
            )}

            {showSnapBanner && unsnappedSummary.setCount > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-500/12 px-3 py-2 text-xs">
                <p className="min-w-0 font-semibold text-emerald-800 dark:text-emerald-300 truncate tabular-nums">
                  {unsnappedSummary.setCount}{' '}
                  {unsnappedSummary.setCount === 1 ? 'set differs' : 'sets differ'} from{' '}
                  {activeGym.name} weights
                </p>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSnapLoadsToGym}
                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-1 text-[10px] font-black uppercase text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/30 transition-colors cursor-pointer"
                  >
                    Snap Loads
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSnapBanner(false)}
                    aria-label="Dismiss weight adjustment banner"
                    className="flex h-6 w-6 items-center justify-center rounded-lg text-muted hover:text-content cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {isFreestyle && exercises.length === 0 ? (
          targetMuscles.length > 0 ? (
            <div className="liquid-glass-strong rounded-3xl border border-primary-500/25 p-6 text-center space-y-4 mt-4">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-500/15 text-primary-400">
                <Sparkles size={26} />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-primary-400">
                  Targeted Freestyle
                </p>
                <h2 className="mt-1 text-xl font-black text-content">
                  {getSuggestedFreestyleTitle(targetMuscles)}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Auto-fill balanced staples or pick exercises filtered for your target muscles:
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-1.5">
                {targetMuscles.map((target) => {
                  const st = muscleRecovery.find((m) => m.muscle === target);
                  const isReady = !st || st.readiness === 'ready';
                  const isRecovering = st?.readiness === 'recovering';
                  const badgeStyle = isReady
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                    : isRecovering
                      ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                      : 'bg-red-500/15 border-red-500/30 text-red-400';
                  const dotStyle = isReady
                    ? 'bg-emerald-400'
                    : isRecovering
                      ? 'bg-amber-400'
                      : 'bg-red-400';
                  return (
                    <span
                      key={target}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${badgeStyle}`}
                    >
                      <span className={`h-2 w-2 rounded-full ${dotStyle}`} />
                      {target} · {st ? `${st.recoveryPercent}%` : 'Ready'}
                    </span>
                  );
                })}
              </div>
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleAutoPopulateTargetedMuscles}
                  className="liquid-btn-primary w-full flex items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-black text-white active:scale-95 transition-all cursor-pointer"
                >
                  <Sparkles size={17} /> Auto-Add Recommended
                </button>
                <button
                  type="button"
                  onClick={() => setIsAddExerciseOpen(true)}
                  className="liquid-btn-glass w-full flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold text-content active:scale-95 transition-all cursor-pointer"
                >
                  <Plus size={17} /> Pick Exercises Manually
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-3xl bg-card border border-content/10 p-6 text-center space-y-4 mt-4">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                <Zap size={26} />
              </div>
              <div>
                <h2 className="text-xl font-black text-content">Quick Freestyle Workout</h2>
                <p className="text-xs text-muted mt-1">
                  Build your session on the fly. Recovered muscles ready to train:
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-1.5">
                {muscleRecovery
                  .filter((m) => m.readiness === 'ready')
                  .slice(0, 5)
                  .map((m) => (
                    <button
                      key={m.muscle}
                      type="button"
                      onClick={() => setIsAddExerciseOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 px-3 py-1 text-xs font-bold text-emerald-400"
                    >
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      {m.muscle} · {m.recoveryPercent}%
                    </button>
                  ))}
              </div>
              <button
                type="button"
                onClick={() => setIsAddExerciseOpen(true)}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-primary-500 py-3.5 text-sm font-black text-white shadow-lg shadow-primary-500/30 hover:bg-primary-400 active:scale-95 transition-all cursor-pointer"
              >
                <Plus size={18} /> Add First Exercise
              </button>
            </div>
          )
        ) : (
          <>
            <Reorder.Group 
              axis="y" 
              values={blocks} 
              onReorder={handleReorderBlocks} 
              className="grid gap-4 w-full max-w-full"
            >
              {blocks.map((block) => (
                <WorkoutBlock 
                  key={block.id}
                  block={block}
                  exercises={exercises}
                  expandedExercises={expandedExercises}
                  supersetMap={supersetMap}
                  activeSupersetFocusId={activeSupersetFocusId}
                  toggleExercise={toggleExercise}
                  handleToggleSet={handleToggleSet}
                  handleUpdateSet={handleUpdateSet}
                  handleApplySetsWeight={handleApplySetsWeight}
                  handleDeleteSet={handleDeleteSet}
                  handleAddSet={handleAddSet}
                  handleUpdateRestTimer={handleUpdateRestTimer}
                  handleUpdateGroupRestTimer={handleUpdateGroupRestTimer}
                  handleUpdateTrackingMode={handleUpdateTrackingMode}
                  handleUpdateTempo={handleUpdateTempo}
                  handleGenerateWarmup={handleGenerateWarmup}
                  handleOpenNotes={handleOpenNotes}
                  handleOpenTechnique={handleOpenTechnique}
                  handleOpenSwap={handleOpenSwap}
                  handleOpenPlateCalc={handleOpenPlateCalc}
                  handleOpenFormCam={handleOpenFormCam}
                  handleOpenFormReview={handleOpenFormReview}
                  setChartConfig={setChartConfig}
                  handleToggleSuperset={handleToggleSuperset}
                  settings={settings}
                  activeGym={activeGym}
                  isDeloadDay={isDeloadDay}
                  muscleReadinessMap={muscleReadinessMap}
                  mesocycleProgress={mesocycleProgress}
                  todayReadinessScore={todayReadiness?.score ?? null}
                  plateauByExerciseName={plateauByExerciseName}
                  handleApplyPlateauAction={handleApplyPlateauAction}
                  onQuickSwapExercise={(targetEx, newName, newMuscles, primary, secondary) => {
                    swapExerciseByTarget(targetEx, newName, newMuscles, primary, secondary);
                    toast.success(`Swapped to joint-safe ${newName}`);
                  }}
                  onRemoveExercise={isFreestyle ? handleRemoveExercise : undefined}
                  onDragStart={collapseAll}
                />
              ))}
            </Reorder.Group>

            <button
              type="button"
              onClick={() => setIsAddExerciseOpen(true)}
              className="mt-4 w-full flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-content/15 bg-card/40 py-3.5 text-sm font-bold text-primary-400 hover:border-primary-500/40 hover:bg-primary-500/5 active:scale-[0.99] transition-all"
            >
              <Plus size={17} /> Add Exercise
            </button>
          </>
        )}
      </main>

      <div className="liquid-glass-strong fixed bottom-0 left-1/2 z-40 w-full max-w-[460px] -translate-x-1/2 border-x-0 border-b-0 pb-safe">
        <div className="p-4">
          <div className="mb-3 flex items-center justify-between px-1">
            <div className="flex items-center gap-4 text-xs font-bold text-muted tabular-nums">
              <div className="flex items-center gap-1.5">
                <Dumbbell size={15} className="text-primary-400" />
                <span>{totalVolume.toLocaleString()} {settings?.weightUnit || 'kg'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CheckCircle2 size={15} className="text-emerald-400" />
                <span>{completedSets}/{totalSets} sets</span>
              </div>
            </div>
            <div className="font-mono text-xs font-bold text-primary-400 tabular-nums">
              {progressPercent}%
            </div>
          </div>
          <Button
            size="lg"
            disabled={isFinishing || completedSets === 0}
            title={completedSets === 0 ? 'Log a set to finish this workout' : undefined}
            onClick={() => setShowFinishConfirm(true)}
            className="w-full font-extrabold"
          >
            <CheckCircle2 size={18} />
            {isFinishing ? 'Finishing…' : 'Finish Workout'}
          </Button>
        </div>
      </div>

      <AnimatePresence>
        {supersetBanner && (
          <motion.button
            type="button"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            onClick={() => {
              document
                .getElementById(`exercise-card-${supersetBanner.targetExerciseId}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              setSupersetBanner(null);
            }}
            className="liquid-glass-strong fixed bottom-[126px] left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-[428px] -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border-amber-500/40 px-4 py-3 text-left"
          >
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                ⚡ {supersetBanner.groupLabel} · Auto-Advance
              </p>
              <p className="text-sm font-bold text-content truncate">
                Next up: {supersetBanner.nextLabel} — {supersetBanner.nextExerciseName}
              </p>
            </div>
            <span className="shrink-0 rounded-lg bg-amber-500/20 px-2.5 py-1 text-[10px] font-black uppercase text-amber-400">
              Jump
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      <SessionRestTimer ref={restTimerRef} />

      <AnimatePresence>
        {prNotification && (
          <motion.div
            initial={{ y: -90, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: -90, opacity: 0, scale: 0.96 }}
            transition={{ type: 'spring', damping: 22, stiffness: 320 }}
            className="fixed top-20 left-1/2 z-[70] w-[calc(100%-2rem)] max-w-[428px] -translate-x-1/2 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 p-[2px] shadow-2xl shadow-amber-500/30"
          >
            <div className="liquid-glass-strong rounded-[14px] p-3.5 flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400">
                <Trophy size={22} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-[10px] font-black uppercase tracking-widest text-amber-700 dark:text-amber-400">
                    New {prNotification.headline}!
                  </p>
                  {prNotification.deltaLabel && (
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {prNotification.deltaLabel}
                    </span>
                  )}
                </div>
                <p className="truncate text-sm font-bold text-content leading-tight mt-0.5">
                  {prNotification.exerciseName}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                    {prNotification.valueLabel}
                  </span>
                  {prNotification.secondaryTags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.2 text-[9px] font-bold text-amber-700 dark:text-amber-300"
                    >
                      + {tag}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                aria-label="Dismiss PR notification"
                onClick={() => setPrNotification(null)}
                className="p-1.5 text-muted hover:text-content transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {chartConfig.isOpen && (
        <React.Suspense fallback={null}>
          <ExerciseChartModal isOpen={chartConfig.isOpen} exercise={chartConfig.exercise} onClose={() => setChartConfig({ isOpen: false, exercise: null })} />
        </React.Suspense>
      )}
      {techniqueExerciseId && (
        <React.Suspense fallback={null}>
          <ExerciseTechniqueModal
            isOpen={Boolean(techniqueExerciseId)}
            exercise={exercises.find((ex) => ex.id === techniqueExerciseId) || null}
            onClose={() => setTechniqueExerciseId(null)}
            onSaveNotes={handleSaveInlineNotes}
            onOpenSwap={(ex) => {
              const muscleGroup =
                ex.muscleGroup && ex.muscleGroup.length > 0
                  ? ex.muscleGroup
                  : getExerciseMuscleGroups(ex.name);
              setSwapConfig({ isOpen: true, exercise: { ...ex, muscleGroup } });
            }}
          />
        </React.Suspense>
      )}
      {swapConfig && <SwapModal isOpen={swapConfig.isOpen} exerciseName={swapConfig.exercise.name} muscleGroup={swapConfig.exercise.muscleGroup} primaryMuscle={swapConfig.exercise.primaryMuscle} secondaryMuscles={swapConfig.exercise.secondaryMuscles} onSwap={handleApplySwap} onClose={() => setSwapConfig(null)} />}
      <PlateCalculatorModal
        isOpen={plateCalcConfig.isOpen}
        initialWeight={plateCalcConfig.weight}
        exerciseName={plateCalcConfig.exerciseName}
        explicitEquipment={exercises.find(ex => ex.id === plateCalcConfig.exerciseId)?.equipment}
        onApplyWeight={
          plateCalcConfig.exerciseId && exercises.some(ex =>
            ex.id === plateCalcConfig.exerciseId && ex.sets.some(s => !s.completed))
            ? (newWeight) => {
                const targetExId = plateCalcConfig.exerciseId;
                setExercises((prev) =>
                  prev.map((ex) => {
                    if (ex.id !== targetExId || ex.sets.length === 0) return ex;
                    const nextWorkingIdx = ex.sets.findIndex((s) => !s.completed && !isWarmupSet(s));
                    const nextIdx = nextWorkingIdx !== -1 ? nextWorkingIdx : ex.sets.findIndex((s) => !s.completed);
                    if (nextIdx === -1) return ex;
                    return {
                      ...ex,
                      sets: ex.sets.map((s, idx) =>
                        idx === nextIdx ? { ...s, weight: newWeight } : s,
                      ),
                    };
                  }),
                );
              }
            : undefined
        }
        onClose={() => setPlateCalcConfig({ isOpen: false, weight: 0 })}
      />

      <AppDialog
        open={isGymSwitcherOpen}
        onOpenChange={setIsGymSwitcherOpen}
        title={
          <span className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-500 dark:text-sky-400">
              <Dumbbell size={17} />
            </span>
            Switch Gym
          </span>
        }
        description={completedSets > 0 ? 'This workout stays at its gym after you log a set.' : 'Switch gyms before logging your first set to update suggested loads.'}
        layout="sheet"
        size="sm"
      >
        <div className="space-y-2">
          {savedGyms.map((gym) => {
            const isActive = gym.id === activeGym.id;
            return (
              <div
                key={gym.id}
                className={`flex items-center gap-2 rounded-2xl border p-3 transition-colors ${
                  isActive
                    ? 'border-sky-500/45 bg-sky-500/14'
                    : 'border-content/10 bg-surface hover:border-content/20'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectGym(gym)}
                  aria-pressed={isActive}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                      isActive
                        ? 'border-sky-500 bg-sky-500 text-white'
                        : 'border-content/20 text-transparent'
                    }`}
                  >
                    <Check size={12} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-extrabold text-content">{gym.name}</p>
                    <p className="truncate text-[11px] font-medium text-muted tabular-nums">
                      {formatGymSummary(gym, sessionUnit)}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenGymEditor(gym)}
                  aria-label={`Edit ${gym.name}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-content/10 bg-card/60 text-muted hover:text-content transition-colors cursor-pointer"
                >
                  <Pencil size={13} />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => handleOpenGymEditor(null)}
            className="liquid-btn-glass flex w-full items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-bold text-content cursor-pointer"
          >
            <Plus size={14} />
            <span>Add New Gym</span>
          </button>
        </div>
      </AppDialog>

      <GymProfileModal
        isOpen={gymEditorOpen}
        gym={editingGym}
        unit={sessionUnit}
        canDelete={savedGyms.length > 1}
        onSave={handleSaveGymFromSession}
        onDelete={handleDeleteGymFromSession}
        onClose={handleCloseGymEditor}
      />
      
      <AnimatePresence>
        {showFinishConfirm && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-page/80 p-4 backdrop-blur-[8px]">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-sm rounded-[32px] bg-card p-6 border border-content/5 shadow-2xl relative overflow-hidden"
            >
              <div className="absolute top-0 right-0 p-6 opacity-5">
                <Dumbbell size={120} />
              </div>
              <div className="relative z-10">
                <h3 className="text-2xl font-black uppercase tracking-wide mb-2">Finish Workout?</h3>
                <p className="text-muted text-sm font-medium mb-4 leading-relaxed">
                  You've completed <span className="text-emerald-500 font-bold">{completedSets}</span> out of <span className="text-content font-bold">{totalSets}</span> sets and lifted a total of <span className="text-primary-500 font-bold">{totalVolume.toLocaleString()} {settings?.weightUnit || 'kg'}</span>.
                  {completedSets < totalSets && (
                    <span className="block mt-2 text-amber-500 font-bold">You have {totalSets - completedSets} unfinished sets.</span>
                  )}
                </p>

                {isFreestyle && (
                  <label className="mb-5 flex items-center gap-2.5 rounded-xl bg-surface border border-content/10 px-3 py-2.5 text-xs font-bold text-content cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveAsProgram}
                      onChange={(e) => setSaveAsProgram(e.target.checked)}
                      className="h-4 w-4 accent-primary-500 rounded"
                    />
                    <span>Save this workout as a reusable program</span>
                  </label>
                )}
                
                <div className="flex gap-3">
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    onClick={() => setShowFinishConfirm(false)}
                    className="flex-1"
                  >
                    Keep Going
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    disabled={isFinishing || completedSets === 0}
                    onClick={handleFinishWorkout}
                    className="flex-1"
                  >
                    Finish
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <ConfirmModal
        isOpen={showReplaceDraft}
        title="Replace your current workout?"
        message="Starting a new workout will discard your in-progress sets."
        confirmText="Replace"
        cancelText="Resume"
        isDestructive
        onCancel={() => setShowReplaceDraft(false)}
        onConfirm={() => {
          const next = newFreestyle();
          setAdjustmentHandled(false);
          setShowReplaceDraft(false);
          setStartTime(Date.now());
          setFreestyleName(next.name);
          setExercises(next.exercises);
          setExpandedExercises(next.exercises.length ? { [next.exercises[0].id]: true } : {});
          setPendingReviewIds([]);
        }}
      />
      <ConfirmModal
        isOpen={showRestartConfirm}
        title="Restart Workout"
        message="Clear all logged sets and timers for this session?"
        confirmText="Restart"
        isDestructive
        onCancel={() => setShowRestartConfirm(false)}
        onConfirm={() => {
          setShowRestartConfirm(false);
          setStartTime(Date.now());
          if (isFreestyle || !day) {
            setExercises((prev) =>
              prev.map((ex) => ({
                ...ex,
                sets: ex.sets.map(({ coachTarget, ...s }) => ({ ...s, completed: false, rpe: undefined })),
              })),
            );
            toast.success('Workout restarted');
            return;
          }
          const processedExercises = newProgramExercises();
          setAdjustmentHandled(false);
          setExercises(processedExercises);
          if (processedExercises.length > 0) {
            setExpandedExercises({ [processedExercises[0].id]: true });
          }
          toast.success('Workout restarted');
        }}
      />
      {noteConfig && <PromptModal isOpen={noteConfig.isOpen} title="Exercise Notes" initialValue={noteConfig.initialValue} onConfirm={handleSaveNotes} onCancel={() => setNoteConfig(null)} placeholder="Enter any notes for this exercise..." />}
      <React.Suspense fallback={null}>
        <CameraFormCoachModal
          isOpen={Boolean(formCamExercise)}
          exercise={formCamExercise}
          sessionId={`pending_${programId || 'freestyle'}_${dayId || 'now'}`}
          onClose={() => setFormCamExercise(null)}
          onOpenUpload={() => {
            const targetEx = formCamExercise;
            setFormCamExercise(null);
            setUploadFormExercise(targetEx);
          }}
          onReviewReady={(review) => {
            const sourceEx = formCamExercise!;
            setPendingReviewIds((ids) => [...ids.filter((id) => id !== review.id), review.id]);
            setFormCamExercise(null);
            setActiveFormReview({ review, exercise: sourceEx });
          }}
        />
        <VideoUploadFormModal
          isOpen={Boolean(uploadFormExercise)}
          defaultExerciseName={uploadFormExercise?.name || ''}
          defaultExerciseId={uploadFormExercise?.id}
          sessionId={`pending_${programId || 'freestyle'}_${dayId || 'now'}`}
          onClose={() => setUploadFormExercise(null)}
          onComplete={(review) => {
            const sourceEx = uploadFormExercise!;
            setPendingReviewIds((ids) => [...ids.filter((id) => id !== review.id), review.id]);
            setUploadFormExercise(null);
            setActiveFormReview({ review, exercise: sourceEx });
          }}
        />
        <FormReviewModal
          isOpen={Boolean(activeFormReview)}
          review={activeFormReview?.review ?? null}
          onClose={() => setActiveFormReview(null)}
          onApplyToSet={handleApplyFormReviewToSet}
          onPinCue={(cue) => {
            if (!activeFormReview) return;
            const targetEx = exercises.find((e) => e.id === activeFormReview.exercise.id);
            const currentNotes = targetEx?.notes?.trim() || '';
            const nextNotes = currentNotes ? `${currentNotes}\n• Form cue: ${cue}` : `• Form cue: ${cue}`;
            handleSaveInlineNotes(activeFormReview.exercise.id, nextNotes);
            toast.success('Coaching cue pinned to exercise notes');
          }}
          onDeleteReview={async (id) => {
            await useAppStore.getState().deleteFormReview(id);
            setPendingReviewIds((ids) => ids.filter((pid) => pid !== id));
            setExercises((prev) =>
              prev.map((ex) => ({
                ...ex,
                sets: ex.sets.map((s) =>
                  s.formReviewId === id ? { ...s, formReviewId: undefined, formScore: undefined } : s,
                ),
              })),
            );
            setActiveFormReview(null);
            toast.success('Form review deleted');
          }}
        />
      </React.Suspense>
      <QuickAddExerciseModal
        isOpen={isAddExerciseOpen}
        onClose={() => setIsAddExerciseOpen(false)}
        readyMuscles={muscleRecovery}
        initialFilterMuscle={targetMuscles[0] || ''}
        onAddExercise={handleAddSessionExercise}
      />
      <WarmupMobilityModal
        isOpen={isWarmupModalOpen}
        onClose={() => setIsWarmupModalOpen(false)}
        initialRoutineId={
          suggestWarmupRoutine(
            day?.name || freestyleName,
            exercises.map((e) => e.primaryMuscle || '').filter(Boolean),
          ).id
        }
        soundEnabled={Boolean(settings?.soundEnabled ?? true)}
      />
      {showOverloadWarning && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[8px]">
        <div className="liquid-glass-strong w-full max-w-sm rounded-3xl p-6 text-center border-amber-500/30">
          <div className="text-4xl mb-3">⚠️</div>
          <h3 className="text-xl font-bold mb-2">Volume Spike Detected</h3>
          <p className="text-muted mb-2">Your volume is <span className="text-amber-400 font-bold">{overloadPercent}% higher</span> than your recent average for this day.</p>
          <p className="text-sm text-muted mb-6">Consider if this is intentional — high spikes can increase injury risk and impair recovery.</p>
          <button className="liquid-btn-primary w-full rounded-2xl py-3.5 font-bold active:scale-95 transition-transform cursor-pointer" onClick={acknowledgeOverload}>Understood, Finish</button>
        </div>
      </div>}
      </div>
    </div>
  );
}
