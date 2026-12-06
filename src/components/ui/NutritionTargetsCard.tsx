import React from 'react';
import { Check, Droplets, Flame, Minus, Plus, Scale, Sparkles, Utensils } from 'lucide-react';
import { Card } from './Card';
import type { DailyNutritionTargets } from '../../utils/bodyComposition';
import type { DailyFuelLog } from '../../types';
import type { FuelPatchDelta, FuelStreakSummary } from '../../utils/fuelTracker';

interface NutritionTargetsCardProps {
  targets: DailyNutritionTargets | null;
  bodyweightLabel: string | null;
  onLogWeight?: () => void;
  todayLog?: DailyFuelLog;
  hydrationGoalMl?: number;
  streaks?: FuelStreakSummary;
  showMacrosAndSupplements?: boolean;
  onUpdateFuel?: (delta: FuelPatchDelta) => void;
}

export const NutritionTargetsCard: React.FC<NutritionTargetsCardProps> = ({
  targets,
  bodyweightLabel,
  onLogWeight,
  todayLog,
  hydrationGoalMl = 3000,
  streaks,
  showMacrosAndSupplements = true,
  onUpdateFuel,
}) => {
  const waterMl = todayLog?.waterMl ?? 0;
  const proteinGrams = todayLog?.proteinGrams ?? 0;
  const calories = todayLog?.calories ?? 0;
  const creatineTaken = Boolean(todayLog?.creatineTaken);

  const waterPct = Math.min(100, Math.round((waterMl / Math.max(500, hydrationGoalMl)) * 100));
  const proteinGoal = targets?.proteinGrams ?? 160;
  const caloriesGoal = targets?.calories ?? 2400;
  const proteinPct = Math.min(100, Math.round((proteinGrams / Math.max(1, proteinGoal)) * 100));
  const caloriesPct = Math.min(100, Math.round((calories / Math.max(1, caloriesGoal)) * 100));

  return (
    <Card className="p-4 space-y-3.5">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-700 dark:text-sky-400">
            {showMacrosAndSupplements ? <Utensils size={17} /> : <Droplets size={17} />}
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-content">
              {showMacrosAndSupplements ? 'Daily Fuel & Hydration' : 'Daily Hydration'}
            </h3>
            <p className="text-[11px] text-muted truncate tabular-nums">
              {showMacrosAndSupplements && targets
                ? `${targets.focusLabel} · ${bodyweightLabel}`
                : showMacrosAndSupplements
                  ? 'Log hydration, protein, calories & creatine'
                  : `Daily water goal ${(hydrationGoalMl / 1000).toFixed(1)}L`}
            </p>
          </div>
        </div>
        {showMacrosAndSupplements && targets ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-orange-500/30 bg-orange-500/15 px-2.5 py-0.5 font-mono text-xs font-black text-orange-700 dark:text-orange-300 tabular-nums shrink-0">
            <Flame size={11} />
            {targets.calories.toLocaleString('en-US')} kcal
          </span>
        ) : showMacrosAndSupplements && onLogWeight ? (
          <button
            type="button"
            onClick={onLogWeight}
            className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-content/15 bg-page/30 px-2.5 py-1 text-[11px] font-bold text-content hover:border-primary-500/35 cursor-pointer"
          >
            <Scale size={12} /> Targets
          </button>
        ) : null}
      </div>

      {/* Hydration Tracker (Both Beginner & Pro UI) */}
      <div className="rounded-2xl border border-sky-500/20 bg-sky-500/8 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Droplets size={14} className="text-sky-700 dark:text-sky-400" />
            <span className="text-xs font-bold text-content">Water Intake</span>
            {streaks && streaks.hydrationStreakDays > 0 && (
              <span className="rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-black text-sky-700 dark:text-sky-300 tabular-nums">
                {streaks.hydrationStreakDays}d streak
              </span>
            )}
          </div>
          <span className="font-mono text-xs font-black text-sky-700 dark:text-sky-300 tabular-nums">
            {(waterMl / 1000).toFixed(2)}L / {(hydrationGoalMl / 1000).toFixed(1)}L ({waterPct}%)
          </span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-page/40">
          <div
            className="h-full rounded-full bg-sky-500 transition-all duration-300"
            style={{ width: `${waterPct}%` }}
          />
        </div>

        {onUpdateFuel && (
          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={waterMl <= 0}
              onClick={() => onUpdateFuel({ waterMlDelta: -250 })}
              aria-label="Subtract 250 ml water"
              className="flex h-8 items-center justify-center rounded-xl border border-content/10 bg-surface/60 px-2.5 text-[11px] font-bold text-muted hover:text-content disabled:opacity-40 cursor-pointer"
            >
              <Minus size={12} />
            </button>
            <button
              type="button"
              onClick={() => onUpdateFuel({ waterMlDelta: 250 })}
              className="flex-1 h-8 rounded-xl border border-sky-500/30 bg-sky-500/15 text-[11px] font-extrabold text-sky-700 dark:text-sky-300 hover:bg-sky-500/25 active:scale-95 transition-all cursor-pointer"
            >
              +250 ml
            </button>
            <button
              type="button"
              onClick={() => onUpdateFuel({ waterMlDelta: 500 })}
              className="flex-1 h-8 rounded-xl border border-sky-500/30 bg-sky-500/15 text-[11px] font-extrabold text-sky-700 dark:text-sky-300 hover:bg-sky-500/25 active:scale-95 transition-all cursor-pointer"
            >
              +500 ml
            </button>
          </div>
        )}
      </div>

      {/* Pro UI Only: Macro Targets, Interactive Protein/Calorie Logging & Creatine */}
      {showMacrosAndSupplements && (
        <>
          {targets && (
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-2.5 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Protein
                </p>
                <p className="mt-0.5 font-mono text-sm font-black text-content tabular-nums">
                  {targets.proteinGrams}g
                </p>
                <p className="text-[9px] font-semibold text-muted tabular-nums">
                  {targets.proteinPerKg.toFixed(1)} g/kg
                </p>
              </div>

              <div className="rounded-xl border border-sky-500/20 bg-sky-500/10 p-2.5 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                  Carbs
                </p>
                <p className="mt-0.5 font-mono text-sm font-black text-content tabular-nums">
                  {targets.carbsGrams}g
                </p>
                <p className="text-[9px] font-semibold text-muted">Training fuel</p>
              </div>

              <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-2.5 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-400">
                  Fats
                </p>
                <p className="mt-0.5 font-mono text-sm font-black text-content tabular-nums">
                  {targets.fatGrams}g
                </p>
                <p className="text-[9px] font-semibold text-muted">25% intake</p>
              </div>
            </div>
          )}

          {onUpdateFuel && (
            <div className="space-y-2.5">
              {/* Logged Protein & Calories Progress */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-content/10 bg-page/25 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">Protein</span>
                    <span className="font-mono font-black text-content tabular-nums">
                      {proteinGrams}/{proteinGoal}g
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-page/50">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${proteinPct}%` }}
                    />
                  </div>
                  <div className="flex gap-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onUpdateFuel({ proteinGramsDelta: 25, caloriesDelta: 120 })}
                      className="flex-1 rounded-lg border border-emerald-500/30 bg-emerald-500/12 py-1 text-[10px] font-black text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                    >
                      +25g
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateFuel({ proteinGramsDelta: 40, caloriesDelta: 200 })}
                      className="flex-1 rounded-lg border border-emerald-500/30 bg-emerald-500/12 py-1 text-[10px] font-black text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                    >
                      +40g
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-content/10 bg-page/25 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-amber-800 dark:text-amber-300">Calories</span>
                    <span className="font-mono font-black text-content tabular-nums">
                      {calories}/{caloriesGoal}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-page/50">
                    <div
                      className="h-full rounded-full bg-amber-500 transition-all duration-300"
                      style={{ width: `${caloriesPct}%` }}
                    />
                  </div>
                  <div className="flex gap-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onUpdateFuel({ caloriesDelta: 250 })}
                      className="flex-1 rounded-lg border border-amber-500/30 bg-amber-500/12 py-1 text-[10px] font-black text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                    >
                      +250
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateFuel({ caloriesDelta: 500 })}
                      className="flex-1 rounded-lg border border-amber-500/30 bg-amber-500/12 py-1 text-[10px] font-black text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                    >
                      +500
                    </button>
                  </div>
                </div>
              </div>

              {/* Creatine 5g Supplement Pill */}
              <button
                type="button"
                onClick={() => onUpdateFuel({ creatineTaken: !creatineTaken })}
                aria-pressed={creatineTaken}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                  creatineTaken
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-content/10 bg-surface/50 text-content hover:border-content/25'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Sparkles size={14} className={creatineTaken ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'} />
                  <span className="text-xs font-bold">Creatine Monohydrate (5g)</span>
                  {streaks && streaks.creatineStreakDays > 0 && (
                    <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-black tabular-nums">
                      {streaks.creatineStreakDays}d
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-black">
                  {creatineTaken ? (
                    <>
                      <Check size={13} /> Taken
                    </>
                  ) : (
                    <>
                      <Plus size={13} /> Log
                    </>
                  )}
                </span>
              </button>
            </div>
          )}
        </>
      )}
    </Card>
  );
};
