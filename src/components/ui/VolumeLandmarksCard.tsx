import React from 'react';
import { AlertTriangle, Dumbbell, Layers, Zap } from 'lucide-react';
import type { TrainingExperienceLevel } from '../../types';
import type { BroadMuscleGroup } from '../../utils/muscleRecovery';
import { EXPERIENCE_LEVEL_META } from '../../utils/programBlueprints';
import type { WeeklyVolumeSummary } from '../../utils/volumeLandmarks';
import { cn } from '../../utils/cn';

interface VolumeLandmarksCardProps {
  summary: WeeklyVolumeSummary;
  onChangeExperience?: (level: TrainingExperienceLevel) => void;
  onStartFreestyle?: (muscles: BroadMuscleGroup[]) => void;
}

export const VolumeLandmarksCard: React.FC<VolumeLandmarksCardProps> = ({
  summary,
  onChangeExperience,
  onStartFreestyle,
}) => {
  const { experienceLevel, muscles, underTrainedMuscles, overreachingMuscles, totalEffectiveSets } =
    summary;

  return (
    <section
      aria-label="Weekly Volume Landmarks"
      className="rounded-3xl bg-card border border-content/10 p-4 space-y-4"
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
            <Layers size={16} />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-black uppercase tracking-wider text-content">
              Weekly Volume Landmarks (7d)
            </h3>
            <p className="text-[11px] text-muted tabular-nums">
              {totalEffectiveSets} effective working sets · MEV / MAV / MRV zones
            </p>
          </div>
        </div>

        {onChangeExperience && (
          <div className="flex items-center gap-1 rounded-xl bg-surface border border-content/10 p-1 shrink-0">
            {EXPERIENCE_LEVEL_META.map((lvl) => {
              const active = experienceLevel === lvl.id;
              return (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => onChangeExperience(lvl.id)}
                  className={cn(
                    'rounded-lg px-2 py-1 text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer',
                    active
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-muted hover:text-content',
                  )}
                >
                  {lvl.label.split(' ')[0]}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Per-muscle bars */}
      <div className="space-y-2.5">
        {muscles.map((m) => {
          const badgeTone =
            m.zone === 'optimal_mav'
              ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-700 dark:text-emerald-400'
              : m.zone === 'over_mrv'
                ? 'bg-red-500/12 border-red-500/25 text-red-700 dark:text-red-400'
                : m.zone === 'near_mrv'
                  ? 'bg-amber-500/12 border-amber-500/25 text-amber-800 dark:text-amber-300'
                  : 'bg-sky-500/12 border-sky-500/25 text-sky-700 dark:text-sky-300';

          const barColor =
            m.zone === 'optimal_mav'
              ? 'bg-emerald-500'
              : m.zone === 'over_mrv'
                ? 'bg-red-500'
                : m.zone === 'near_mrv'
                  ? 'bg-amber-500'
                  : 'bg-sky-500';

          const mevPct = Math.round((m.thresholds.mev / m.thresholds.mrv) * 100);
          const mavHighPct = Math.round((m.thresholds.mavHigh / m.thresholds.mrv) * 100);

          return (
            <div key={m.muscle} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-bold text-content">{m.muscle}</span>
                  <span
                    className={`rounded-full border px-1.5 py-0.2 text-[9px] font-black uppercase tracking-wider ${badgeTone}`}
                  >
                    {m.statusLabel}
                  </span>
                </div>
                <span className="font-mono text-[11px] font-bold text-muted tabular-nums shrink-0">
                  <strong className="text-content">{m.effectiveSets}</strong> / {m.thresholds.mev}–
                  {m.thresholds.mavHigh} ({m.thresholds.mrv} max)
                </span>
              </div>

              <div className="relative h-2.5 w-full rounded-full bg-content/10 overflow-hidden">
                <div
                  className={cn('h-full rounded-full transition-all duration-500', barColor)}
                  style={{ width: `${m.fillPercent}%` }}
                />
                {/* MEV tick marker */}
                <div
                  title={`MEV: ${m.thresholds.mev} sets`}
                  className="absolute top-0 bottom-0 w-[2px] bg-white/70 dark:bg-zinc-950/80"
                  style={{ left: `${mevPct}%` }}
                />
                {/* MAV upper tick marker */}
                <div
                  title={`MAV High: ${m.thresholds.mavHigh} sets`}
                  className="absolute top-0 bottom-0 w-[2px] bg-white/50 dark:bg-zinc-950/60"
                  style={{ left: `${mavHighPct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Actionable Callouts */}
      {overreachingMuscles.length > 0 && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>
            Above MRV: <strong>{overreachingMuscles.join(', ')}</strong> — trim 2–3 working sets or schedule an active deload.
          </span>
        </div>
      )}

      {underTrainedMuscles.length > 0 && onStartFreestyle && (
        <div className="rounded-xl bg-sky-500/10 border border-sky-500/25 p-3 flex items-center justify-between gap-2.5 flex-wrap">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-black uppercase tracking-wider text-sky-700 dark:text-sky-300 flex items-center gap-1">
              <Zap size={11} /> Below MEV ({underTrainedMuscles.length})
            </p>
            <p className="text-xs font-semibold text-content truncate mt-0.5">
              {underTrainedMuscles.slice(0, 3).join(', ')}
              {underTrainedMuscles.length > 3 ? ` +${underTrainedMuscles.length - 3}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onStartFreestyle(underTrainedMuscles.slice(0, 3))}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-black text-zinc-950 hover:bg-emerald-400 cursor-pointer"
          >
            <Dumbbell size={13} />
            <span>Train Under-MEV</span>
          </button>
        </div>
      )}
    </section>
  );
};
