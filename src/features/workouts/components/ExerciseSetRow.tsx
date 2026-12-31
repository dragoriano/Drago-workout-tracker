import React from 'react';
import { Camera, CheckCircle2, Trash2, Trophy } from 'lucide-react';
import type { EffortScale, ExerciseTrackingMode, Set } from '../../../types';
import { cn } from '../../../utils/cn';
import type { LivePRHit } from '../../../utils/liveSessionPR';
import { getNextSetType, getSetType, RIR_OPTIONS, rirToRpe, RPE_OPTIONS, rpeToRir } from '../../../utils/strength';

interface ExerciseSetRowProps {
  exerciseId: string;
  set: Set;
  workingOrdinal: number;
  mode: ExerciseTrackingMode;
  effortScale: EffortScale;
  showEffortColumn: boolean;
  showSetTypeTagging: boolean;
  prHit?: LivePRHit;
  onSetToggle: (exerciseId: string, setId: string) => void;
  onSetUpdate: (exerciseId: string, setId: string, field: keyof Set, value: Set[keyof Set]) => void;
  onSetDelete: (exerciseId: string, setId: string) => void;
  onOpenFormReview?: () => void;
}

export const ExerciseSetRow = React.memo(function ExerciseSetRow({
  exerciseId,
  set,
  workingOrdinal,
  mode,
  effortScale,
  showEffortColumn,
  showSetTypeTagging,
  prHit,
  onSetToggle,
  onSetUpdate,
  onSetDelete,
  onOpenFormReview,
}: ExerciseSetRowProps) {
  const setType = getSetType(set);
  const warmup = setType === 'warmup';

  const rirValue = set.rpe === undefined ? undefined : rpeToRir(set.rpe);
  const rirOptions =
    rirValue !== undefined && !RIR_OPTIONS.some((v) => v === rirValue)
      ? [...RIR_OPTIONS, rirValue].sort((a, b) => b - a)
      : [...RIR_OPTIONS];

  const effortToneClass =
    set.rpe === undefined
      ? 'text-muted/60'
      : set.rpe >= 9.5
        ? 'text-red-400'
        : set.rpe >= 8.5
          ? 'text-amber-400'
          : 'text-emerald-400';

  const typeButtonClass =
    setType === 'warmup'
      ? 'bg-sky-500/15 border-sky-500/35 text-sky-400'
      : setType === 'drop'
        ? 'bg-amber-500/15 border-amber-500/35 text-amber-400'
        : setType === 'failure'
          ? 'bg-red-500/15 border-red-500/35 text-red-400'
          : 'bg-page border-content/10 text-muted hover:text-content';

  const typeBadgeLabel =
    setType === 'warmup'
      ? 'W'
      : setType === 'drop'
        ? 'D'
        : setType === 'failure'
          ? 'F'
          : String(workingOrdinal);

  return (
    <div
      className={cn(
        'rounded-xl p-1 transition-colors min-w-0 w-full',
        set.completed
          ? prHit
            ? 'bg-amber-500/10 ring-1 ring-amber-500/25'
            : warmup
              ? 'bg-sky-900/10'
              : 'bg-emerald-900/10'
          : 'bg-transparent',
      )}
    >
      <div
        className={cn(
          'grid items-center gap-1.5 min-w-0 w-full',
          showEffortColumn
            ? 'grid-cols-[34px_1fr_1fr_52px_34px_26px]'
            : 'grid-cols-[30px_1fr_1fr_40px_28px]',
        )}
      >
        {showSetTypeTagging ? (
          <button
            type="button"
            onClick={() => onSetUpdate(exerciseId, set.id, 'setType', getNextSetType(set.setType))}
            title="Tap to change set type (Working → Warmup → Drop → Failure)"
            aria-label={`Set type ${setType}, tap to change`}
            className={cn(
              'flex h-9 w-[34px] items-center justify-center rounded-lg border text-xs font-black transition-all active:scale-95',
              typeButtonClass,
            )}
          >
            {typeBadgeLabel}
          </button>
        ) : (
          <div className="flex h-9 w-[30px] items-center justify-center rounded-lg border border-content/10 bg-page text-xs font-black text-muted">
            {typeBadgeLabel}
          </div>
        )}
        <input
          type="number"
          value={set.weight || ''}
          onChange={(e) => onSetUpdate(exerciseId, set.id, 'weight', Number(e.target.value))}
          className={cn(
            'h-11 w-full min-w-0 rounded-xl bg-page/70 text-center text-base font-bold text-content placeholder:text-muted/60 outline-none',
            warmup && 'opacity-75',
            set.completed && (warmup ? 'text-sky-700 dark:text-sky-300' : 'text-emerald-700 dark:text-emerald-300'),
          )}
          placeholder={mode === 'bodyweight_reps' || mode === 'timed' ? 'BW' : '0'}
        />
        {mode === 'timed' ? (
          <input
            type="number"
            value={set.duration || ''}
            onChange={(e) =>
              onSetUpdate(
                exerciseId,
                set.id,
                'duration',
                Math.max(0, Math.round(Number(e.target.value) || 0)),
              )
            }
            className={cn(
              'h-11 w-full min-w-0 rounded-xl bg-page/70 text-center text-base font-bold text-content placeholder:text-muted/60 outline-none',
              warmup && 'opacity-75',
              set.completed && (warmup ? 'text-sky-700 dark:text-sky-300' : 'text-emerald-700 dark:text-emerald-300'),
            )}
            placeholder="45"
          />
        ) : (
          <input
            type="number"
            value={set.reps || ''}
            onChange={(e) => onSetUpdate(exerciseId, set.id, 'reps', Number(e.target.value))}
            className={cn(
              'h-11 w-full min-w-0 rounded-xl bg-page/70 text-center text-base font-bold text-content placeholder:text-muted/60 outline-none',
              warmup && 'opacity-75',
              set.completed && (warmup ? 'text-sky-700 dark:text-sky-300' : 'text-emerald-700 dark:text-emerald-300'),
            )}
            placeholder="0"
          />
        )}
        {showEffortColumn && (
          warmup ? (
            <div className="text-center text-xs font-bold text-muted/40">—</div>
          ) : (
            <select
              aria-label={effortScale === 'rir' ? 'RIR' : 'RPE'}
              value={
                set.rpe === undefined
                  ? ''
                  : effortScale === 'rir'
                    ? String(rpeToRir(set.rpe))
                    : String(set.rpe)
              }
              onChange={(e) => {
                const raw = e.target.value;
                if (raw === '') {
                  onSetUpdate(exerciseId, set.id, 'rpe', undefined);
                } else {
                  const parsed = Number(raw);
                  onSetUpdate(
                    exerciseId,
                    set.id,
                    'rpe',
                    effortScale === 'rir' ? rirToRpe(parsed) : parsed,
                  );
                }
              }}
              className={cn(
                'h-11 w-full min-w-0 rounded-xl bg-page text-center text-xs font-bold outline-none cursor-pointer px-0.5 appearance-none',
                effortToneClass,
              )}
            >
              <option value="" className="bg-card text-content">
                —
              </option>
              {effortScale === 'rir'
                ? rirOptions.map((opt) => (
                    <option key={opt} value={String(opt)} className="bg-card text-content">
                      {opt}
                    </option>
                  ))
                : RPE_OPTIONS.map((opt) => (
                    <option key={opt} value={String(opt)} className="bg-card text-content">
                      {opt}
                    </option>
                  ))}
            </select>
          )
        )}
        <div className="flex justify-center">
          <button
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-lg border-2',
              set.completed
                ? warmup
                  ? 'border-sky-500 bg-sky-500 text-white'
                  : 'border-emerald-500 bg-emerald-500 text-white'
                : 'border-content/20 bg-transparent',
            )}
            aria-label={warmup ? 'Complete warm-up set' : `Complete set ${workingOrdinal}`}
            aria-pressed={set.completed}
            onClick={() => onSetToggle(exerciseId, set.id)}
          >
            {set.completed && <CheckCircle2 size={16} />}
          </button>
        </div>
        <button
          className="flex h-7 w-7 items-center justify-center text-muted hover:text-red-500"
          aria-label={warmup ? 'Delete warm-up set' : `Delete set ${workingOrdinal}`}
          onClick={() => onSetDelete(exerciseId, set.id)}
        >
          <Trash2 size={15} />
        </button>
      </div>
      {(prHit || onOpenFormReview) && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5 px-1">
          {prHit && (
            <>
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-400">
                <Trophy size={9} />
                <span>{prHit.shortTag}</span>
              </span>
              <span className="font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                {prHit.valueLabel}
                {prHit.deltaLabel ? ` (${prHit.deltaLabel})` : ''}
              </span>
            </>
          )}
          {onOpenFormReview && (
            <button
              type="button"
              onClick={onOpenFormReview}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider cursor-pointer transition-colors',
                (set.formScore ?? 0) >= 85
                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                  : (set.formScore ?? 0) >= 70
                    ? 'border-amber-500/35 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                    : 'border-red-500/35 bg-red-500/15 text-red-700 dark:text-red-400',
              )}
            >
              <Camera size={9} />
              <span>Form {set.formScore ?? '--'}%</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
});
