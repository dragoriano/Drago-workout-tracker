import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { Calculator, ChevronLeft, RotateCcw, Dumbbell, CheckCircle2, Trophy, X, Edit2, Plus, Zap, Sparkles, Timer, Flame } from 'lucide-react';
import type { Exercise, ExerciseTrackingMode, FormReview, GymEquipmentProfile, Set, WorkoutSession } from '../../types';
import { motion, AnimatePresence, Reorder } from 'framer-motion';
import confetti from 'canvas-confetti';
import { toast } from 'sonner';
import { PromptModal } from '../../components/ui/PromptModal';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { Button } from '../../components/ui/Button';
import { Progress } from '../../components/ui/Progress';
import { SwapModal } from '../../components/ui/SwapModal';
import { PlateCalculatorModal } from '../../components/ui/PlateCalculatorModal';
import { EXERCISE_DATABASE, getExerciseMuscleGroups } from '../../data/exercises';
import { generateId } from '../../utils/uuid';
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
import {
  computeOverloadSpikePercent,
  computeSmartSets,
  detectSessionPRs,
  roundSmartLoad,
} from '../../utils/workoutCoach';
import { detectLiftPlateaus, type PlateauAlert } from '../../utils/coachingInsights';
import { evaluateProactiveFatigue } from '../../utils/proactiveFatigue';
import { computeWeeklyVolumeLandmarks } from '../../utils/volumeLandmarks';
import {
  buildFreestyleExercise,
  buildProgramFromFreestyle,
  CatalogExerciseItem,
  FREESTYLE_PROGRAM_ID,
  mergeExerciseCatalog,
} from '../../utils/customExercises';
import { buildRepeatedSessionExercises } from '../../utils/repeatSession';
import { findEquipmentMismatches } from '../../utils/equipmentAdapter';
import { EQUIPMENT_PROFILE_META } from '../../utils/programBlueprints';
import {
  computeMuscleRecovery,
  isTrackedMuscleGroup,
  MuscleRecoveryStatus,
  resolveExerciseBroadMuscles,
  type BroadMuscleGroup,
} from '../../utils/muscleRecovery';
import {
  getSuggestedFreestyleTitle,
  pickRecommendedExercisesForMuscles,
} from '../../utils/anatomicalRecovery';
import {
  evaluateLiveSetPR,
  getExerciseLivePRSetMap,
  type LivePRHit,
} from '../../utils/liveSessionPR';
import { computeMesocycleProgress, formatMesocycleTargetEffort } from '../../utils/mesocycle';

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
import {
  evaluateReadinessPrescription,
  getTodayReadinessCheckin,
  scaleExerciseSetsForReadiness,
} from '../../utils/readinessCoach';
import {
  playCountdownTick,
  playPRFanfare,
  playRestFinishChime,
  playSetCompleteCue,
  triggerHaptic,
} from '../../utils/workoutAudio';
import {
  acquireWorkoutWakeLock,
  cancelBackgroundRestAlert,
  releaseWorkoutWakeLock,
  scheduleBackgroundRestAlert,
} from '../../utils/nativeHardware';
import {
  DEFAULT_PLATES,
  isWarmupSet,
  resolveBarbellWeight,
  type WeightUnit,
} from '../../utils/strength';
import { applyWarmupSets, generateWarmupSets } from '../../utils/warmupGenerator';
import { getUiVisibility } from '../../utils/uiMode';
import { suggestWarmupRoutine } from '../../utils/conditioning';
import type { ParsedVoiceCommand } from '../../utils/voiceSetParser';
import { WorkoutBlock } from './components/SessionExerciseCard';
import { RestTimerOverlay } from './components/RestTimerOverlay';
import { QuickAddExerciseModal } from './components/QuickAddExerciseModal';
import { VoiceLogButton } from './components/VoiceLogButton';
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
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const isFreestyle = !programId && !dayId;
  const routeState = (location.state as {
    repeatSession?: WorkoutSession;
    seedExercises?: CatalogExerciseItem[];
    workoutName?: string;
  } | null) ?? null;

  const targetMuscles = React.useMemo<BroadMuscleGroup[]>(() => {
    const raw = searchParams.get('muscles');
    if (!raw) return [];
    return raw
      .split(',')
      .map((m) => m.trim())
      .filter((m): m is BroadMuscleGroup => isTrackedMuscleGroup(m));
  }, [searchParams]);

  const programs = useAppStore(s => s.programs);
  const sessions = useAppStore(s => s.sessions);
  const customExercises = useAppStore(s => s.customExercises);
  const readinessCheckins = useAppStore(s => s.readinessCheckins);
  const formReviews = useAppStore(s => s.formReviews);
  const settings = useAppStore(s => s.settings);
  const updateSettings = useAppStore(s => s.updateSettings);
  const ui = getUiVisibility(settings);
  const isHydrated = useAppStore(s => s.isHydrated);

  const program = programId ? (programs.find(p => p.id === programId) || null) : null;
  const day = program && dayId ? program.days.find(d => d.id === dayId) : null;

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [freestyleName, setFreestyleName] = useState('Quick Workout');
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [isAddExerciseOpen, setIsAddExerciseOpen] = useState(false);
  const [saveAsProgram, setSaveAsProgram] = useState(false);
  const [startTime, setStartTime] = useState(Date.now());
  const [restTimer, setRestTimer] = useState<number | null>(null);
  const [initialRestTimer, setInitialRestTimer] = useState<number | null>(null);
  const [restSubtitle, setRestSubtitle] = useState<string>('Recovery');
  const [activeSupersetFocusId, setActiveSupersetFocusId] = useState<string | null>(null);
  const [supersetBanner, setSupersetBanner] = useState<{
    groupLabel: string;
    nextLabel: string;
    nextExerciseName: string;
    targetExerciseId: string;
  } | null>(null);
  const supersetBannerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showOverloadWarning, setShowOverloadWarning] = useState(false);
  const [overloadPercent, setOverloadPercent] = useState(0);
  const [isDeloadDay, setIsDeloadDay] = useState(false);
  const [expandedExercises, setExpandedExercises] = useState<Record<string, boolean>>({});

  const [noteConfig, setNoteConfig] = useState<{isOpen: boolean, exerciseId: string, initialValue: string} | null>(null);
  const [isWarmupModalOpen, setIsWarmupModalOpen] = useState(false);
  const [techniqueExerciseId, setTechniqueExerciseId] = useState<string | null>(null);
  const [swapConfig, setSwapConfig] = useState<{isOpen: boolean, exercise: Exercise} | null>(null);
  const [chartConfig, setChartConfig] = useState<{isOpen: boolean, exercise: Exercise | null}>({isOpen: false, exercise: null});
  const [plateCalcConfig, setPlateCalcConfig] = useState<{
    isOpen: boolean;
    exerciseId?: string;
    exerciseName?: string;
    weight: number;
  }>({ isOpen: false, weight: 0 });
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [prNotification, setPrNotification] = useState<{
    exerciseName: string;
    headline: string;
    valueLabel: string;
    deltaLabel: string | null;
    secondaryTags: string[];
  } | null>(null);
  const prToastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSessionId = useRef<string | null>(null);
  const isFinishingRef = useRef(false);
  const initializedSessionKeyRef = useRef<string | null>(null);
  const finishNavTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [restEndTime, setRestEndTime] = useState<number | null>(null);
  const [isRestPaused, setIsRestPaused] = useState(false);
  const [pausedRestRemaining, setPausedRestRemaining] = useState<number | null>(null);
  const lastSpokenSecondRef = useRef<number | null>(null);
  const lastTickedSecondRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);
  const [readinessApplied, setReadinessApplied] = useState(false);
  const [fatigueApplied, setFatigueApplied] = useState(false);
  const [formCamExercise, setFormCamExercise] = useState<Exercise | null>(null);
  const [uploadFormExercise, setUploadFormExercise] = useState<Exercise | null>(null);
  const [activeFormReview, setActiveFormReview] = useState<{
    review: FormReview;
    exercise: Exercise;
  } | null>(null);
  const pendingFormReviewIdsRef = useRef<string[]>([]);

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

  useEffect(() => {
    if (isRestPaused || restEndTime === null || !settings?.restNotificationsEnabled) {
      cancelBackgroundRestAlert();
      return;
    }

    scheduleBackgroundRestAlert(
      restEndTime,
      'Rest Complete — Dragoriano',
      restSubtitle ? `Time for ${restSubtitle}` : 'Time to hit your next set.',
    );
    return () => {
      cancelBackgroundRestAlert();
    };
  }, [restEndTime, isRestPaused, restSubtitle, settings?.restNotificationsEnabled]);

  useEffect(() => {
    return () => {
      if (finishNavTimeoutRef.current) {
        clearTimeout(finishNavTimeoutRef.current);
      }
      if (prToastTimeoutRef.current) {
        clearTimeout(prToastTimeoutRef.current);
      }
      cancelBackgroundRestAlert();
    };
  }, []);

  useEffect(() => {
    if (!isHydrated || (!isFreestyle && (!program || !day)) || isFinishingRef.current) return;

    const sessionKey = isFreestyle
      ? `freestyle_${routeState?.repeatSession?.id || routeState?.workoutName || targetMuscles.join(',')}`
      : `${programId}_${dayId}`;
    if (initializedSessionKeyRef.current === sessionKey) return;
    initializedSessionKeyRef.current = sessionKey;

    if (isFreestyle && routeState?.repeatSession) {
      const cloned = buildRepeatedSessionExercises(routeState.repeatSession, sessions);
      setIsDeloadDay(false);
      setExercises(cloned);
      setFreestyleName(routeState.repeatSession.workoutName || 'Repeated Workout');
      if (cloned.length > 0) setExpandedExercises({ [cloned[0].id]: true });
      return;
    }

    if (isFreestyle && routeState?.seedExercises && routeState.seedExercises.length > 0) {
      const seeded = routeState.seedExercises.map((item) =>
        buildFreestyleExercise(item, sessions, settings, {
          setsCount: 3,
          defaultReps: 10,
          defaultDuration: 45,
          trackingMode: item.trackingMode,
        }),
      );
      setIsDeloadDay(false);
      setExercises(seeded);
      if (routeState.workoutName) setFreestyleName(routeState.workoutName);
      if (seeded.length > 0) setExpandedExercises({ [seeded[0].id]: true });
      return;
    }

    // 1. Try to recover active session
    const cacheKey = isFreestyle
      ? 'dragoriano_session_freestyle'
      : `dragoriano_session_${programId}_${dayId}`;
    const cachedStr = localStorage.getItem(cacheKey);
    if (cachedStr) {
      try {
        const cached = JSON.parse(cachedStr);
        if (cached.exercises && cached.exercises.length > 0) {
          const ageInMs = Date.now() - (cached.startTime || 0);
          // Only auto-restore if session is less than 16 hours old
          if (ageInMs < 16 * 60 * 60 * 1000) {
            const restoredExercises = cached.exercises.map((ex: any) => {
              const globalHistory = sessions
                .filter(s => s.exercisesSnapshot?.some(e => e.name.toLowerCase().trim() === ex.name.toLowerCase().trim()))
                .map(s => {
                  const matchingEx = s.exercisesSnapshot.find(e => e.name.toLowerCase().trim() === ex.name.toLowerCase().trim());
                  return {
                    sessionId: s.id,
                    date: s.date,
                    sets: matchingEx?.sets || []
                  };
                })
                .sort((a, b) => a.date - b.date);
              return { ...ex, history: globalHistory };
            });
            setExercises(restoredExercises);
            if (isFreestyle && cached.workoutName) setFreestyleName(cached.workoutName);
            if (cached.startTime) setStartTime(cached.startTime);
            setExpandedExercises({ [restoredExercises[0].id]: true });

            const isDeload = !!day?.isDeloadDay;
            setIsDeloadDay(isDeload);
            return; // Successfully restored from draft
          } else {
            localStorage.removeItem(cacheKey); // Prune old stale data
          }
        }
      } catch (e) {
        console.error("Failed to parse cached session", e);
      }
    }

    if (isFreestyle || !day) {
      setIsDeloadDay(false);
      setExercises([]);
      if (isFreestyle && targetMuscles.length > 0) {
        setFreestyleName(getSuggestedFreestyleTitle(targetMuscles));
      }
      return;
    }

    // 2. Normal Initialization (Apply Smart Suggestions & Auto Deload)
    const isDeload = !!day.isDeloadDay;
    setIsDeloadDay(isDeload);
    const initMeso = computeMesocycleProgress(program, sessions);
    const initReadiness = getTodayReadinessCheckin(readinessCheckins);
    const initRecovery = computeMuscleRecovery(sessions, {
      customExercises,
      resolveFallbackMuscles: getExerciseMuscleGroups,
    });

    const processedExercises = day.exercises.map(ex => {
      const globalHistory = sessions
        .filter(s => s.exercisesSnapshot?.some(e => e.name.toLowerCase().trim() === ex.name.toLowerCase().trim()))
        .map(s => {
          const matchingEx = s.exercisesSnapshot.find(e => e.name.toLowerCase().trim() === ex.name.toLowerCase().trim());
          return {
            sessionId: s.id,
            date: s.date,
            sets: matchingEx?.sets || []
          };
        })
        .sort((a, b) => a.date - b.date);
      const exWithHistory = { ...ex, history: globalHistory };
      const { primary } = resolveExerciseBroadMuscles(
        exWithHistory,
        customExercises,
        getExerciseMuscleGroups,
      );
      const muscleStatus = primary
        ? initRecovery.find((r) => r.muscle === primary) ?? null
        : null;
      return {
        ...exWithHistory,
        sets: computeSmartSets(exWithHistory, isDeload, settings, {
          mesocycle: initMeso,
          muscleReadiness: muscleStatus,
          todayReadinessScore: initReadiness?.score ?? null,
        }),
      };
    });

    setExercises(processedExercises);
    if (processedExercises.length > 0) {
      setExpandedExercises({ [processedExercises[0].id]: true });
    }
  }, [isHydrated, isFreestyle, programId, dayId, program, day]);

  useEffect(() => {
    if (isFinishingRef.current) return;
    const cacheKey = isFreestyle
      ? 'dragoriano_session_freestyle'
      : programId && dayId
        ? `dragoriano_session_${programId}_${dayId}`
        : null;
    if (!cacheKey) return;

    if (exercises.length > 0) {
      localStorage.setItem(
        cacheKey,
        JSON.stringify({
          startTime,
          workoutName: isFreestyle ? freestyleName : undefined,
          exercises,
        }),
      );
    } else if (isFreestyle) {
      localStorage.removeItem(cacheKey);
    }
  }, [exercises, startTime, freestyleName, isFreestyle, programId, dayId]);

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
        return {
          ...ex,
          trackingMode: mode,
          sets:
            mode === 'timed'
              ? ex.sets.map((s) => ({
                  ...s,
                  duration: s.duration ?? 45,
                  reps: s.reps || 1,
                }))
              : ex.sets,
        };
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
    const factor = action === 'micro_deload' ? 0.9 : 0.93;
    const repBump = action === 'micro_deload' ? 2 : 3;
    const snapshot = exercises.find((e) => e.id === exerciseId);
    if (!snapshot) return;
    const previousSets = snapshot.sets;

    setExercises((prev) =>
      prev.map((ex) => {
        if (ex.id !== exerciseId) return ex;
        return {
          ...ex,
          sets: ex.sets.map((s) => {
            if (s.completed || isWarmupSet(s)) return s;
            const nextWeight =
              s.weight > 0 ? roundSmartLoad(s.weight * factor, ex.name, settings) : s.weight;
            return {
              ...s,
              weight: nextWeight,
              reps: Math.max(1, (s.reps || 8) + repBump),
            };
          }),
        };
      }),
    );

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
              prev.map((ex) => (ex.id === exerciseId ? { ...ex, sets: previousSets } : ex)),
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
            return { ...s, setType: 'warmup', rpe: undefined };
          }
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
    const unit: WeightUnit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
    const barbellWeight = resolveBarbellWeight(settings?.barbellWeight, unit);
    const availablePlates =
      settings?.availablePlates && settings.availablePlates.length > 0
        ? settings.availablePlates
        : DEFAULT_PLATES[unit];

    setExercises(prev =>
      prev.map(ex => {
        if (ex.id !== exerciseId) return ex;
        const firstWorking = ex.sets.find(s => !isWarmupSet(s));
        const workingWeight = firstWorking?.weight ?? 0;
        if (!Number.isFinite(workingWeight) || workingWeight <= 0) return ex;

        const warmups = generateWarmupSets(workingWeight, {
          barbellWeight,
          availablePlates,
          unit,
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
      startRestTimer(outcome.restSeconds, restLabel);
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

  const startRestTimer = (seconds: number, label = 'Recovery') => {
    if (seconds <= 0) return;
    const end = Date.now() + seconds * 1000;
    lastSpokenSecondRef.current = null;
    lastTickedSecondRef.current = null;
    setIsRestPaused(false);
    setPausedRestRemaining(null);
    setRestSubtitle(label);
    setInitialRestTimer(seconds);
    setRestEndTime(end);
    setRestTimer(seconds);
  };

  const handleToggleRestPause = () => {
    if (isRestPaused) {
      const resumeSec = Math.max(1, pausedRestRemaining ?? restTimer ?? 1);
      lastSpokenSecondRef.current = null;
      lastTickedSecondRef.current = null;
      setRestEndTime(Date.now() + resumeSec * 1000);
      setPausedRestRemaining(null);
      setIsRestPaused(false);
    } else {
      const remaining =
        restEndTime !== null
          ? Math.max(1, Math.ceil((restEndTime - Date.now()) / 1000))
          : Math.max(1, restTimer ?? 1);
      setRestEndTime(null);
      setPausedRestRemaining(remaining);
      setRestTimer(remaining);
      setIsRestPaused(true);
    }
  };

  const handleToggleRestSound = () => {
    const current = settingsRef.current;
    const nextVal = !(current?.soundEnabled ?? true);
    if (current) {
      useAppStore.getState().updateSettings({ soundEnabled: nextVal }).catch(() => {});
    }
  };

  useEffect(() => {
    if (isRestPaused || restEndTime === null) return;

    let completed = false;
    const tick = () => {
      if (completed) return;
      const remaining = Math.max(0, Math.ceil((restEndTime - Date.now()) / 1000));
      const currentSettings = settingsRef.current;

      if (remaining <= 0) {
        completed = true;
        clearInterval(interval);
        playRestFinishChime(Boolean(currentSettings?.soundEnabled));
        triggerHaptic('rest_done', Boolean(currentSettings?.vibrateOnComplete));
        lastSpokenSecondRef.current = null;
        lastTickedSecondRef.current = null;
        setRestEndTime(null);
        setRestTimer(null);
        setInitialRestTimer(null);
        setIsRestPaused(false);
        setPausedRestRemaining(null);
        return;
      }

      setRestTimer((prev) => (prev === remaining ? prev : remaining));

      if (remaining >= 1 && remaining <= 3 && lastTickedSecondRef.current !== remaining) {
        lastTickedSecondRef.current = remaining;
        playCountdownTick(remaining, Boolean(currentSettings?.soundEnabled));
        triggerHaptic('tick', Boolean(currentSettings?.vibrateOnComplete));
      }

      if (currentSettings?.voiceCountdownEnabled && remaining >= 1 && remaining <= 5 && lastSpokenSecondRef.current !== remaining) {
        lastSpokenSecondRef.current = remaining;
        try {
          const utterance = new SpeechSynthesisUtterance(String(remaining));
          utterance.rate = 1.5;
          utterance.pitch = 1.2;
          window.speechSynthesis.speak(utterance);
        } catch {}
      }
    };

    const interval = setInterval(tick, 250);
    tick();
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [restEndTime, isRestPaused]);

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

  const handleOpenFormReview = (reviewId: string, ex: Exercise) => {
    const found = formReviews.find((r) => r.id === reviewId);
    if (!found) {
      toast.error('Form review not found on this device');
      return;
    }
    setActiveFormReview({ review: found, exercise: ex });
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
      startRestTimer(cmd.seconds, activeEx?.name || 'Recovery');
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
      if (cmd.weight !== undefined) patch.weight = cmd.weight;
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
    const globalHistory = sessions
      .filter((s) => s.exercisesSnapshot.some((e) => e.name.toLowerCase() === newName.toLowerCase()))
      .map((s) => {
        const matchingEx = s.exercisesSnapshot.find(
          (e) => e.name.toLowerCase() === newName.toLowerCase(),
        );
        return {
          sessionId: s.id,
          date: s.date,
          sets: matchingEx?.sets || [],
        };
      })
      .sort((a, b) => a.date - b.date);

    const mockEx: Exercise = {
      ...targetExercise,
      name: newName,
      muscleGroup: newMuscleGroups || targetExercise.muscleGroup,
      primaryMuscle: primary || '',
      secondaryMuscles: secondary || [],
      history: globalHistory,
      notes: '',
    };

    const newSets = computeSmartSets(mockEx, isDeloadDay, settings, {
      mesocycle: mesocycleProgress,
      muscleReadiness: muscleReadinessMap[targetExercise.id] ?? null,
      todayReadinessScore: todayReadiness?.score ?? null,
    });

    setExercises((prev) =>
      prev.map((ex) =>
        ex.id === targetExercise.id
          ? {
              ...mockEx,
              sets: newSets,
            }
          : ex,
      ),
    );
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

  const handleFinishWorkout = async () => {
    if ((!isFreestyle && (!program || !day)) || exercises.length === 0) return;

    isFinishingRef.current = true;
    const cacheKey = isFreestyle
      ? 'dragoriano_session_freestyle'
      : `dragoriano_session_${program!.id}_${day!.id}`;
    localStorage.removeItem(cacheKey);

    const sessionId = generateId();
    const { totalVolume, detectedPRs } = detectSessionPRs(exercises);

    const updatedExercises = exercises.map((ex) => ({
      ...ex,
      history: [...ex.history, { sessionId, date: Date.now(), sets: ex.sets }],
    }));

    const finalTitle = freestyleName.trim() || 'Quick Workout';
    const session: WorkoutSession = {
      id: sessionId,
      programId: isFreestyle ? FREESTYLE_PROGRAM_ID : program!.id,
      dayId: isFreestyle ? FREESTYLE_PROGRAM_ID : day!.id,
      ...(isFreestyle ? { workoutName: finalTitle } : {}),
      date: Date.now(),
      totalVolume,
      PRs: detectedPRs,
      duration: Math.floor((Date.now() - startTime) / 1000),
      exercisesSnapshot: updatedExercises
    };

    await useAppStore.getState().saveSession(session);
    if (pendingFormReviewIdsRef.current.length > 0) {
      await useAppStore
        .getState()
        .assignFormReviewsToSession(pendingFormReviewIdsRef.current, sessionId);
      pendingFormReviewIdsRef.current = [];
    }

    if (!isFreestyle && program && day) {
      const updatedProgram = {
        ...program,
        days: program.days.map(d => d.id === day.id ? { ...d, exercises: updatedExercises } : d)
      };
      await useAppStore.getState().saveProgram(updatedProgram);

      if (settings?.overloadWarnings) {
        const sameDaySessions = sessions.filter((s) => s.dayId === day.id && s.id !== session.id);
        const pctIncrease = computeOverloadSpikePercent(totalVolume, sameDaySessions);
        if (pctIncrease > 20) {
          pendingSessionId.current = sessionId;
          setOverloadPercent(pctIncrease);
          setShowOverloadWarning(true);
          return;
        }
      }
    } else if (isFreestyle && saveAsProgram) {
      const hasActiveProgram = programs.some((p) => p.status === 'active');
      const template = buildProgramFromFreestyle(
        finalTitle,
        exercises,
        hasActiveProgram ? 'paused' : 'active',
      );
      await useAppStore.getState().saveProgram(template);
    }

    finishAndNavigate(sessionId);
  };

  const finishAndNavigate = (sessionId?: string) => {
    triggerHaptic('rest_done', Boolean(settings?.vibrateOnComplete));
    playPRFanfare(Boolean(settings?.soundEnabled));

    // Removed unconditional confetti to only trigger when actual PR is achieved during the workout

    // Fire-and-forget sync
    Promise.all([
      import('../../supabase/supabaseClient'),
      import('../../storage/supabaseSync'),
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

  // ── Reordering & Equipment Adapt Logic ──────────────────────────
  const activeProfile: GymEquipmentProfile = settings?.gymEquipmentProfile || 'full_gym';
  const activeProfileMeta =
    EQUIPMENT_PROFILE_META.find((p) => p.id === activeProfile) ?? EQUIPMENT_PROFILE_META[0];
  const fullCatalog = React.useMemo(
    () => mergeExerciseCatalog(EXERCISE_DATABASE, customExercises),
    [customExercises],
  );
  const equipmentMismatches = React.useMemo(
    () => findEquipmentMismatches(exercises, activeProfile, fullCatalog, settings?.flaggedJoints),
    [exercises, activeProfile, fullCatalog, settings?.flaggedJoints],
  );

  const cycleGymEquipmentProfile = () => {
    const idx = EQUIPMENT_PROFILE_META.findIndex((p) => p.id === activeProfile);
    const next = EQUIPMENT_PROFILE_META[(idx + 1) % EQUIPMENT_PROFILE_META.length];
    updateSettings({ gymEquipmentProfile: next.id });
    toast.success(`Gym profile: ${next.shortLabel}`);
  };

  const handleAdaptAllToProfile = () => {
    if (equipmentMismatches.length === 0) return;
    const previousExercises = exercises;
    let adaptedCount = 0;

    setExercises((prev) =>
      prev.map((ex) => {
        const hit = equipmentMismatches.find((m) => m.exercise.id === ex.id);
        if (!hit?.replacement) return ex;
        adaptedCount++;
        const rep = hit.replacement;
        return {
          ...ex,
          name: rep.name,
          primaryMuscle: rep.primaryMuscle,
          secondaryMuscles: rep.secondaryMuscles,
          muscleGroup: rep.muscleGroups,
          ...(rep.trackingMode ? { trackingMode: rep.trackingMode } : {}),
        };
      }),
    );

    if (adaptedCount > 0) {
      toast(`Adapted ${adaptedCount} ${adaptedCount === 1 ? 'exercise' : 'exercises'} to ${activeProfileMeta.shortLabel}`, {
        duration: 5000,
        action: {
          label: 'Undo',
          onClick: () => setExercises(previousExercises),
        },
      });
    } else {
      toast.info('Use manual Swap for remaining gear-specific lifts');
    }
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

  const muscleRecovery = React.useMemo(
    () =>
      computeMuscleRecovery(sessions, {
        customExercises,
        resolveFallbackMuscles: getExerciseMuscleGroups,
      }),
    [sessions, customExercises],
  );

  const muscleReadinessMap = React.useMemo(() => {
    const map: Record<string, MuscleRecoveryStatus> = {};
    for (const ex of exercises) {
      const { primary } = resolveExerciseBroadMuscles(
        ex,
        customExercises,
        getExerciseMuscleGroups,
      );
      if (!primary) continue;
      const status = muscleRecovery.find((r) => r.muscle === primary);
      if (status) map[ex.id] = status;
    }
    return map;
  }, [exercises, muscleRecovery, customExercises]);

  const collapseAll = () => setExpandedExercises({});

  if (!isHydrated) {
    return <div className="p-4 flex justify-center items-center h-full text-muted">Loading...</div>;
  }

  if (!isFreestyle && (!program || !day)) {
    return (
      <div className="p-8 flex flex-col items-center justify-center h-[100dvh] bg-page text-content gap-4 text-center">
        <p className="text-lg font-bold text-red-500">Workout day or program not found.</p>
        <button
          onClick={() => navigate('/')}
          className="rounded-xl bg-primary-500 px-6 py-2 font-bold text-white hover:bg-primary-400"
        >
          Go Back Home
        </button>
      </div>
    );
  }

  const livePRMapsByExercise = React.useMemo(() => {
    const unitLabel: WeightUnit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
    const out: Record<string, Map<string, LivePRHit>> = {};
    for (const ex of exercises) {
      out[ex.id] = getExerciseLivePRSetMap(ex, unitLabel);
    }
    return out;
  }, [exercises, settings?.weightUnit]);

  const totalSets = exercises.reduce((acc, ex) => acc + ex.sets.length, 0);
  const completedSets = exercises.reduce((acc, ex) => acc + ex.sets.filter(s => s.completed).length, 0);
  const plateauByExerciseName = React.useMemo(() => {
    const unitLabel: WeightUnit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
    const alerts = detectLiftPlateaus(sessions, { unit: unitLabel });
    const out: Record<string, PlateauAlert> = {};
    for (const a of alerts) {
      out[a.exerciseName.toLowerCase().trim()] = a;
    }
    return out;
  }, [sessions, settings?.weightUnit]);

  const weeklyVolumeSummary = React.useMemo(
    () =>
      computeWeeklyVolumeLandmarks(sessions, {
        experienceLevel: settings?.trainingExperience || 'intermediate',
        customExercises,
        resolveFallbackMuscles: getExerciseMuscleGroups,
      }),
    [sessions, settings?.trainingExperience, customExercises],
  );

  const mesocycleProgress = React.useMemo(
    () => computeMesocycleProgress(program, sessions),
    [program, sessions],
  );
  const todayReadiness = React.useMemo(
    () => getTodayReadinessCheckin(readinessCheckins),
    [readinessCheckins],
  );
  const readinessPrescription = React.useMemo(
    () => evaluateReadinessPrescription(todayReadiness, mesocycleProgress),
    [todayReadiness, mesocycleProgress],
  );
  const proactiveFatigue = React.useMemo(
    () =>
      evaluateProactiveFatigue({
        sessions,
        readinessCheckins,
        volumeSummary: weeklyVolumeSummary,
        isDeloadWeek: Boolean(isDeloadDay || mesocycleProgress?.currentWeekSpec.isDeload),
        effortScale: settings?.effortScale || 'rpe',
      }),
    [
      sessions,
      readinessCheckins,
      weeklyVolumeSummary,
      isDeloadDay,
      mesocycleProgress,
      settings?.effortScale,
    ],
  );
  const totalVolume = exercises.reduce(
    (acc, ex) => {
      const mode = getExerciseTrackingMode(ex);
      return acc + ex.sets.reduce((sum, s) => sum + calculateSetWorkingVolume(s, mode), 0);
    },
    0,
  );
  const progressPercent = totalSets > 0 ? Math.round((completedSets / totalSets) * 100) : 0;

  return (
    <div className="flex h-[100dvh] w-full justify-center bg-transparent font-sans text-content overflow-x-hidden">
      <div className="relative flex h-full w-full max-w-[460px] flex-col bg-transparent sm:border-x sm:border-content/10 sm:shadow-2xl">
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
                <VoiceLogButton
                  defaultUnit={settings?.weightUnit === 'lbs' ? 'lbs' : 'kg'}
                  allowEffort={ui.showEffortColumn}
                  onCommand={handleVoiceCommand}
                />
                <button
                  type="button"
                  onClick={() => {
                    const activeEx = exercises.find((e) => expandedExercises[e.id]) ?? exercises[0];
                    startRestTimer(activeEx?.restTimerConfig || 90, activeEx?.name || 'Rest Timer');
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

        {ui.showReadinessAutoTune && todayReadiness && readinessPrescription && readinessPrescription.loadAdjustmentPct !== 0 && !readinessApplied && exercises.length > 0 && (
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
                setReadinessApplied(true);
                toast.success(`Scaled uncompleted loads (${readinessPrescription.loadAdjustmentPct > 0 ? '+' : ''}${readinessPrescription.loadAdjustmentPct}%)`);
              }}
              className="shrink-0 rounded-lg border border-amber-500/35 bg-amber-500/20 px-2.5 py-1 text-[10px] font-black uppercase text-amber-800 dark:text-amber-300 hover:bg-amber-500/30 transition-colors cursor-pointer"
            >
                Auto-Tune Sets
            </button>
          </div>
        )}

        {ui.showReadinessAutoTune &&
          !(todayReadiness && readinessPrescription && readinessPrescription.loadAdjustmentPct !== 0 && !readinessApplied) &&
          proactiveFatigue &&
          !fatigueApplied &&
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
                    setExercises((prev) =>
                      scaleExerciseSetsForReadiness(
                        prev,
                        proactiveFatigue.loadAdjustmentPct,
                        proactiveFatigue.setAdjustment,
                        settings,
                      ),
                    );
                    setFatigueApplied(true);
                    toast('Applied recovery trim', {
                      duration: 5000,
                      action: {
                        label: 'Undo',
                        onClick: () => {
                          setExercises(snapshot);
                          setFatigueApplied(false);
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
                  onClick={() => setFatigueApplied(true)}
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
                onClick={cycleGymEquipmentProfile}
                title="Switch active gym equipment profile"
                className="liquid-btn-glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold text-sky-700 dark:text-sky-300 cursor-pointer"
              >
                <Dumbbell size={12} />
                <span>Gear: {activeProfileMeta.shortLabel}</span>
              </button>
            </div>

            {equipmentMismatches.length > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-sky-500/35 bg-sky-500/12 px-3 py-2 text-xs">
                <p className="min-w-0 font-semibold text-sky-800 dark:text-sky-300 truncate">
                  {equipmentMismatches.length}{' '}
                  {equipmentMismatches.length === 1 ? 'lift exceeds' : 'lifts exceed'}{' '}
                  {activeProfileMeta.shortLabel}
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
                  isDeloadDay={isDeloadDay}
                  muscleReadinessMap={muscleReadinessMap}
                  mesocycleProgress={mesocycleProgress}
                  todayReadinessScore={todayReadiness?.score ?? null}
                  livePRMapsByExercise={livePRMapsByExercise}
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
            disabled={exercises.length === 0}
            onClick={() => setShowFinishConfirm(true)}
            className="w-full font-extrabold"
          >
            <CheckCircle2 size={18} />
            Finish Workout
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

      <RestTimerOverlay
        restTimer={restTimer}
        initialRestTimer={initialRestTimer}
        subtitle={restSubtitle}
        isPaused={isRestPaused}
        soundEnabled={Boolean(settings?.soundEnabled ?? true)}
        onTogglePause={handleToggleRestPause}
        onToggleSound={handleToggleRestSound}
        onSubtract15={() => {
          if (isRestPaused) {
            const nextRem = Math.max(1, (pausedRestRemaining ?? restTimer ?? 15) - 15);
            setPausedRestRemaining(nextRem);
            setRestTimer(nextRem);
            return;
          }
          if (restEndTime === null) return;
          const nextEnd = Math.max(Date.now() + 1000, restEndTime - 15000);
          const nextRemaining = Math.max(1, Math.ceil((nextEnd - Date.now()) / 1000));
          lastSpokenSecondRef.current = null;
          lastTickedSecondRef.current = null;
          setRestEndTime(nextEnd);
          setRestTimer(nextRemaining);
        }}
        onAdd15={() => {
          if (isRestPaused) {
            const nextRem = (pausedRestRemaining ?? restTimer ?? 0) + 15;
            setPausedRestRemaining(nextRem);
            setRestTimer(nextRem);
            setInitialRestTimer((prev) => (prev || 0) + 15);
            return;
          }
          const baseEnd = restEndTime ?? Date.now();
          const nextEnd = baseEnd + 15000;
          const nextRemaining = Math.max(1, Math.ceil((nextEnd - Date.now()) / 1000));
          lastSpokenSecondRef.current = null;
          lastTickedSecondRef.current = null;
          setRestEndTime(nextEnd);
          setRestTimer(nextRemaining);
          setInitialRestTimer((prev) => (prev || 0) + 15);
        }}
        onSelectPreset={(seconds) => startRestTimer(seconds, restSubtitle)}
        onSkip={() => {
          lastSpokenSecondRef.current = null;
          lastTickedSecondRef.current = null;
          setRestEndTime(null);
          setRestTimer(null);
          setInitialRestTimer(null);
          setIsRestPaused(false);
          setPausedRestRemaining(null);
        }}
      />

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
        onApplyWeight={
          plateCalcConfig.exerciseId
            ? (newWeight) => {
                const targetExId = plateCalcConfig.exerciseId;
                setExercises((prev) =>
                  prev.map((ex) => {
                    if (ex.id !== targetExId || ex.sets.length === 0) return ex;
                    const nextWorkingIdx = ex.sets.findIndex((s) => !s.completed && !isWarmupSet(s));
                    const nextIdx = nextWorkingIdx !== -1 ? nextWorkingIdx : ex.sets.findIndex((s) => !s.completed);
                    const idxToUpdate = nextIdx !== -1 ? nextIdx : ex.sets.length - 1;
                    return {
                      ...ex,
                      sets: ex.sets.map((s, idx) =>
                        idx === idxToUpdate ? { ...s, weight: newWeight } : s,
                      ),
                    };
                  }),
                );
              }
            : undefined
        }
        onClose={() => setPlateCalcConfig({ isOpen: false, weight: 0 })}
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
                    onClick={() => {
                      setShowFinishConfirm(false);
                      handleFinishWorkout();
                    }}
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
        isOpen={showRestartConfirm}
        title="Restart Workout"
        message="Clear all logged sets and timers for this session?"
        confirmText="Restart"
        isDestructive
        onCancel={() => setShowRestartConfirm(false)}
        onConfirm={() => {
          setShowRestartConfirm(false);
          const cacheKey = isFreestyle
            ? 'dragoriano_session_freestyle'
            : `dragoriano_session_${programId}_${dayId}`;
          localStorage.removeItem(cacheKey);
          setStartTime(Date.now());
          if (isFreestyle || !day) {
            setExercises((prev) =>
              prev.map((ex) => ({
                ...ex,
                sets: ex.sets.map((s) => ({ ...s, completed: false, rpe: undefined })),
              })),
            );
            toast.success('Workout restarted');
            return;
          }
          const isDeload = !!day.isDeloadDay;
          setIsDeloadDay(isDeload);
          const processedExercises = day.exercises.map((ex) => {
            const globalHistory = sessions
              .filter((s) =>
                s.exercisesSnapshot?.some(
                  (e) => e.name.toLowerCase().trim() === ex.name.toLowerCase().trim(),
                ),
              )
              .map((s) => {
                const matchingEx = s.exercisesSnapshot.find(
                  (e) => e.name.toLowerCase().trim() === ex.name.toLowerCase().trim(),
                );
                return {
                  sessionId: s.id,
                  date: s.date,
                  sets: matchingEx?.sets || [],
                };
              })
              .sort((a, b) => a.date - b.date);
            const exWithHistory = { ...ex, history: globalHistory };
            return {
              ...exWithHistory,
              sets: computeSmartSets(exWithHistory, isDeload, settings, {
                mesocycle: mesocycleProgress,
                muscleReadiness: muscleReadinessMap[ex.id] ?? null,
                todayReadinessScore: todayReadiness?.score ?? null,
              }),
            };
          });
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
            pendingFormReviewIdsRef.current = [
              ...pendingFormReviewIdsRef.current.filter((id) => id !== review.id),
              review.id,
            ];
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
            pendingFormReviewIdsRef.current = [
              ...pendingFormReviewIdsRef.current.filter((id) => id !== review.id),
              review.id,
            ];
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
            pendingFormReviewIdsRef.current = pendingFormReviewIdsRef.current.filter(
              (pid) => pid !== id,
            );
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
          <button className="liquid-btn-primary w-full rounded-2xl py-3.5 font-bold active:scale-95 transition-transform cursor-pointer" onClick={() => { setShowOverloadWarning(false); finishAndNavigate(pendingSessionId.current || undefined); }}>Understood, Finish</button>
        </div>
      </div>}
      </div>
    </div>
  );
}
