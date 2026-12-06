import type {
  FormFaultFlag,
  FormRepBreakdown,
  FormReview,
  MovementProfileId,
  PoseFrameSample,
  PosePoint2D,
} from '../types';
import {
  clamp,
  compactLandmarks,
  computeAngleDeg,
  computeVerticalTiltDeg,
  getSideIndices,
  LM,
  pickVisibleSide,
  smoothLandmarks,
} from './poseGeometry';

export interface MovementProfileMeta {
  id: MovementProfileId;
  label: string;
  recommendedAngle: string;
  jointLabel: string;
  setupTip: string;
  /** 'valley' = starts extended/high angle, goes down to minAngle, returns up. 'peak' = starts flexed/low angle, pushes up to maxAngle, returns down. */
  direction: 'valley' | 'peak';
  topThresholdDeg: number;
  bottomTriggerDeg: number;
  targetPeakDeg: number;
  maxIdealRomRangeDeg: number;
}

const PROFILE_METAS: Record<MovementProfileId, MovementProfileMeta> = {
  squat: {
    id: 'squat',
    label: 'Squat',
    recommendedAngle: 'Side 45°',
    jointLabel: 'Knee / Depth',
    setupTip: 'Frame head to ankles from a 45° side angle so hip crease & knee depth are clear.',
    direction: 'valley',
    topThresholdDeg: 152,
    bottomTriggerDeg: 132,
    targetPeakDeg: 95,
    maxIdealRomRangeDeg: 80,
  },
  dip: {
    id: 'dip',
    label: 'Weighted Dip / Dip',
    recommendedAngle: 'Side 45°',
    jointLabel: 'Elbow Depth',
    setupTip: 'Place camera at chest height ~45° to the side to capture elbow depth, lockout, and torso swing.',
    direction: 'valley',
    topThresholdDeg: 148,
    bottomTriggerDeg: 126,
    targetPeakDeg: 92,
    maxIdealRomRangeDeg: 75,
  },
  deadlift: {
    id: 'deadlift',
    label: 'Deadlift / Hinge',
    recommendedAngle: 'Side Profile',
    jointLabel: 'Hip Hinge',
    setupTip: 'Side profile at hip height shows bar path over midfoot, hip lockout, and back angle.',
    direction: 'valley',
    topThresholdDeg: 154,
    bottomTriggerDeg: 130,
    targetPeakDeg: 100,
    maxIdealRomRangeDeg: 75,
  },
  bench: {
    id: 'bench',
    label: 'Bench / Push-Up',
    recommendedAngle: 'Side 45°',
    jointLabel: 'Elbow Angle',
    setupTip: 'Position slightly ahead/beside the bench or floor so shoulders, elbows, and wrists stay unblocked.',
    direction: 'valley',
    topThresholdDeg: 148,
    bottomTriggerDeg: 124,
    targetPeakDeg: 88,
    maxIdealRomRangeDeg: 80,
  },
  ohp: {
    id: 'ohp',
    label: 'Overhead Press',
    recommendedAngle: 'Side 45°',
    jointLabel: 'Elbow Lockout',
    setupTip: 'Step back slightly so full lockout overhead stays inside the frame above your head.',
    direction: 'peak',
    topThresholdDeg: 98,
    bottomTriggerDeg: 120,
    targetPeakDeg: 162,
    maxIdealRomRangeDeg: 85,
  },
  pull: {
    id: 'pull',
    label: 'Pull / Row',
    recommendedAngle: 'Side 45°',
    jointLabel: 'Elbow Pull',
    setupTip: 'Frame shoulders, elbows, and hips cleanly to measure full stretch and chin/chest pull height.',
    direction: 'valley',
    topThresholdDeg: 145,
    bottomTriggerDeg: 118,
    targetPeakDeg: 78,
    maxIdealRomRangeDeg: 85,
  },
  curl: {
    id: 'curl',
    label: 'Curl / Extension',
    recommendedAngle: 'Side Profile',
    jointLabel: 'Elbow ROM',
    setupTip: 'Keep the working side facing the camera to track full elbow flexion/extension without swing.',
    direction: 'valley',
    topThresholdDeg: 140,
    bottomTriggerDeg: 112,
    targetPeakDeg: 55,
    maxIdealRomRangeDeg: 100,
  },
  raise: {
    id: 'raise',
    label: 'Lateral / Front Raise',
    recommendedAngle: 'Front View',
    jointLabel: 'Shoulder Lift',
    setupTip: 'Face the camera so shoulder-level abduction height and torso lean symmetry stay visible.',
    direction: 'peak',
    topThresholdDeg: 35,
    bottomTriggerDeg: 52,
    targetPeakDeg: 84,
    maxIdealRomRangeDeg: 65,
  },
  generic: {
    id: 'generic',
    label: 'General Form',
    recommendedAngle: 'Side 45°',
    jointLabel: 'Active Joint',
    setupTip: 'Keep your full working body in frame; counts reps, tempo, and bar/hand speed automatically.',
    direction: 'valley',
    topThresholdDeg: 148,
    bottomTriggerDeg: 125,
    targetPeakDeg: 90,
    maxIdealRomRangeDeg: 70,
  },
};

export function classifyMovementProfile(exerciseName: string): MovementProfileId {
  const n = exerciseName.toLowerCase();
  if (/\bdip(s)?\b/.test(n)) return 'dip';
  if (/squat|lunge|split squat|leg press|hack|step.?up|reverse nordic/.test(n)) return 'squat';
  if (/deadlift|\brdl\b|romanian|hip thrust|good morning|rack pull|kettlebell swing/.test(n)) return 'deadlift';
  if (/overhead press|shoulder press|military press|arnold press|push press|\bohp\b|landmine press|pike push.?up|z[\s-]?press|clean and press/.test(n)) return 'ohp';
  if (/bench|push.?up|chest press|floor press|incline press|decline press|larsen/.test(n)) return 'bench';
  if (/pull.?up|chin.?up|pulldown|row|face pull|inverted row/.test(n) && !/upright row/.test(n)) return 'pull';
  if (/curl|tricep|pushdown|skullcrusher|french press|kickback|katana|tate press/.test(n)) return 'curl';
  if (/lateral raise|front raise|rear delt|upright row|lu raise|reverse fly|fly|flye/.test(n)) return 'raise';
  return 'generic';
}

export function getMovementProfileMeta(profileId: MovementProfileId): MovementProfileMeta {
  return PROFILE_METAS[profileId] ?? PROFILE_METAS.generic;
}

export function estimateRpeFromVelocityDrop(
  velocityDropPct: number,
  repCount: number,
): number | null {
  if (repCount < 2) return null;
  if (velocityDropPct >= 40) return 9.5;
  if (velocityDropPct >= 30) return 9.0;
  if (velocityDropPct >= 20) return 8.5;
  if (velocityDropPct >= 10) return 7.5;
  return 6.5;
}

export type RepPhase = 'idle' | 'eccentric' | 'bottom' | 'concentric';

export interface LiveFormFrameState {
  phase: RepPhase;
  repCount: number;
  primaryAngleDeg: number | null;
  status: 'good' | 'caution' | 'fault';
  liveCue: string;
  framingOk: boolean;
  smoothedPoints: Record<number, PosePoint2D>;
  barPoint?: { x: number; y: number };
  activeFaultCode: string | null;
}

export interface FormReviewFinalizeInput {
  id: string;
  sessionId: string;
  exerciseId: string;
  exerciseName: string;
  setId?: string;
  durationMs: number;
  date?: number;
  snapshotDataUrl?: string;
  videoBlob?: Blob;
  videoMimeType?: string;
  videoSizeBytes?: number;
  cameraFacing?: 'user' | 'environment';
}

const MAX_STORED_FRAMES = 1200;
const FRAME_SAMPLE_INTERVAL_MS = 70; // ~14 fps for crisp replay with tiny storage

interface InProgressRep {
  repNumber: number;
  startMs: number;
  enteredTurnMs: number;
  lastTurnMs: number;
  bottomMs: number;
  startAngleDeg: number;
  peakAngleDeg: number; // min angle for valley profiles, max angle for peak profiles
  maxTorsoTiltDeg: number;
  minTorsoTiltDeg: number;
  startTorsoTiltDeg: number;
  minWristX: number;
  maxWristX: number;
  startWristX: number;
  hipBelowKneeFrames: number;
  shoulderBelowElbowFrames: number;
  kneeValgusRatioMin: number;
  peakEccentricSpeed: number;
  peakConcentricSpeed: number;
  cautionCodes: Set<string>;
}

/**
 * Pure biomechanics session state machine that tracks reps, tempo, ROM, velocity drop,
 * and movement-specific form faults frame by frame.
 */
export function createFormAnalyzerSession(exerciseName: string) {
  const profileId = classifyMovementProfile(exerciseName);
  const meta = getMovementProfileMeta(profileId);

  let smoothed: Record<number, PosePoint2D> | null = null;
  let lastAngle: number | null = null;
  let lastTimestampMs: number | null = null;
  let phase: RepPhase = 'idle';
  let activeRep: InProgressRep | null = null;
  let baselineShoulderWidth: number | null = null;

  const reps: FormRepBreakdown[] = [];
  const allFaults: FormFaultFlag[] = [];
  const frames: PoseFrameSample[] = [];
  let lastSampledMs = -FRAME_SAMPLE_INTERVAL_MS;

  function computePrimaryMetrics(
    pts: Record<number, PosePoint2D>,
    orientation: 'side' | 'front',
    side: 'left' | 'right',
  ) {
    const idx = getSideIndices(side);
    const ear = pts[idx.ear];
    const shoulder = pts[idx.shoulder];
    const elbow = pts[idx.elbow];
    const wrist = pts[idx.wrist];
    const hip = pts[idx.hip];
    const knee = pts[idx.knee];
    const ankle = pts[idx.ankle];

    const kneeAngle = computeAngleDeg(hip, knee, ankle);
    const elbowAngle = computeAngleDeg(shoulder, elbow, wrist);
    const hipAngle = computeAngleDeg(shoulder, hip, knee);
    const raiseAngle = computeAngleDeg(hip, shoulder, elbow);
    const torsoTilt = computeVerticalTiltDeg(shoulder, hip);

    let primaryAngle: number | null = null;
    if (profileId === 'squat') primaryAngle = kneeAngle;
    else if (profileId === 'deadlift') primaryAngle = hipAngle;
    else if (profileId === 'raise') primaryAngle = raiseAngle;
    else if (profileId === 'generic') primaryAngle = kneeAngle ?? hipAngle ?? elbowAngle ?? raiseAngle;
    else primaryAngle = elbowAngle;

    let barPoint: { x: number; y: number } | undefined;
    if (wrist) {
      barPoint = { x: wrist.x, y: wrist.y };
    } else if (profileId === 'squat' && shoulder) {
      barPoint = { x: shoulder.x, y: shoulder.y };
    }

    // Front-view knee valgus ratio: knee spacing / hip spacing
    let kneeHipRatio = 1;
    if (orientation === 'front') {
      const lk = pts[LM.LEFT_KNEE];
      const rk = pts[LM.RIGHT_KNEE];
      const lh = pts[LM.LEFT_HIP];
      const rh = pts[LM.RIGHT_HIP];
      if (lk && rk && lh && rh) {
        const hipSpan = Math.max(0.03, Math.abs(lh.x - rh.x));
        kneeHipRatio = Math.abs(lk.x - rk.x) / hipSpan;
      }
    }

    // Shoulder shrug collapse check for dips / OHP
    let shoulderWidth = 0;
    const ls = pts[LM.LEFT_SHOULDER];
    const rs = pts[LM.RIGHT_SHOULDER];
    if (ls && rs) shoulderWidth = Math.hypot(ls.x - rs.x, ls.y - rs.y);
    if (baselineShoulderWidth === null && shoulderWidth > 0.03) {
      baselineShoulderWidth = shoulderWidth;
    }

    const earShoulderDist =
      ear && shoulder ? Math.hypot(ear.x - shoulder.x, ear.y - shoulder.y) : null;

    return {
      primaryAngle,
      torsoTilt,
      wrist,
      shoulder,
      elbow,
      hip,
      knee,
      ankle,
      kneeHipRatio,
      earShoulderDist,
      barPoint,
    };
  }

  function addRepFault(
    repFaults: FormFaultFlag[],
    code: string,
    label: string,
    severity: 'caution' | 'fault',
    repNumber: number,
    timestampMs: number,
    cue: string,
  ) {
    const flag: FormFaultFlag = { code, label, severity, repNumber, timestampMs, cue };
    repFaults.push(flag);
    allFaults.push(flag);
  }

  function evaluateCompletedRep(rep: InProgressRep, endAngle: number, endMs: number): FormRepBreakdown {
    const repFaults: FormFaultFlag[] = [];
    const eccentricSec = Math.max(0.1, Math.round(((rep.enteredTurnMs - rep.startMs) / 1000) * 10) / 10);
    const pauseSec = Math.max(0, Math.round(((rep.lastTurnMs - rep.enteredTurnMs) / 1000) * 10) / 10);
    const concentricSec = Math.max(0.1, Math.round(((endMs - rep.lastTurnMs) / 1000) * 10) / 10);

    let romPct = 100;
    if (meta.direction === 'valley') {
      const achievedSpan = Math.max(0, rep.startAngleDeg - rep.peakAngleDeg);
      const targetSpan = Math.max(15, rep.startAngleDeg - meta.targetPeakDeg);
      romPct = Math.round(clamp((achievedSpan / targetSpan) * 100, 15, 115));
    } else {
      const achievedSpan = Math.max(0, rep.peakAngleDeg - rep.startAngleDeg);
      const targetSpan = Math.max(15, meta.targetPeakDeg - rep.startAngleDeg);
      romPct = Math.round(clamp((achievedSpan / targetSpan) * 100, 15, 115));
    }

    // Profile-specific form checks
    if (profileId === 'squat') {
      if (rep.peakAngleDeg > 110 && rep.hipBelowKneeFrames === 0) {
        addRepFault(
          repFaults,
          'shallow_depth',
          'Shallow Depth',
          'fault',
          rep.repNumber,
          rep.bottomMs,
          'Sink hips just below parallel knee crease before driving up.',
        );
      }
      if (rep.maxTorsoTiltDeg > 48) {
        addRepFault(
          repFaults,
          'excessive_lean',
          'Excessive Forward Lean',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Brace ribs down and keep chest proud through the hole.',
        );
      }
      if (rep.kneeValgusRatioMin < 0.72) {
        addRepFault(
          repFaults,
          'knee_valgus',
          'Knee Cave Inward',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Push knees out along the toe line as you stand up.',
        );
      }
    } else if (profileId === 'dip') {
      if (rep.peakAngleDeg > 106 && rep.shoulderBelowElbowFrames === 0) {
        addRepFault(
          repFaults,
          'shallow_dip_depth',
          'Shallow Dip Depth',
          'fault',
          rep.repNumber,
          rep.bottomMs,
          'Lower until shoulders reach elbow crease (~90° elbow flexion).',
        );
      }
      if (endAngle < 150) {
        addRepFault(
          repFaults,
          'incomplete_lockout',
          'Incomplete Lockout',
          'caution',
          rep.repNumber,
          endMs,
          'Press all the way to full elbow extension at the top of each dip.',
        );
      }
      if (rep.maxTorsoTiltDeg - rep.minTorsoTiltDeg > 22) {
        addRepFault(
          repFaults,
          'kipping_swing',
          'Torso Swing / Kipping',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Keep legs tucked/stacked and minimize body swing.',
        );
      }
    } else if (profileId === 'bench') {
      if (rep.peakAngleDeg > 100) {
        addRepFault(
          repFaults,
          'shallow_bench_rom',
          'Short Bar Depth',
          'fault',
          rep.repNumber,
          rep.bottomMs,
          'Control the bar down closer to the chest before pressing.',
        );
      }
      if (endAngle < 150) {
        addRepFault(
          repFaults,
          'incomplete_lockout',
          'Incomplete Lockout',
          'caution',
          rep.repNumber,
          endMs,
          'Lock elbows softly at the top before starting the next rep.',
        );
      }
      if (rep.maxWristX - rep.minWristX > 0.09) {
        addRepFault(
          repFaults,
          'bar_drift',
          'Bar Path Drift',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Keep wrists stacked over elbows and press on a consistent arc.',
        );
      }
    } else if (profileId === 'deadlift') {
      if (endAngle < 155) {
        addRepFault(
          repFaults,
          'incomplete_hip_lockout',
          'Incomplete Lockout',
          'fault',
          rep.repNumber,
          endMs,
          'Drive glutes through until hips and torso stack upright at lockout.',
        );
      }
      if (rep.maxTorsoTiltDeg > 72) {
        addRepFault(
          repFaults,
          'excessive_hinge_tilt',
          'High Back Angle',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Wedge hips closer to the bar and keep lats tight at setup.',
        );
      }
      if (rep.maxWristX - rep.minWristX > 0.08) {
        addRepFault(
          repFaults,
          'bar_drift',
          'Bar Drift Off Shins',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Drag the bar closer to shins/quads to prevent forward drift.',
        );
      }
    } else if (profileId === 'ohp') {
      if (rep.peakAngleDeg < 152) {
        addRepFault(
          repFaults,
          'incomplete_lockout',
          'Incomplete Overhead Lockout',
          'fault',
          rep.repNumber,
          rep.bottomMs,
          'Finish by pushing head slightly through and locking elbows overhead.',
        );
      }
      if (rep.maxTorsoTiltDeg > 18) {
        addRepFault(
          repFaults,
          'lumbar_lean',
          'Excessive Lean-Back',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Squeeze glutes & brace abs so you press straight without arching.',
        );
      }
    } else if (profileId === 'pull') {
      if (rep.peakAngleDeg > 94) {
        addRepFault(
          repFaults,
          'short_pull_rom',
          'Short Pull ROM',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Pull elbows further down/back to complete top contraction.',
        );
      }
      if (rep.maxTorsoTiltDeg - rep.minTorsoTiltDeg > 20) {
        addRepFault(
          repFaults,
          'body_swing',
          'Momentum Swing',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Control the torso and avoid swinging into the rep.',
        );
      }
    } else if (profileId === 'curl') {
      if (rep.peakAngleDeg > 74) {
        addRepFault(
          repFaults,
          'short_curl_rom',
          'Short Curl ROM',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Finish through full elbow contraction and lower under control.',
        );
      }
      if (rep.maxTorsoTiltDeg - rep.minTorsoTiltDeg > 16) {
        addRepFault(
          repFaults,
          'torso_swing',
          'Shoulder Swing',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Pin upper arms to your sides to isolate the target muscle.',
        );
      }
    } else if (profileId === 'raise') {
      if (rep.peakAngleDeg < 70) {
        addRepFault(
          repFaults,
          'low_raise_height',
          'Low Raise Height',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Sweep weights out until upper arms approach shoulder height.',
        );
      }
      if (rep.maxTorsoTiltDeg - rep.minTorsoTiltDeg > 14) {
        addRepFault(
          repFaults,
          'torso_swing',
          'Heaving Momentum',
          'caution',
          rep.repNumber,
          rep.bottomMs,
          'Smooth out the initiation instead of heaving with the torso.',
        );
      }
    }

    // Global tempo check: rushed eccentric under 0.45s
    if (eccentricSec < 0.45 && profileId !== 'deadlift') {
      addRepFault(
        repFaults,
        'rushed_eccentric',
        'Rushed Lowering',
        'caution',
        rep.repNumber,
        rep.enteredTurnMs,
        'Slow the lowering phase (~1.5–2s) for cleaner control.',
      );
    }

    let score = 100;
    if (romPct < 90) score -= Math.round((90 - romPct) * 0.6);
    for (const f of repFaults) {
      score -= f.severity === 'fault' ? 14 : 7;
    }
    score = clamp(Math.round(score), 45, 100);

    const minAngleDeg =
      meta.direction === 'valley'
        ? Math.round(rep.peakAngleDeg)
        : Math.round(rep.startAngleDeg);
    const maxAngleDeg =
      meta.direction === 'valley'
        ? Math.round(Math.max(rep.startAngleDeg, endAngle))
        : Math.round(rep.peakAngleDeg);

    const romRangeDeg = Math.max(10, Math.abs(rep.startAngleDeg - rep.peakAngleDeg));
    const derivedVelocity =
      rep.peakConcentricSpeed > 1
        ? Math.round(rep.peakConcentricSpeed * 10) / 10
        : Math.round((romRangeDeg / concentricSec) * 10) / 10;

    return {
      repNumber: rep.repNumber,
      startMs: rep.startMs,
      bottomMs: rep.bottomMs,
      endMs,
      romPct,
      minAngleDeg,
      maxAngleDeg,
      eccentricSec,
      pauseSec,
      concentricSec,
      peakVelocity: derivedVelocity,
      score,
      faults: repFaults,
    };
  }

  function processFrame(
    rawLandmarks: ReadonlyArray<PosePoint2D> | Record<number, PosePoint2D> | null,
    timestampMs: number,
  ): LiveFormFrameState {
    if (!rawLandmarks || (Array.isArray(rawLandmarks) && rawLandmarks.length === 0)) {
      return {
        phase,
        repCount: reps.length,
        primaryAngleDeg: null,
        status: 'caution',
        liveCue: 'Step into frame — body not detected yet',
        framingOk: false,
        smoothedPoints: smoothed ?? {},
        activeFaultCode: null,
      };
    }

    const nextSmoothed = smoothLandmarks(smoothed, rawLandmarks);
    smoothed = nextSmoothed;
    const { side, confidence, orientation } = pickVisibleSide(nextSmoothed);
    const framingOk = confidence >= 0.45;
    const metrics = computePrimaryMetrics(nextSmoothed, orientation, side);

    if (!framingOk || metrics.primaryAngle === null) {
      return {
        phase,
        repCount: reps.length,
        primaryAngleDeg: metrics.primaryAngle,
        status: 'caution',
        liveCue: 'Adjust camera so shoulders, hips & limbs stay visible',
        framingOk: false,
        smoothedPoints: nextSmoothed,
        barPoint: metrics.barPoint,
        activeFaultCode: 'framing',
      };
    }

    const angle = metrics.primaryAngle;
    const dtSec =
      lastTimestampMs !== null ? Math.max(0.016, (timestampMs - lastTimestampMs) / 1000) : 0.033;
    const angularVelDegPerSec = lastAngle !== null ? (angle - lastAngle) / dtSec : 0;

    let liveStatus: 'good' | 'caution' | 'fault' = 'good';
    let liveCue = reps.length > 0 ? `Rep ${reps.length} locked · Keep moving cleanly` : `${meta.label} ready — begin rep`;
    let activeFaultCode: string | null = null;

    if (meta.direction === 'valley') {
      // Top -> Down (angle drops below topThreshold - 8) -> Bottom -> Back up (angle climbs above topThresholdDeg)
      if (phase === 'idle') {
        if (angle < meta.topThresholdDeg - 8) {
          phase = 'eccentric';
          activeRep = {
            repNumber: reps.length + 1,
            startMs: lastTimestampMs ?? timestampMs,
            enteredTurnMs: timestampMs,
            lastTurnMs: timestampMs,
            bottomMs: timestampMs,
            startAngleDeg: Math.max(angle, meta.topThresholdDeg),
            peakAngleDeg: angle,
            maxTorsoTiltDeg: metrics.torsoTilt ?? 0,
            minTorsoTiltDeg: metrics.torsoTilt ?? 0,
            startTorsoTiltDeg: metrics.torsoTilt ?? 0,
            minWristX: metrics.wrist?.x ?? 0.5,
            maxWristX: metrics.wrist?.x ?? 0.5,
            startWristX: metrics.wrist?.x ?? 0.5,
            hipBelowKneeFrames: 0,
            shoulderBelowElbowFrames: 0,
            kneeValgusRatioMin: metrics.kneeHipRatio,
            peakEccentricSpeed: Math.abs(angularVelDegPerSec),
            peakConcentricSpeed: 0,
            cautionCodes: new Set(),
          };
          liveCue = 'Control the descent...';
        }
      } else if (activeRep) {
        if (metrics.torsoTilt !== null) {
          activeRep.maxTorsoTiltDeg = Math.max(activeRep.maxTorsoTiltDeg, metrics.torsoTilt);
          activeRep.minTorsoTiltDeg = Math.min(activeRep.minTorsoTiltDeg, metrics.torsoTilt);
        }
        if (metrics.wrist) {
          activeRep.minWristX = Math.min(activeRep.minWristX, metrics.wrist.x);
          activeRep.maxWristX = Math.max(activeRep.maxWristX, metrics.wrist.x);
        }
        activeRep.kneeValgusRatioMin = Math.min(activeRep.kneeValgusRatioMin, metrics.kneeHipRatio);
        if (metrics.hip && metrics.knee && metrics.hip.y >= metrics.knee.y - 0.02) {
          activeRep.hipBelowKneeFrames++;
        }
        if (metrics.shoulder && metrics.elbow && metrics.shoulder.y >= metrics.elbow.y - 0.03) {
          activeRep.shoulderBelowElbowFrames++;
        }

        if (angle < activeRep.peakAngleDeg - 2) {
          activeRep.peakAngleDeg = angle;
          activeRep.enteredTurnMs = timestampMs;
          activeRep.bottomMs = timestampMs;
          activeRep.lastTurnMs = timestampMs;
        } else if (angle <= activeRep.peakAngleDeg) {
          activeRep.peakAngleDeg = angle;
          activeRep.bottomMs = timestampMs;
          activeRep.lastTurnMs = timestampMs;
        }
        if (Math.abs(angle - activeRep.peakAngleDeg) <= 4) {
          activeRep.lastTurnMs = timestampMs;
          phase = 'bottom';
        } else if (angle > activeRep.peakAngleDeg + 7) {
          phase = 'concentric';
          activeRep.peakConcentricSpeed = Math.max(
            activeRep.peakConcentricSpeed,
            Math.max(0, angularVelDegPerSec),
          );
          liveCue = 'Drive through lockout!';
        } else {
          activeRep.peakEccentricSpeed = Math.max(
            activeRep.peakEccentricSpeed,
            Math.abs(Math.min(0, angularVelDegPerSec)),
          );
          if (phase === 'eccentric') {
            liveCue =
              angle <= meta.targetPeakDeg + 8
                ? 'Depth hit! Drive up'
                : 'Keep lowering toward target depth';
          }
        }

        // Complete rep when returning cleanly past top threshold after meaningful excursion
        const excursion = activeRep.startAngleDeg - activeRep.peakAngleDeg;
        if (
          angle >= meta.topThresholdDeg &&
          phase === 'concentric' &&
          excursion >= 24 &&
          timestampMs - activeRep.startMs >= 450
        ) {
          const doneRep = evaluateCompletedRep(activeRep, angle, timestampMs);
          reps.push(doneRep);
          activeRep = null;
          phase = 'idle';
          if (doneRep.faults.length > 0) {
            const firstFault = doneRep.faults[0];
            liveStatus = firstFault.severity;
            liveCue = `Rep ${doneRep.repNumber}: ${firstFault.label}`;
            activeFaultCode = firstFault.code;
          } else {
            liveStatus = 'good';
            liveCue = `Rep ${doneRep.repNumber} · ${doneRep.romPct}% ROM (${doneRep.score}/100)`;
          }
        }
      }
    } else {
      // 'peak' profiles (OHP / Lateral Raise): start low angle -> extend past topThreshold + 8 -> peakAngle -> return below topThresholdDeg
      if (phase === 'idle') {
        if (angle > meta.topThresholdDeg + 8) {
          phase = 'concentric';
          activeRep = {
            repNumber: reps.length + 1,
            startMs: lastTimestampMs ?? timestampMs,
            enteredTurnMs: timestampMs,
            lastTurnMs: timestampMs,
            bottomMs: timestampMs,
            startAngleDeg: Math.min(angle, meta.topThresholdDeg),
            peakAngleDeg: angle,
            maxTorsoTiltDeg: metrics.torsoTilt ?? 0,
            minTorsoTiltDeg: metrics.torsoTilt ?? 0,
            startTorsoTiltDeg: metrics.torsoTilt ?? 0,
            minWristX: metrics.wrist?.x ?? 0.5,
            maxWristX: metrics.wrist?.x ?? 0.5,
            startWristX: metrics.wrist?.x ?? 0.5,
            hipBelowKneeFrames: 0,
            shoulderBelowElbowFrames: 0,
            kneeValgusRatioMin: 1,
            peakEccentricSpeed: 0,
            peakConcentricSpeed: Math.max(0, angularVelDegPerSec),
            cautionCodes: new Set(),
          };
          liveCue = 'Drive up smoothly!';
        }
      } else if (activeRep) {
        if (metrics.torsoTilt !== null) {
          activeRep.maxTorsoTiltDeg = Math.max(activeRep.maxTorsoTiltDeg, metrics.torsoTilt);
          activeRep.minTorsoTiltDeg = Math.min(activeRep.minTorsoTiltDeg, metrics.torsoTilt);
        }
        if (angle >= activeRep.peakAngleDeg) {
          activeRep.peakAngleDeg = angle;
          activeRep.bottomMs = timestampMs; // Top peak timestamp for peak-type exercises
          activeRep.enteredTurnMs = timestampMs;
          activeRep.lastTurnMs = timestampMs;
          activeRep.peakConcentricSpeed = Math.max(
            activeRep.peakConcentricSpeed,
            Math.max(0, angularVelDegPerSec),
          );
          if (angle >= meta.targetPeakDeg - 8) {
            liveCue = 'Peak reached — lower under control';
          }
        } else if (angle < activeRep.peakAngleDeg - 7) {
          phase = 'eccentric';
          liveCue = 'Control the return...';
        }

        const excursion = activeRep.peakAngleDeg - activeRep.startAngleDeg;
        if (
          angle <= meta.topThresholdDeg &&
          phase === 'eccentric' &&
          excursion >= 24 &&
          timestampMs - activeRep.startMs >= 450
        ) {
          const doneRep = evaluateCompletedRep(activeRep, angle, timestampMs);
          reps.push(doneRep);
          activeRep = null;
          phase = 'idle';
          if (doneRep.faults.length > 0) {
            const firstFault = doneRep.faults[0];
            liveStatus = firstFault.severity;
            liveCue = `Rep ${doneRep.repNumber}: ${firstFault.label}`;
            activeFaultCode = firstFault.code;
          } else {
            liveStatus = 'good';
            liveCue = `Rep ${doneRep.repNumber} · ${doneRep.romPct}% ROM (${doneRep.score}/100)`;
          }
        }
      }
    }

    // Live caution warnings while inside rep
    if (activeRep) {
      if (profileId === 'squat' && (metrics.torsoTilt ?? 0) > 48) {
        liveStatus = 'caution';
        liveCue = 'Keep chest upright';
        activeFaultCode = 'excessive_lean';
      } else if (profileId === 'dip' && activeRep.maxTorsoTiltDeg - activeRep.minTorsoTiltDeg > 22) {
        liveStatus = 'caution';
        liveCue = 'Steady torso — reduce swing';
        activeFaultCode = 'kipping_swing';
      } else if (profileId === 'ohp' && (metrics.torsoTilt ?? 0) > 18) {
        liveStatus = 'caution';
        liveCue = 'Brace core — avoid lean-back';
        activeFaultCode = 'lumbar_lean';
      }
    }

    if (
      frames.length < MAX_STORED_FRAMES &&
      timestampMs - lastSampledMs >= FRAME_SAMPLE_INTERVAL_MS
    ) {
      lastSampledMs = timestampMs;
      frames.push({
        tMs: Math.round(timestampMs),
        points: compactLandmarks(nextSmoothed),
        primaryAngleDeg: Math.round(angle),
        status: liveStatus,
        ...(metrics.barPoint
          ? {
              barPoint: {
                x: Math.round(metrics.barPoint.x * 1000) / 1000,
                y: Math.round(metrics.barPoint.y * 1000) / 1000,
              },
            }
          : {}),
      });
    }

    lastAngle = angle;
    lastTimestampMs = timestampMs;

    return {
      phase,
      repCount: reps.length,
      primaryAngleDeg: Math.round(angle),
      status: liveStatus,
      liveCue,
      framingOk: true,
      smoothedPoints: nextSmoothed,
      barPoint: metrics.barPoint,
      activeFaultCode,
    };
  }

  function finalize(input: FormReviewFinalizeInput): FormReview {
    const repCount = reps.length;
    const avgRomPct =
      repCount > 0
        ? Math.round(reps.reduce((sum, r) => sum + r.romPct, 0) / repCount)
        : 0;
    const avgEccentricSec =
      repCount > 0
        ? Math.round((reps.reduce((sum, r) => sum + r.eccentricSec, 0) / repCount) * 10) / 10
        : 0;
    const avgConcentricSec =
      repCount > 0
        ? Math.round((reps.reduce((sum, r) => sum + r.concentricSec, 0) / repCount) * 10) / 10
        : 0;

    let velocityDropPct = 0;
    if (repCount >= 2) {
      const peakFirst = Math.max(
        1,
        Math.max(...reps.slice(0, Math.min(2, repCount)).map((r) => r.peakVelocity)),
      );
      const lastVel = reps[repCount - 1].peakVelocity;
      velocityDropPct = Math.round(clamp(((peakFirst - lastVel) / peakFirst) * 100, 0, 80));
    }

    const overallScore =
      repCount > 0
        ? Math.round(reps.reduce((sum, r) => sum + r.score, 0) / repCount)
        : 0;

    const estimatedRpe = estimateRpeFromVelocityDrop(velocityDropPct, repCount);

    // Collect top 3 unique coaching cues ranked by frequency
    const cueCounts = new Map<string, number>();
    for (const f of allFaults) {
      cueCounts.set(f.cue, (cueCounts.get(f.cue) ?? 0) + (f.severity === 'fault' ? 2 : 1));
    }
    const topCues = Array.from(cueCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([cue]) => cue);

    if (topCues.length === 0 && repCount > 0) {
      topCues.push(
        velocityDropPct >= 20
          ? `Solid form (${overallScore}/100) with ${velocityDropPct}% bar speed drop — productive stimulus.`
          : `Consistent ${avgRomPct}% ROM and crisp bar speed across ${repCount} reps — ready to build load.`,
      );
    }

    return {
      id: input.id,
      sessionId: input.sessionId,
      exerciseId: input.exerciseId,
      exerciseName: input.exerciseName,
      ...(input.setId ? { setId: input.setId } : {}),
      profileId,
      date: input.date ?? Date.now(),
      durationMs: Math.max(0, Math.round(input.durationMs)),
      repCount,
      overallScore,
      avgRomPct,
      avgEccentricSec,
      avgConcentricSec,
      velocityDropPct,
      estimatedRpe,
      topCues,
      reps: [...reps],
      faults: [...allFaults],
      frames: [...frames],
      ...(input.snapshotDataUrl ? { snapshotDataUrl: input.snapshotDataUrl } : {}),
      ...(input.videoBlob ? { videoBlob: input.videoBlob } : {}),
      ...(input.videoMimeType ? { videoMimeType: input.videoMimeType } : {}),
      ...(input.videoSizeBytes !== undefined ? { videoSizeBytes: input.videoSizeBytes } : {}),
      ...(input.cameraFacing ? { cameraFacing: input.cameraFacing } : {}),
    };
  }

  return {
    profileId,
    meta,
    processFrame,
    finalize,
  };
}
