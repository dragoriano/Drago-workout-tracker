import React from 'react';
import { RotateCcw, Sparkles, TrendingUp, Zap } from 'lucide-react';
import type { ExerciseTrackingMode } from '../../../types';
import { formatDurationCompact } from '../../../utils/exerciseModes';
import type { WeightUnit } from '../../../utils/strength';
import type { CoachEvaluation } from '../../../utils/workoutCoach';

interface ExerciseCoachBannerProps {
  coach: CoachEvaluation;
  mode: ExerciseTrackingMode;
  unit: WeightUnit;
}

export const ExerciseCoachBanner = React.memo(function ExerciseCoachBanner({
  coach,
  mode,
  unit,
}: ExerciseCoachBannerProps) {
  return (
    <>
      {coach.status === 'deload_day' && (
        <div className="mb-4 rounded-xl bg-sky-500/12 border border-sky-500/25 p-3 flex items-start gap-3 w-full min-w-0">
          <span className="text-sky-600 dark:text-sky-400 text-lg shrink-0">❄️</span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-sky-700 dark:text-sky-300 leading-tight">
              {mode === 'timed'
                ? `Deload Day — ${formatDurationCompact(coach.targetDuration)}`
                : mode === 'assisted_reps'
                  ? `Deload Day — -${coach.targetWeight}${unit} × ${coach.targetReps}`
                  : `Deload Day — ${coach.targetWeight}${unit} × ${coach.targetReps}`}
            </p>
            <p className="text-[11px] font-semibold text-sky-700/85 dark:text-sky-400/90 mt-1 leading-snug">
              {coach.rationale}
            </p>
          </div>
        </div>
      )}

      {coach.status === 'layoff_ramp' && (
        <div className="mb-4 rounded-xl bg-sky-500/12 border border-sky-500/25 p-3 flex items-start gap-3 w-full min-w-0">
          <RotateCcw className="text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" size={17} />
          <div className="min-w-0">
            <p className="text-sm font-bold text-sky-700 dark:text-sky-300 leading-tight">
              {mode === 'timed'
                ? `Welcome Back Ramp — ${formatDurationCompact(coach.targetDuration)}`
                : mode === 'assisted_reps'
                  ? `Welcome Back Ramp — -${coach.targetWeight}${unit} × ${coach.targetReps}`
                  : `Welcome Back Ramp — ${coach.targetWeight}${unit} × ${coach.targetReps}`}
            </p>
            <p className="text-[11px] font-semibold text-sky-700/85 dark:text-sky-400/90 mt-1 leading-snug">
              {coach.rationale}
            </p>
          </div>
        </div>
      )}

      {coach.status === 'first_session' && (
        <div className="mb-4 rounded-xl bg-primary-500/10 border border-primary-500/20 p-3 flex items-start gap-3 w-full min-w-0">
          <Sparkles className="text-primary-600 dark:text-primary-400 shrink-0 mt-0.5" size={18} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-content leading-tight">
              {mode === 'timed'
                ? `First session! Aim for ${formatDurationCompact(coach.targetDuration)}`
                : mode === 'bodyweight_reps' && coach.targetWeight === 0
                  ? `First session! Aim for ${coach.targetReps} bodyweight reps`
                  : mode === 'assisted_reps'
                    ? `First session! Aim for ${coach.targetReps} reps (-${coach.targetWeight}${unit} assist)`
                    : `First session! Aim for ${coach.targetReps} reps at ${coach.targetWeight}${unit}`}
            </p>
            <p className="text-[11px] font-semibold text-muted mt-1 leading-snug">
              {coach.rationale}
            </p>
          </div>
        </div>
      )}

      {coach.status === 'auto_deload' && (
        <div className="mb-4 rounded-xl bg-red-500/10 border border-red-500/25 p-3 flex items-start gap-3 w-full min-w-0">
          <span className="text-red-600 dark:text-red-400 text-base shrink-0">📉</span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-red-700 dark:text-red-300 leading-tight">
              {mode === 'timed'
                ? `Auto-Deload — ${formatDurationCompact(coach.targetDuration)}`
                : mode === 'assisted_reps'
                  ? `More Assistance — -${coach.targetWeight}${unit} × ${coach.targetReps}`
                  : `Auto-Deload — ${coach.targetWeight}${unit} × ${coach.targetReps}`}
            </p>
            <p className="text-[11px] font-semibold text-red-700/85 dark:text-red-400/90 mt-1 leading-snug">
              {coach.rationale}
            </p>
          </div>
        </div>
      )}

      {coach.status === 'fatigue_hold' && (
        <div className="mb-4 rounded-xl bg-amber-500/12 border border-amber-500/25 p-3 flex items-start gap-3 w-full min-w-0">
          <Zap className="text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" size={17} />
          <div className="min-w-0">
            <p className="text-sm font-bold text-amber-800 dark:text-amber-300 leading-tight">
              {mode === 'timed'
                ? `Fatigue Guard — ${formatDurationCompact(coach.targetDuration)}`
                : `Fatigue Guard — ${coach.targetWeight}${unit} × ${coach.targetReps}`}
            </p>
            <p className="text-[11px] font-semibold text-amber-800/85 dark:text-amber-400/90 mt-1 leading-snug">
              {coach.rationale}
            </p>
          </div>
        </div>
      )}

      {coach.status === 'retry' && (
        <div className="mb-4 rounded-xl bg-amber-500/12 border border-amber-500/25 p-3 flex items-start gap-3 w-full min-w-0">
          <span className="text-amber-700 dark:text-amber-400 text-base shrink-0">⚡</span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-amber-800 dark:text-amber-300 leading-tight">
              {mode === 'timed'
                ? `Try again — ${formatDurationCompact(coach.targetDuration)}`
                : `Try again — ${coach.targetWeight}${unit} × ${coach.targetReps}`}
            </p>
            <p className="text-[11px] font-semibold text-amber-800/85 dark:text-amber-400/90 mt-1 leading-snug">
              {coach.rationale}
            </p>
          </div>
        </div>
      )}

      {coach.status === 'rpe_hold' && (
        <div className="mb-4 rounded-xl bg-amber-500/12 border border-amber-500/25 p-3 flex items-start gap-3 w-full min-w-0">
          <span className="text-amber-700 dark:text-amber-400 text-base shrink-0">⚖️</span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-amber-800 dark:text-amber-300 leading-tight">
              {mode === 'timed'
                ? `Consolidate — ${formatDurationCompact(coach.targetDuration)}`
                : `Consolidate — ${coach.targetWeight}${unit} × ${coach.targetReps}`}
            </p>
            <p className="text-[11px] font-semibold text-amber-800/85 dark:text-amber-400/90 mt-1 leading-snug">
              {coach.rationale}
            </p>
          </div>
        </div>
      )}

      {coach.status === 'overload' && (
        <div className="mb-4 rounded-xl bg-emerald-500/12 border border-emerald-500/25 p-3 flex items-start gap-3 w-full min-w-0">
          <TrendingUp className="text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" size={18} />
          <div className="min-w-0">
            <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300 leading-tight">
              {mode === 'timed'
                ? `Overload! Aim for ${formatDurationCompact(coach.targetDuration)}`
                : mode === 'assisted_reps'
                  ? `Progress! Reduce assist to -${coach.targetWeight}${unit} × ${coach.targetReps}`
                  : mode === 'bodyweight_reps' && coach.targetWeight === 0
                    ? `Progress! Aim for ${coach.targetReps} bodyweight reps`
                    : coach.progressionKind === 'double_reps'
                      ? `Double Progression — Aim for ${coach.targetWeight}${unit} × ${coach.targetReps}`
                      : coach.progressionKind === 'double_weight_reset'
                        ? `Step Up! Bump to ${coach.targetWeight}${unit} × ${coach.targetReps}`
                        : `Overload! Aim for ${coach.targetWeight}${unit} × ${coach.targetReps}`}
            </p>
            <p className="text-[11px] font-semibold text-emerald-700/85 dark:text-emerald-400/90 mt-1 leading-snug">
              {coach.rationale}
            </p>
          </div>
        </div>
      )}

      {coach.status === 'maintain' && (
        <div className="mb-4 rounded-xl bg-primary-500/10 border border-primary-500/20 p-3 flex items-start gap-3 w-full min-w-0">
          <Sparkles className="text-primary-600 dark:text-primary-400 shrink-0 mt-0.5" size={18} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-content leading-tight">
              {mode === 'timed'
                ? `Maintain — ${formatDurationCompact(coach.targetDuration)}`
                : `Maintain — ${coach.targetWeight}${unit} × ${coach.targetReps}`}
            </p>
            <p className="text-[11px] font-semibold text-muted mt-1 leading-snug">
              {coach.rationale}
            </p>
          </div>
        </div>
      )}
    </>
  );
});
