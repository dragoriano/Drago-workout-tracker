import React, { useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { GitCompareArrows, Pause, Play, X } from 'lucide-react';
import type { FormReview, PoseFrameSample } from '../../../types';
import { compareFormReviews } from '../../../utils/formTrends';
import { drawPoseOverlay, drawStudioReplayBackground } from '../../../utils/poseOverlayRenderer';

interface FormCompareModalProps {
  isOpen: boolean;
  reviews: FormReview[];
  onClose: () => void;
}

function getFrameAtProgress(frames: PoseFrameSample[], progressPct: number): PoseFrameSample | null {
  if (frames.length === 0) return null;
  const idx = Math.min(
    frames.length - 1,
    Math.max(0, Math.round((progressPct / 100) * (frames.length - 1))),
  );
  return frames[idx];
}

export const FormCompareModal: React.FC<FormCompareModalProps> = ({
  isOpen,
  reviews,
  onClose,
}) => {
  const sorted = useMemo(
    () => [...reviews].sort((a, b) => b.date - a.date),
    [reviews],
  );

  const [clipAId, setClipAId] = useState<string>('');
  const [clipBId, setClipBId] = useState<string>('');
  const [progressPct, setProgressPct] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<0.5 | 1>(1);

  const canvasARef = useRef<HTMLCanvasElement | null>(null);
  const canvasBRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!isOpen || sorted.length < 2) return;
    setClipAId((prev) => (sorted.some((r) => r.id === prev) ? prev : sorted[1].id));
    setClipBId((prev) => (sorted.some((r) => r.id === prev) ? prev : sorted[0].id));
    setProgressPct(0);
    setIsPlaying(false);
  }, [isOpen, sorted]);

  const clipA = sorted.find((r) => r.id === clipAId) ?? sorted[1] ?? sorted[0];
  const clipB = sorted.find((r) => r.id === clipBId) ?? sorted[0];

  const comparison = useMemo(() => {
    if (!clipA || !clipB) return null;
    return compareFormReviews(clipA, clipB);
  }, [clipA, clipB]);

  useEffect(() => {
    if (!isOpen || !isPlaying) return;
    let raf: number;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) * speed;
      last = now;
      setProgressPct((prev) => {
        const next = prev + (dt / 3500) * 100;
        if (next >= 100) {
          setIsPlaying(false);
          return 100;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isOpen, isPlaying, speed]);

  useEffect(() => {
    if (!isOpen || !clipA || !clipB) return;
    const renderCanvas = (canvas: HTMLCanvasElement | null, rev: FormReview) => {
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      drawStudioReplayBackground(ctx, w, h);
      const frame = getFrameAtProgress(rev.frames, progressPct);
      if (!frame) return;
      const frameIdx = rev.frames.indexOf(frame);
      const barPath = rev.frames
        .slice(Math.max(0, frameIdx - 24), frameIdx + 1)
        .filter((f) => Boolean(f.barPoint))
        .map((f) => f.barPoint!);
      drawPoseOverlay(ctx, w, h, {
        points: frame.points,
        status: frame.status,
        barPath,
        showSkeleton: true,
        showBarPath: true,
        mirrorX: rev.cameraFacing === 'user',
      });
    };
    renderCanvas(canvasARef.current, clipA);
    renderCanvas(canvasBRef.current, clipB);
  }, [isOpen, clipA, clipB, progressPct]);

  if (!isOpen || !clipA || !clipB || !comparison) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Compare Form Clips"
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-[8px] p-0 sm:p-4"
    >
      <div className="liquid-glass-strong flex flex-col w-full max-w-[460px] max-h-[94dvh] rounded-t-3xl sm:rounded-3xl border border-content/15 overflow-hidden text-content">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-content/10 shrink-0">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
              <GitCompareArrows size={16} />
            </div>
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-content">
                Side-by-Side Form Compare
              </h2>
              <p className="text-[11px] text-muted">{comparison.summary}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Form Compare"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface border border-content/10 text-muted hover:text-content cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-y-contain p-4 space-y-4">
          {/* Clip Selectors */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[10px] font-black uppercase tracking-wider text-muted">
                Baseline (Clip A)
              </label>
              <select
                value={clipA.id}
                onChange={(e) => setClipAId(e.target.value)}
                aria-label="Select Clip A"
                className="liquid-input w-full rounded-xl px-2.5 py-2 text-xs font-bold text-content outline-none"
              >
                {sorted.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.exerciseName} · {format(r.date, 'MMM d')} ({r.overallScore}%)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Target (Clip B)
              </label>
              <select
                value={clipB.id}
                onChange={(e) => setClipBId(e.target.value)}
                aria-label="Select Clip B"
                className="liquid-input w-full rounded-xl px-2.5 py-2 text-xs font-bold text-content outline-none"
              >
                {sorted.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.exerciseName} · {format(r.date, 'MMM d')} ({r.overallScore}%)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Synchronized Dual Skeleton Stage */}
          <div className="grid grid-cols-2 gap-2">
            <div className="relative rounded-2xl overflow-hidden border border-content/10 bg-zinc-950 aspect-[3/4]">
              <canvas ref={canvasARef} width={320} height={420} className="w-full h-full object-contain" />
              <div className="absolute top-2 left-2 rounded-md bg-zinc-950/80 border border-white/15 px-1.5 py-0.5 text-[10px] font-black text-white tabular-nums">
                A · {clipA.overallScore}%
              </div>
            </div>
            <div className="relative rounded-2xl overflow-hidden border border-emerald-500/30 bg-zinc-950 aspect-[3/4]">
              <canvas ref={canvasBRef} width={320} height={420} className="w-full h-full object-contain" />
              <div className="absolute top-2 left-2 rounded-md bg-zinc-950/80 border border-emerald-500/40 px-1.5 py-0.5 text-[10px] font-black text-emerald-300 tabular-nums">
                B · {clipB.overallScore}%
              </div>
            </div>
          </div>

          {/* Shared Scrubber */}
          <div className="rounded-2xl bg-surface border border-content/10 p-3 space-y-2">
            <input
              type="range"
              aria-label="Compare timeline progress"
              min={0}
              max={100}
              step={1}
              value={Math.round(progressPct)}
              onChange={(e) => {
                setIsPlaying(false);
                setProgressPct(Number(e.target.value));
              }}
              className="w-full accent-emerald-400 cursor-pointer"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (!isPlaying && progressPct >= 99) setProgressPct(0);
                    setIsPlaying((p) => !p);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-black text-zinc-950 hover:bg-emerald-400 cursor-pointer"
                >
                  {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                  <span>{isPlaying ? 'Pause' : 'Play Sync'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSpeed((s) => (s === 1 ? 0.5 : 1))}
                  className="rounded-xl bg-card border border-content/10 px-2.5 py-1.5 text-xs font-bold text-content tabular-nums cursor-pointer"
                >
                  {speed}×
                </button>
              </div>
              <span className="text-[11px] font-bold text-muted tabular-nums">
                {Math.round(progressPct)}%
              </span>
            </div>
          </div>

          {/* Delta KPI Cards */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-surface border border-content/10 p-2.5 text-center">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                Score Δ
              </span>
              <p
                className={`mt-0.5 text-sm font-black tabular-nums ${
                  comparison.scoreDelta >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {comparison.scoreDelta > 0 ? `+${comparison.scoreDelta}` : comparison.scoreDelta} pts
              </p>
            </div>
            <div className="rounded-xl bg-surface border border-content/10 p-2.5 text-center">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                ROM Δ
              </span>
              <p
                className={`mt-0.5 text-sm font-black tabular-nums ${
                  comparison.romDelta >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-800 dark:text-amber-300'
                }`}
              >
                {comparison.romDelta > 0 ? `+${comparison.romDelta}` : comparison.romDelta}%
              </p>
            </div>
            <div className="rounded-xl bg-surface border border-content/10 p-2.5 text-center">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                Speed Loss
              </span>
              <p className="mt-0.5 text-sm font-black text-sky-700 dark:text-sky-400 tabular-nums">
                {comparison.velocityDropDelta > 0
                  ? `+${comparison.velocityDropDelta}`
                  : comparison.velocityDropDelta}
                %
              </p>
            </div>
          </div>
        </div>

        <div className="border-t border-content/10 p-4 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-2xl bg-surface border border-content/10 py-2.5 text-xs font-bold text-content hover:bg-elevated cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
