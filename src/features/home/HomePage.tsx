import React, { useEffect, useState } from 'react';
import { Activity, Dumbbell, Flame, Trophy, ArrowRight, Clock, BarChart3, Ruler, Zap, Target, Share2, Play, X } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { Badge } from '../../components/ui/Badge';
import { Progress } from '../../components/ui/Progress';
import { useNavigate } from 'react-router-dom';
import { WORKOUT_QUOTES } from '../../data/quotes';
import { MeasurementModal } from '../../components/ui/MeasurementModal';
import { CardioLogModal } from '../../components/ui/CardioLogModal';
import { WeeklyScheduleCard } from '../../components/ui/WeeklyScheduleCard';
import { computeStreaks, flattenPRs } from '../../utils/analytics';
import { applyFuelPatch, computeFuelStreaks, getTodayFuelLog } from '../../utils/fuelTracker';
import { hasCompletedSet, resolveScheduledDayForDate, toLocalDateKey } from '../../utils/weeklySchedule';
import { computeMeasurementTrend } from '../../utils/bodyTrends';
import { computeGoalProgressPercent } from '../../utils/goalsSync';
import {
  computeDailyNutritionTargets,
  extractLatestBodyweightKg,
} from '../../utils/bodyComposition';
import { evaluateDayReadiness } from '../../utils/muscleRecovery';
import { trainingWeek } from '../../utils/trainingWeek';
import { useTrainingRecovery } from './useTrainingRecovery';
import { useLocalClock } from './useLocalClock';
import { dailyCoaching } from '../../utils/dailyCoaching';
import { ChevronDown, Compass } from 'lucide-react';
import { rankAdaptiveDays } from '../../utils/adaptiveDay';
import { AdaptiveWorkoutOptions } from './AdaptiveWorkoutOptions';
import { getExerciseMuscleGroups } from '../../data/exercises';
import { computeReadiness7dAverage } from '../../utils/readinessCoach';
import { estimateWorkoutDurationMinutes } from '../../utils/workoutCoach';
import { MesocycleCard } from '../../components/ui/MesocycleCard';
import { NutritionTargetsCard } from '../../components/ui/NutritionTargetsCard';
import { ProgressRing } from '../../components/ui/ProgressRing';
import { ReadinessCheckinCard } from '../../components/ui/ReadinessCheckinCard';
import { generateId } from '../../utils/uuid';
import { OnboardingWizard } from './OnboardingWizard';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import { useAppStore } from '../../store/useAppStore';
import { PremiumIcon } from '../../components/ui/PremiumIcon';
import { getUiVisibility } from '../../utils/uiMode';
import { JOINT_AREAS } from '../../utils/jointGuard';
import { profileStorage } from '../../storage/accountScope';
import {
  discardWorkoutDraft,
  findActiveWorkoutDraft,
  recoverWorkoutDraft,
  type ActiveWorkoutDraftSummary,
} from '../../utils/activeWorkoutDraft';
import type { JointArea } from '../../types';

const CoachingDashboard = React.lazy(() => import('./CoachingDashboard'));
const WeeklyDigestModal = React.lazy(() =>
  import('../../components/ui/WeeklyDigestModal').then((m) => ({ default: m.WeeklyDigestModal })),
);

export function HomePage() {
  const navigate = useNavigate();

  // ── Zustand store ────────────────────────────────────────────────
  const programs = useAppStore((s) => s.programs);
  const sessions = useAppStore((s) => s.sessions);
  const settings = useAppStore((s) => s.settings);
  const measurements = useAppStore((s) => s.measurements);
  const goals = useAppStore((s) => s.goals);
  const customExercises = useAppStore((s) => s.customExercises);
  const readinessCheckins = useAppStore((s) => s.readinessCheckins);
  const dailyFuelLogs = useAppStore((s) => s.dailyFuelLogs);
  const cardioLogs = useAppStore((s) => s.cardioLogs);
  const saveDailyFuelLog = useAppStore((s) => s.saveDailyFuelLog);
  const saveProgram = useAppStore((s) => s.saveProgram);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const isHydrated = useAppStore((s) => s.isHydrated);

  const toggleFlaggedJoint = async (joint: JointArea) => {
    const current = settings?.flaggedJoints || [];
    const next = current.includes(joint)
      ? current.filter((j) => j !== joint)
      : [...current, joint];
    await updateSettings({ flaggedJoints: next });
  };
  const hydrate = useAppStore((s) => s.hydrate);

  // ── Local UI state ───────────────────────────────────────────────
  const [quote, setQuote] = useState('');
  const [selectedDayId, setSelectedDayId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ context: string; dayId: string } | null>(null);
  const now = useLocalClock(5 * 60_000);
  const [isMeasurementModalOpen, setIsMeasurementModalOpen] = useState(false);
  const [isCardioModalOpen, setIsCardioModalOpen] = useState(false);
  const [isWeeklyDigestOpen, setIsWeeklyDigestOpen] = useState(false);
  const [coachOpen, setCoachOpen] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [activeDraft, setActiveDraft] = useState<ActiveWorkoutDraftSummary | null>(null);
  const [draftToRecover, setDraftToRecover] = useState<ActiveWorkoutDraftSummary | null>(null);

  useEffect(() => {
    if (!isHydrated) return;
    const syncDraft = () => {
      try {
        setActiveDraft(findActiveWorkoutDraft(profileStorage(), programs));
      } catch {
        setActiveDraft(null);
      }
    };
    syncDraft();
    window.addEventListener('focus', syncDraft);
    window.addEventListener('storage', syncDraft);
    const refresh = window.setInterval(syncDraft, 5 * 60_000);
    return () => {
      window.removeEventListener('focus', syncDraft);
      window.removeEventListener('storage', syncDraft);
      window.clearInterval(refresh);
    };
  }, [isHydrated, programs]);

  function resumeRecoveredDraft() {
    if (!draftToRecover) return;
    try {
      const storage = profileStorage();
      const route = recoverWorkoutDraft(storage, draftToRecover, programs);
      if (route) {
        navigate(route);
        return;
      }
      setActiveDraft(findActiveWorkoutDraft(storage, programs));
      toast.error('This draft has changed or expired. Check the active workout on Home.');
    } catch {
      toast.error('Could not recover your workout draft. Try again from Home.');
    } finally {
      setDraftToRecover(null);
    }
  }

  const nextProgram = React.useMemo(() => programs.filter(p => p.status === 'active')
    .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null, [programs]);

  const todayScheduledDay = React.useMemo(
    () => resolveScheduledDayForDate(nextProgram, now),
    [nextProgram, now],
  );

  const suggestedDayId = React.useMemo(() => {
    if (!nextProgram || !nextProgram.days || nextProgram.days.length === 0) return null;

    const programSessions = sessions.filter((s) =>
      s.programId === nextProgram.id && s.date && hasCompletedSet(s),
    );

    if (todayScheduledDay) {
      const todayKey = toLocalDateKey(now);
      const completedToday = programSessions.some(
        (s) => s.dayId === todayScheduledDay.id && toLocalDateKey(s.date) === todayKey,
      );
      if (!completedToday) {
        return todayScheduledDay.id;
      }
    }

    if (programSessions.length > 0) {
      programSessions.sort((a, b) => a.date - b.date);
      const lastSession = programSessions[programSessions.length - 1];
      const lastDayIndex = nextProgram.days.findIndex((d) => d.id === lastSession.dayId);
      if (lastDayIndex !== -1) {
        const nextDayIndex = (lastDayIndex + 1) % nextProgram.days.length;
        return nextProgram.days[nextDayIndex].id;
      }
    }

    return nextProgram.days[0].id;
  }, [nextProgram, sessions, todayScheduledDay, now]);

  useEffect(() => {
    setQuote(WORKOUT_QUOTES[Math.floor(Math.random() * WORKOUT_QUOTES.length)]);
  }, []);

  const prevSuggestedDayIdRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (!isHydrated) return;

    const suggestionChanged = suggestedDayId !== prevSuggestedDayIdRef.current;
    prevSuggestedDayIdRef.current = suggestedDayId;

    if (nextProgram && nextProgram.days.length > 0) {
      setSelectedDayId((prev) => {
        if (suggestionChanged && suggestedDayId) {
          return suggestedDayId;
        }
        if (prev && nextProgram.days.some((d) => d.id === prev)) {
          return prev;
        }
        return suggestedDayId || nextProgram.days[0].id;
      });
    }
    if ((!settings || !settings.hasSeenOnboarding) && programs.length === 0) {
      setShowOnboarding(true);
    }
  }, [isHydrated, nextProgram, settings, suggestedDayId, programs]);

  const weightTrend = React.useMemo(
    () => computeMeasurementTrend(measurements, 'weight'),
    [measurements],
  );
  const latestWeight = weightTrend.latest?.value ?? null;
  const activeGoals = React.useMemo(
    () => goals.filter((g) => !g.completed).sort((a, b) => b.createdAt - a.createdAt),
    [goals],
  );
  const topGoal = activeGoals[0] ?? null;

  const dayKey = toLocalDateKey(now);
  const { current: currentStreak, longest: bestStreak } = React.useMemo(() => computeStreaks(sessions), [sessions, dayKey]);
  const { recent: weeklySessions, totalVolume } = React.useMemo(() => trainingWeek(sessions, now), [sessions, now]);
  const newPRs = React.useMemo(() => flattenPRs(weeklySessions).length, [weeklySessions]);

  const selectedDay =
    nextProgram && selectedDayId
      ? nextProgram.days.find((d) => d.id === selectedDayId) || nextProgram.days[0]
      : nextProgram?.days[0] || null;
  const weeklyVolumeK = Math.round(totalVolume / 100) / 10;
  const volumeTargetK = Math.max(weeklyVolumeK, 20);
  const { muscleRecovery, volumeLandmarks, mesocycleProgress, todayReadiness, forecast } =
    useTrainingRecovery(nextProgram, now);
  // Keep the scheduled rotation and manual choice intact. A preview changes only
  // the displayed day until the user explicitly starts the workout.
  const alternatives = React.useMemo(() => {
    if (!nextProgram || !suggestedDayId || selectedDay?.id !== suggestedDayId || forecast.advisory ||
        !settings?.smartSuggestions || activeDraft || todayScheduledDay ||
        (todayReadiness && todayReadiness.score < 40) ||
        (mesocycleProgress && !mesocycleProgress.isCompleted && mesocycleProgress.currentWeekSpec.isDeload)) {
      return [];
    }
    return rankAdaptiveDays({
      program: nextProgram, plannedDayId: suggestedDayId, sessions, recovery: muscleRecovery, customExercises, now,
      flaggedJoints: settings.flaggedJoints,
    });
  }, [nextProgram, suggestedDayId, selectedDay, settings?.smartSuggestions, settings?.flaggedJoints, activeDraft, todayScheduledDay,
    todayReadiness, forecast.advisory, mesocycleProgress, sessions, muscleRecovery, customExercises, now]);
  const previewContext = JSON.stringify([nextProgram?.id, suggestedDayId, toLocalDateKey(now)]);
  const previewing = preview?.context === previewContext
    ? alternatives.find(option => option.day.id === preview.dayId)
    : undefined;
  const nextDay = previewing?.day ?? selectedDay;
  useEffect(() => {
    if (preview && !previewing) setPreview(null);
  }, [preview, previewing]);
  const estimatedDuration = estimateWorkoutDurationMinutes(nextDay);
  const nextDayReadiness = React.useMemo(
    () => nextDay ? evaluateDayReadiness(nextDay.exercises, muscleRecovery, customExercises, getExerciseMuscleGroups) : null,
    [nextDay, muscleRecovery, customExercises],
  );
  const avg7dReadiness = React.useMemo(
    () => computeReadiness7dAverage(readinessCheckins, now),
    [readinessCheckins, now],
  );
  const bwKg = React.useMemo(
    () => extractLatestBodyweightKg(measurements),
    [measurements],
  );
  const nutritionTargets = React.useMemo(
    () =>
      bwKg
        ? computeDailyNutritionTargets({
            bodyweightKg: bwKg.kg,
            goalFocus: mesocycleProgress?.config.goalFocus ?? null,
            weeklySessionsCount: weeklySessions.length,
          })
        : null,
    [bwKg, mesocycleProgress?.config.goalFocus, weeklySessions.length],
  );

  const hydrationGoalMl = settings?.hydrationGoalMl || 3000;
  const todayFuel = React.useMemo(() => getTodayFuelLog(dailyFuelLogs, now), [dailyFuelLogs, now]);
  const fuelStreaks = React.useMemo(
    () => computeFuelStreaks(dailyFuelLogs, hydrationGoalMl, now),
    [dailyFuelLogs, hydrationGoalMl, now],
  );
  const unit = settings?.weightUnit || 'kg';
  const ui = getUiVisibility(settings);
  const decision = dailyCoaching({
    day: nextDay, forecast, activeGoals, draft: activeDraft?.title,
    targets: nextDayReadiness?.targetMuscles.map(row => row.muscle) ?? [],
    alternative: previewing ? undefined : alternatives[0]?.day.name,
    scheduled: Boolean(todayScheduledDay && todayScheduledDay.id === nextDay?.id),
  });

  if (!isHydrated) {
    return (
      <div className="flex h-screen w-full flex-col items-center justify-center p-6 text-center text-content">
        <div className="mb-4 h-12 w-12 animate-spin rounded-full border-4 border-primary-500 border-t-transparent" />
        <h2 className="mb-2 text-xl font-bold">Loading your data...</h2>
        <p className="text-sm italic text-muted">
          If this takes more than 10 seconds, please restart the app.
        </p>
      </div>
    );
  }

  if (showOnboarding) {
    return (
      <OnboardingWizard
        onComplete={() => {
          setShowOnboarding(false);
          hydrate();
        }}
      />
    );
  }

  return (
    <>
      <PullToRefresh
        onRefresh={hydrate}
        className="px-4 pb-8 text-content"
      >
        <div className="flex flex-col gap-5 pt-safe">
        {/* Compact Mobile Header */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary-400">
              Dragoriano
            </p>
            <h1 className="text-2xl font-extrabold tracking-tight text-content">
              Ready to Train
            </h1>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setIsMeasurementModalOpen(true)}
            aria-label="Log body measurement"
          >
            <Ruler size={16} className="text-primary-400" />
            <span>Log Weight</span>
          </Button>
        </div>

        {/* Resume In-Progress Workout Banner */}
        {activeDraft && (
          <div className="liquid-glass rounded-2xl border border-emerald-500/40 bg-emerald-500/12 p-3.5 flex items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-black uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                Session In Progress
              </p>
              <p className="truncate text-sm font-extrabold text-content">
                {activeDraft.title}
              </p>
              <p className="text-[11px] font-semibold text-muted tabular-nums">
                {activeDraft.completedSets}/{activeDraft.totalSets} sets · {activeDraft.elapsedMinutes}m ago
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                onClick={() => {
                  if (activeDraft.route) navigate(activeDraft.route);
                  else setDraftToRecover(activeDraft);
                }}
              >
                <Play size={12} />
                <span>Resume</span>
              </Button>
              <button
                type="button"
                aria-label="Discard active workout draft"
                title="Discard draft"
                onClick={() => {
                  const snapshotKey = activeDraft.cacheKey;
                  const storage = profileStorage();
                  const raw = discardWorkoutDraft(storage, snapshotKey);
                  setActiveDraft(findActiveWorkoutDraft(storage, programs));
                  if (raw) {
                    toast('Discarded workout draft', {
                      duration: 5000,
                      action: {
                        label: 'Undo',
                        onClick: () => {
                          if (storage.getItem(snapshotKey) === null) storage.setItem(snapshotKey, raw);
                          setActiveDraft(findActiveWorkoutDraft(storage, programs));
                        },
                      },
                    });
                  }
                }}
                className="flex h-8 w-8 items-center justify-center rounded-xl text-muted hover:text-content cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}

        {/* Hero Section: Up Next + Quick Freestyle */}
        <section className="space-y-4">
          {/* Day Selector Pills */}
          {nextProgram && nextProgram.days.length > 0 && (
            <div className="-mx-4 -mt-3 -mb-4 flex items-center gap-2 overflow-x-auto px-4 pt-3 pb-7 scrollbar-hide">
              {nextProgram.days.map((day) => {
                const isSelected = nextDay?.id === day.id;
                const isSuggested = suggestedDayId === day.id;
                return (
                  <button
                    key={day.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => { setPreview(null); setSelectedDayId(day.id); }}
                    className={`liquid-pill flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition-all active:scale-95 cursor-pointer ${
                      isSelected
                        ? 'liquid-btn-primary text-white'
                        : 'liquid-btn-glass text-muted hover:text-content'
                    }`}
                  >
                    <span>{day.name}</span>
                    {isSuggested && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : 'bg-primary-500/15 text-primary-400'
                        }`}
                      >
                        Next
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Hero Workout Card — Single-Column Mobile First */}
          <Card className="relative overflow-hidden p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-75"
              style={{
                background:
                  'radial-gradient(circle at 92% 12%, color-mix(in srgb, var(--theme-500) 24%, transparent), transparent 58%)',
              }}
            />

            <div className="relative z-10 flex flex-col gap-4">
              <div className="min-w-0 space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="primary">{nextProgram ? nextProgram.name : 'No Program'}</Badge>
                  {previewing ? (
                    <Badge variant="success">Preview</Badge>
                  ) : todayScheduledDay && nextDay?.id === todayScheduledDay.id ? (
                    <Badge variant="success">Scheduled Today</Badge>
                  ) : suggestedDayId === nextDay?.id ? (
                    <Badge variant="success">Suggested Next</Badge>
                  ) : null}
                  {nextDayReadiness &&
                    nextDayReadiness.targetMuscles.length > 0 &&
                    (nextDayReadiness.fatiguedMuscles.length > 0 ? (
                      <Badge variant="danger">
                        {nextDayReadiness.fatiguedMuscles[0].muscle}{' '}
                        {nextDayReadiness.fatiguedMuscles[0].recoveryPercent}%
                      </Badge>
                    ) : nextDayReadiness.allReady ? (
                      <Badge variant="info">Muscles Ready</Badge>
                    ) : null)}
                </div>

                <h2 className="text-2xl font-extrabold tracking-tight text-content line-clamp-1">
                  {nextDay ? nextDay.name : programs.length ? 'Choose a program' : 'Create a program'}
                </h2>

                <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-muted">
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Clock size={14} className="text-primary-400" />
                    {estimatedDuration
                      ? `${estimatedDuration.min}–${estimatedDuration.max} mins`
                      : '0 mins'}
                  </span>
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Dumbbell size={14} className="text-primary-400" />
                    {nextDay?.exercises.length ?? 0} {nextDay?.exercises.length === 1 ? 'exercise' : 'exercises'}
                  </span>
                </div>
              </div>

              {alternatives.length > 0 && selectedDay && (
                <AdaptiveWorkoutOptions
                  key={previewContext}
                  planned={selectedDay}
                  options={alternatives}
                  preview={previewing}
                  onPreview={dayId => setPreview(dayId ? { context: previewContext, dayId } : null)}
                />
              )}
              <Button
                size="lg"
                onClick={() => {
                  if (nextProgram && nextDay) {
                    if (previewing) {
                      try {
                        const draft = findActiveWorkoutDraft(profileStorage(), programs);
                        if (draft) {
                          setActiveDraft(draft);
                          setPreview(null);
                          toast('Resume or discard your active workout first.');
                          return;
                        }
                      } catch {
                        toast.error('Could not check for an active workout. Try again.');
                        return;
                      }
                    }
                    navigate(`/workout/${nextProgram.id}/${nextDay.id}`);
                  } else {
                    navigate('/workouts');
                  }
                }}
                className="w-full font-extrabold"
              >
                <span>{nextProgram && nextDay ? 'Start Workout' : 'Browse Programs'}</span>
                <ArrowRight size={18} />
              </Button>
            </div>
          </Card>

          {/* Quick Freestyle + Cardio / Mobility Launchers */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => navigate('/quick-workout')}
              className="liquid-glass liquid-glass-interactive flex min-h-[58px] items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left active:scale-[0.98] cursor-pointer"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                <Zap size={17} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-content leading-tight">Quick Workout</p>
                <p className="truncate text-[10px] text-muted">Ad-hoc lifts</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setIsCardioModalOpen(true)}
              className="liquid-glass liquid-glass-interactive flex min-h-[58px] items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left active:scale-[0.98] cursor-pointer"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-700 dark:text-sky-400">
                <Activity size={17} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-content leading-tight">Cardio / HIIT</p>
                <p className="truncate text-[10px] text-muted">Zone 2 &amp; runs</p>
              </div>
            </button>
          </div>
        </section>

        <section aria-label="Personal training">
          <button type="button" aria-label="Training coach" aria-expanded={coachOpen} aria-controls="training-coach"
            className="liquid-glass liquid-glass-interactive flex w-full items-center gap-3 rounded-2xl p-3.5 text-left cursor-pointer"
            onClick={() => setCoachOpen(open => !open)}>
            <span className="rounded-xl bg-primary-500/15 p-2 text-primary-700 dark:text-primary-300"><Compass size={20} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-bold uppercase tracking-widest text-primary-700 dark:text-primary-300">Training coach</span>
              <span className="block break-words text-sm font-bold">{settings?.smartSuggestions || coachOpen ? decision.title : 'Weekly review and next week’s plan'}</span>
            </span>
            <ChevronDown size={18} className={coachOpen ? 'rotate-180' : ''} />
          </button>
          <div id="training-coach" hidden={!coachOpen} className="mt-4">
            {coachOpen && <React.Suspense fallback={<p role="status">Preparing your review…</p>}>
              <CoachingDashboard now={now} program={nextProgram} goals={activeGoals} forecast={forecast} decision={decision} />
            </React.Suspense>}
          </div>
        </section>

        {/* Weekly Schedule Strip */}
        {nextProgram && (
          <WeeklyScheduleCard
            program={nextProgram}
            sessions={sessions}
            cardioLogs={cardioLogs}
            referenceDate={now}
            onSaveSchedule={async (weekdaySchedule) => {
              await saveProgram({
                ...nextProgram,
                weekdaySchedule,
                updatedAt: Date.now(),
              });
            }}
            onStartDay={(dayId) => navigate(`/workout/${nextProgram.id}/${dayId}`)}
          />
        )}

        {/* Active Joint Guard Pill Banner */}
        {(settings?.flaggedJoints?.length ?? 0) > 0 && (
          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="flex w-full items-center justify-between gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/12 px-3.5 py-2 text-left text-xs transition-colors hover:bg-amber-500/18 cursor-pointer"
          >
            <span className="font-bold text-amber-800 dark:text-amber-300 truncate">
              🛡️ Joint Guard Active:{' '}
              {(settings?.flaggedJoints || [])
                .map((j) => JOINT_AREAS.find((a) => a.id === j)?.label || j)
                .join(', ')}
            </span>
            <span className="shrink-0 text-[10px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-300">
              Edit
            </span>
          </button>
        )}

        {/* Active Mesocycle Progress Banner */}
        {ui.showMesocycleBanner && nextProgram && mesocycleProgress && (
          <MesocycleCard
            variant="compact"
            programName={nextProgram.name}
            progress={mesocycleProgress}
            weightUnit={unit}
            effortScale={settings?.effortScale || 'rpe'}
            onOpenProgram={() => navigate(`/workout/${nextProgram.id}`)}
          />
        )}

        {/* Daily Readiness Check-In */}
        {ui.showReadinessCheckin && (
          <ReadinessCheckinCard
            todayCheckin={todayReadiness}
            avg7dScore={avg7dReadiness}
            mesocycle={mesocycleProgress}
            flaggedJoints={settings?.flaggedJoints || []}
            onToggleJoint={toggleFlaggedJoint}
            onSaveCheckin={async (input) => {
              await useAppStore.getState().saveReadinessCheckin({
                id: input.id || generateId(),
                date: Date.now(),
                sleep: input.sleep,
                energy: input.energy,
                soreness: input.soreness,
                stress: input.stress,
                score: input.score,
              });
            }}
          />
        )}

        {/* Unified This Week Summary */}
        <Card className="p-4">
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted">
              <BarChart3 size={14} className="text-primary-400" />
              This Week
            </h3>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsWeeklyDigestOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-primary-500/25 bg-primary-500/10 px-2 py-1 text-[11px] font-bold text-primary-700 dark:text-primary-300 hover:bg-primary-500/18 transition-colors cursor-pointer"
              >
                <Share2 size={11} />
                <span>Recap</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/stats')}
                className="text-xs font-bold text-primary-400 hover:text-primary-300 cursor-pointer"
              >
                View Analytics →
              </button>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            <ProgressRing
              value={currentStreak}
              max={Math.max(bestStreak, 7)}
              size={64}
              color="#f97316"
              label="Streak"
              unit="days"
              icon={<Flame size={11} className="text-orange-400" />}
            />
            <ProgressRing
              value={weeklySessions.length}
              max={7}
              size={64}
              color="var(--theme-500)"
              label="Workouts"
              unit="/ 7"
              icon={<Dumbbell size={11} className="text-primary-400" />}
            />
            <ProgressRing
              value={weeklyVolumeK}
              max={volumeTargetK}
              size={64}
              color="#10b981"
              label="Volume"
              unit={`k ${unit}`}
              icon={<Zap size={11} className="text-emerald-400" />}
            />
            <ProgressRing
              value={newPRs}
              max={Math.max(newPRs, 5)}
              size={64}
              color="#eab308"
              label="PRs"
              icon={<Trophy size={11} className="text-amber-400" />}
            />
          </div>
        </Card>

        {/* Muscle Readiness Strip */}
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-widest text-muted">
              Muscle Readiness
            </h3>
            <button
              type="button"
              onClick={() => navigate('/stats?section=recovery')}
              className="text-xs font-bold text-primary-400 hover:text-primary-300 cursor-pointer"
            >
              Recovery →
            </button>
          </div>
          <div className="-mx-4 -mt-2 -mb-3 flex gap-2 overflow-x-auto px-4 pt-2 pb-4 scrollbar-hide">
            {muscleRecovery.map((item) => {
              const dotClass =
                item.readiness === 'ready'
                  ? 'bg-emerald-400'
                  : item.readiness === 'recovering'
                    ? 'bg-amber-400'
                    : 'bg-red-400';
              const pctClass =
                item.readiness === 'ready'
                  ? 'text-emerald-400'
                  : item.readiness === 'recovering'
                    ? 'text-amber-400'
                    : 'text-red-400';
              return (
                <button
                  key={item.muscle}
                  type="button"
                  onClick={() => navigate(`/stats?section=recovery&muscle=${encodeURIComponent(item.muscle)}`)}
                  className="liquid-glass liquid-glass-interactive min-w-[92px] shrink-0 rounded-2xl px-3 py-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${dotClass}`} />
                    <span className="text-[11px] font-bold text-content">{item.muscle}</span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <span className={`font-mono text-xs font-bold tabular-nums ${pctClass}`}>
                      {item.recoveryPercent}%
                    </span>
                    <span className="font-mono text-[10px] font-medium text-muted tabular-nums">
                      {item.effectiveSets}s
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
          {ui.showVolumeLandmarksPulse &&
            (volumeLandmarks.underTrainedMuscles.length > 0 || volumeLandmarks.overreachingMuscles.length > 0) && (
            <div className="mt-3 pt-3 border-t border-content/10 flex items-center justify-between gap-2 flex-wrap">
              <div className="min-w-0 text-[11px]">
                {volumeLandmarks.overreachingMuscles.length > 0 ? (
                  <span className="font-bold text-red-700 dark:text-red-400">
                    Over MRV: {volumeLandmarks.overreachingMuscles.join(', ')}
                  </span>
                ) : (
                  <span className="font-semibold text-sky-700 dark:text-sky-300">
                    Under MEV ({volumeLandmarks.experienceLevel}):{' '}
                    <strong>{volumeLandmarks.underTrainedMuscles.slice(0, 3).join(', ')}</strong>
                  </span>
                )}
              </div>
              {!forecast.priority && volumeLandmarks.underTrainedMuscles.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/quick-workout?muscles=${encodeURIComponent(volumeLandmarks.underTrainedMuscles.slice(0, 3).join(','))}`,
                    )
                  }
                  className="shrink-0 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                >
                  + Hit MEV
                </button>
              )}
            </div>
          )}
        </Card>

        {/* Body Progress & Active Goal — Single Column */}
        <div className="grid grid-cols-1 gap-4">
          <Card className="flex items-center justify-between gap-3 p-4">
            <div className="flex min-w-0 items-center gap-3">
              <PremiumIcon icon={Ruler} color="primary" variant="soft" size="md" />
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-content">Body Progress</h3>
                <p className="truncate text-xs text-muted tabular-nums">
                  {latestWeight
                    ? `${latestWeight} ${unit}${
                        weightTrend.movingAvg7d !== null
                          ? ` · 7d avg ${weightTrend.movingAvg7d} ${unit}`
                          : ''
                      }`
                    : 'Start tracking weight & tape'}
                </p>
                {weightTrend.weeklyRate !== null && (
                  <p className="mt-0.5 text-[11px] font-bold text-sky-400 tabular-nums">
                    Trend: {weightTrend.weeklyRate > 0 ? '+' : ''}
                    {weightTrend.weeklyRate} {unit}/wk
                  </p>
                )}
              </div>
            </div>
            <Button
              size="sm"
              variant="subtle"
              onClick={() => setIsMeasurementModalOpen(true)}
              className="shrink-0"
            >
              Log
            </Button>
          </Card>

          <NutritionTargetsCard
            targets={nutritionTargets}
            bodyweightLabel={bwKg ? `${bwKg.rawValue} ${bwKg.rawUnit}` : null}
            onLogWeight={() => setIsMeasurementModalOpen(true)}
            todayLog={todayFuel}
            hydrationGoalMl={hydrationGoalMl}
            streaks={fuelStreaks}
            showMacrosAndSupplements={ui.showFuelMacroAndSupplements}
            onUpdateFuel={async (delta) => {
              const latestToday = getTodayFuelLog(useAppStore.getState().dailyFuelLogs);
              const updated = applyFuelPatch(latestToday, delta);
              await saveDailyFuelLog(updated);
            }}
          />

          {topGoal ? (
            <Card
              interactive
              onClick={() => navigate('/goals')}
              className="flex flex-col justify-between gap-2.5 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Target size={16} className="shrink-0 text-primary-400" />
                  <span className="truncate text-sm font-bold text-content">{topGoal.title}</span>
                  {topGoal.trackingType && topGoal.trackingType !== 'manual' && (
                    <Badge variant="info" className="text-[9px]">Auto</Badge>
                  )}
                </div>
                <span className="shrink-0 font-mono text-xs font-bold text-muted tabular-nums">
                  {topGoal.currentValue}/{topGoal.targetValue} {topGoal.unit} (
                  {computeGoalProgressPercent(topGoal)}%)
                </span>
              </div>
              <Progress value={computeGoalProgressPercent(topGoal)} />
            </Card>
          ) : (
            <Card
              interactive
              onClick={() => navigate('/goals')}
              className="flex items-center justify-between gap-3 p-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                <PremiumIcon icon={Target} color="primary" variant="soft" size="md" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-content">Set a Training Goal</h3>
                  <p className="truncate text-xs text-muted">
                    Track 1RM targets, weight, or weekly streak
                  </p>
                </div>
              </div>
              <ArrowRight size={16} className="shrink-0 text-muted" />
            </Card>
          )}
        </div>

        {/* Subtle Daily Quote Footer */}
        <p className="pt-1 text-center text-xs font-medium italic text-muted/80">
          “{quote || "Excuses don't burn calories."}”
        </p>
        </div>
      </PullToRefresh>

      <MeasurementModal
        isOpen={isMeasurementModalOpen}
        onClose={() => setIsMeasurementModalOpen(false)}
        onSaved={() => {
          setIsMeasurementModalOpen(false);
          hydrate();
        }}
      />

      <ConfirmModal
        isOpen={draftToRecover !== null}
        title="Resume as a standalone workout?"
        message="The original program or workout day is unavailable. You can continue with your saved exercises and sets as a standalone workout."
        confirmText="Resume standalone"
        cancelText="Keep draft"
        onConfirm={resumeRecoveredDraft}
        onCancel={() => setDraftToRecover(null)}
      />

      <CardioLogModal
        isOpen={isCardioModalOpen}
        onClose={() => setIsCardioModalOpen(false)}
      />

      {isWeeklyDigestOpen && (
        <React.Suspense fallback={null}>
          <WeeklyDigestModal
            isOpen={isWeeklyDigestOpen}
            onClose={() => setIsWeeklyDigestOpen(false)}
            sessions={sessions}
            measurements={measurements}
            customExercises={customExercises}
            unit={unit}
          />
        </React.Suspense>
      )}
    </>
  );
}
