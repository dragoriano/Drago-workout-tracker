import React from 'react';
import {
  AlignLeft,
  ArrowRightLeft,
  BookOpen,
  Calculator,
  Camera,
  ChevronDown,
  ChevronUp,
  Flame,
  GripVertical,
  Link,
  MoreHorizontal,
  Play,
  Plus,
  Square,
  Timer,
  Trash2,
  TrendingUp,
  Trophy,
  Unlink,
  X,
  Youtube,
  ShieldAlert,
} from 'lucide-react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'framer-motion';
import { EXERCISE_DATABASE } from '../../../data/exercises';
import { mergeExerciseCatalog } from '../../../utils/customExercises';
import {
  evaluateExerciseJointRisk,
  pickJointSafeSwaps,
} from '../../../utils/jointGuard';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../components/ui/DropdownMenu';
import { getExerciseTutorialUrl } from '../../../utils/tutorialLinks';
import type {
  AppSettings,
  EffortScale,
  Exercise,
  ExerciseTrackingMode,
  GymProfile,
  Set,
} from '../../../types';
import { cn } from '../../../utils/cn';
import {
  EXERCISE_TRACKING_MODES,
  formatDurationCompact,
  formatSetSummary,
  getExerciseTrackingMode,
  stepSetDuration,
  supportsEstimated1RM,
} from '../../../utils/exerciseModes';
import {
  getBestSet1RM,
  getSetType,
  isWarmupSet,
  type WeightUnit,
} from '../../../utils/strength';
import {
  getSupersetRoundProgress,
  type SupersetMeta,
} from '../../../utils/supersets';
import {
  classifyExerciseLoadSource,
  hasExplicitGymInventory,
  resolveActiveGym,
  snapWeightToGym,
  stepWeightInGym,
} from '../../../utils/gymInventory';
import {
  REST_TIMER_PRESETS,
  stepSetReps,
} from '../../../utils/warmupGenerator';
import { usesGymSpecificLoads } from '../../../utils/workoutHistory';
import {
  coachHistory,
  evaluateExerciseCoach,
  evaluateLiveSetAutoregulation,
  roundSmartLoad,
} from '../../../utils/workoutCoach';
import type { MesocycleProgressSummary } from '../../../utils/mesocycle';
import {
  computeExerciseHistoricalBenchmarks,
  computeRepsToBeatPR,
  getExerciseLivePRSetMap,
} from '../../../utils/liveSessionPR';
import type { PlateauAlert } from '../../../utils/coachingInsights';
import { playCountdownTick, playRestFinishChime, triggerHaptic } from '../../../utils/workoutAudio';
import { getUiVisibility } from '../../../utils/uiMode';
import type { MuscleRecoveryStatus } from '../../../utils/muscleRecovery';
import { parseTempoCode, TEMPO_PRESETS } from '../../../utils/tempoCoach';

import { ExerciseCoachBanner } from './ExerciseCoachBanner';
import { ExerciseHistoryPeek } from './ExerciseHistoryPeek';
import { ExerciseSetRow } from './ExerciseSetRow';

const NO_FLAGGED_JOINTS: NonNullable<AppSettings['flaggedJoints']> = [];
const DAY_MS = 24 * 60 * 60 * 1000;

export interface WorkoutBlockData {
  id: string;
  exercises: Exercise[];
}

interface QuickAdjustTarget {
  set: Set;
  label: string;
}

function getQuickAdjustTarget(sets: Set[]): QuickAdjustTarget | null {
  let workingOrdinal = 0;
  let lastWorkingOrdinal = 0;

  for (const s of sets) {
    if (isWarmupSet(s)) continue;
    workingOrdinal++;
    lastWorkingOrdinal = workingOrdinal;
    if (!s.completed) {
      const st = getSetType(s);
      const label =
        st === 'drop'
          ? `Set ${workingOrdinal} (D)`
          : st === 'failure'
            ? `Set ${workingOrdinal} (F)`
            : `Set ${workingOrdinal}`;
      return { set: s, label };
    }
  }

  if (sets.length === 0) return null;

  const fallback = sets[sets.length - 1];
  if (isWarmupSet(fallback)) {
    return { set: fallback, label: 'Warmup' };
  }
  const st = getSetType(fallback);
  const label =
    st === 'drop'
      ? `Set ${lastWorkingOrdinal} (D)`
      : st === 'failure'
        ? `Set ${lastWorkingOrdinal} (F)`
        : `Set ${lastWorkingOrdinal}`;
  return { set: fallback, label };
}

interface ExerciseItemProps {
  key?: React.Key;
  exercise: Exercise;
  index: number;
  isExpanded: boolean;
  onToggle: (id: string) => void;
  onSetToggle: (exId: string, setId: string) => void;
  onSetUpdate: (exId: string, setId: string, field: keyof Set, value: Set[keyof Set]) => void;
  onApplySetsWeight?: (exId: string, setIds: string[], weight: number) => void;
  onSetDelete: (exId: string, setId: string) => void;
  onSetAdd: (exId: string) => void;
  onUpdateRestTimer: (exId: string, seconds: number) => void;
  onUpdateTrackingMode: (exId: string, mode: ExerciseTrackingMode) => void;
  onUpdateTempo?: (exId: string, tempo: string | undefined) => void;
  onGenerateWarmup: (exId: string) => void;
  onOpenNotes: (e: React.MouseEvent, ex: Exercise) => void;
  onOpenTechnique?: (e: React.MouseEvent, ex: Exercise) => void;
  onOpenSwap: (e: React.MouseEvent, ex: Exercise) => void;
  onOpenChart: (e: React.MouseEvent, ex: Exercise) => void;
  onOpenPlateCalc: (e: React.MouseEvent, ex: Exercise) => void;
  onOpenFormCam?: (e: React.MouseEvent, ex: Exercise) => void;
  onOpenFormReview?: (reviewId: string, ex: Exercise) => void;
  onToggleSuperset: (index: number) => void;
  isSupersettedWithNext: boolean;
  isSupersettedWithPrev: boolean;
  supersetMeta?: SupersetMeta | null;
  isSupersetNextUp?: boolean;
  settings: AppSettings | null;
  activeGym?: GymProfile;
  isDeloadDay?: boolean;
  muscleReadiness?: MuscleRecoveryStatus | null;
  mesocycleProgress?: MesocycleProgressSummary | null;
  todayReadinessScore?: number | null;
  plateauAlert?: PlateauAlert | null;
  onApplyPlateauAction?: (exId: string, action: 'micro_deload' | 'rep_shift') => void;
  onQuickSwapExercise?: (
    targetExercise: Exercise,
    newName: string,
    newMuscleGroups?: string[],
    primary?: string,
    secondary?: string[],
  ) => void;
  onRemoveExercise?: (exId: string) => void;
  dragControls?: ReturnType<typeof useDragControls>;
}

export const DraggableExerciseItem = React.memo(function DraggableExerciseItem({
  exercise,
  index,
  isExpanded,
  onToggle,
  onSetToggle,
  onSetUpdate,
  onApplySetsWeight,
  onSetDelete,
  onSetAdd,
  onUpdateRestTimer,
  onUpdateTrackingMode,
  onUpdateTempo,
  onGenerateWarmup,
  onOpenNotes,
  onOpenTechnique,
  onOpenSwap,
  onOpenChart,
  onOpenPlateCalc,
  onOpenFormCam,
  onOpenFormReview,
  onToggleSuperset,
  isSupersettedWithNext,
  supersetMeta,
  isSupersetNextUp,
  settings,
  activeGym,
  isDeloadDay,
  muscleReadiness,
  mesocycleProgress,
  todayReadinessScore,
  plateauAlert,
  onApplyPlateauAction,
  onQuickSwapExercise,
  onRemoveExercise,
  dragControls,
}: ExerciseItemProps) {
  const unit: WeightUnit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
  const flaggedJoints = settings?.flaggedJoints ?? NO_FLAGGED_JOINTS;
  const jointRisk = React.useMemo(
    () => evaluateExerciseJointRisk(exercise.name, flaggedJoints),
    [exercise.name, flaggedJoints],
  );
  const jointSafeSwaps = React.useMemo(() => {
    if (!jointRisk) return [];
    const catalog = mergeExerciseCatalog(EXERCISE_DATABASE, []);
    return pickJointSafeSwaps(exercise.name, exercise.primaryMuscle, flaggedJoints, catalog, 2);
  }, [jointRisk, exercise.name, exercise.primaryMuscle, flaggedJoints]);
  const mode = getExerciseTrackingMode(exercise);
  const ui = getUiVisibility(settings);
  const completedExSets = React.useMemo(
    () => exercise.sets.filter((s) => s.completed).length,
    [exercise.sets],
  );
  const totalExSets = exercise.sets.length;
  const workingSets = React.useMemo(() => exercise.sets.filter((s) => !isWarmupSet(s)), [exercise.sets]);
  const completedWorkingSets = workingSets.filter((s) => s.completed).length;
  const warmupCount = totalExSets - workingSets.length;
  const displaySetsDone = workingSets.length > 0 ? completedWorkingSets : completedExSets;
  const displaySetsTotal = workingSets.length > 0 ? workingSets.length : totalExSets;
  const best1RM = React.useMemo(
    () => supportsEstimated1RM(mode) ? getBestSet1RM(exercise.sets, true) : null,
    [mode, exercise.sets],
  );
  const resolvedGym = React.useMemo(() => activeGym ?? resolveActiveGym(settings), [activeGym, settings]);
  const effortScale: EffortScale = settings?.effortScale || 'rpe';
  const coachSnapshotKey = `${exercise.id}:${exercise.name}:${mode}:${exercise.history.length}:${resolvedGym.id}`;
  const coachSetsSnapshotRef = React.useRef<{ key: string; sets: Set[] }>({
    key: coachSnapshotKey,
    sets: exercise.sets,
  });
  if (coachSetsSnapshotRef.current.key !== coachSnapshotKey) {
    coachSetsSnapshotRef.current = { key: coachSnapshotKey, sets: exercise.sets };
  }
  const baselineSets = coachSetsSnapshotRef.current.sets;
  const coachBaseExercise = React.useMemo(
    () => ({ ...exercise, sets: baselineSets }),
    [baselineSets, exercise.id, exercise.name, exercise.equipment, exercise.history, exercise.trackingMode, exercise.generatedTimedTarget],
  );
  // Keep all sessions on the coach input so it can detect templates from another gym.
  const previewExercise = React.useMemo(() => usesGymSpecificLoads(coachBaseExercise)
    ? { ...coachBaseExercise, history: coachHistory(coachBaseExercise, settings) }
    : coachBaseExercise, [coachBaseExercise, settings]);
  const lastSessionDate = previewExercise.history.at(-1)?.date;
  // The coach measures elapsed time in whole days from the last session.
  const coachNow = lastSessionDate === undefined
    ? 0
    : lastSessionDate + Math.floor((Date.now() - lastSessionDate) / DAY_MS) * DAY_MS;
  const coach = React.useMemo(
    () => isExpanded ? evaluateExerciseCoach(coachBaseExercise, !!isDeloadDay, settings, {
      mesocycle: mesocycleProgress,
      muscleReadiness,
      todayReadinessScore,
      now: coachNow,
      previewGenerated: true,
    }) : null,
    [coachBaseExercise, isExpanded, isDeloadDay, settings, mesocycleProgress, muscleReadiness, todayReadinessScore, coachNow],
  );
  const liveNudge = React.useMemo(
    () => isExpanded && ui.showLiveAutoregulation ? evaluateLiveSetAutoregulation(exercise, settings) : null,
    [exercise, settings, isExpanded, ui.showLiveAutoregulation],
  );
  const [dismissedNudgeKey, setDismissedNudgeKey] = React.useState<string | null>(null);
  const [plateauDismissed, setPlateauDismissed] = React.useState(false);
  const activeNudgeKey = liveNudge
    ? `${liveNudge.nextSetId}:${liveNudge.direction}:${liveNudge.suggestedWeight}`
    : null;
  const showLiveNudge = Boolean(liveNudge && activeNudgeKey !== dismissedNudgeKey);
  const quickTarget = React.useMemo(() => getQuickAdjustTarget(exercise.sets), [exercise.sets]);
  const equipment = mode === 'timed' || mode === 'bodyweight_reps'
    ? 'Bodyweight'
    : exercise.equipment ?? (mode === 'assisted_reps' ? 'Machine' : undefined);
  const firstCoachTarget = workingSets.find((set) => getSetType(set) === 'working')?.coachTarget;
  const currentRecommendationMatches = !coach?.profile || !firstCoachTarget ||
    (Math.abs(firstCoachTarget.weight - coach.targetWeight) < 1e-6 && firstCoachTarget.reps === coach.targetReps);
  const coachTargetsToRestore = mode === 'weight_reps' && settings?.smartSuggestions &&
    currentRecommendationMatches && (coach?.status === 'maintain' || coach?.status === 'overload' || coach?.status === 'retry')
    ? workingSets.flatMap((set) => {
        const target = set.coachTarget;
        if (set.completed || getSetType(set) !== 'working' || !target ||
          !Number.isFinite(target.weight) || target.weight <= 0 ||
          !Number.isInteger(target.reps) || target.reps <= 0 ||
          (set.weight === target.weight && set.reps === target.reps)) {
          return [];
        }

        const canLoad = hasExplicitGymInventory(settings)
          ? snapWeightToGym(target.weight, exercise.name, resolvedGym, unit, { explicitEquipment: equipment }).exact
          : Math.abs(roundSmartLoad(target.weight, exercise.name, settings, 'nearest', equipment) - target.weight) < 1e-6;
        return canLoad ? [{ set, target }] : [];
      })
    : [];
  const source = classifyExerciseLoadSource(exercise.name, equipment);
  const currentLoad = quickTarget?.set.weight ?? 0;
  const hasQuickTarget = quickTarget !== null;
  const [nextDown, nextUp] = React.useMemo(() => {
    if (!isExpanded || !hasQuickTarget) return [0, 0];
    return [
      stepWeightInGym(currentLoad, -1, exercise.name, resolvedGym, unit, equipment),
      stepWeightInGym(currentLoad, 1, exercise.name, resolvedGym, unit, equipment),
    ];
  }, [isExpanded, hasQuickTarget, currentLoad, exercise.name, resolvedGym, unit, equipment]);
  const downDelta = Math.round((currentLoad - nextDown) * 1000) / 1000;
  const upDelta = Math.round((nextUp - currentLoad) * 1000) / 1000;
  const atMax = upDelta <= 0;
  const firstWorkingWeight = workingSets[0]?.weight ?? 0;
  const canGenerateWarmup =
    (mode === 'weight_reps' || mode === 'bodyweight_reps') &&
    Number.isFinite(firstWorkingWeight) &&
    firstWorkingWeight > 0;
  const showPlateCalculator = mode === 'weight_reps' && (source === 'barbell' || source === 'plate_loaded_machine');
  const needsBenchmarks = isExpanded || completedWorkingSets > 0;
  const benchmarks = React.useMemo(
    () => needsBenchmarks ? computeExerciseHistoricalBenchmarks(coachBaseExercise) : null,
    [needsBenchmarks, coachBaseExercise],
  );
  const previewBenchmarks = React.useMemo(() => benchmarks && previewExercise !== coachBaseExercise
    ? computeExerciseHistoricalBenchmarks(previewExercise) : benchmarks,
    [benchmarks, previewExercise, coachBaseExercise]);
  const repsToPR =
    mode === 'weight_reps' && benchmarks && quickTarget && !quickTarget.set.completed
      ? computeRepsToBeatPR(quickTarget.set.weight, benchmarks.best1RM, best1RM?.e1rm ?? 0)
      : null;
  const livePRSetMap = React.useMemo(
    () => benchmarks && getExerciseLivePRSetMap(exercise, unit, benchmarks),
    [exercise, unit, benchmarks],
  );
  const hasLivePR = Boolean(livePRSetMap?.size);

  const [showRestPresets, setShowRestPresets] = React.useState(false);
  const [showTempoPicker, setShowTempoPicker] = React.useState(false);
  const [tempoMetronomeRunning, setTempoMetronomeRunning] = React.useState(false);
  const [tempoPhaseLabel, setTempoPhaseLabel] = React.useState<string>('');
  const [showHistoryPeek, setShowHistoryPeek] = React.useState(false);
  const [isPressing, setIsPressing] = React.useState(false);
  const pressTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const parsedTempo = React.useMemo(() => parseTempoCode(exercise.tempo), [exercise.tempo]);

  React.useEffect(() => {
    if (!tempoMetronomeRunning || !parsedTempo) {
      setTempoPhaseLabel('');
      return;
    }
    const phases: Array<{ label: string; sec: number }> = [
      { label: 'Lower', sec: Math.max(1, parsedTempo.eccentricSec) },
      ...(parsedTempo.bottomPauseSec > 0 ? [{ label: 'Pause', sec: parsedTempo.bottomPauseSec }] : []),
      { label: 'Lift', sec: Math.max(1, parsedTempo.concentricSec) },
    ];
    let pIdx = 0;
    let secInPhase = 0;
    setTempoPhaseLabel(`${phases[0].label} (1/${phases[0].sec})`);
    playCountdownTick(3, Boolean(settings?.soundEnabled ?? true));

    const timer = window.setInterval(() => {
      secInPhase++;
      if (secInPhase >= phases[pIdx].sec) {
        pIdx = (pIdx + 1) % phases.length;
        secInPhase = 0;
        playCountdownTick(pIdx === 0 ? 3 : 2, Boolean(settings?.soundEnabled ?? true));
      } else {
        playCountdownTick(1, Boolean(settings?.soundEnabled ?? true));
      }
      setTempoPhaseLabel(`${phases[pIdx].label} (${secInPhase + 1}/${phases[pIdx].sec})`);
    }, 1000);

    return () => window.clearInterval(timer);
  }, [tempoMetronomeRunning, parsedTempo, settings?.soundEnabled]);

  // Live stopwatch for timed exercises
  const [isHolding, setIsHolding] = React.useState(false);
  const [holdElapsed, setHoldElapsed] = React.useState(0);
  const holdStartRef = React.useRef<number | null>(null);
  const targetCueFiredRef = React.useRef(false);

  React.useEffect(() => {
    if (!isHolding || holdStartRef.current === null) return;
    const targetSec = quickTarget?.set.duration ?? 45;
    const interval = setInterval(() => {
      if (holdStartRef.current === null) return;
      const elapsed = Math.floor((Date.now() - holdStartRef.current) / 1000);
      setHoldElapsed(elapsed);
      if (
        targetSec > 0 &&
        elapsed >= targetSec &&
        !targetCueFiredRef.current
      ) {
        targetCueFiredRef.current = true;
        playRestFinishChime(Boolean(settings?.soundEnabled));
        triggerHaptic('rest_done', Boolean(settings?.vibrateOnComplete));
      }
    }, 200);
    return () => clearInterval(interval);
  }, [isHolding, quickTarget?.set.duration, settings?.soundEnabled, settings?.vibrateOnComplete]);

  const handleStartHold = () => {
    holdStartRef.current = Date.now();
    targetCueFiredRef.current = false;
    setHoldElapsed(0);
    setIsHolding(true);
  };

  const handleStopAndLogHold = () => {
    const logged = Math.max(1, holdElapsed);
    setIsHolding(false);
    holdStartRef.current = null;
    if (quickTarget) {
      onSetUpdate(exercise.id, quickTarget.set.id, 'duration', logged);
      if (!quickTarget.set.completed) {
        onSetToggle(exercise.id, quickTarget.set.id);
      }
    }
    setHoldElapsed(0);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!dragControls) return;
    setIsPressing(true);
    pressTimer.current = setTimeout(() => {
      if (window.navigator.vibrate) {
        try {
          window.navigator.vibrate(40);
        } catch {}
      }
      dragControls.start(e);
      setIsPressing(false);
    }, 400);
  };

  const clearTimer = () => {
    if (pressTimer.current) {
      clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
    setIsPressing(false);
  };

  const weightColLabel =
    mode === 'assisted_reps'
      ? `-${unit}`
      : mode === 'bodyweight_reps'
        ? `+${unit}`
        : mode === 'timed'
          ? 'Load'
          : unit;

  const repsColLabel = mode === 'timed' ? 'Sec' : 'Reps';

  return (
    <div id={`exercise-card-${exercise.id}`} className="relative w-full min-w-0">
      {isSupersettedWithNext && (
        <div className="absolute left-[34px] top-[60px] bottom-[-16px] w-[2px] bg-amber-500 z-[5]" />
      )}
      <div
        className={cn(
          'liquid-glass rounded-3xl overflow-hidden transition-all duration-200 relative z-[6] w-full',
          supersetMeta
            ? 'border-amber-500/35 bg-amber-500/8'
            : '',
          isSupersetNextUp && 'ring-2 ring-amber-400/75 border-amber-500/60 bg-amber-500/10',
          isPressing && 'scale-[0.98] opacity-80',
        )}
      >
        <div className="flex p-4 cursor-pointer select-none" onClick={() => onToggle(exercise.id)}>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div
                    className={cn(
                      'flex h-7 min-w-7 px-1 shrink-0 items-center justify-center rounded-lg font-bold text-xs',
                      supersetMeta
                        ? 'bg-amber-500/20 text-amber-500'
                        : 'bg-primary-500/20 text-primary-400',
                    )}
                  >
                    {supersetMeta ? supersetMeta.label : index + 1}
                  </div>
                  <h2 className="text-sm font-bold text-content leading-tight">{exercise.name}</h2>
                  {jointRisk && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/18 border border-amber-500/35 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-800 dark:text-amber-300">
                      <ShieldAlert size={9} />
                      {jointRisk.label}
                    </span>
                  )}
                  {supersetMeta && (
                    <span className="text-[9px] bg-amber-500/20 text-amber-500 px-1.5 py-0.5 rounded uppercase font-black tracking-tighter">
                      {supersetMeta.kindLabel}
                    </span>
                  )}
                  {mode !== 'weight_reps' && (
                    <span
                      className={cn(
                        'text-[9px] px-1.5 py-0.5 rounded uppercase font-black tracking-wider',
                        mode === 'bodyweight_reps'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : mode === 'assisted_reps'
                            ? 'bg-sky-500/15 text-sky-400'
                            : 'bg-amber-500/15 text-amber-400',
                      )}
                    >
                      {mode === 'bodyweight_reps'
                        ? 'BW'
                        : mode === 'assisted_reps'
                          ? 'Assist'
                          : 'Timed'}
                    </span>
                  )}
                </div>

                {(exercise.primaryMuscle ||
                  (exercise.secondaryMuscles && exercise.secondaryMuscles.length > 0) ||
                  muscleReadiness?.readiness === 'fatigued') && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                    {exercise.primaryMuscle && (
                      <span className="text-[10px] text-primary-400/80 font-bold uppercase tracking-wider">
                        {exercise.primaryMuscle}
                      </span>
                    )}
                    {exercise.secondaryMuscles &&
                      exercise.secondaryMuscles.slice(0, 1).map((m) => (
                        <span key={m} className="text-[10px] text-muted font-bold uppercase tracking-wider">
                          · {m}
                        </span>
                      ))}
                    {muscleReadiness?.readiness === 'fatigued' && (
                      <span className="rounded bg-red-500/15 border border-red-500/30 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-red-400">
                        Fatigued · {muscleReadiness.recoveryPercent}%
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 mt-1 shrink-0">
                <div
                  className={cn(
                    'p-1.5 text-muted/30 hover:text-content active:scale-95 transition-all cursor-grab active:cursor-grabbing touch-none',
                    isPressing && 'text-primary-400 scale-125',
                  )}
                  onPointerDown={handlePointerDown}
                  onPointerUp={clearTimer}
                  onPointerLeave={clearTimer}
                  onPointerCancel={clearTimer}
                >
                  <GripVertical size={20} />
                </div>
                <div className="text-muted">
                  {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </div>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-content/5 pt-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                <p className="text-[10px] text-muted font-bold uppercase tracking-widest flex items-center gap-1.5">
                  <span>
                    {ui.showSetTypeTagging
                      ? `${displaySetsDone}/${displaySetsTotal}`
                      : `${completedExSets}/${totalExSets}`}{' '}
                    Sets
                  </span>
                  {ui.showSetTypeTagging && warmupCount > 0 && (
                    <span className="rounded bg-sky-500/15 px-1 py-0.5 text-[9px] font-black text-sky-400">
                      +{warmupCount}W
                    </span>
                  )}
                </p>
                {ui.showEstimated1RMPill && best1RM && (
                  <span className="rounded-md bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400 tabular-nums">
                    e1RM {best1RM.e1rm}
                    {unit}
                  </span>
                )}
                {hasLivePR && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-black text-amber-700 dark:text-amber-400">
                    <Trophy size={10} />
                    <span>PR</span>
                  </span>
                )}
                {exercise.history && exercise.history.length > 0 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenChart(e, exercise);
                    }}
                    className="text-primary-400/60 hover:text-primary-400 transition-colors p-1"
                  >
                    <TrendingUp size={14} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                {onOpenFormCam && (
                  <button
                    type="button"
                    className="rounded-lg p-1.5 text-muted hover:bg-elevated hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                    onClick={(e) => onOpenFormCam(e, exercise)}
                    title="Camera Form Analysis"
                    aria-label="Open Form Cam"
                  >
                    <Camera size={16} />
                  </button>
                )}

                {showPlateCalculator && (
                  <button
                    type="button"
                    className="rounded-lg p-1.5 text-muted hover:bg-elevated hover:text-primary-400 transition-colors cursor-pointer"
                    onClick={(e) => onOpenPlateCalc(e, exercise)}
                    title="Plate Calculator"
                    aria-label="Plate Calculator"
                  >
                    <Calculator size={16} />
                  </button>
                )}

                <button
                  type="button"
                  className={cn(
                    'rounded-lg p-1.5 transition-colors cursor-pointer',
                    exercise.notes ? 'text-primary-400 hover:bg-elevated' : 'text-muted hover:bg-elevated hover:text-content',
                  )}
                  onClick={(e) => onOpenNotes(e, exercise)}
                  title="Exercise Notes"
                  aria-label="Exercise Notes"
                >
                  <AlignLeft size={16} />
                </button>

                <a
                  href={getExerciseTutorialUrl(exercise.name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Watch Tutorial on YouTube"
                  aria-label={`Watch ${exercise.name} tutorial on YouTube`}
                  className="rounded-lg p-1.5 text-red-600/75 dark:text-red-400/80 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-300 transition-colors cursor-pointer"
                >
                  <Youtube size={16} />
                </a>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="rounded-lg p-1.5 text-muted hover:bg-elevated hover:text-content transition-colors cursor-pointer"
                      aria-label="More exercise actions"
                    >
                      <MoreHorizontal size={17} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {onOpenTechnique && (
                      <DropdownMenuItem onClick={(e) => onOpenTechnique(e as unknown as React.MouseEvent, exercise)}>
                        <BookOpen size={14} className="text-sky-600 dark:text-sky-400" />
                        <span>Form &amp; Cues</span>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={(e) => onOpenSwap(e as unknown as React.MouseEvent, exercise)}>
                      <ArrowRightLeft size={14} className="text-muted" />
                      <span>Swap Exercise</span>
                    </DropdownMenuItem>
                    {exercise.history && exercise.history.length > 0 && (
                      <DropdownMenuItem onClick={(e) => onOpenChart(e as unknown as React.MouseEvent, exercise)}>
                        <TrendingUp size={14} className="text-primary-400" />
                        <span>Progress Chart</span>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      onClick={() =>
                        window.open(
                          getExerciseTutorialUrl(exercise.name),
                          '_blank',
                          'noopener,noreferrer',
                        )
                      }
                    >
                      <Youtube size={14} className="text-red-600 dark:text-red-400" />
                      <span>Watch Tutorial</span>
                    </DropdownMenuItem>
                    {index > 0 && (ui.showSupersetControls || Boolean(supersetMeta)) && (
                      <DropdownMenuItem onClick={() => onToggleSuperset(index)}>
                        {supersetMeta ? (
                          <>
                            <Unlink size={14} className="text-amber-400" />
                            <span>Unlink Superset</span>
                          </>
                        ) : (
                          <>
                            <Link size={14} className="text-muted" />
                            <span>Link Superset Above</span>
                          </>
                        )}
                      </DropdownMenuItem>
                    )}
                    {onRemoveExercise && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          destructive
                          onClick={() => onRemoveExercise(exercise.id)}
                        >
                          <Trash2 size={14} />
                          <span>Remove Exercise</span>
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>
        </div>

        <AnimatePresence>
          {isExpanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="px-4 pb-4"
            >
              {jointRisk && (
                <div className="mb-3 rounded-2xl border border-amber-500/35 bg-amber-500/12 p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                        <ShieldAlert size={13} />
                        <span>{jointRisk.label} Active</span>
                      </p>
                      <p className="mt-0.5 text-xs text-muted leading-snug">{jointRisk.reason}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onQuickSwapExercise &&
                      jointSafeSwaps.map((safe) => (
                        <button
                          key={safe.name}
                          type="button"
                          onClick={() =>
                            onQuickSwapExercise(
                              exercise,
                              safe.name,
                              safe.muscleGroups,
                              safe.primaryMuscle,
                              safe.secondaryMuscles,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                        >
                          <ArrowRightLeft size={11} />
                          <span>Swap → {safe.name}</span>
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={(e) => onOpenSwap(e, exercise)}
                      className="rounded-xl border border-content/15 bg-surface/70 px-2.5 py-1 text-[11px] font-bold text-content hover:border-amber-500/40 cursor-pointer"
                    >
                      All Safe Swaps
                    </button>
                  </div>
                </div>
              )}

              {/* Tracking Mode Selector */}
              {ui.showTrackingModeSelector && (
                <div className="mb-3 flex items-center gap-1 rounded-xl bg-page/60 border border-content/10 p-1">
                  {EXERCISE_TRACKING_MODES.map((opt) => {
                    const active = mode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onUpdateTrackingMode(exercise.id, opt.value)}
                        className={cn(
                          'flex-1 rounded-lg py-1 text-[10px] font-bold transition-all',
                          active
                            ? 'bg-primary-500 text-white shadow-sm'
                            : 'text-muted hover:text-content',
                        )}
                        title={opt.description}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Tempo Prescription & Audio Metronome (Pro UI) */}
              {onUpdateTempo && (ui.showEffortColumn || Boolean(parsedTempo)) && (
                <div className="mb-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowTempoPicker((prev) => !prev)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer',
                        parsedTempo
                          ? 'border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300'
                          : 'border-content/10 bg-page/30 text-muted hover:text-content',
                      )}
                    >
                      <Timer size={12} />
                      <span>{parsedTempo ? `Tempo: ${parsedTempo.code}` : '+ Tempo Cue'}</span>
                    </button>

                    {parsedTempo && (
                      <button
                        type="button"
                        onClick={() => setTempoMetronomeRunning((r) => !r)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer',
                          tempoMetronomeRunning
                            ? 'border-emerald-500/45 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : 'border-content/10 bg-surface text-muted hover:text-content',
                        )}
                      >
                        {tempoMetronomeRunning ? <Square size={10} /> : <Play size={10} />}
                        <span>{tempoMetronomeRunning ? tempoPhaseLabel || 'Running' : 'Metronome'}</span>
                      </button>
                    )}
                  </div>

                  {showTempoPicker && (
                    <div className="flex flex-wrap gap-1.5 rounded-xl border border-content/10 bg-page/30 p-2">
                      {TEMPO_PRESETS.map((preset) => {
                        const active = parsedTempo?.code === preset.code;
                        return (
                          <button
                            key={preset.code}
                            type="button"
                            onClick={() => {
                              onUpdateTempo(exercise.id, preset.code);
                              setShowTempoPicker(false);
                            }}
                            className={cn(
                              'rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors cursor-pointer',
                              active
                                ? 'border-sky-500/45 bg-sky-500/20 text-sky-800 dark:text-sky-300'
                                : 'border-content/10 bg-surface/60 text-muted hover:text-content',
                            )}
                          >
                            {preset.label} ({preset.code})
                          </button>
                        );
                      })}
                      {parsedTempo && (
                        <button
                          type="button"
                          onClick={() => {
                            setTempoMetronomeRunning(false);
                            onUpdateTempo(exercise.id, undefined);
                            setShowTempoPicker(false);
                          }}
                          className="rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1 text-[10px] font-bold text-red-600 dark:text-red-400 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {previewBenchmarks && (
                <ExerciseHistoryPeek
                  exercise={previewExercise}
                  benchmarks={previewBenchmarks}
                  mode={mode}
                  unit={unit}
                  effortScale={effortScale}
                  showEffortColumn={ui.showEffortColumn}
                  showHistoryPeekExpand={ui.showHistoryPeekExpand}
                  showHistoryPeek={showHistoryPeek}
                  setShowHistoryPeek={setShowHistoryPeek}
                />
              )}

              {coach && (
                <ExerciseCoachBanner
                  coach={coach}
                  mode={mode}
                  unit={unit}
                  onRestoreTarget={coachTargetsToRestore.length > 0 ? () => {
                    for (const { set, target } of coachTargetsToRestore) {
                      if (set.weight !== target.weight) onSetUpdate(exercise.id, set.id, 'weight', target.weight);
                      if (set.reps !== target.reps) onSetUpdate(exercise.id, set.id, 'reps', target.reps);
                    }
                  } : undefined}
                />
              )}

              {ui.showLiveAutoregulation && showLiveNudge && liveNudge && (
                <div
                  role="status"
                  className={cn(
                    'mb-4 rounded-xl border p-3 flex items-center justify-between gap-2.5 w-full min-w-0',
                    liveNudge.direction === 'bump'
                      ? 'bg-emerald-500/10 border-emerald-500/30'
                      : 'bg-amber-500/12 border-amber-500/30',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        'text-[10px] font-black uppercase tracking-wider',
                        liveNudge.direction === 'bump'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-800 dark:text-amber-300',
                      )}
                    >
                      {liveNudge.kind === 'backoff'
                        ? 'Top Set Logged · Back-Off Calibration'
                        : 'Live Autoregulation · Next Working Set'}
                    </p>
                    <p className="text-xs font-semibold text-content leading-snug mt-0.5">
                      {liveNudge.reason}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        onSetUpdate(exercise.id, liveNudge.nextSetId, 'weight', liveNudge.suggestedWeight);
                        setDismissedNudgeKey(activeNudgeKey);
                      }}
                      className={cn(
                        'rounded-lg px-2.5 py-1.5 text-xs font-black whitespace-nowrap active:scale-95 transition-transform cursor-pointer',
                        liveNudge.direction === 'bump'
                          ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                          : 'bg-amber-500 text-zinc-950 hover:bg-amber-400',
                      )}
                    >
                      Apply {liveNudge.suggestedWeight}{unit}
                    </button>
                    {onApplySetsWeight && liveNudge.remainingPendingSetIds.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          onApplySetsWeight(
                            exercise.id,
                            liveNudge.remainingPendingSetIds,
                            liveNudge.suggestedWeight,
                          );
                          setDismissedNudgeKey(activeNudgeKey);
                        }}
                        title={`Apply ${liveNudge.suggestedWeight}${unit} to all ${liveNudge.remainingPendingSetIds.length} remaining sets`}
                        className="rounded-lg border border-content/20 bg-surface/80 px-2 py-1.5 text-[11px] font-bold text-content hover:bg-content/10 whitespace-nowrap active:scale-95 transition-transform cursor-pointer"
                      >
                        All ({liveNudge.remainingPendingSetIds.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDismissedNudgeKey(activeNudgeKey)}
                      aria-label="Dismiss autoregulation suggestion"
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:text-content hover:bg-content/10 transition-colors cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              )}

              {ui.showLiveAutoregulation && settings?.smartSuggestions && plateauAlert && !plateauDismissed &&
                !coach?.plateau && mode === 'weight_reps' && !isDeloadDay && coach?.status === 'maintain' &&
                !previewExercise.history.at(-1)?.sets.some(set => set.coachTarget?.feedback) && (
                <div className="mb-4 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 space-y-2 w-full min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-wider text-sky-700 dark:text-sky-300">
                        Plateau Breaker · {plateauAlert.sessionsStalled} Sessions Flat
                      </p>
                      <p className="text-xs font-bold text-content mt-0.5 leading-snug">
                        {plateauAlert.prescriptionTitle}
                      </p>
                      <p className="text-[11px] text-muted leading-snug mt-0.5">
                        {plateauAlert.prescriptionDetail}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPlateauDismissed(true)}
                      aria-label="Dismiss plateau breaker"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-muted hover:text-content hover:bg-content/10 cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {onApplyPlateauAction && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onApplyPlateauAction(exercise.id, 'micro_deload');
                            setPlateauDismissed(true);
                          }}
                          className="rounded-lg border border-sky-500/35 bg-sky-500/15 px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-500/25 active:scale-95 transition-all cursor-pointer"
                        >
                          Micro-Deload (-10% · +2r)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onApplyPlateauAction(exercise.id, 'rep_shift');
                            setPlateauDismissed(true);
                          }}
                          className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 active:scale-95 transition-all cursor-pointer"
                        >
                          Rep Shift (-7% · +3r)
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={(e) => onOpenSwap(e, exercise)}
                      className="rounded-lg border border-content/15 bg-surface/70 px-2.5 py-1 text-[11px] font-bold text-content hover:bg-content/10 active:scale-95 transition-all cursor-pointer"
                    >
                      Smart Swap
                    </button>
                  </div>
                </div>
              )}

              {/* Hold Stopwatch for Timed Exercises */}
              {mode === 'timed' && quickTarget && (
                <div className="mb-3 rounded-xl bg-amber-500/10 border border-amber-500/25 p-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Timer size={16} className="text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                        Hold Stopwatch · {quickTarget.label}
                      </p>
                      <p className="font-mono text-sm font-black text-content tabular-nums">
                        {formatDurationCompact(holdElapsed)}{' '}
                        <span className="text-xs font-medium text-muted">
                          / {formatDurationCompact(quickTarget.set.duration ?? 45)} target
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isHolding ? (
                      <button
                        type="button"
                        onClick={handleStartHold}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-black text-zinc-950 active:scale-95 transition-transform"
                      >
                        <Play size={12} /> Start Hold
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStopAndLogHold}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-black text-zinc-950 active:scale-95 transition-transform"
                      >
                        <Square size={12} /> Stop &amp; Log
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="mt-2 mb-3 rounded-xl bg-page/60 border border-content/10 p-2.5 space-y-2 w-full min-w-0">
                <div className="flex items-center justify-between gap-1.5 flex-wrap">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {quickTarget ? (
                      <>
                        <span className="rounded-md bg-primary-500/15 border border-primary-500/25 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-primary-400 shrink-0">
                          {quickTarget.label}
                        </span>
                        <span className="text-[11px] font-bold text-muted tabular-nums truncate">
                          {formatSetSummary(quickTarget.set, mode, unit)}
                        </span>
                      </>
                    ) : (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                        Quick Controls
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowRestPresets((prev) => !prev)}
                      aria-expanded={showRestPresets}
                      aria-label={`Rest timer ${exercise.restTimerConfig} seconds, tap to change`}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold tabular-nums transition-all active:scale-95',
                        showRestPresets
                          ? 'bg-primary-500/20 border-primary-500/40 text-primary-400'
                          : 'bg-surface border-content/10 text-content hover:border-primary-500/30',
                      )}
                    >
                      <span aria-hidden="true">⏱</span>
                      <span>{exercise.restTimerConfig}s</span>
                    </button>

                    {ui.showWarmupGenerator && (mode === 'weight_reps' || mode === 'bodyweight_reps') && (
                      <button
                        type="button"
                        disabled={!canGenerateWarmup}
                        onClick={() => onGenerateWarmup(exercise.id)}
                        title={
                          canGenerateWarmup
                            ? `Generate warm-up ramp from ${firstWorkingWeight}${unit}`
                            : 'Set a working weight above 0 to generate warm-ups'
                        }
                        className={cn(
                          'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-all',
                          canGenerateWarmup
                            ? 'bg-sky-500/15 border-sky-500/35 text-sky-400 hover:bg-sky-500/25 active:scale-95'
                            : 'bg-surface/40 border-content/5 text-muted/40 opacity-50 cursor-not-allowed',
                        )}
                      >
                        <Flame size={12} className="shrink-0" />
                        <span>Warm-Up</span>
                      </button>
                    )}
                  </div>
                </div>

                {showRestPresets && (
                  <div className="grid grid-cols-6 gap-1 pt-0.5">
                    {REST_TIMER_PRESETS.map((preset) => {
                      const isActive = exercise.restTimerConfig === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            onUpdateRestTimer(exercise.id, preset);
                            setShowRestPresets(false);
                          }}
                          className={cn(
                            'h-8 rounded-lg border text-[11px] font-bold tabular-nums transition-all active:scale-95',
                            isActive
                              ? 'bg-primary-500 border-primary-500 text-white shadow-sm shadow-primary-500/30'
                              : 'bg-surface border-content/10 text-muted hover:text-content',
                          )}
                        >
                          {preset}s
                        </button>
                      );
                    })}
                  </div>
                )}

                {repsToPR && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                    <Trophy size={12} className="shrink-0 text-amber-500" />
                    <span>
                      Hit {repsToPR.repsNeeded} {repsToPR.repsNeeded === 1 ? 'rep' : 'reps'} @ {repsToPR.weight}
                      {unit} → New e1RM PR ({repsToPR.targetE1rm}{unit})
                    </span>
                  </div>
                )}

                {quickTarget && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-center rounded-xl bg-surface border border-content/10 overflow-hidden min-w-0">
                      <button
                        type="button"
                        disabled={downDelta <= 0}
                        onClick={() =>
                          onSetUpdate(
                            exercise.id,
                            quickTarget.set.id,
                            'weight',
                            nextDown,
                          )
                        }
                        aria-label={downDelta > 0 ? `Decrease ${quickTarget.label} load by ${downDelta} ${unit}` : `${quickTarget.label} at minimum load`}
                        className="flex-1 h-9 flex items-center justify-center text-xs font-bold text-content hover:bg-content/5 active:bg-content/10 transition-colors tabular-nums disabled:opacity-35 disabled:pointer-events-none"
                      >
                        {downDelta > 0 ? `-${downDelta}` : 'MIN'}
                      </button>
                      <span className="px-1.5 text-[10px] font-bold uppercase text-muted border-x border-content/10 select-none shrink-0">
                        {weightColLabel}
                      </span>
                      <button
                        type="button"
                        disabled={atMax}
                        onClick={() =>
                          onSetUpdate(
                            exercise.id,
                            quickTarget.set.id,
                            'weight',
                            nextUp,
                          )
                        }
                        aria-label={
                          atMax
                            ? `${quickTarget.label} at ${resolvedGym.name} max`
                            : `Increase ${quickTarget.label} load by ${upDelta} ${unit}`
                        }
                        className="flex-1 h-9 flex items-center justify-center text-xs font-bold text-primary-400 hover:bg-primary-500/10 active:bg-primary-500/20 transition-colors tabular-nums disabled:opacity-40 disabled:pointer-events-none"
                      >
                        {atMax ? 'MAX' : `+${upDelta}`}
                      </button>
                    </div>

                    {mode === 'timed' ? (
                      <div className="flex items-center rounded-xl bg-surface border border-content/10 overflow-hidden min-w-0">
                        <button
                          type="button"
                          disabled={(quickTarget.set.duration ?? 0) <= 0}
                          onClick={() =>
                            onSetUpdate(
                              exercise.id,
                              quickTarget.set.id,
                              'duration',
                              stepSetDuration(quickTarget.set.duration ?? 45, -5),
                            )
                          }
                          aria-label={`Decrease ${quickTarget.label} hold duration by 5 seconds`}
                          className="flex-1 h-9 flex items-center justify-center text-xs font-bold text-content hover:bg-content/5 active:bg-content/10 transition-colors tabular-nums disabled:opacity-35 disabled:pointer-events-none"
                        >
                          -5s
                        </button>
                        <span className="px-1.5 text-[10px] font-bold uppercase text-muted border-x border-content/10 select-none shrink-0">
                          hold
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onSetUpdate(
                              exercise.id,
                              quickTarget.set.id,
                              'duration',
                              stepSetDuration(quickTarget.set.duration ?? 45, 5),
                            )
                          }
                          aria-label={`Increase ${quickTarget.label} hold duration by 5 seconds`}
                          className="flex-1 h-9 flex items-center justify-center text-xs font-bold text-primary-400 hover:bg-primary-500/10 active:bg-primary-500/20 transition-colors tabular-nums"
                        >
                          +5s
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center rounded-xl bg-surface border border-content/10 overflow-hidden min-w-0">
                        <button
                          type="button"
                          disabled={quickTarget.set.reps <= 0}
                          onClick={() =>
                            onSetUpdate(
                              exercise.id,
                              quickTarget.set.id,
                              'reps',
                              stepSetReps(quickTarget.set.reps, -1),
                            )
                          }
                          aria-label={`Decrease ${quickTarget.label} reps by 1`}
                          className="flex-1 h-9 flex items-center justify-center text-xs font-bold text-content hover:bg-content/5 active:bg-content/10 transition-colors tabular-nums disabled:opacity-35 disabled:pointer-events-none"
                        >
                          -1
                        </button>
                        <span className="px-1.5 text-[10px] font-bold uppercase text-muted border-x border-content/10 select-none shrink-0">
                          reps
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onSetUpdate(
                              exercise.id,
                              quickTarget.set.id,
                              'reps',
                              stepSetReps(quickTarget.set.reps, 1),
                            )
                          }
                          aria-label={`Increase ${quickTarget.label} reps by 1`}
                          className="flex-1 h-9 flex items-center justify-center text-xs font-bold text-primary-400 hover:bg-primary-500/10 active:bg-primary-500/20 transition-colors tabular-nums"
                        >
                          +1
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div
                className={cn(
                  'grid items-center gap-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-muted mt-2',
                  ui.showEffortColumn
                    ? 'grid-cols-[34px_1fr_1fr_52px_34px_26px]'
                    : 'grid-cols-[30px_1fr_1fr_40px_28px]',
                )}
              >
                <span className="text-center">Set</span>
                <span className="text-center">{weightColLabel}</span>
                <span className="text-center">{repsColLabel}</span>
                {ui.showEffortColumn && <span className="text-center">{effortScale.toUpperCase()}</span>}
                <span className="text-center">✓</span>
                <span />
              </div>

              <div className="grid gap-2 mt-1.5">
                {(() => {
                  let workingOrdinal = 0;
                  return exercise.sets.map((set) => {
                    if (!isWarmupSet(set)) workingOrdinal++;
                    const reviewId = set.formReviewId;
                    return (
                      <ExerciseSetRow
                        key={set.id}
                        exerciseId={exercise.id}
                        set={set}
                        workingOrdinal={workingOrdinal}
                        mode={mode}
                        effortScale={effortScale}
                        showEffortColumn={ui.showEffortColumn}
                        showSetTypeTagging={ui.showSetTypeTagging}
                        prHit={livePRSetMap?.get(set.id)}
                        onSetToggle={onSetToggle}
                        onSetUpdate={onSetUpdate}
                        onSetDelete={onSetDelete}
                        onOpenFormReview={reviewId && onOpenFormReview ? () => onOpenFormReview(reviewId, exercise) : undefined}
                      />
                    );
                  });
                })()}
              </div>
              <button
                className="mt-4 flex w-full items-center justify-center gap-2 py-2 text-sm font-bold text-primary-400"
                onClick={() => onSetAdd(exercise.id)}
              >
                <Plus size={16} /> Add Set
              </button>
              {ui.showSetTypeTagging && (
                <p className="mt-1 text-center text-[10px] font-medium text-muted/60">
                  Tap set # to tag: W Warmup · D Drop · F Failure
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
});

interface WorkoutBlockProps {
  key?: React.Key;
  block: WorkoutBlockData;
  exercises: Exercise[];
  expandedExercises: Record<string, boolean>;
  supersetMap: Map<string, SupersetMeta>;
  activeSupersetFocusId?: string | null;
  toggleExercise: (id: string) => void;
  handleToggleSet: (exId: string, setId: string) => void;
  handleUpdateSet: (exId: string, setId: string, field: keyof Set, value: Set[keyof Set]) => void;
  handleApplySetsWeight?: (exId: string, setIds: string[], weight: number) => void;
  handleDeleteSet: (exId: string, setId: string) => void;
  handleAddSet: (exId: string) => void;
  handleUpdateRestTimer: (exId: string, seconds: number) => void;
  handleUpdateGroupRestTimer: (groupId: string, seconds: number) => void;
  handleUpdateTrackingMode: (exId: string, mode: ExerciseTrackingMode) => void;
  handleUpdateTempo?: (exId: string, tempo: string | undefined) => void;
  handleGenerateWarmup: (exId: string) => void;
  handleOpenNotes: (e: React.MouseEvent, ex: Exercise) => void;
  handleOpenTechnique?: (e: React.MouseEvent, ex: Exercise) => void;
  handleOpenSwap: (e: React.MouseEvent, ex: Exercise) => void;
  handleOpenPlateCalc: (e: React.MouseEvent, ex: Exercise) => void;
  handleOpenFormCam?: (e: React.MouseEvent, ex: Exercise) => void;
  handleOpenFormReview?: (reviewId: string, ex: Exercise) => void;
  setChartConfig: React.Dispatch<React.SetStateAction<{ isOpen: boolean; exercise: Exercise | null }>>;
  handleToggleSuperset: (index: number) => void;
  settings: AppSettings | null;
  activeGym?: GymProfile;
  isDeloadDay?: boolean;
  muscleReadinessMap?: Record<string, MuscleRecoveryStatus>;
  mesocycleProgress?: MesocycleProgressSummary | null;
  todayReadinessScore?: number | null;
  plateauByExerciseName?: Record<string, PlateauAlert>;
  handleApplyPlateauAction?: (exId: string, action: 'micro_deload' | 'rep_shift') => void;
  onQuickSwapExercise?: (
    targetExercise: Exercise,
    newName: string,
    newMuscleGroups?: string[],
    primary?: string,
    secondary?: string[],
  ) => void;
  onRemoveExercise?: (exId: string) => void;
  onDragStart: () => void;
}

export const WorkoutBlock = React.memo(function WorkoutBlock({
  block,
  exercises,
  expandedExercises,
  supersetMap,
  activeSupersetFocusId,
  toggleExercise,
  handleToggleSet,
  handleUpdateSet,
  handleApplySetsWeight,
  handleDeleteSet,
  handleAddSet,
  handleUpdateRestTimer,
  handleUpdateGroupRestTimer,
  handleUpdateTrackingMode,
  handleUpdateTempo,
  handleGenerateWarmup,
  handleOpenNotes,
  handleOpenTechnique,
  handleOpenSwap,
  handleOpenPlateCalc,
  handleOpenFormCam,
  handleOpenFormReview,
  setChartConfig,
  handleToggleSuperset,
  settings,
  activeGym,
  isDeloadDay,
  muscleReadinessMap,
  mesocycleProgress,
  todayReadinessScore,
  plateauByExerciseName,
  handleApplyPlateauAction,
  onQuickSwapExercise,
  onRemoveExercise,
  onDragStart,
}: WorkoutBlockProps) {
  const controls = useDragControls();
  const [showGroupRestPresets, setShowGroupRestPresets] = React.useState(false);
  const handleOpenChart = React.useCallback((e: React.MouseEvent, exercise: Exercise) => {
    e.stopPropagation();
    setChartConfig({ isOpen: true, exercise });
  }, [setChartConfig]);

  const firstMeta = block.exercises.length >= 2 ? supersetMap.get(block.exercises[0].id) : undefined;
  const roundProgress = firstMeta ? getSupersetRoundProgress(block.exercises) : null;

  return (
    <Reorder.Item
      value={block}
      key={block.id}
      dragListener={false}
      dragControls={controls}
      onDragStart={onDragStart}
      className="grid gap-3 w-full cursor-default"
    >
      {firstMeta && roundProgress && (
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'rounded-md px-2 py-0.5 text-[10px] font-black uppercase tracking-wider',
                  firstMeta.size >= 3
                    ? 'bg-orange-500/20 text-orange-400'
                    : 'bg-amber-500/20 text-amber-400',
                )}
              >
                {firstMeta.kindLabel} {firstMeta.letter}
              </span>
              <span className="text-xs font-bold text-content tabular-nums">
                Round {roundProgress.completedRounds}/{roundProgress.totalRounds}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowGroupRestPresets((prev) => !prev)}
              className={cn(
                'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold tabular-nums transition-all',
                showGroupRestPresets
                  ? 'bg-amber-500 border-amber-500 text-zinc-950'
                  : 'bg-surface border-amber-500/30 text-amber-400 hover:bg-amber-500/15',
              )}
            >
              <span aria-hidden="true">⏱</span>
              <span>{firstMeta.sharedRestSeconds}s round rest</span>
            </button>
          </div>
          {showGroupRestPresets && (
            <div className="grid grid-cols-6 gap-1">
              {REST_TIMER_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    handleUpdateGroupRestTimer(firstMeta.groupId, preset);
                    setShowGroupRestPresets(false);
                  }}
                  className={cn(
                    'h-7 rounded-lg border text-[11px] font-bold tabular-nums transition-all',
                    firstMeta.sharedRestSeconds === preset
                      ? 'bg-amber-500 border-amber-500 text-zinc-950'
                      : 'bg-surface border-content/10 text-muted hover:text-content',
                  )}
                >
                  {preset}s
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {block.exercises.map((exercise) => {
        const exIndex = exercises.findIndex((e) => e.id === exercise.id);
        const supersetMeta = supersetMap.get(exercise.id) ?? null;
        const isSupersettedWithNext =
          exIndex < exercises.length - 1 &&
          Boolean(supersetMeta) &&
          exercise.supersetId === exercises[exIndex + 1].supersetId;
        const isSupersettedWithPrev =
          exIndex > 0 &&
          Boolean(supersetMeta) &&
          exercise.supersetId === exercises[exIndex - 1].supersetId;

        return (
          <DraggableExerciseItem
            key={exercise.id}
            exercise={exercise}
            index={exIndex}
            isExpanded={!!expandedExercises[exercise.id]}
            onToggle={toggleExercise}
            onSetToggle={handleToggleSet}
            onSetUpdate={handleUpdateSet}
            onApplySetsWeight={handleApplySetsWeight}
            onSetDelete={handleDeleteSet}
            onSetAdd={handleAddSet}
            onUpdateRestTimer={handleUpdateRestTimer}
            onUpdateTrackingMode={handleUpdateTrackingMode}
            onUpdateTempo={handleUpdateTempo}
            onGenerateWarmup={handleGenerateWarmup}
            onOpenNotes={handleOpenNotes}
            onOpenTechnique={handleOpenTechnique}
            onOpenSwap={handleOpenSwap}
            onOpenPlateCalc={handleOpenPlateCalc}
            onOpenFormCam={handleOpenFormCam}
            onOpenFormReview={handleOpenFormReview}
            onOpenChart={handleOpenChart}
            onToggleSuperset={handleToggleSuperset}
            isSupersettedWithNext={isSupersettedWithNext}
            isSupersettedWithPrev={isSupersettedWithPrev}
            supersetMeta={supersetMeta}
            isSupersetNextUp={activeSupersetFocusId === exercise.id}
            settings={settings}
            activeGym={activeGym}
            dragControls={controls}
            isDeloadDay={isDeloadDay}
            muscleReadiness={muscleReadinessMap?.[exercise.id] ?? null}
            mesocycleProgress={mesocycleProgress}
            todayReadinessScore={todayReadinessScore}
            plateauAlert={plateauByExerciseName?.[exercise.name.toLowerCase().trim()] ?? null}
            onApplyPlateauAction={handleApplyPlateauAction}
            onQuickSwapExercise={onQuickSwapExercise}
            onRemoveExercise={onRemoveExercise}
          />
        );
      })}
    </Reorder.Item>
  );
});
