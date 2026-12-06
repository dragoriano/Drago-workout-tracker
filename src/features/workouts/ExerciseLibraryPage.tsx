import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  Dumbbell,
  Play,
  Plus,
  Search,
  Sparkles,
  Trophy,
  Youtube,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { EXERCISE_DATABASE } from '../../data/exercises';
import { useAppStore } from '../../store/useAppStore';
import type { ExerciseEquipment, ExerciseTrackingMode } from '../../types';
import { AnatomicalBodyMap } from '../../components/ui/AnatomicalBodyMap';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { AppDialog } from '../../components/ui/Dialog';
import { PlateCalculatorModal } from '../../components/ui/PlateCalculatorModal';
import {
  mergeExerciseCatalog,
  type CatalogExerciseItem,
} from '../../utils/customExercises';
import {
  computeExerciseLibraryStats,
  computeExerciseSuggestions,
  filterExerciseLibrary,
} from '../../utils/exerciseLibrary';
import { inferTrackingModeFromName } from '../../utils/exerciseModes';
import {
  getExerciseTechniqueProfile,
  inferExerciseEquipment,
} from '../../utils/exerciseTechnique';
import {
  TRACKED_MUSCLE_GROUPS,
  type BroadMuscleGroup,
} from '../../utils/muscleRecovery';
import { getExerciseTutorialUrl } from '../../utils/tutorialLinks';
import { cn } from '../../utils/cn';
import { CustomExerciseModal } from './components/CustomExerciseModal';

const PAGE_SIZE = 40;

const EQUIPMENT_CHIPS: readonly (ExerciseEquipment | 'All')[] = [
  'All',
  'Barbell',
  'Dumbbell',
  'Bodyweight',
  'Kettlebell',
  'Cable',
  'Machine',
] as const;

export function ExerciseLibraryPage() {
  const navigate = useNavigate();
  const customExercises = useAppStore((s) => s.customExercises);
  const sessions = useAppStore((s) => s.sessions);
  const settings = useAppStore((s) => s.settings);
  const unit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
  const isLightMode =
    settings?.theme === 'light' ||
    (settings?.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: light)').matches);

  const [query, setQuery] = useState('');
  const [selectedMuscle, setSelectedMuscle] = useState<BroadMuscleGroup | 'All'>('All');
  const [selectedEquipment, setSelectedEquipment] = useState<ExerciseEquipment | 'All'>('All');
  const [selectedMode] = useState<ExerciseTrackingMode | 'All'>('All');
  const [customOnly, setCustomOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [inspectedItem, setInspectedItem] = useState<CatalogExerciseItem | null>(null);
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [isCalcOpen, setIsCalcOpen] = useState(false);

  const fullCatalog = useMemo(
    () => mergeExerciseCatalog(EXERCISE_DATABASE, customExercises),
    [customExercises],
  );

  const suggestions = useMemo(
    () =>
      computeExerciseSuggestions({
        catalog: fullCatalog,
        sessions,
        equipmentProfile: settings?.gymEquipmentProfile,
        flaggedJoints: settings?.flaggedJoints,
        limit: 6,
      }),
    [fullCatalog, sessions, settings?.gymEquipmentProfile, settings?.flaggedJoints],
  );

  const filtered = useMemo(
    () =>
      filterExerciseLibrary(fullCatalog, {
        query,
        muscle: selectedMuscle,
        equipment: selectedEquipment,
        trackingMode: selectedMode,
        customOnly,
      }),
    [fullCatalog, query, selectedMuscle, selectedEquipment, selectedMode, customOnly],
  );

  const shownItems = filtered.slice(0, visibleCount);
  const hasMore = filtered.length > shownItems.length;

  const inspectedProfile = useMemo(() => {
    if (!inspectedItem) return null;
    return getExerciseTechniqueProfile(
      inspectedItem.name,
      inspectedItem.primaryMuscle,
      inspectedItem.secondaryMuscles,
      inspectedItem.muscleGroups,
    );
  }, [inspectedItem]);

  const inspectedStats = useMemo(() => {
    if (!inspectedItem) return null;
    return computeExerciseLibraryStats(inspectedItem.name, sessions);
  }, [inspectedItem, sessions]);

  const startSingleExerciseWorkout = (item: CatalogExerciseItem) => {
    navigate('/quick-workout', {
      state: {
        seedExercises: [item],
        workoutName: item.name,
      },
    });
  };

  return (
    <div className="min-h-full bg-transparent pb-28">
      <header className="liquid-glass-strong sticky top-0 z-20 flex items-center justify-between gap-3 border-x-0 border-t-0 px-4 pb-3.5 pt-safe">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Back"
          className="liquid-btn-glass flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-content cursor-pointer"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-extrabold tracking-tight text-content">
            Exercise Library
          </h1>
          <p className="text-[11px] font-semibold text-muted tabular-nums">
            {fullCatalog.length} movements · Weight, Bodyweight &amp; Cues
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => setIsCalcOpen(true)}
            title="1RM & Plate Calculator"
          >
            <Calculator size={13} />
            <span>1RM</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => setIsCustomModalOpen(true)}
          >
            <Plus size={14} />
            <span>Custom</span>
          </Button>
        </div>
      </header>

      <div className="space-y-5 px-4 pt-4">
        {/* Suggested Exercises For You */}
        {suggestions.length > 0 && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                <Sparkles size={14} />
                <span>Suggested For You</span>
              </h2>
              <span className="text-[11px] font-semibold text-muted">
                Matched to recovery &amp; gear
              </span>
            </div>

            <div className="-mx-4 -mt-2 -mb-3 flex gap-2.5 overflow-x-auto px-4 pt-2 pb-4 scrollbar-hide">
              {suggestions.map((s) => (
                <div
                  key={s.item.name}
                  onClick={() => setInspectedItem(s.item)}
                  className="liquid-glass liquid-glass-interactive flex w-[220px] shrink-0 flex-col justify-between gap-2.5 rounded-2xl p-3.5 text-left cursor-pointer"
                >
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-1.5">
                      <span
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider',
                          s.category === 'Bodyweight'
                            ? 'border-sky-500/35 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                        )}
                      >
                        {s.category}
                      </span>
                      <a
                        href={getExerciseTutorialUrl(s.item.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Watch ${s.item.name} tutorial on YouTube`}
                        title="Watch YouTube Demo"
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-red-600/80 dark:text-red-400 hover:bg-red-500/12"
                      >
                        <Youtube size={15} />
                      </a>
                    </div>
                    <h3 className="text-sm font-extrabold text-content line-clamp-1">
                      {s.item.name}
                    </h3>
                    <p className="mt-0.5 text-[11px] font-medium text-muted line-clamp-1">
                      {s.reason}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-content/8">
                    <span className="text-[10px] font-bold text-muted">{s.item.primaryMuscle}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startSingleExerciseWorkout(s.item);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary-500/15 px-2.5 py-1 text-[11px] font-extrabold text-primary-700 dark:text-primary-300 hover:bg-primary-500/25 cursor-pointer"
                    >
                      <Play size={10} /> Start
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Search & Filters */}
        <section className="space-y-3">
          <div className="relative">
            <Search
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Search exercises, muscles, or variations..."
              className="liquid-input w-full rounded-2xl py-2.5 pl-10 pr-4 text-sm font-semibold text-content outline-none"
            />
          </div>

          {/* Muscle Filter Strip */}
          <div className="-mx-4 -mt-1.5 -mb-2 flex items-center gap-1.5 overflow-x-auto px-4 pt-1.5 pb-3 scrollbar-hide">
            {(['All', ...TRACKED_MUSCLE_GROUPS] as const).map((muscle) => {
              const active = selectedMuscle === muscle;
              return (
                <button
                  key={muscle}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSelectedMuscle(muscle);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={cn(
                    'shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition-all cursor-pointer',
                    active
                      ? 'liquid-btn-primary text-white'
                      : 'liquid-btn-glass text-muted hover:text-content',
                  )}
                >
                  {muscle}
                </button>
              );
            })}
          </div>

          {/* Equipment Filter + Custom Toggle */}
          <div className="-mx-4 -mt-1.5 -mb-2 flex items-center gap-1.5 overflow-x-auto px-4 pt-1.5 pb-3 scrollbar-hide">
            {EQUIPMENT_CHIPS.map((eq) => {
              const active = selectedEquipment === eq;
              return (
                <button
                  key={eq}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSelectedEquipment(eq);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={cn(
                    'shrink-0 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition-colors cursor-pointer',
                    active
                      ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'border-content/10 bg-surface/60 text-muted hover:text-content',
                  )}
                >
                  {eq}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={customOnly}
              onClick={() => {
                setCustomOnly((prev) => !prev);
                setVisibleCount(PAGE_SIZE);
              }}
              className={cn(
                'shrink-0 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition-colors cursor-pointer',
                customOnly
                  ? 'border-sky-500/45 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                  : 'border-content/10 bg-surface/60 text-muted hover:text-content',
              )}
            >
              Custom Only
            </button>
          </div>
        </section>

        {/* Result List */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted tabular-nums">
              {filtered.length} matching {filtered.length === 1 ? 'exercise' : 'exercises'}
            </p>
          </div>

          {shownItems.length === 0 ? (
            <Card className="p-8 text-center">
              <Dumbbell size={28} className="mx-auto mb-2 text-muted opacity-50" />
              <p className="text-sm font-bold text-content">No matching exercises</p>
              <p className="mt-1 text-xs text-muted">
                Clear filters or add a custom exercise with the button above.
              </p>
            </Card>
          ) : (
            <div className="space-y-2">
              {shownItems.map((item) => {
                const eq = inferExerciseEquipment(item.name, item.equipment);
                const mode =
                  item.trackingMode ?? inferTrackingModeFromName(item.name, item.equipment);
                const stats = computeExerciseLibraryStats(item.name, sessions);

                return (
                  <div
                    key={`${item.customId || 'built'}-${item.name}`}
                    onClick={() => setInspectedItem(item)}
                    className="liquid-glass liquid-glass-interactive flex items-center justify-between gap-2.5 rounded-2xl px-3.5 py-3 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="truncate text-sm font-extrabold text-content">
                          {item.name}
                        </h3>
                        {item.isCustom && (
                          <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 text-[9px] font-black uppercase text-sky-700 dark:text-sky-300">
                            Custom
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                        <span className="font-semibold text-primary-700 dark:text-primary-400">
                          {item.primaryMuscle}
                        </span>
                        <span>·</span>
                        <span>{eq}</span>
                        {mode !== 'weight_reps' && (
                          <>
                            <span>·</span>
                            <span>{mode === 'bodyweight_reps' ? 'Bodyweight' : mode === 'timed' ? 'Timed Hold' : 'Assisted'}</span>
                          </>
                        )}
                        {stats.sessionCount > 0 && (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                            <Trophy size={10} />
                            {stats.bestE1rm > 0 ? `${stats.bestE1rm} ${unit} e1RM` : `${stats.sessionCount}x logged`}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <a
                        href={getExerciseTutorialUrl(item.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Watch ${item.name} tutorial on YouTube`}
                        title="Watch YouTube Demo"
                        className="flex h-8 w-8 items-center justify-center rounded-xl text-red-600/80 dark:text-red-400 hover:bg-red-500/12 transition-colors"
                      >
                        <Youtube size={16} />
                      </a>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInspectedItem(item);
                        }}
                        aria-label={`Inspect ${item.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded-xl text-muted hover:text-content cursor-pointer"
                      >
                        <BookOpen size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}

              {hasMore && (
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                >
                  Load More ({filtered.length - shownItems.length} remaining)
                </Button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Inspect Exercise Detail Dialog */}
      <AppDialog
        open={inspectedItem !== null}
        onOpenChange={(open) => {
          if (!open) setInspectedItem(null);
        }}
        title={inspectedItem?.name || 'Exercise'}
        description={inspectedProfile ? `${inspectedProfile.equipment} · ${inspectedProfile.movementPatternLabel}` : undefined}
        layout="sheet"
        size="md"
      >
        {inspectedItem && inspectedProfile && inspectedStats && (
          <div className="space-y-4 pb-2">
            {/* Personal History Snapshot */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-content/10 bg-page/25 p-2.5">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                  Sessions
                </span>
                <p className="mt-0.5 font-mono text-base font-black text-content tabular-nums">
                  {inspectedStats.sessionCount}
                </p>
              </div>
              <div className="rounded-xl border border-content/10 bg-page/25 p-2.5">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                  Best Set
                </span>
                <p className="mt-0.5 font-mono text-base font-black text-content tabular-nums">
                  {inspectedStats.bestWeight > 0
                    ? `${inspectedStats.bestWeight}${unit}×${inspectedStats.bestReps}`
                    : inspectedStats.bestReps > 0
                      ? `${inspectedStats.bestReps} reps`
                      : '—'}
                </p>
              </div>
              <div className="rounded-xl border border-content/10 bg-page/25 p-2.5">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                  Best e1RM
                </span>
                <p className="mt-0.5 font-mono text-base font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {inspectedStats.bestE1rm > 0 ? `${inspectedStats.bestE1rm}${unit}` : '—'}
                </p>
              </div>
            </div>

            {/* Target Anatomy */}
            <div className="rounded-2xl border border-content/10 bg-page/25 p-3">
              <div className="max-w-[240px] mx-auto">
                <AnatomicalBodyMap
                  items={inspectedProfile.previewRecoveryItems}
                  mode="readiness"
                  view="both"
                  selectedMuscle={inspectedProfile.primaryBroad}
                  onSelectMuscle={() => {}}
                  isLightMode={isLightMode}
                  hideLegend
                />
              </div>
            </div>

            {/* Cues */}
            <div className="space-y-2.5">
              <div className="rounded-2xl border border-content/10 bg-page/20 p-3">
                <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                  <ClipboardCheck size={14} /> Setup Checklist
                </h4>
                <ul className="space-y-1 text-xs text-content">
                  {inspectedProfile.setupCues.map((cue) => (
                    <li key={cue}>• {cue}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl border border-content/10 bg-page/20 p-3">
                <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 size={14} /> Execution Keys
                </h4>
                <ul className="space-y-1 text-xs text-content">
                  {inspectedProfile.executionCues.map((cue) => (
                    <li key={cue}>• {cue}</li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-1">
              <a
                href={getExerciseTutorialUrl(inspectedItem.name)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/12 py-3 text-xs font-extrabold text-red-700 dark:text-red-300 hover:bg-red-500/18 transition-colors"
              >
                <Youtube size={16} />
                <span>YouTube Tutorial</span>
              </a>
              <Button
                type="button"
                className="flex-1 font-extrabold"
                onClick={() => startSingleExerciseWorkout(inspectedItem)}
              >
                <Play size={14} />
                <span>Quick Start</span>
              </Button>
            </div>
          </div>
        )}
      </AppDialog>

      <CustomExerciseModal
        isOpen={isCustomModalOpen}
        onClose={() => setIsCustomModalOpen(false)}
      />

      <PlateCalculatorModal
        isOpen={isCalcOpen}
        onClose={() => setIsCalcOpen(false)}
      />
    </div>
  );
}
