import React from 'react';
import { ChevronDown, RotateCcw, Sparkles, TrendingUp, Zap } from 'lucide-react';
import type { ExerciseTrackingMode } from '../../../types';
import { formatDurationCompact } from '../../../utils/exerciseModes';
import type { WeightUnit } from '../../../utils/strength';
import type { CoachEvaluation } from '../../../utils/workoutCoach';

interface ExerciseCoachBannerProps {
  coach: CoachEvaluation;
  mode: ExerciseTrackingMode;
  unit: WeightUnit;
  onRestoreTarget?: () => void;
}

export const ExerciseCoachBanner = React.memo(function ExerciseCoachBanner({
  coach,
  mode,
  unit,
  onRestoreTarget,
}: ExerciseCoachBannerProps) {
  const restoreButton = onRestoreTarget && (
    <button
      type="button"
      onClick={onRestoreTarget}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-primary-500/30 bg-primary-500/10 px-2.5 text-xs font-semibold text-content transition-colors hover:bg-primary-500/20 focus-visible:outline-2 focus-visible:outline-primary-500"
    >
      <RotateCcw size={13} aria-hidden="true" /> Use coach target
    </button>
  );

  const profile = mode === 'weight_reps' ? coach.profile : undefined;
  if (profile) {
    const action = coach.repsModifier < 0
      ? 'Ease back'
      : coach.status === 'maintain'
      ? 'Maintain'
      : coach.progressionKind === 'double_reps'
        ? 'Add reps'
        : 'Increase load';
    const targetFeedback = profile.matched + profile.lowered + profile.raised;

    return (
      <div className="mb-4 min-w-0 rounded-xl border border-primary-500/25 bg-primary-500/8 px-3 pt-2.5 pb-1.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-primary-700 dark:text-primary-300">
          <Sparkles size={14} aria-hidden="true" /> Smart Coach v4
        </div>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm font-bold text-content">
          <span>{action}</span>
          <span className="whitespace-nowrap tabular-nums">{coach.targetWeight} {unit} × {coach.targetReps} reps</span>
        </p>
        <p className="mt-0.5 text-xs leading-snug text-muted">{coach.rationale}</p>
        {restoreButton && <div className="mt-2">{restoreButton}</div>}
        <details className="group mt-1 w-full border-t border-primary-500/15">
          <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-1.5 rounded text-xs font-semibold text-content focus-visible:outline-2 focus-visible:outline-primary-500 [&::-webkit-details-marker]:hidden">
            <ChevronDown size={14} aria-hidden="true" className="transition-transform group-open:rotate-180" />
            Why this target?
          </summary>
          <div className="pb-2 text-xs leading-snug text-muted">
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
              <div>
                <dt>Recent sessions</dt>
                <dd className="font-semibold text-content">{profile.sessions} logged</dd>
              </div>
              <div>
                <dt>Weight increases</dt>
                <dd className="font-semibold text-content">{profile.successfulIncreases} successful · {profile.missedIncreases} recent misses</dd>
              </div>
              {profile.typicalStep !== null && (
                <div>
                  <dt>Typical increase</dt>
                  <dd className="font-semibold text-content">{profile.typicalStep} {unit}</dd>
                </div>
              )}
              {targetFeedback > 0 && (
                <div>
                  <dt>Coach target weights</dt>
                  <dd className="font-semibold text-content">{profile.matched} matched · {profile.lowered} lowered · {profile.raised} raised</dd>
                </div>
              )}
            </dl>
            <p className="mt-2">Rate this lift in the workout summary. Your rating and completed sets help shape the next target.</p>
          </div>
        </details>
      </div>
    );
  }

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

      {restoreButton && <div className="mb-4">{restoreButton}</div>}
    </>
  );
});
