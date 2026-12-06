import type { ExerciseEquipment, JointArea } from '../types';
import type { CatalogExerciseItem } from './customExercises';
import {
  inferExerciseEquipment,
  inferMovementPattern,
} from './exerciseTechnique';
import {
  inferBroadMusclesFromName,
  isTrackedMuscleGroup,
  mapToMuscleGroup,
} from './muscleRecovery';

export interface JointAreaMeta {
  id: JointArea;
  label: string;
  shortHint: string;
}

export const JOINT_AREAS: readonly JointAreaMeta[] = [
  { id: 'shoulder', label: 'Shoulder', shortHint: 'OHP, flat barbell, upright dips' },
  { id: 'lower_back', label: 'Lower Back', shortHint: 'Heavy hinges, axial squats, good mornings' },
  { id: 'knee', label: 'Knee', shortHint: 'Deep squats, sissy squats, jump lunges' },
  { id: 'elbow', label: 'Elbow', shortHint: 'Skullcrushers, straight bars, heavy curls' },
  { id: 'wrist', label: 'Wrist', shortHint: 'Straight-bar curls/bench, push-ups, wrist curls' },
] as const;

export interface ExerciseJointRisk {
  joint: JointArea;
  label: string;
  reason: string;
}

function detectJointConflict(
  exerciseName: string,
  joint: JointArea,
  explicitEquipment?: ExerciseEquipment,
): ExerciseJointRisk | null {
  const lower = exerciseName.toLowerCase();
  const pattern = inferMovementPattern(exerciseName);
  const equipment = inferExerciseEquipment(exerciseName, explicitEquipment);

  switch (joint) {
    case 'shoulder': {
      if (
        pattern === 'vertical_press' ||
        pattern === 'delt_raise' ||
        /\bupright\s*row|behind\s*the\s*neck|skin\s*the\s*cat|back\s*lever|handstand|dips?\b|bench\s*press/.test(
          lower,
        )
      ) {
        if (
          /neutral[\s-]?grip|floor\s*press|landmine|push[\s-]?up|scapular/.test(lower)
        ) {
          return null;
        }
        return {
          joint: 'shoulder',
          label: 'Shoulder Guard',
          reason: 'High glenohumeral flexion or abduction demand — swap to neutral-grip or landmine angle.',
        };
      }
      return null;
    }

    case 'lower_back': {
      if (
        /good\s*morning|jefferson|conventional\s*deadlift|deficit\s*deadlift|barbell\s*(back\s*)?squat|pendlay|t[\s-]?bar\s*row|barbell.*row|bent[\s-]?over\s*row|back\s*lever|superman/.test(
          lower,
        ) &&
        !/chest[\s-]?supported|helms|seal\s*row|trap\s*bar|single[\s-]?leg|glute\s*bridge|belt\s*squat/.test(
          lower,
        )
      ) {
        return {
          joint: 'lower_back',
          label: 'Lower Back Guard',
          reason: 'High spinal shear / axial loading — chest-supported rows, trap bar, or unilateral work spare lumbar load.',
        };
      }
      if (
        (pattern === 'hinge' && /barbell|kettlebell\s*swing/.test(lower)) ||
        (pattern === 'squat' && equipment === 'Barbell' && !/belt|goblet|split/.test(lower))
      ) {
        return {
          joint: 'lower_back',
          label: 'Lower Back Guard',
          reason: 'Heavy spinal compression — swap to supported or unilateral lower-body loading.',
        };
      }
      return null;
    }

    case 'knee': {
      if (
        pattern === 'squat' ||
        pattern === 'lunge' ||
        /sissy\s*squat|reverse\s*nordic|shrimp\s*squat|pistol\s*squat|wall\s*sit|jump/.test(lower)
      ) {
        if (/glute\s*bridge|hip\s*thrust|frog\s*pump|rdl|romanian|hamstring|leg\s*curl|box\s*squat/.test(lower)) {
          return null;
        }
        return {
          joint: 'knee',
          label: 'Knee Guard',
          reason: 'High patellar tendon shear — swap to hip-dominant hinges or shallower controlled angles.',
        };
      }
      return null;
    }

    case 'elbow': {
      if (
        pattern === 'tricep_ext' ||
        pattern === 'curl' ||
        /pull[\s-]?up|chin[\s-]?up|muscle[\s-]?up|dip/.test(lower)
      ) {
        if (
          /rope|neutral|hammer|pinwheel|pushdown|cable|face\s*pull/.test(lower)
        ) {
          return null;
        }
        return {
          joint: 'elbow',
          label: 'Elbow Guard',
          reason: 'Straight-bar lockout or supinated torque — cable/rope or neutral-grip variations ease epicondyle stress.',
        };
      }
      return null;
    }

    case 'wrist': {
      if (
        /wrist\s*curl|handstand|crow\s*pose|front\s*squat|zercher|clean|push[\s-]?up|barbell\s*bench|barbell\s*curl/.test(
          lower,
        ) &&
        !/neutral[\s-]?grip|dumbbell|machine|cable|ring|parallettes|knuckle/.test(lower)
      ) {
        return {
          joint: 'wrist',
          label: 'Wrist Guard',
          reason: 'Forced wrist extension/supination — neutral-grip dumbbells, cables, or machines keep wrists stacked.',
        };
      }
      return null;
    }
  }
}

/**
 * Evaluates whether an exercise conflicts with any user-flagged sensitive joint area.
 */
export function evaluateExerciseJointRisk(
  exerciseName: string,
  flaggedJoints?: JointArea[],
  explicitEquipment?: ExerciseEquipment,
): ExerciseJointRisk | null {
  if (!flaggedJoints || flaggedJoints.length === 0) return null;
  for (const joint of flaggedJoints) {
    const risk = detectJointConflict(exerciseName, joint, explicitEquipment);
    if (risk) return risk;
  }
  return null;
}

/**
 * Picks up to `limit` catalog-backed swap exercises targeting the same broad primary muscle
 * that do not trigger any flagged joint risks.
 */
export function pickJointSafeSwaps(
  exerciseName: string,
  primaryMuscle: string | undefined,
  flaggedJoints: JointArea[] | undefined,
  catalog: readonly CatalogExerciseItem[],
  limit = 3,
): CatalogExerciseItem[] {
  if (!flaggedJoints || flaggedJoints.length === 0) return [];
  const currentKey = exerciseName.toLowerCase().trim();
  const mappedPrimary = mapToMuscleGroup(primaryMuscle || '');
  const targetBroad = isTrackedMuscleGroup(mappedPrimary)
    ? mappedPrimary
    : (inferBroadMusclesFromName(exerciseName)[0] ?? null);
  const currentPattern = inferMovementPattern(exerciseName);

  const scored: Array<{ item: CatalogExerciseItem; score: number }> = [];
  for (const item of catalog) {
    if (item.name.toLowerCase().trim() === currentKey) continue;
    const mappedItem = mapToMuscleGroup(item.primaryMuscle || '');
    const itemBroad = isTrackedMuscleGroup(mappedItem)
      ? mappedItem
      : (inferBroadMusclesFromName(item.name)[0] ?? null);
    if (targetBroad && itemBroad !== targetBroad) continue;
    if (evaluateExerciseJointRisk(item.name, flaggedJoints, item.equipment)) continue;

    let score = 0;
    if (inferMovementPattern(item.name) === currentPattern) score += 3;
    const eq = inferExerciseEquipment(item.name, item.equipment);
    if (eq === 'Machine' || eq === 'Cable' || eq === 'Dumbbell') score += 2;
    if (/neutral|floor\s*press|chest[\s-]?supported|trap\s*bar|rope|bridge|hip\s*thrust/i.test(item.name)) {
      score += 2;
    }
    scored.push({ item, score });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);
}
