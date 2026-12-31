import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/Tabs';
import { format, startOfDay, formatISO } from 'date-fns';
import { trainingWeek } from '../../utils/trainingWeek';
import { TrainingTrends } from './TrainingTrends';
import { Flame, TrendingUp, Activity, Trophy, ArrowUp, Zap, Ruler, Calendar, Dumbbell, Gauge, Download, Share2, Droplets, Plus, Trash2 } from 'lucide-react';
import { PremiumIcon, FilledIcon } from '../../components/ui/PremiumIcon';
import { WorkoutHeatmap } from '../../components/ui/WorkoutHeatmap';
import { CardioLogModal } from '../../components/ui/CardioLogModal';
import { MuscleGroupChart, getMuscleColor } from '../../components/ui/MuscleGroupChart';
import { MuscleRecoveryCard } from '../../components/ui/MuscleRecoveryCard';
import { VolumeLandmarksCard } from '../../components/ui/VolumeLandmarksCard';
import { FormTrendsCard } from '../../components/ui/FormTrendsCard';
import { CoachingInsightsCard } from '../../components/ui/CoachingInsightsCard';
import { StrengthStandardsCard } from '../../components/ui/StrengthStandardsCard';
import { getExerciseMuscleGroups } from '../../data/exercises';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import { useAppStore } from '../../store/useAppStore';
import { useLocalMedia } from '../../store/useLocalMedia';
import { db } from '../../storage/db';
import { computeEffortSummary, computeStreaks, computeTopEstimated1RMs, flattenPRs } from '../../utils/analytics';
import { computeMeasurementTrend } from '../../utils/bodyTrends';
import {
  detectLiftPlateaus,
  forecastStrengthGoals,
} from '../../utils/coachingInsights';
import {
  computeMuscleRecovery,
  resolveExerciseBroadMuscles,
  isTrackedMuscleGroup,
  type BroadMuscleGroup,
} from '../../utils/muscleRecovery';
import { computeWeeklyVolumeLandmarks } from '../../utils/volumeLandmarks';
import {
  computeStrengthStandards,
  computeSymmetryBalance,
  computeTrainingMilestones,
} from '../../utils/strengthStandards';
import {
  buildPRTimeline,
  findPreviousComparableSession,
  getPRTimelineExercises,
} from '../../utils/sessionComparison';
import {
  buildMonthlyReportData,
  openPrintableMonthlyReport,
} from '../../utils/monthlyReport';
import { downloadCSV, formatSessionsToCSV } from '../../utils/sessionExport';
import { rpeToRir } from '../../utils/strength';
import { calculateSetWorkingVolume, inferTrackingModeFromName } from '../../utils/exerciseModes';
import { CARDIO_ACTIVITY_META, computeWeeklyCardioSummary } from '../../utils/conditioning';
import { computeFuelStreaks } from '../../utils/fuelTracker';
import { getUiVisibility } from '../../utils/uiMode';
import { generateId } from '../../utils/uuid';
import type { FormReview, ProgressPhoto, WorkoutSession } from '../../types';
import { SessionCompareModal } from './SessionCompareModal';
import { SessionEditorModal } from './SessionEditorModal';
import { SessionHistoryCard } from './SessionHistoryCard';

const WeeklyDigestModal = React.lazy(() =>
  import('../../components/ui/WeeklyDigestModal').then((m) => ({ default: m.WeeklyDigestModal })),
);
const BodyCompositionCard = React.lazy(() =>
  import('../../components/ui/BodyCompositionCard').then((m) => ({ default: m.BodyCompositionCard })),
);
const FormReviewModal = React.lazy(() =>
  import('../workouts/components/FormReviewModal').then((m) => ({ default: m.FormReviewModal })),
);
const FormCompareModal = React.lazy(() =>
  import('../workouts/components/FormCompareModal').then((m) => ({ default: m.FormCompareModal })),
);
const VideoUploadFormModal = React.lazy(() =>
  import('../workouts/components/VideoUploadFormModal').then((m) => ({ default: m.VideoUploadFormModal })),
);

export { computeStreaks, flattenPRs };

const EMPTY_PHOTOS: ProgressPhoto[] = [];
const EMPTY_REVIEWS: FormReview[] = [];

export function AnalyticsPage() {
  // ── Zustand store ────────────────────────────────────────────────
  const sessions = useAppStore((s) => s.sessions);
  const programs = useAppStore((s) => s.programs);
  const measurements = useAppStore((s) => s.measurements);
  const customExercises = useAppStore((s) => s.customExercises);
  const readinessCheckins = useAppStore(s => s.readinessCheckins);
  const goals = useAppStore((s) => s.goals);
  const cardioLogs = useAppStore((s) => s.cardioLogs);
  const dailyFuelLogs = useAppStore((s) => s.dailyFuelLogs);
  const deleteCardioLog = useAppStore((s) => s.deleteCardioLog);
  const saveCardioLog = useAppStore((s) => s.saveCardioLog);
  const deleteFormReview = useAppStore((s) => s.deleteFormReview);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const settings = useAppStore((s) => s.settings);
  const hydrate = useAppStore((s) => s.hydrate);
  const isHydrated = useAppStore((s) => s.isHydrated);

  // ── Navigation & Deep-Link State ─────────────────────────────────
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sectionParam = searchParams.get('section');
  const rawMuscleParam = searchParams.get('muscle');
  const initialRecoveryMuscle: BroadMuscleGroup | null =
    rawMuscleParam && isTrackedMuscleGroup(rawMuscleParam) ? rawMuscleParam : null;
  const recoverySectionRef = useRef<HTMLDivElement>(null);

  // ── Local UI state ───────────────────────────────────────────────
  const [selectedType, setSelectedType] = useState('weight');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'history'>('overview');
  const [prView, setPrView] = useState<'best' | 'timeline'>('best');
  const [prExerciseFilter, setPrExerciseFilter] = useState('');
  const [prTypeFilter, setPrTypeFilter] = useState<'all' | 'weight' | '1rm'>('all');
  const [compareState, setCompareState] = useState<{
    isOpen: boolean;
    session: WorkoutSession | null;
    baseline: WorkoutSession | null;
  }>({ isOpen: false, session: null, baseline: null });
  const [editingSession, setEditingSession] = useState<WorkoutSession | null>(null);
  const [isWeeklyDigestOpen, setIsWeeklyDigestOpen] = useState(false);
  const [activeFormReviewId, setActiveFormReviewId] = useState<string | null>(null);
  const [isFormCompareOpen, setIsFormCompareOpen] = useState(false);
  const [isVideoUploadOpen, setIsVideoUploadOpen] = useState(false);
  const [isCardioModalOpen, setIsCardioModalOpen] = useState(false);

  useEffect(() => { if (!isHydrated) hydrate(); }, [hydrate, isHydrated]);

  useEffect(() => {
    if (sectionParam === 'recovery' || initialRecoveryMuscle) {
      setActiveTab('overview');
      const timer = window.setTimeout(() => {
        recoverySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [sectionParam, initialRecoveryMuscle]);

  const { days: volumeData, recent: weekSessions } = trainingWeek(sessions, Date.now());
  const { current: currentStreak, longest: longestStreak } = useMemo(() => computeStreaks(sessions), [sessions]);
  const allPRs = useMemo(() => flattenPRs(sessions), [sessions]);
  const top1RMs = useMemo(() => computeTopEstimated1RMs(sessions), [sessions]);
  const sortedSessionsDesc = useMemo(() => [...sessions].sort((a, b) => b.date - a.date), [sessions]);
  const unit = settings?.weightUnit || 'kg';
  const ui = getUiVisibility(settings);
  const showOverview = isHydrated && activeTab === 'overview';
  const progressPhotos = useLocalMedia(
    'progressPhotosRevision',
    showOverview && ui.showBodyCompositionCard ? db.getProgressPhotos : null,
  ) ?? EMPTY_PHOTOS;
  const formReviews = useLocalMedia(
    'formReviewsRevision',
    showOverview || isFormCompareOpen || activeFormReviewId ? db.getFormReviews : null,
  ) ?? EMPTY_REVIEWS;
  const activeFormReview = formReviews.find((review) => review.id === activeFormReviewId) ?? null;
  const effortScale = settings?.effortScale || 'rpe';
  const effortSummary = computeEffortSummary(sessions, 7);
  const measurementTrend = computeMeasurementTrend(measurements, selectedType);
  const prTimelineExercises = getPRTimelineExercises(sessions);
  const prTimeline = buildPRTimeline(sessions, {
    exerciseFilter: prExerciseFilter || undefined,
    typeFilter: prTypeFilter,
  });
  const muscleRecovery = useMemo(() => computeMuscleRecovery(sessions, {
    customExercises, readinessCheckins,
    resolveFallbackMuscles: getExerciseMuscleGroups,
  }), [sessions, customExercises, readinessCheckins]);
  const activeProgExp = programs.find((p) => p.status === 'active')?.experienceLevel;
  const volumeLandmarks = useMemo(
    () =>
      computeWeeklyVolumeLandmarks(sessions, {
        experienceLevel: settings?.trainingExperience || activeProgExp || 'intermediate',
        customExercises,
        resolveFallbackMuscles: getExerciseMuscleGroups,
      }),
    [sessions, settings?.trainingExperience, activeProgExp, customExercises],
  );

  const strengthStandards = useMemo(
    () => computeStrengthStandards(sessions, measurements, unit),
    [sessions, measurements, unit],
  );
  const symmetryBalance = useMemo(
    () =>
      computeSymmetryBalance(sessions, {
        windowDays: 30,
        customExercises,
        resolveFallbackMuscles: getExerciseMuscleGroups,
      }),
    [sessions, customExercises],
  );
  const milestonesSummary = useMemo(
    () => computeTrainingMilestones(sessions, measurements, unit),
    [sessions, measurements, unit],
  );
  const plateaus = useMemo(
    () => detectLiftPlateaus(sessions, { unit }),
    [sessions, unit],
  );
  const strengthForecasts = useMemo(
    () => forecastStrengthGoals(sessions, goals, strengthStandards, { unit }),
    [sessions, goals, strengthStandards, unit],
  );
  const weeklyCardio = useMemo(
    () => computeWeeklyCardioSummary(cardioLogs),
    [cardioLogs],
  );
  const fuelStreaks = useMemo(
    () => computeFuelStreaks(dailyFuelLogs, settings?.hydrationGoalMl || 3000),
    [dailyFuelLogs, settings?.hydrationGoalMl],
  );

  const handleQuickSaveBodyweight = async (value: number) => {
    await useAppStore.getState().saveMeasurement({
      id: generateId(),
      date: Date.now(),
      type: 'weight',
      value,
      unit,
    });
    toast.success(`Logged bodyweight: ${value} ${unit}`);
  };

  // Compute muscle group volume (last 7 days, working sets only)
  const muscleVolumeMap = new Map<string, number>();
  weekSessions.forEach(s => {
    (s.exercisesSnapshot || []).forEach(ex => {
      const primary = resolveExerciseBroadMuscles(ex, customExercises, getExerciseMuscleGroups).primary ?? 'Other';
      const mode = ex.trackingMode ?? inferTrackingModeFromName(ex.name, ex.equipment);
      const exVolume = ex.sets.reduce((sum, set) => sum + calculateSetWorkingVolume(set, mode), 0);
      if (!exVolume) return;
      muscleVolumeMap.set(primary, (muscleVolumeMap.get(primary) || 0) + exVolume);
    });
  });
  const muscleGroupData = Array.from(muscleVolumeMap.entries())
    .map(([name, volume]) => ({ name, volume, color: getMuscleColor(name) }))
    .sort((a, b) => b.volume - a.volume);

  // Filter sessions for the selected date
  const filteredSessions = selectedDate
    ? sortedSessionsDesc.filter(s => {
        if (!s.date || isNaN(new Date(s.date).getTime())) return false;
        return formatISO(startOfDay(new Date(s.date)), { representation: 'date' }) === selectedDate;
      })
    : sortedSessionsDesc;

  const handleDateClick = (dateStr: string) => {
    setSelectedDate(prev => prev === dateStr ? null : dateStr);
    setActiveTab('history');
  };

  return (
    <PullToRefresh onRefresh={hydrate} className="px-4 pt-5 pb-6">
      <div className="mb-5 flex items-center justify-between gap-3 pt-safe">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary-400">
            Performance
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight text-content">Stats &amp; History</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              const report = buildMonthlyReportData({
                sessions,
                cardioLogs,
                dailyFuelLogs,
                measurements,
                settings,
              });
              const mode = openPrintableMonthlyReport(report, unit === 'lbs' ? 'lbs' : 'kg');
              if (mode === 'downloaded') {
                toast.success('Downloaded printable 30-day HTML report');
              }
            }}
          >
            <Download size={14} />
            Report
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setIsWeeklyDigestOpen(true)}
          >
            <Share2 size={14} />
            Recap
          </Button>
        </div>
      </div>

      {/* Tab Switcher */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => {
          const next = val as 'overview' | 'history';
          setActiveTab(next);
          if (next === 'overview') setSelectedDate(null);
        }}
        className="mb-6"
      >
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
      </Tabs>

      {showOverview && (
        <div className="mb-6">
          <TrainingTrends sessions={sessions} measurements={measurements} customExercises={customExercises} unit={unit} />
        </div>
      )}

      {/* Activity Calendar — always visible */}
      {sessions.length > 0 && (
        <div className="mb-6">
          <h2 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted">
            <Calendar size={14} className="text-primary-400" /> Activity Calendar
            {selectedDate && (
              <button
                onClick={() => setSelectedDate(null)}
                className="ml-auto text-[10px] font-bold uppercase tracking-widest text-primary-400 cursor-pointer"
              >
                Clear Filter
              </button>
            )}
          </h2>
          <Card className="p-4">
            <WorkoutHeatmap sessions={sessions} unit={unit} selectedDate={selectedDate} onDateClick={handleDateClick} />
          </Card>
          {selectedDate && (
            <p className="mt-2 text-center text-xs font-bold text-primary-400">
              Showing: {format(new Date(selectedDate), 'EEEE, MMMM d, yyyy')}
            </p>
          )}
        </div>
      )}

      {activeTab === 'overview' ? (
        <>
          {/* Stat cards — 2-col Mobile First Grid */}
          <div className="mb-6 grid grid-cols-2 gap-3">
            <Card className="p-4">
              <div className="mb-2 flex items-center gap-2 text-orange-400">
                <Flame size={16} />
                <span className="text-xs font-bold uppercase tracking-wider">Streak</span>
              </div>
              <div className="font-mono text-2xl font-extrabold text-content tabular-nums">
                {currentStreak} <span className="text-xs font-medium text-muted">days</span>
              </div>
            </Card>

            <Card className="p-4">
              <div className="mb-2 flex items-center gap-2 text-primary-400">
                <Zap size={16} />
                <span className="text-xs font-bold uppercase tracking-wider">Best Streak</span>
              </div>
              <div className="font-mono text-2xl font-extrabold text-content tabular-nums">
                {longestStreak} <span className="text-xs font-medium text-muted">days</span>
              </div>
            </Card>

            <Card className="p-4">
              <div className="mb-2 flex items-center gap-2 text-sky-400">
                <TrendingUp size={16} />
                <span className="text-xs font-bold uppercase tracking-wider">Workouts</span>
              </div>
              <div className="font-mono text-2xl font-extrabold text-content tabular-nums">{sessions.length}</div>
            </Card>

            <Card className="p-4">
              <div className="mb-2 flex items-center gap-2 text-emerald-400">
                <Trophy size={16} />
                <span className="text-xs font-bold uppercase tracking-wider">Total PRs</span>
              </div>
              <div className="font-mono text-2xl font-extrabold text-content tabular-nums">
                {sessions.reduce((sum, s) => sum + (s.PRs?.length || 0), 0)}
              </div>
            </Card>
          </div>

          {/* Muscle Recovery & Body Map (Prominent Flagship Section) */}
          <div ref={recoverySectionRef} className="scroll-mt-4">
            <h2 className="text-xl font-bold mb-4 mt-2 flex items-center gap-2">
              <FilledIcon icon={Activity} size={20} className="text-emerald-400" /> Muscle Recovery &amp; Body Map
            </h2>
            <Card className="p-4 mb-8">
              <MuscleRecoveryCard
                items={muscleRecovery}
                sessions={sessions}
                customExercises={customExercises}
                unit={unit}
                initialSelectedMuscle={initialRecoveryMuscle}
                onStartFreestyle={(muscles) =>
                  navigate(`/quick-workout?muscles=${encodeURIComponent(muscles.join(','))}`)
                }
              />
            </Card>
          </div>

          {/* Volume chart */}
          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold tracking-tight">
            <FilledIcon icon={Activity} size={18} className="text-primary-400" /> Volume (7 days)
          </h2>
          <Card className="mb-6 h-60 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={volumeData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                <XAxis dataKey="date" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={v => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-default)',
                    borderRadius: '12px',
                    color: 'var(--text-primary)',
                  }}
                  itemStyle={{ color: 'var(--theme-400)' }}
                  formatter={(v) => [`${Number(v ?? 0).toLocaleString()} ${unit}`, 'Volume']}
                />
                <Bar dataKey="volume" fill="var(--theme-500)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </Card>

          {/* Muscle Group Volume */}
          <h2 className="text-xl font-bold mb-4 mt-8 flex items-center gap-2">
            <FilledIcon icon={Dumbbell} size={20} className="text-primary-400" /> Muscle Groups (7 days)
          </h2>
          <Card className="p-4 mb-6">
            <MuscleGroupChart data={muscleGroupData} unit={unit} />
          </Card>

          {ui.showVolumeLandmarksCard && (
            <div className="mb-8">
              <VolumeLandmarksCard
                summary={volumeLandmarks}
                onChangeExperience={(level) => updateSettings({ trainingExperience: level })}
                onStartFreestyle={(muscles) =>
                  navigate(`/quick-workout?muscles=${encodeURIComponent(muscles.join(','))}`)
                }
              />
            </div>
          )}

          {(ui.showFormTrendsCard || formReviews.length > 0) && (
            <div className="mb-8">
              <FormTrendsCard
                reviews={formReviews}
                onOpenReview={(rev) => setActiveFormReviewId(rev.id)}
                onOpenCompare={() => setIsFormCompareOpen(true)}
                onOpenUploadVideo={() => setIsVideoUploadOpen(true)}
              />
            </div>
          )}

          {/* Training Effort (7 days) */}
          {ui.showTrainingEffortCard && (
            <>
              <h2 className="text-xl font-bold mb-4 mt-8 flex items-center gap-2">
                <FilledIcon icon={Zap} size={20} className="text-amber-400" /> Training Effort (7 days)
              </h2>
              <Card className="p-4 mb-8">
                {effortSummary.workingSetsCount === 0 && effortSummary.ratedSetsCount === 0 ? (
                  <div className="flex flex-col items-center justify-center py-6 text-center text-muted">
                    <Zap size={28} className="mb-2 opacity-30" />
                    <p className="text-sm">Log set types (W/D/F) and RPE/RIR during workouts to track training intensity.</p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="rounded-xl bg-page/20 border border-content/5 p-3 text-center">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-muted">
                          Avg {effortScale.toUpperCase()}
                        </span>
                        <p className="mt-1 text-xl font-black text-emerald-400 tabular-nums">
                          {effortSummary.avgRpe !== null
                            ? effortScale === 'rir'
                              ? rpeToRir(effortSummary.avgRpe)
                              : effortSummary.avgRpe
                            : '—'}
                        </p>
                        <span className="block text-[10px] text-muted mt-0.5">
                          {effortSummary.ratedSetsCount > 0 ? `${effortSummary.ratedSetsCount} rated` : 'Unrated'}
                        </span>
                      </div>

                      <div className="rounded-xl bg-page/20 border border-content/5 p-3 text-center">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-muted">
                          Hard Sets
                        </span>
                        <p className="mt-1 text-xl font-black text-amber-400 tabular-nums">
                          {effortSummary.hardSetsCount}
                        </p>
                        <span className="block text-[10px] text-muted mt-0.5">
                          {effortScale === 'rir' ? 'RIR ≤ 2' : 'RPE 8+'}
                        </span>
                      </div>

                      <div className="rounded-xl bg-page/20 border border-content/5 p-3 text-center">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-muted">
                          Failure / Drop
                        </span>
                        <p className="mt-1 text-xl font-black text-red-400 tabular-nums">
                          {effortSummary.failureSetsCount}F · {effortSummary.dropSetsCount}D
                        </p>
                        <span className="block text-[10px] text-muted mt-0.5">
                          of {effortSummary.workingSetsCount} sets
                        </span>
                      </div>
                    </div>

                    {effortSummary.warmupSetsCount > 0 && (
                      <p className="mt-3 text-center text-[11px] font-medium text-sky-400/80">
                        {effortSummary.warmupSetsCount} warmup {effortSummary.warmupSetsCount === 1 ? 'set' : 'sets'} logged &amp; excluded from volume/PRs
                      </p>
                    )}
                  </>
                )}
              </Card>
            </>
          )}
          
          {/* Cardio & Conditioning (7 days) */}
          <div className="mb-4 mt-8 flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold flex items-center gap-2">
              <FilledIcon icon={Activity} size={20} className="text-sky-400" /> Cardio &amp; Conditioning (7d)
            </h2>
            <button
              type="button"
              onClick={() => setIsCardioModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-500/35 bg-sky-500/15 px-3 py-1.5 text-xs font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-500/25 cursor-pointer"
            >
              <Plus size={13} /> Log Cardio
            </button>
          </div>
          <Card className="p-4 mb-6 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-content/8 bg-page/25 p-2.5 text-center">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                  Weekly Mins
                </span>
                <p className="mt-0.5 font-mono text-lg font-black text-sky-700 dark:text-sky-300 tabular-nums">
                  {weeklyCardio.totalMinutes}m
                </p>
                <span className="text-[10px] text-muted">{weeklyCardio.sessionCount} sessions</span>
              </div>
              <div className="rounded-xl border border-content/8 bg-page/25 p-2.5 text-center">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                  Zone 2 / HIIT
                </span>
                <p className="mt-0.5 font-mono text-sm font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {weeklyCardio.zone2Minutes}m / {weeklyCardio.hiitMinutes}m
                </p>
                <span className="text-[10px] text-muted">Intensity split</span>
              </div>
              <div className="rounded-xl border border-content/8 bg-page/25 p-2.5 text-center">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                  Est. Burn
                </span>
                <p className="mt-0.5 font-mono text-lg font-black text-orange-700 dark:text-orange-300 tabular-nums">
                  {weeklyCardio.totalCalories}
                </p>
                <span className="text-[10px] text-muted">
                  {weeklyCardio.totalDistanceKm > 0 ? `${weeklyCardio.totalDistanceKm} km` : 'kcal'}
                </span>
              </div>
            </div>

            {cardioLogs.length > 0 && (
              <div className="divide-y divide-content/5 border-t border-content/10 pt-2">
                {[...cardioLogs]
                  .sort((a, b) => b.date - a.date)
                  .slice(0, 4)
                  .map((c) => {
                    const label = CARDIO_ACTIVITY_META.find((m) => m.id === c.activity)?.label || c.activity;
                    return (
                      <div key={c.id} className="flex items-center justify-between gap-2 py-2 first:pt-1 last:pb-0 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-content truncate">
                            {label} · {c.durationMinutes} min
                            {c.distanceKm ? ` · ${c.distanceKm} km` : ''}
                          </p>
                          <p className="text-[11px] text-muted">
                            {format(c.date, 'MMM d')} · {c.intensity.toUpperCase()}
                            {c.note ? ` · ${c.note}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteCardioLog(c.id);
                            toast('Cardio entry deleted', {
                              duration: 5000,
                              action: {
                                label: 'Undo',
                                onClick: () => {
                                  saveCardioLog(c);
                                },
                              },
                            });
                          }}
                          aria-label="Delete cardio entry"
                          className="shrink-0 p-1.5 text-muted hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    );
                  })}
              </div>
            )}
          </Card>

          {/* Daily Hydration & Fuel Streak Summary */}
          <Card className="p-4 mb-8">
            <div className="flex items-center gap-2 mb-3">
              <Droplets size={16} className="text-sky-500" />
              <h3 className="text-sm font-extrabold text-content">
                {ui.showFuelMacroAndSupplements ? 'Hydration & Fuel Streaks (7d)' : 'Hydration Consistency (7d)'}
              </h3>
            </div>
            <div className={`grid gap-2 ${ui.showFuelMacroAndSupplements ? 'grid-cols-3' : 'grid-cols-2'}`}>
              <div className="rounded-xl border border-content/8 bg-page/25 p-2.5 text-center">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">Avg Water</span>
                <p className="mt-0.5 font-mono text-base font-black text-sky-700 dark:text-sky-300 tabular-nums">
                  {(fuelStreaks.avgWater7dMl / 1000).toFixed(1)}L
                </p>
              </div>
              <div className="rounded-xl border border-content/8 bg-page/25 p-2.5 text-center">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">Water Streak</span>
                <p className="mt-0.5 font-mono text-base font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {fuelStreaks.hydrationStreakDays}d
                </p>
              </div>
              {ui.showFuelMacroAndSupplements && (
                <div className="rounded-xl border border-content/8 bg-page/25 p-2.5 text-center">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">Creatine / Pro</span>
                  <p className="mt-0.5 font-mono text-base font-black text-amber-800 dark:text-amber-300 tabular-nums">
                    {fuelStreaks.creatineStreakDays}d · {fuelStreaks.avgProtein7dGrams}g
                  </p>
                </div>
              )}
            </div>
          </Card>

          {/* Body Measurements Chart */}
          <h2 className="text-xl font-bold mb-4 mt-8 flex items-center gap-2">
            <FilledIcon icon={Ruler} size={20} className="text-blue-400" /> Body Measurements
          </h2>
          <Card className="p-4 mb-8">
            <div className="-mx-1 -mt-1.5 flex gap-2 overflow-x-auto px-1 pt-1.5 pb-4 scrollbar-hide">
              {['weight', 'chest', 'arms', 'waist', 'thighs', 'calves'].map(t => (
                <button
                  key={t}
                  onClick={() => setSelectedType(t)}
                  className={`whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-bold transition-all ${
                    selectedType === t 
                    ? 'bg-blue-500 text-white shadow-md shadow-blue-500/30'
                    : 'bg-page/5 dark:bg-content/5 text-muted hover:bg-page/10'
                  }`}
                >
                  {t.charAt(0).toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
            
            {measurementTrend.series.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center text-muted">
                <Ruler size={32}className="mb-2 opacity-30" />
                <p className="text-sm">No measurements recorded for this type yet.</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2 mb-4">
                  <div className="rounded-xl bg-page/20 border border-content/5 p-2.5 text-center">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                      Latest
                    </span>
                    <p className="mt-0.5 text-sm font-black text-content tabular-nums">
                      {measurementTrend.latest?.value} {measurementTrend.latest?.unit}
                    </p>
                  </div>
                  <div className="rounded-xl bg-page/20 border border-content/5 p-2.5 text-center">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                      7d Avg
                    </span>
                    <p className="mt-0.5 text-sm font-black text-emerald-400 tabular-nums">
                      {measurementTrend.movingAvg7d ?? '—'} {measurementTrend.latest?.unit}
                    </p>
                  </div>
                  <div className="rounded-xl bg-page/20 border border-content/5 p-2.5 text-center">
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                      {measurementTrend.weeklyRate !== null ? 'Weekly Rate' : 'Change'}
                    </span>
                    <p className="mt-0.5 text-sm font-black text-blue-400 tabular-nums">
                      {measurementTrend.weeklyRate !== null
                        ? `${measurementTrend.weeklyRate > 0 ? '+' : ''}${measurementTrend.weeklyRate}/wk`
                        : measurementTrend.deltaFromPrevious !== null
                          ? `${measurementTrend.deltaFromPrevious > 0 ? '+' : ''}${measurementTrend.deltaFromPrevious}`
                          : '—'}
                    </p>
                  </div>
                </div>

                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={measurementTrend.series}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                      <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} />
                      <YAxis stroke="var(--text-muted)" fontSize={11} tickLine={false} axisLine={false} domain={['auto', 'auto']} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--bg-elevated)',
                          border: '1px solid var(--border-default)',
                          borderRadius: '12px',
                          color: 'var(--text-primary)',
                        }}
                        formatter={(v, name) => {
                          const unitLabel = measurementTrend.latest?.unit || '';
                          return [`${Number(v ?? 0)} ${unitLabel}`, name === 'movingAvg7d' ? '7d Avg' : 'Value'];
                        }}
                      />
                      <Line type="monotone" dataKey="value" stroke="var(--theme-500)" strokeWidth={3} dot={{ r: 4, fill: 'var(--bg-card)', strokeWidth: 2 }} activeDot={{ r: 6 }} />
                      <Line type="monotone" dataKey="movingAvg7d" stroke="#10b981" strokeDasharray="5 5" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}
          </Card>

          {/* Body Composition (Navy BF%, Lean Mass, FFMI & Before/After Progress Photos) */}
          {ui.showBodyCompositionCard && (
            <React.Suspense fallback={null}>
              <BodyCompositionCard
                measurements={measurements}
                photos={progressPhotos}
                settings={settings}
                onUpdateSettings={(patch) => useAppStore.getState().updateSettings(patch)}
                onSaveMeasurement={(m) => useAppStore.getState().saveMeasurement(m)}
                onSavePhoto={(p) => useAppStore.getState().saveProgressPhoto(p)}
                onDeletePhoto={(id) => useAppStore.getState().deleteProgressPhoto(id)}
              />
            </React.Suspense>
          )}

          {/* Strength Standards & 30-Day Training Balance */}
          {ui.showStrengthStandardsCard && (
            <StrengthStandardsCard
              standards={strengthStandards}
              symmetry={symmetryBalance}
              unit={unit}
              milestonesUnlocked={milestonesSummary.unlockedCount}
              milestonesTotal={milestonesSummary.totalCount}
              onLogBodyweight={handleQuickSaveBodyweight}
              onViewMilestones={() => navigate('/goals?tab=milestones')}
            />
          )}

          {/* Plateau Detector & Strength Goal ETA Forecasts */}
          {ui.showCoachingInsightsCard && (
            <CoachingInsightsCard
              plateaus={plateaus}
              forecasts={strengthForecasts}
              unit={unit}
            />
          )}

          {/* Strength Benchmarks (Est. 1RM) */}
          {ui.showStrengthBenchmarksCard && (
            <>
              <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
                <FilledIcon icon={Gauge} size={20} className="text-emerald-400" /> Strength Benchmarks (Est. 1RM)
              </h2>
              <Card className="p-4 mb-8">
                {top1RMs.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center text-muted">
                    <Gauge size={32} className="mb-2 opacity-30" />
                    <p className="text-sm">Log completed sets to see estimated 1RM benchmarks.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-content/5">
                    {top1RMs.slice(0, 10).map((item, i) => (
                      <div key={item.exerciseName + i} className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
                        <div className="flex items-center gap-3 min-w-0 pr-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 font-black text-xs">
                            {i + 1}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-content truncate">{item.exerciseName}</p>
                            <p className="text-xs text-muted">
                              Best set: {item.weight} {unit} × {item.reps} · {format(item.date, 'MMM d, yyyy')}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-black text-emerald-400 tabular-nums">
                            {item.e1rm} {unit}
                          </p>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-muted">e1RM</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </>
          )}

          {/* PR table & Progression Timeline */}
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-xl font-bold flex items-center gap-2">
              <FilledIcon icon={Trophy} size={20} className="text-yellow-500" /> Personal Records
            </h2>
            {ui.showPRTimelineToggle && (
              <div className="flex gap-1 rounded-xl bg-surface p-1 border border-content/5">
                <button
                  type="button"
                  onClick={() => setPrView('best')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-all ${
                    prView === 'best' ? 'bg-primary-500 text-white shadow-sm' : 'text-muted hover:text-content'
                  }`}
                >
                  Best PRs
                </button>
                <button
                  type="button"
                  onClick={() => setPrView('timeline')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-all ${
                    prView === 'timeline' ? 'bg-primary-500 text-white shadow-sm' : 'text-muted hover:text-content'
                  }`}
                >
                  Timeline
                </button>
              </div>
            )}
          </div>

          <Card className="p-4">
            {prView === 'best' || !ui.showPRTimelineToggle ? (
              allPRs.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-center text-muted">
                  <Trophy size={32}className="mb-2 opacity-30" />
                  <p className="text-sm">Keep pushing to hit new personal records!</p>
                </div>
              ) : (
                <div className="divide-y divide-content/5">
                  {allPRs.slice(0, 20).map((pr, i) => (
                    <div key={i} className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-yellow-500/10 text-yellow-500">
                          <Trophy size={14}/>
                        </div>
                        <div>
                          <p className="text-sm font-bold text-content ">{pr.exerciseName}</p>
                          <p className="text-xs text-muted">{format(pr.date, 'MMM d, yyyy')}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-black text-content flex items-center gap-1 justify-end">
                          <ArrowUp size={12}className="text-emerald-400" />
                          {pr.value} {pr.type === '1rm' ? `${unit} e1RM` : pr.type === 'weight' ? unit : pr.type === 'reps' ? 'reps' : 'vol'}
                        </p>
                        <p className="text-[10px] text-muted">was {pr.previousValue}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <div className="space-y-4">
                {prTimelineExercises.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
                      <button
                        type="button"
                        onClick={() => setPrExerciseFilter('')}
                        className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold border transition-all ${
                          prExerciseFilter === ''
                            ? 'bg-primary-500 text-white border-primary-500'
                            : 'bg-surface text-muted border-content/10 hover:text-content'
                        }`}
                      >
                        All Exercises
                      </button>
                      {prTimelineExercises.map((exName) => (
                        <button
                          key={exName}
                          type="button"
                          onClick={() => setPrExerciseFilter(exName)}
                          className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold border transition-all ${
                            prExerciseFilter.toLowerCase() === exName.toLowerCase()
                              ? 'bg-primary-500 text-white border-primary-500'
                              : 'bg-surface text-muted border-content/10 hover:text-content'
                          }`}
                        >
                          {exName}
                        </button>
                      ))}
                    </div>

                    <div className="flex gap-1.5">
                      {(['all', 'weight', '1rm'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setPrTypeFilter(t)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border transition-all ${
                            prTypeFilter === t
                              ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                              : 'bg-surface text-muted border-content/10 hover:text-content'
                          }`}
                        >
                          {t === 'all' ? 'All Types' : t === 'weight' ? 'Weight' : 'Est. 1RM'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {prTimeline.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center text-muted">
                    <Trophy size={32} className="mb-2 opacity-30" />
                    <p className="text-sm">No PR milestones match this filter yet.</p>
                  </div>
                ) : (
                  <div className="relative pl-5 space-y-3 before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-[2px] before:bg-content/10">
                    {prTimeline.slice(0, 30).map((entry) => (
                      <div key={entry.id} className="relative">
                        <span
                          className={`absolute -left-5 top-3 h-3.5 w-3.5 rounded-full border-2 border-card ${
                            entry.isLatestForExerciseType ? 'bg-amber-400' : 'bg-emerald-400'
                          }`}
                        />
                        <div className="rounded-xl bg-page/20 border border-content/5 p-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-sm font-bold text-content truncate">{entry.exerciseName}</p>
                              {entry.isLatestForExerciseType && (
                                <span className="rounded bg-amber-500/20 border border-amber-500/35 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-400">
                                  Peak
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-muted mt-0.5">
                              {format(entry.date, 'MMM d, yyyy')} · {entry.type === '1rm' ? 'Est. 1RM' : entry.type === 'weight' ? 'Weight' : entry.type}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-black text-content tabular-nums">
                              {entry.value}{' '}
                              <span className="text-xs font-semibold text-muted">
                                {entry.type === '1rm' || entry.type === 'weight' ? unit : ''}
                              </span>
                            </p>
                            <p className="text-[11px] font-bold text-emerald-400 tabular-nums">
                              {entry.previousValue > 0 ? `+${entry.gain}` : 'First PR'}
                              {entry.gainPct !== null ? ` (+${entry.gainPct}%)` : ''}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>

          {ui.isBeginner && (
            <Card className="mt-6 flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="text-sm font-bold text-content">Beginner UI Active</p>
                <p className="text-xs text-muted">
                  Unlock Volume Landmarks, Strength Standards, Plateau Watch &amp; Effort analytics.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="shrink-0"
                onClick={() => {
                  updateSettings({ uiMode: 'pro' });
                  toast.success('Switched to Pro UI');
                }}
              >
                Switch to Pro UI
              </Button>
            </Card>
          )}
        </>
      ) : (
        /* ── HISTORY TAB ───────────────────────────────── */
        <>
          {sessions.length > 0 && (
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-muted">
                {filteredSessions.length} {filteredSessions.length === 1 ? 'Session' : 'Sessions'}
                {selectedDate ? ' on selected date' : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  const csv = formatSessionsToCSV(sessions, programs, unit);
                  downloadCSV(csv, `dragoriano-history-${new Date().toISOString().split('T')[0]}.csv`);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-surface border border-content/10 px-3 py-1.5 text-xs font-bold text-content hover:bg-content/10 transition-colors shrink-0"
              >
                <Download size={13} />
                <span>Export CSV</span>
              </button>
            </div>
          )}

          {filteredSessions.length === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center text-center">
              <Calendar size={32}className="mb-3 text-muted opacity-30" />
              <h3 className="text-lg font-medium">
                {selectedDate ? 'No workouts on this date' : 'No history yet'}
              </h3>
              <p className="mt-1 text-sm text-muted">
                {selectedDate ? 'Tap another date or clear the filter.' : 'Complete a workout to see it here.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-4">
              {filteredSessions.map((session, index) => (
                <SessionHistoryCard
                  key={session.id}
                  session={session}
                  index={index}
                  unit={unit}
                  effortScale={effortScale}
                  previousSession={findPreviousComparableSession(session, sessions)}
                  onCompare={(target, baseline) =>
                    setCompareState({ isOpen: true, session: target, baseline })
                  }
                  onEdit={(target) => setEditingSession(target)}
                  onRepeat={(target) => navigate('/quick-workout', { state: { repeatSession: target } })}
                />
              ))}
            </div>
          )}
        </>
      )}

      <SessionCompareModal
        isOpen={compareState.isOpen}
        session={compareState.session}
        initialBaseline={compareState.baseline}
        allSessions={sessions}
        unit={unit}
        onClose={() => setCompareState({ isOpen: false, session: null, baseline: null })}
      />

      <SessionEditorModal
        isOpen={editingSession !== null}
        session={editingSession}
        allSessions={sessions}
        unit={unit}
        effortScale={effortScale}
        onClose={() => setEditingSession(null)}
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

      <React.Suspense fallback={null}>
        {activeFormReview && (
          <FormReviewModal
            isOpen
            review={activeFormReview}
            onClose={() => setActiveFormReviewId(null)}
            onDeleteReview={async (id) => {
              await deleteFormReview(id);
              setActiveFormReviewId(null);
              toast.success('Form review deleted');
            }}
          />
        )}
        {isFormCompareOpen && (
          <FormCompareModal
            isOpen
            reviews={formReviews}
            onClose={() => setIsFormCompareOpen(false)}
          />
        )}
        {isVideoUploadOpen && (
          <VideoUploadFormModal
            isOpen
            onClose={() => setIsVideoUploadOpen(false)}
            onComplete={(rev) => {
              setIsVideoUploadOpen(false);
              setActiveFormReviewId(rev.id);
            }}
          />
        )}
      </React.Suspense>
      <CardioLogModal
        isOpen={isCardioModalOpen}
        onClose={() => setIsCardioModalOpen(false)}
      />
    </PullToRefresh>
  );
}
