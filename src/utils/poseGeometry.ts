import type { PosePoint2D } from '../types';

/**
 * Canonical MediaPipe 33-landmark indices used for biomechanics and skeleton rendering.
 */
export const LM = {
  NOSE: 0,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const;

export const TRACKED_LANDMARK_INDICES: readonly number[] = [
  LM.NOSE,
  LM.LEFT_EAR,
  LM.RIGHT_EAR,
  LM.LEFT_SHOULDER,
  LM.RIGHT_SHOULDER,
  LM.LEFT_ELBOW,
  LM.RIGHT_ELBOW,
  LM.LEFT_WRIST,
  LM.RIGHT_WRIST,
  LM.LEFT_HIP,
  LM.RIGHT_HIP,
  LM.LEFT_KNEE,
  LM.RIGHT_KNEE,
  LM.LEFT_ANKLE,
  LM.RIGHT_ANKLE,
];

export const SKELETON_EDGES: ReadonlyArray<readonly [number, number]> = [
  // Torso
  [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER],
  [LM.LEFT_HIP, LM.RIGHT_HIP],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP],
  [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  // Left Arm
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  // Right Arm
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  // Left Leg
  [LM.LEFT_HIP, LM.LEFT_KNEE],
  [LM.LEFT_KNEE, LM.LEFT_ANKLE],
  // Right Leg
  [LM.RIGHT_HIP, LM.RIGHT_KNEE],
  [LM.RIGHT_KNEE, LM.RIGHT_ANKLE],
  // Head/Neck reference
  [LM.NOSE, LM.LEFT_EAR],
  [LM.NOSE, LM.RIGHT_EAR],
];

export type BodySide = 'left' | 'right';

export type CameraViewOrientation = 'side' | 'front';

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function roundToThree(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Interior vertex angle ABC in degrees [0, 180]. Returns null if points overlap.
 */
export function computeAngleDeg(
  a?: PosePoint2D | null,
  b?: PosePoint2D | null,
  c?: PosePoint2D | null,
): number | null {
  if (!a || !b || !c) return null;
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const mag1 = Math.hypot(v1x, v1y);
  const mag2 = Math.hypot(v2x, v2y);
  if (mag1 < 1e-5 || mag2 < 1e-5) return null;
  const cos = clamp((v1x * v2x + v1y * v2y) / (mag1 * mag2), -1, 1);
  return Math.round((Math.acos(cos) * 180) / Math.PI * 10) / 10;
}

/**
 * Angle of segment (top -> bottom) away from straight vertical (0° = upright vertical, 90° = horizontal).
 */
export function computeVerticalTiltDeg(
  top?: PosePoint2D | null,
  bottom?: PosePoint2D | null,
): number | null {
  if (!top || !bottom) return null;
  const dx = Math.abs(top.x - bottom.x);
  const dy = Math.abs(bottom.y - top.y);
  if (dx < 1e-5 && dy < 1e-5) return null;
  return Math.round(((Math.atan2(dx, dy) * 180) / Math.PI) * 10) / 10;
}

/**
 * Exponential moving average filter over landmark coordinates to remove pose jitter.
 */
export function smoothLandmarks(
  prev: Record<number, PosePoint2D> | null,
  next: ReadonlyArray<PosePoint2D> | Record<number, PosePoint2D>,
  alpha = 0.45,
): Record<number, PosePoint2D> {
  const out: Record<number, PosePoint2D> = {};
  const k = clamp(alpha, 0.05, 1);
  for (const idx of TRACKED_LANDMARK_INDICES) {
    const raw = (next as Record<number, PosePoint2D>)[idx];
    if (!raw || !Number.isFinite(raw.x) || !Number.isFinite(raw.y)) continue;
    const p = prev?.[idx];
    if (p) {
      out[idx] = {
        x: roundToThree(p.x + k * (raw.x - p.x)),
        y: roundToThree(p.y + k * (raw.y - p.y)),
        v: raw.v !== undefined ? roundToThree(raw.v) : 1,
      };
    } else {
      out[idx] = {
        x: roundToThree(raw.x),
        y: roundToThree(raw.y),
        v: raw.v !== undefined ? roundToThree(raw.v) : 1,
      };
    }
  }
  return out;
}

/**
 * Compacts landmarks down to tracked subset rounded to 3 decimals for IndexedDB storage.
 */
export function compactLandmarks(
  landmarks: Record<number, PosePoint2D>,
): Record<number, PosePoint2D> {
  const compact: Record<number, PosePoint2D> = {};
  for (const idx of TRACKED_LANDMARK_INDICES) {
    const p = landmarks[idx];
    if (!p) continue;
    compact[idx] = {
      x: roundToThree(p.x),
      y: roundToThree(p.y),
      ...(p.v !== undefined ? { v: roundToThree(p.v) } : {}),
    };
  }
  return compact;
}

export function getSideIndices(side: BodySide) {
  return side === 'left'
    ? {
        ear: LM.LEFT_EAR,
        shoulder: LM.LEFT_SHOULDER,
        elbow: LM.LEFT_ELBOW,
        wrist: LM.LEFT_WRIST,
        hip: LM.LEFT_HIP,
        knee: LM.LEFT_KNEE,
        ankle: LM.LEFT_ANKLE,
      }
    : {
        ear: LM.RIGHT_EAR,
        shoulder: LM.RIGHT_SHOULDER,
        elbow: LM.RIGHT_ELBOW,
        wrist: LM.RIGHT_WRIST,
        hip: LM.RIGHT_HIP,
        knee: LM.RIGHT_KNEE,
        ankle: LM.RIGHT_ANKLE,
      };
}

/**
 * Picks left vs right side with highest landmark visibility and estimates camera orientation.
 */
export function pickVisibleSide(landmarks: Record<number, PosePoint2D>): {
  side: BodySide;
  confidence: number;
  orientation: CameraViewOrientation;
} {
  const leftIds = [LM.LEFT_SHOULDER, LM.LEFT_ELBOW, LM.LEFT_WRIST, LM.LEFT_HIP, LM.LEFT_KNEE, LM.LEFT_ANKLE];
  const rightIds = [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW, LM.RIGHT_WRIST, LM.RIGHT_HIP, LM.RIGHT_KNEE, LM.RIGHT_ANKLE];

  const avgVis = (ids: number[]) => {
    let sum = 0;
    let count = 0;
    for (const id of ids) {
      const p = landmarks[id];
      if (p) {
        sum += p.v ?? 1;
        count++;
      }
    }
    return count > 0 ? sum / ids.length : 0;
  };

  const lScore = avgVis(leftIds);
  const rScore = avgVis(rightIds);
  const side: BodySide = lScore >= rScore ? 'left' : 'right';
  const confidence = Math.max(lScore, rScore);

  // Estimate side vs front orientation via shoulder width vs torso height ratio
  const ls = landmarks[LM.LEFT_SHOULDER];
  const rs = landmarks[LM.RIGHT_SHOULDER];
  const lh = landmarks[LM.LEFT_HIP];
  const rh = landmarks[LM.RIGHT_HIP];
  let orientation: CameraViewOrientation = 'side';
  if (ls && rs && (lh || rh)) {
    const shoulderWidth = Math.abs(ls.x - rs.x);
    const hipY = lh && rh ? (lh.y + rh.y) / 2 : (lh?.y ?? rh?.y ?? 0);
    const shoulderY = (ls.y + rs.y) / 2;
    const torsoH = Math.max(0.05, Math.abs(hipY - shoulderY));
    if (shoulderWidth / torsoH > 0.55) {
      orientation = 'front';
    }
  }

  return { side, confidence, orientation };
}
