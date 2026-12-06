import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  Eye,
  Gauge,
  Pause,
  Play,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { FormRepBreakdown, FormReview, PoseFrameSample } from '../../../types';
import { getMovementProfileMeta } from '../../../utils/formAnalyzer';
import { drawPoseOverlay, drawStudioReplayBackground } from '../../../utils/poseOverlayRenderer';

interface FormReviewModalProps {
  isOpen: boolean;
  review: FormReview | null;
  onClose: () => void;
  /** Mid-workout: apply counted reps (and optional est. RPE) to the active set and mark complete. */
  onApplyToSet?: (review: FormReview, applyEstRpe: boolean) => void;
  /** Optional: append the top coaching cue directly into the exercise's pinned notes. */
  onPinCue?: (cue: string) => void;
  onDeleteReview?: (reviewId: string) => void;
}

const SPEED_OPTIONS = [0.25, 0.5, 1] as const;

function findNearestFrame(
  frames: PoseFrameSample[],
  timeMs: number,
): PoseFrameSample | null {
  if (frames.length === 0) return null;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].tMs < timeMs) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(frames[lo - 1].tMs - timeMs) < Math.abs(frames[lo].tMs - timeMs)) {
    return frames[lo - 1];
  }
  return frames[lo];
}

export const FormReviewModal: React.FC<FormReviewModalProps> = ({
  isOpen,
  review,
  onClose,
  onApplyToSet,
  onPinCue,
  onDeleteReview,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<0.25 | 0.5 | 1>(0.5);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [showBarPath, setShowBarPath] = useState(true);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [selectedRep, setSelectedRep] = useState<FormRepBreakdown | null>(null);
  const [applyEstRpe, setApplyEstRpe] = useState(true);
  const [pinnedCueDone, setPinnedCueDone] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  const totalDurationMs = useMemo(() => {
    if (!review) return 1000;
    const lastFrameMs = review.frames[review.frames.length - 1]?.tMs ?? 0;
    return Math.max(500, review.durationMs || lastFrameMs || 1000);
  }, [review]);

  // Manage local object URL safely for video playback
  useEffect(() => {
    if (!isOpen || !review?.videoBlob) {
      setVideoUrl(null);
      return;
    }
    const url = URL.createObjectURL(review.videoBlob);
    setVideoUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [isOpen, review?.id, review?.videoBlob]);

  // Reset state whenever opening a review
  useEffect(() => {
    if (!isOpen || !review) return;
    setCurrentTimeMs(0);
    setIsPlaying(false);
    setSelectedRep(review.reps[0] ?? null);
    setPinnedCueDone(false);
  }, [isOpen, review?.id]);

  // Keep video playbackRate synced
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  }, [speed, videoUrl]);

  // Render overlay canvas whenever currentTimeMs / toggles change
  useEffect(() => {
    if (!isOpen || !review || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (!videoUrl) {
      drawStudioReplayBackground(ctx, w, h);
    }

    const activeFrame = findNearestFrame(review.frames, currentTimeMs);
    if (!activeFrame) return;

    const trailPoints = review.frames
      .filter((f) => f.tMs <= currentTimeMs && f.tMs >= Math.max(0, currentTimeMs - 2500) && f.barPoint)
      .map((f) => f.barPoint!);

    drawPoseOverlay(ctx, w, h, {
      points: activeFrame.points,
      status: activeFrame.status,
      primaryAngleDeg: activeFrame.primaryAngleDeg,
      barPath: trailPoints,
      showSkeleton,
      showBarPath,
      mirrorX: review.cameraFacing === 'user',
    });
  }, [isOpen, review, currentTimeMs, showSkeleton, showBarPath, videoUrl]);

  // Drive playback timer in both video mode and skeleton-only mode
  useEffect(() => {
    if (!isOpen || !review || !isPlaying) return;
    let rafId: number;
    let lastTick = performance.now();

    const step = (now: number) => {
      const dt = (now - lastTick) * speed;
      lastTick = now;

      if (videoUrl && videoRef.current) {
        setCurrentTimeMs(videoRef.current.currentTime * 1000);
        if (videoRef.current.ended) {
          setIsPlaying(false);
          return;
        }
      } else {
        setCurrentTimeMs((prev) => {
          const next = prev + dt;
          if (next >= totalDurationMs) {
            setIsPlaying(false);
            return totalDurationMs;
          }
          return next;
        });
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, review, isPlaying, speed, videoUrl, totalDurationMs]);

  if (!isOpen || !review) return null;

  const profileMeta = getMovementProfileMeta(review.profileId);

  const scoreTone =
    review.overallScore >= 85
      ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/12 border-emerald-500/25'
      : review.overallScore >= 70
        ? 'text-amber-800 dark:text-amber-300 bg-amber-500/12 border-amber-500/25'
        : 'text-red-700 dark:text-red-400 bg-red-500/12 border-red-500/25';

  const seekToMs = (ms: number) => {
    const clamped = Math.max(0, Math.min(totalDurationMs, ms));
    setCurrentTimeMs(clamped);
    if (videoUrl && videoRef.current) {
      videoRef.current.currentTime = clamped / 1000;
    }
  };

  const togglePlay = () => {
    if (videoUrl && videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
        setIsPlaying(false);
      } else {
        if (currentTimeMs >= totalDurationMs - 50) {
          seekToMs(0);
        }
        videoRef.current.playbackRate = speed;
        videoRef.current.play().catch(() => {});
        setIsPlaying(true);
      }
    } else {
      if (!isPlaying && currentTimeMs >= totalDurationMs - 50) {
        setCurrentTimeMs(0);
      }
      setIsPlaying((prev) => !prev);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Form Check Review"
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-[8px] p-0 sm:p-4"
    >
      <div className="liquid-glass-strong flex flex-col w-full max-w-[460px] max-h-[96dvh] rounded-t-3xl sm:rounded-3xl border border-content/15 overflow-hidden text-content">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-content/10 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="rounded-full bg-primary-500/15 border border-primary-500/30 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-primary-700 dark:text-primary-300">
                {profileMeta.label}
              </span>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-black tabular-nums ${scoreTone}`}>
                Form {review.overallScore}/100
              </span>
            </div>
            <h2 className="text-sm font-extrabold text-content truncate mt-1">
              {review.exerciseName}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Form Review"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface border border-content/10 text-muted hover:text-content cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-y-contain p-4 space-y-4">
          {/* Replay Viewport */}
          <div className="rounded-2xl overflow-hidden border border-content/10 bg-zinc-950">
            <div className="relative aspect-[4/3] w-full bg-zinc-950">
              {videoUrl && (
                <video
                  ref={videoRef}
                  src={videoUrl}
                  playsInline
                  muted
                  className={`h-full w-full object-contain ${
                    review.cameraFacing === 'user' ? '-scale-x-100' : ''
                  }`}
                />
              )}
              <canvas
                ref={canvasRef}
                width={640}
                height={480}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              />
              {!videoUrl && review.frames.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-zinc-400">
                  No skeleton frames captured for this set.
                </div>
              )}
              <div className="absolute top-2.5 left-2.5 rounded-lg bg-zinc-950/75 border border-white/10 px-2 py-1 text-[10px] font-bold text-white tabular-nums">
                {(currentTimeMs / 1000).toFixed(1)}s / {(totalDurationMs / 1000).toFixed(1)}s
              </div>
              {!videoUrl && (
                <div className="absolute top-2.5 right-2.5 rounded-lg bg-zinc-950/75 border border-white/10 px-2 py-1 text-[10px] font-bold text-sky-300">
                  Skeleton Replay
                </div>
              )}
            </div>

            {/* Scrubber & Playback Controls */}
            <div className="p-3 bg-zinc-900/90 text-white space-y-2.5">
              <input
                type="range"
                aria-label="Replay timeline scrubber"
                min={0}
                max={totalDurationMs}
                step={25}
                value={Math.min(totalDurationMs, currentTimeMs)}
                onChange={(e) => {
                  if (isPlaying && videoRef.current) videoRef.current.pause();
                  setIsPlaying(false);
                  seekToMs(Number(e.target.value));
                }}
                className="w-full accent-emerald-400 cursor-pointer"
              />
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-black text-zinc-950 hover:bg-emerald-400 cursor-pointer"
                  >
                    {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                    <span>{isPlaying ? 'Pause' : 'Play'}</span>
                  </button>
                  {SPEED_OPTIONS.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setSpeed(sp)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-bold tabular-nums border cursor-pointer ${
                        speed === sp
                          ? 'bg-sky-500/25 border-sky-400 text-sky-300'
                          : 'bg-white/5 border-white/10 text-zinc-300'
                      }`}
                    >
                      {sp}×
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowSkeleton((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold border cursor-pointer ${
                      showSkeleton
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-zinc-400'
                    }`}
                  >
                    <Eye size={11} /> Skeleton
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBarPath((v) => !v)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-bold border cursor-pointer ${
                      showBarPath
                        ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                        : 'bg-white/5 border-white/10 text-zinc-400'
                    }`}
                  >
                    Path
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 4-Column Telemetry KPIs */}
          <div className="grid grid-cols-4 gap-2">
            <div className="rounded-xl bg-surface border border-content/10 p-2.5 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Reps</p>
              <p className="text-base font-black text-content tabular-nums mt-0.5">{review.repCount}</p>
            </div>
            <div className="rounded-xl bg-surface border border-content/10 p-2.5 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Avg ROM</p>
              <p className="text-base font-black text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                {review.avgRomPct}%
              </p>
            </div>
            <div className="rounded-xl bg-surface border border-content/10 p-2.5 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Vel Loss</p>
              <p className="text-base font-black text-sky-700 dark:text-sky-400 tabular-nums mt-0.5">
                {review.velocityDropPct}%
              </p>
            </div>
            <div className="rounded-xl bg-surface border border-content/10 p-2.5 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Est. RPE</p>
              <p className="text-base font-black text-amber-800 dark:text-amber-300 tabular-nums mt-0.5">
                {review.estimatedRpe ?? '—'}
              </p>
            </div>
          </div>

          {/* Interactive Rep Timeline */}
          {review.reps.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-muted">
                  Rep-by-Rep Timeline (Tap to Seek)
                </h3>
                <span className="text-[11px] font-semibold text-muted tabular-nums">
                  Avg Tempo {review.avgEccentricSec}s / {review.avgConcentricSec}s
                </span>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {review.reps.map((rep) => {
                  const isSelected = selectedRep?.repNumber === rep.repNumber;
                  const hasFault = rep.faults.length > 0;
                  return (
                    <button
                      key={rep.repNumber}
                      type="button"
                      onClick={() => {
                        setSelectedRep(rep);
                        if (isPlaying && videoRef.current) videoRef.current.pause();
                        setIsPlaying(false);
                        seekToMs(rep.bottomMs);
                      }}
                      className={`shrink-0 rounded-xl border px-3 py-1.5 text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-primary-500/15 border-primary-500/45 text-content'
                          : 'bg-surface border-content/10 text-muted hover:text-content'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-black tabular-nums">
                        <span>R{rep.repNumber}</span>
                        <span
                          className={
                            rep.score >= 85
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : rep.score >= 70
                                ? 'text-amber-800 dark:text-amber-300'
                                : 'text-red-700 dark:text-red-400'
                          }
                        >
                          {rep.score}
                        </span>
                        {hasFault && (
                          <AlertTriangle size={11} className="text-amber-700 dark:text-amber-400" />
                        )}
                      </div>
                      <p className="text-[10px] text-muted tabular-nums">
                        {rep.romPct}% · {rep.concentricSec}s up
                      </p>
                    </button>
                  );
                })}
              </div>

              {selectedRep && (
                <div className="rounded-xl bg-surface border border-content/10 p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-bold">
                    <span>
                      Rep {selectedRep.repNumber} · Score {selectedRep.score}/100
                    </span>
                    <span className="text-muted tabular-nums">
                      Tempo {selectedRep.eccentricSec}s down · {selectedRep.pauseSec}s pause · {selectedRep.concentricSec}s up
                    </span>
                  </div>
                  {selectedRep.faults.length > 0 ? (
                    selectedRep.faults.map((f, i) => (
                      <p
                        key={`${f.code}-${i}`}
                        className="text-[11px] font-semibold text-amber-800 dark:text-amber-300"
                      >
                        {f.label}: {f.cue}
                      </p>
                    ))
                  ) : (
                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      Clean rep — hit {selectedRep.romPct}% ROM with balanced tempo.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Top Coaching Takeaways */}
          {review.topCues.length > 0 && (
            <div className="rounded-2xl bg-card border border-content/10 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-content">
                  <Sparkles size={14} className="text-primary-600 dark:text-primary-400" />
                  <span>Coaching Takeaways</span>
                </div>
                {onPinCue && (
                  <button
                    type="button"
                    disabled={pinnedCueDone}
                    onClick={() => {
                      onPinCue(review.topCues[0]);
                      setPinnedCueDone(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-primary-500/15 border border-primary-500/30 px-2 py-1 text-[10px] font-bold text-primary-700 dark:text-primary-300 disabled:opacity-60 cursor-pointer"
                  >
                    <BookmarkCheck size={11} />
                    <span>{pinnedCueDone ? 'Pinned to Notes' : 'Pin Cue'}</span>
                  </button>
                )}
              </div>
              <ul className="space-y-1 text-xs text-muted">
                {review.topCues.map((cue, idx) => (
                  <li key={idx} className="leading-snug">
                    • {cue}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="border-t border-content/10 p-4 bg-card/90 space-y-2.5 shrink-0 pb-safe">
          {onApplyToSet && (
            <>
              {review.estimatedRpe !== null && (
                <label className="flex items-center justify-between text-xs font-semibold text-muted cursor-pointer">
                  <span className="flex items-center gap-1.5">
                    <Gauge size={14} className="text-amber-700 dark:text-amber-400" />
                    Also fill Est. RPE {review.estimatedRpe} from bar speed loss
                  </span>
                  <input
                    type="checkbox"
                    checked={applyEstRpe}
                    onChange={(e) => setApplyEstRpe(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500 rounded cursor-pointer"
                  />
                </label>
              )}
              <button
                type="button"
                onClick={() => onApplyToSet(review, applyEstRpe)}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3 text-sm font-black text-zinc-950 hover:bg-emerald-400 active:scale-[0.99] transition-all cursor-pointer"
              >
                <CheckCircle2 size={17} />
                Apply {review.repCount > 0 ? `${review.repCount} Reps & ` : ''}Complete Set
              </button>
            </>
          )}

          <div className="flex items-center gap-2">
            {onDeleteReview && (
              <button
                type="button"
                onClick={() => onDeleteReview(review.id)}
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-red-500/12 border border-red-500/25 px-3.5 py-2.5 text-xs font-bold text-red-700 dark:text-red-400 hover:bg-red-500/20 cursor-pointer"
              >
                <Trash2 size={14} /> Delete
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-2xl bg-surface border border-content/10 py-2.5 text-xs font-bold text-content hover:bg-elevated cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
