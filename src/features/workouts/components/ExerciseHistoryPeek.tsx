import React from 'react';
import { format } from 'date-fns';
import { ChevronDown, ChevronUp, History, RotateCcw, Trophy } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import type { EffortScale, Exercise, ExerciseTrackingMode } from '../../../types';
import { cn } from '../../../utils/cn';
import { formatDurationCompact, formatSetSummary } from '../../../utils/exerciseModes';
import { getRecentExerciseSessions, type ExerciseBenchmarks } from '../../../utils/liveSessionPR';
import { formatEffortLabel, getSetType, isWarmupSet, type WeightUnit } from '../../../utils/strength';

function formatHistoryAge(timestamp: number): string {
  const diffHours = Math.max(0, (Date.now() - timestamp) / 3_600_000);
  if (diffHours < 24) return `${Math.max(1, Math.round(diffHours))}h ago`;
  const days = Math.round(diffHours / 24);
  if (days < 7) return `${days}d ago`;
  return `${Math.round(days / 7)}w ago`;
}

interface ExerciseHistoryPeekProps {
  exercise: Exercise;
  benchmarks: ExerciseBenchmarks;
  mode: ExerciseTrackingMode;
  unit: WeightUnit;
  effortScale: EffortScale;
  showEffortColumn: boolean;
  showHistoryPeekExpand: boolean;
  showHistoryPeek: boolean;
  setShowHistoryPeek: React.Dispatch<React.SetStateAction<boolean>>;
}

export const ExerciseHistoryPeek = React.memo(function ExerciseHistoryPeek({
  exercise,
  benchmarks,
  mode,
  unit,
  effortScale,
  showEffortColumn,
  showHistoryPeekExpand,
  showHistoryPeek,
  setShowHistoryPeek,
}: ExerciseHistoryPeekProps) {
  const lastSession = exercise.history[exercise.history.length - 1];
  const recentSessions = React.useMemo(
    () => showHistoryPeekExpand ? getRecentExerciseSessions(exercise, unit, 3) : [],
    [exercise, unit, showHistoryPeekExpand],
  );
  if (!lastSession || lastSession.sets.length === 0) return null;

  return (
    <div className="mb-4 rounded-2xl border border-content/10 bg-page/35 p-3 text-xs">
      {showHistoryPeekExpand ? (
        <button
          type="button"
          onClick={() => setShowHistoryPeek((prev) => !prev)}
          aria-expanded={showHistoryPeek}
          className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
        >
          <div className="flex min-w-0 items-center gap-1.5 text-muted">
            <RotateCcw size={13} className="shrink-0 text-primary-400" />
            <span className="font-bold text-content">Last session</span>
            <span className="text-[11px] text-muted">
              · {formatHistoryAge(lastSession.date)}
            </span>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-content/10 bg-surface/80 px-2 py-0.5 text-[10px] font-bold text-primary-400">
            <History size={11} />
            <span>Peek ({recentSessions.length})</span>
            {showHistoryPeek ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </span>
        </button>
      ) : (
        <div className="flex w-full items-center justify-between gap-2 text-left">
          <div className="flex min-w-0 items-center gap-1.5 text-muted">
            <RotateCcw size={13} className="shrink-0 text-primary-400" />
            <span className="font-bold text-content">Last session</span>
            <span className="text-[11px] text-muted">
              · {formatHistoryAge(lastSession.date)}
            </span>
          </div>
        </div>
      )}

      <div className="mt-2 flex flex-wrap gap-x-2.5 gap-y-1 text-muted font-medium">
        {(() => {
          let lastWorkingOrdinal = 0;
          return lastSession.sets.map((s, i) => {
            const st = getSetType(s);
            let tag = '';
            if (st === 'warmup') {
              tag = 'W';
            } else {
              lastWorkingOrdinal++;
              tag = st === 'drop' ? 'D' : st === 'failure' ? 'F' : `S${lastWorkingOrdinal}`;
            }
            const effortText =
              showEffortColumn && !isWarmupSet(s)
                ? formatEffortLabel(s.rpe, effortScale)
                : '';
            return (
              <span key={s.id || i} className={cn(st === 'warmup' && 'opacity-70')}>
                {tag}: {formatSetSummary(s, mode, unit)}
                {effortText ? ` · ${effortText}` : ''}
              </span>
            );
          });
        })()}
      </div>

      {showHistoryPeekExpand && (
        <AnimatePresence>
          {showHistoryPeek && recentSessions.length > 0 && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-3 space-y-2.5 border-t border-content/10 pt-3">
                {benchmarks.hasHistory && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
                    <span className="inline-flex items-center gap-1 font-extrabold uppercase tracking-wider text-amber-400">
                      <Trophy size={11} /> Target to Beat
                    </span>
                    <div className="flex flex-wrap items-center gap-2 font-mono font-bold text-content tabular-nums">
                      {mode === 'timed' ? (
                        <span>{formatDurationCompact(benchmarks.bestDuration)}</span>
                      ) : benchmarks.bestWeight > 0 ? (
                        <>
                          <span>{benchmarks.bestWeight}{unit}</span>
                          {benchmarks.best1RM > 0 && (
                            <span className="text-muted">· {benchmarks.best1RM}{unit} e1RM</span>
                          )}
                        </>
                      ) : (
                        <span>{benchmarks.bestReps} reps</span>
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  {recentSessions.map((sess) => (
                    <div
                      key={sess.sessionId + sess.date}
                      className="rounded-xl border border-content/10 bg-surface/60 p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-content">
                          {format(new Date(sess.date), 'MMM d')}
                          <span className="ml-1.5 font-medium text-muted">
                            ({formatHistoryAge(sess.date)})
                          </span>
                        </span>
                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                          {sess.best1RM !== null && (
                            <span className="font-bold text-emerald-400">
                              {sess.best1RM}{unit} e1RM
                            </span>
                          )}
                          {sess.totalVolume > 0 && (
                            <span className="text-muted">
                              {sess.totalVolume.toLocaleString()}{unit}
                            </span>
                          )}
                          {sess.volumeDeltaPct !== null && sess.volumeDeltaPct !== 0 && (
                            <span
                              className={cn(
                                'rounded px-1 py-0.5 text-[9px] font-black',
                                sess.volumeDeltaPct > 0
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'bg-amber-500/15 text-amber-400',
                              )}
                            >
                              {sess.volumeDeltaPct > 0 ? '+' : ''}
                              {sess.volumeDeltaPct}%
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {sess.workingSets.map((ws, idx) => {
                          const wt = getSetType(ws);
                          const prefix = wt === 'drop' ? 'D: ' : wt === 'failure' ? 'F: ' : '';
                          const eff = !isWarmupSet(ws) ? formatEffortLabel(ws.rpe, effortScale) : '';
                          return (
                            <span
                              key={ws.id || idx}
                              className="rounded-md border border-content/10 bg-page/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-content/90 tabular-nums"
                            >
                              {prefix}{formatSetSummary(ws, mode, unit)}
                              {eff ? ` · ${eff}` : ''}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      )}
    </div>
  );
});
