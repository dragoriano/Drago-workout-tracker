import type { PosePoint2D } from '../types';
import { SKELETON_EDGES } from './poseGeometry';

export interface OverlayRenderOptions {
  points: Record<number, PosePoint2D>;
  status: 'good' | 'caution' | 'fault';
  primaryAngleDeg?: number | null;
  barPath?: ReadonlyArray<{ x: number; y: number }>;
  showSkeleton?: boolean;
  showBarPath?: boolean;
  mirrorX?: boolean;
}

const STATUS_COLORS = {
  good: {
    bone: 'rgba(16, 185, 129, 0.92)',
    jointFill: '#34d399',
    jointStroke: '#022c22',
  },
  caution: {
    bone: 'rgba(245, 158, 11, 0.92)',
    jointFill: '#fbbf24',
    jointStroke: '#451a03',
  },
  fault: {
    bone: 'rgba(239, 68, 68, 0.95)',
    jointFill: '#f87171',
    jointStroke: '#450a0a',
  },
} as const;

/**
 * Renders pose skeleton bones, joints, and bar-path trail onto a 2D canvas.
 * Shared across live camera recording and post-set review playback.
 */
export function drawPoseOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: OverlayRenderOptions,
): void {
  const {
    points,
    status,
    barPath = [],
    showSkeleton = true,
    showBarPath = true,
    mirrorX = false,
  } = options;

  const toCanvas = (x: number, y: number) => ({
    cx: (mirrorX ? 1 - x : x) * width,
    cy: y * height,
  });

  // 1. Optional glowing sky bar-path trail
  if (showBarPath && barPath.length >= 2) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = Math.max(2.5, width * 0.008);
    ctx.beginPath();
    barPath.forEach((pt, i) => {
      const { cx, cy } = toCanvas(pt.x, pt.y);
      if (i === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.stroke();

    const head = barPath[barPath.length - 1];
    const { cx, cy } = toCanvas(head.x, head.y);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(4, width * 0.012), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Skeleton bones & joints
  if (!showSkeleton) return;
  const palette = STATUS_COLORS[status];

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(3, width * 0.009);
  ctx.strokeStyle = palette.bone;

  for (const [aIdx, bIdx] of SKELETON_EDGES) {
    const a = points[aIdx];
    const b = points[bIdx];
    if (!a || !b) continue;
    if ((a.v ?? 1) < 0.25 || (b.v ?? 1) < 0.25) continue;
    const pA = toCanvas(a.x, a.y);
    const pB = toCanvas(b.x, b.y);
    ctx.beginPath();
    ctx.moveTo(pA.cx, pA.cy);
    ctx.lineTo(pB.cx, pB.cy);
    ctx.stroke();
  }

  const radius = Math.max(4, width * 0.011);
  for (const pt of Object.values(points)) {
    if (!pt || (pt.v ?? 1) < 0.25) continue;
    const { cx, cy } = toCanvas(pt.x, pt.y);
    ctx.fillStyle = palette.jointFill;
    ctx.strokeStyle = palette.jointStroke;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws a subtle studio calibration grid background for skeleton-only replay mode.
 */
export function drawStudioReplayBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  ctx.save();
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, '#070b12');
  grad.addColorStop(1, '#0c1420');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
  ctx.lineWidth = 1;
  const step = Math.max(24, Math.round(width / 10));
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.restore();
}
