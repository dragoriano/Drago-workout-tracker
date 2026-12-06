import React, { useMemo, useState } from 'react';
import {
  Camera,
  GitCompareArrows,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { FormReview } from '../../types';
import { computeFormTrends } from '../../utils/formTrends';
import { getMovementProfileMeta } from '../../utils/formAnalyzer';

interface FormTrendsCardProps {
  reviews: FormReview[];
  onOpenReview: (review: FormReview) => void;
  onOpenCompare: () => void;
  onOpenUploadVideo: () => void;
}

export const FormTrendsCard: React.FC<FormTrendsCardProps> = ({
  reviews,
  onOpenReview,
  onOpenCompare,
  onOpenUploadVideo,
}) => {
  const [selectedExercise, setSelectedExercise] = useState<string>('ALL');

  const trend = useMemo(
    () => computeFormTrends(reviews, selectedExercise),
    [reviews, selectedExercise],
  );

  const recentReviews = useMemo(() => {
    const filtered =
      selectedExercise === 'ALL'
        ? reviews
        : reviews.filter(
            (r) => r.exerciseName.toLowerCase() === selectedExercise.toLowerCase(),
          );
    return [...filtered].sort((a, b) => b.date - a.date).slice(0, 4);
  }, [reviews, selectedExercise]);

  return (
    <section
      aria-label="Form Coach Pro Trends"
      className="rounded-3xl bg-card border border-content/10 p-4 space-y-4"
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-700 dark:text-sky-400">
            <Camera size={16} />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-black uppercase tracking-wider text-content">
              Form Coach Pro
            </h3>
            <p className="text-[11px] text-muted">
              Form Score, ROM % &amp; clip comparison
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenUploadVideo}
            className="inline-flex items-center gap-1 rounded-xl bg-sky-500/15 border border-sky-500/30 px-2.5 py-1.5 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-500/25 cursor-pointer"
          >
            <Upload size={12} />
            <span>Analyze Clip</span>
          </button>
          <button
            type="button"
            disabled={reviews.length < 2}
            onClick={onOpenCompare}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40 cursor-pointer"
          >
            <GitCompareArrows size={12} />
            <span>Compare 2</span>
          </button>
        </div>
      </div>

      {reviews.length === 0 ? (
        <div className="rounded-2xl bg-surface border border-content/10 p-5 text-center space-y-2.5">
          <p className="text-sm font-bold text-content">No Form Reviews Yet</p>
          <p className="text-xs text-muted leading-relaxed">
            Use Form Cam during a workout or upload a saved gym video (.mp4 / .mov) for frame-by-frame rep, depth, and bar-path telemetry.
          </p>
          <button
            type="button"
            onClick={onOpenUploadVideo}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-zinc-950 hover:bg-emerald-400 cursor-pointer"
          >
            <Upload size={13} />
            <span>Upload &amp; Analyze Video</span>
          </button>
        </div>
      ) : (
        <>
          {trend.exercises.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedExercise('ALL')}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold border cursor-pointer ${
                  selectedExercise === 'ALL'
                    ? 'bg-emerald-500 text-zinc-950 border-emerald-500'
                    : 'bg-surface border-content/10 text-muted hover:text-content'
                }`}
              >
                All ({reviews.length})
              </button>
              {trend.exercises.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setSelectedExercise(name)}
                  className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold border cursor-pointer ${
                    selectedExercise === name
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-500'
                      : 'bg-surface border-content/10 text-muted hover:text-content'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-surface border border-content/10 p-2.5 text-center">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                Latest Score
              </span>
              <p className="mt-0.5 text-base font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                {trend.latestScore ?? '—'}%
              </p>
            </div>
            <div className="rounded-xl bg-surface border border-content/10 p-2.5 text-center">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                Avg ROM
              </span>
              <p className="mt-0.5 text-base font-black text-sky-700 dark:text-sky-400 tabular-nums">
                {trend.avgRomPct ?? '—'}%
              </p>
            </div>
            <div className="rounded-xl bg-surface border border-content/10 p-2.5 text-center">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                Score Trend
              </span>
              <p
                className={`mt-0.5 inline-flex items-center justify-center gap-0.5 text-base font-black tabular-nums ${
                  (trend.scoreDelta ?? 0) >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-800 dark:text-amber-300'
                }`}
              >
                {trend.scoreDelta !== null ? (
                  <>
                    {trend.scoreDelta >= 0 ? (
                      <TrendingUp size={14} />
                    ) : (
                      <TrendingDown size={14} />
                    )}
                    <span>
                      {trend.scoreDelta > 0 ? `+${trend.scoreDelta}` : trend.scoreDelta}
                    </span>
                  </>
                ) : (
                  '—'
                )}
              </p>
            </div>
          </div>

          {/* Score & ROM Chart */}
          {trend.series.length >= 2 && (
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend.series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                  <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis domain={[40, 100]} stroke="var(--text-muted)" fontSize={10} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-default)',
                      borderRadius: '12px',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <Line type="monotone" dataKey="score" name="Form Score" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="avgRomPct" name="Avg ROM %" stroke="#38bdf8" strokeWidth={2} dot={{ r: 2.5 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Clickable Recent Form Reviews */}
          <div className="space-y-2">
            {recentReviews.map((rev) => {
              const meta = getMovementProfileMeta(rev.profileId);
              const tone =
                rev.overallScore >= 85
                  ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-700 dark:text-emerald-400'
                  : rev.overallScore >= 70
                    ? 'bg-amber-500/12 border-amber-500/25 text-amber-800 dark:text-amber-300'
                    : 'bg-red-500/12 border-red-500/25 text-red-700 dark:text-red-400';
              return (
                <button
                  key={rev.id}
                  type="button"
                  onClick={() => onOpenReview(rev)}
                  className="w-full rounded-xl bg-surface border border-content/10 hover:border-primary-500/35 px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-content truncate">{rev.exerciseName}</p>
                    <p className="text-[11px] text-muted tabular-nums">
                      {meta.label} · {rev.repCount} reps · {rev.avgRomPct}% ROM
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-black tabular-nums ${tone}`}>
                    {rev.overallScore}%
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
};
