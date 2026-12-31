import type {
  AppSettings,
  DumbbellRackRange,
  Exercise,
  ExerciseEquipment,
  GymEquipmentProfile,
  GymHardware,
  GymProfile,
  StackWeightRange,
} from '../types';
import { getExerciseTrackingMode } from './exerciseModes';
import { inferExerciseEquipment } from './exerciseTechnique';
import {
  DEFAULT_BARBELL_WEIGHT,
  DEFAULT_PLATES,
  isWarmupSet,
  resolveBarbellWeight,
  type WeightUnit,
} from './strength';
import { cleanPlateSizes, findPlateLoad } from './plateLoads';

export type EquipmentLoadSource =
  | 'barbell'
  | 'plate_loaded_machine'
  | 'dumbbell'
  | 'cable'
  | 'pin_machine'
  | 'kettlebell'
  | 'bodyweight';

export type SnapDirection = 'nearest' | 'up' | 'down';

export interface GymSnapResult {
  weight: number;
  source: EquipmentLoadSource;
  hitCeiling: boolean;
  hitFloor: boolean;
  maxWeight: number | null;
  exact: boolean;
}

export interface DumbbellRackPreset {
  id: string;
  label: string;
  range: DumbbellRackRange;
}

export interface UnsnappedGymLoadSummary {
  exerciseCount: number;
  setCount: number;
}

export const PLATE_CATALOG: Record<WeightUnit, number[]> = {
  kg: [25, 20, 15, 10, 5, 2.5, 1.25, 0.5],
  lbs: [45, 35, 25, 10, 5, 2.5, 1.25],
};

export const DUMBBELL_PRESETS: Record<WeightUnit, DumbbellRackPreset[]> = {
  kg: [
    {
      id: 'commercial_split',
      label: 'Commercial Split',
      range: { min: 1, max: 50, step: 2, splitBelow: 10, lightStep: 1 },
    },
    {
      id: 'commercial_2_5',
      label: '2.5kg Steps',
      range: { min: 2.5, max: 50, step: 2.5 },
    },
    {
      id: 'home_adjustable',
      label: 'Home 2–32',
      range: { min: 2, max: 32, step: 2 },
    },
    {
      id: 'hotel',
      label: 'Hotel 2–24',
      range: { min: 2, max: 24, step: 2 },
    },
  ],
  lbs: [
    {
      id: 'commercial_5',
      label: 'Commercial 5–100',
      range: { min: 5, max: 100, step: 5 },
    },
    {
      id: 'home_2_5',
      label: 'Light 5–50 (2.5)',
      range: { min: 5, max: 50, step: 2.5 },
    },
    {
      id: 'hotel_lbs',
      label: 'Hotel 5–50',
      range: { min: 5, max: 50, step: 5 },
    },
  ],
};

export const DEFAULT_CABLE_RANGE: Record<WeightUnit, StackWeightRange> = {
  kg: { min: 2.5, max: 80, step: 2.5, addOnStep: 1.25 },
  lbs: { min: 5, max: 180, step: 5, addOnStep: 2.5 },
};

export const DEFAULT_MACHINE_RANGE: Record<WeightUnit, StackWeightRange> = {
  kg: { min: 5, max: 120, step: 5, addOnStep: 2.5 },
  lbs: { min: 10, max: 260, step: 10, addOnStep: 5 },
};

const COMPACT_CABLE_RANGE: Record<WeightUnit, StackWeightRange> = {
  kg: { min: 2.5, max: 50, step: 2.5, addOnStep: 0 },
  lbs: { min: 5, max: 110, step: 5, addOnStep: 0 },
};

const COMPACT_MACHINE_RANGE: Record<WeightUnit, StackWeightRange> = {
  kg: { min: 5, max: 80, step: 5, addOnStep: 0 },
  lbs: { min: 10, max: 180, step: 10, addOnStep: 0 },
};

const MAX_GENERATED_WEIGHTS = 500;
const EPS = 1e-6;

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function roundHalf(n: number): number {
  return Math.round(n * 2) / 2;
}

function cloneDumbbellRange(r: DumbbellRackRange): DumbbellRackRange {
  return {
    min: r.min,
    max: r.max,
    step: r.step,
    ...(typeof r.splitBelow === 'number' ? { splitBelow: r.splitBelow } : {}),
    ...(typeof r.lightStep === 'number' ? { lightStep: r.lightStep } : {}),
  };
}

function cloneStackRange(r: StackWeightRange): StackWeightRange {
  return {
    min: r.min,
    max: r.max,
    step: r.step,
    ...(typeof r.addOnStep === 'number' ? { addOnStep: r.addOnStep } : {}),
  };
}

function sanitizePlates(plates: number[] | undefined, unit: WeightUnit): number[] {
  const clean = Array.isArray(plates) ? cleanPlateSizes(plates) : [];
  return clean.length > 0 ? clean : [...DEFAULT_PLATES[unit]];
}

export function sanitizeDumbbellRange(
  range: Partial<DumbbellRackRange> | undefined,
  unit: WeightUnit,
): DumbbellRackRange {
  const fallback = DUMBBELL_PRESETS[unit][0].range;
  const min =
    typeof range?.min === 'number' && Number.isFinite(range.min) && range.min >= 0
      ? round3(range.min)
      : fallback.min;
  const maxRaw =
    typeof range?.max === 'number' && Number.isFinite(range.max) && range.max >= min
      ? round3(range.max)
      : Math.max(min, fallback.max);
  const step =
    typeof range?.step === 'number' && Number.isFinite(range.step) && round3(range.step) > 0
      ? round3(range.step)
      : fallback.step;

  const hasSplit =
    typeof range?.splitBelow === 'number' &&
    Number.isFinite(range.splitBelow) &&
    range.splitBelow > min &&
    typeof range?.lightStep === 'number' &&
    Number.isFinite(range.lightStep) &&
    round3(range.lightStep) > 0 &&
    round3(range.lightStep) < step;

  return {
    min,
    max: maxRaw,
    step,
    ...(hasSplit
      ? { splitBelow: round3(range.splitBelow!), lightStep: round3(range.lightStep!) }
      : {}),
  };
}

export function sanitizeStackRange(
  range: Partial<StackWeightRange> | undefined,
  fallback: StackWeightRange,
): StackWeightRange {
  const min =
    typeof range?.min === 'number' && Number.isFinite(range.min) && range.min >= 0
      ? round3(range.min)
      : fallback.min;
  const max =
    typeof range?.max === 'number' && Number.isFinite(range.max) && range.max >= min
      ? round3(range.max)
      : Math.max(min, fallback.max);
  const step =
    typeof range?.step === 'number' && Number.isFinite(range.step) && round3(range.step) > 0
      ? round3(range.step)
      : fallback.step;
  const addOnStep =
    typeof range?.addOnStep === 'number' &&
    Number.isFinite(range.addOnStep) &&
    round3(range.addOnStep) > 0 &&
    round3(range.addOnStep) < step
      ? round3(range.addOnStep)
      : 0;

  return { min, max, step, addOnStep };
}

function sanitizeHardware(hardware: GymHardware, unit: WeightUnit): GymHardware {
  return {
    barbellWeight: resolveBarbellWeight(hardware.barbellWeight, unit),
    availablePlates: sanitizePlates(hardware.availablePlates, unit),
    dumbbellRange: sanitizeDumbbellRange(hardware.dumbbellRange, unit),
    cableRange: sanitizeStackRange(hardware.cableRange, DEFAULT_CABLE_RANGE[unit]),
    machineRange: sanitizeStackRange(hardware.machineRange, DEFAULT_MACHINE_RANGE[unit]),
  };
}

function sanitizeGym(gym: GymProfile, unit: WeightUnit): GymProfile {
  const hardware = sanitizeHardware(gym, unit);
  const otherUnit = unit === 'kg' ? 'lbs' : 'kg';
  const otherHardware = gym.hardwareByUnit?.[otherUnit];
  return {
    id: gym.id,
    name: gym.name.trim() || 'Gym',
    equipmentPreset: gym.equipmentPreset || 'full_gym',
    ...hardware,
    hardwareByUnit: {
      ...(otherHardware ? { [otherUnit]: sanitizeHardware(otherHardware, otherUnit) } : {}),
      [unit]: hardware,
    },
  };
}

function defaultRangesForPreset(preset: GymEquipmentProfile, unit: WeightUnit) {
  const dbPresets = DUMBBELL_PRESETS[unit];
  if (preset === 'home_gym') {
    const homeDb = dbPresets.find((p) => p.id.startsWith('home_')) ?? dbPresets[0];
    return {
      dumbbellRange: cloneDumbbellRange(homeDb.range),
      cableRange: cloneStackRange(COMPACT_CABLE_RANGE[unit]),
      machineRange: cloneStackRange(COMPACT_MACHINE_RANGE[unit]),
    };
  }
  if (preset === 'dumbbells_only') {
    const hotelDb = dbPresets.find((p) => p.id.startsWith('hotel')) ?? dbPresets[0];
    return {
      dumbbellRange: cloneDumbbellRange(hotelDb.range),
      cableRange: cloneStackRange(COMPACT_CABLE_RANGE[unit]),
      machineRange: cloneStackRange(COMPACT_MACHINE_RANGE[unit]),
    };
  }
  return {
    dumbbellRange: cloneDumbbellRange(dbPresets[0].range),
    cableRange: cloneStackRange(DEFAULT_CABLE_RANGE[unit]),
    machineRange: cloneStackRange(DEFAULT_MACHINE_RANGE[unit]),
  };
}

export function createDefaultGyms(
  unit: WeightUnit,
  legacy?: Partial<Pick<AppSettings, 'barbellWeight' | 'availablePlates' | 'gymEquipmentProfile'>>,
): GymProfile[] {
  const mainRanges = defaultRangesForPreset('full_gym', unit);
  const homeRanges = defaultRangesForPreset('home_gym', unit);
  const hotelRanges = defaultRangesForPreset('dumbbells_only', unit);

  const mainGym: GymProfile = {
    id: 'gym-main',
    name: 'Main Gym',
    equipmentPreset: 'full_gym',
    barbellWeight: resolveBarbellWeight(legacy?.barbellWeight, unit),
    availablePlates: sanitizePlates(legacy?.availablePlates, unit),
    ...mainRanges,
  };

  const homeGym: GymProfile = {
    id: 'gym-home',
    name: 'Home Gym',
    equipmentPreset: 'home_gym',
    barbellWeight:
      legacy?.gymEquipmentProfile === 'home_gym'
        ? resolveBarbellWeight(legacy?.barbellWeight, unit)
        : DEFAULT_BARBELL_WEIGHT[unit],
    availablePlates:
      legacy?.gymEquipmentProfile === 'home_gym'
        ? sanitizePlates(legacy?.availablePlates, unit)
        : [...DEFAULT_PLATES[unit]],
    ...homeRanges,
  };

  const hotelGym: GymProfile = {
    id: 'gym-hotel',
    name: 'Hotel / Travel',
    equipmentPreset: 'dumbbells_only',
    barbellWeight: DEFAULT_BARBELL_WEIGHT[unit],
    availablePlates: [...DEFAULT_PLATES[unit]],
    ...hotelRanges,
  };

  const gyms = [mainGym, homeGym, hotelGym];

  if (legacy?.gymEquipmentProfile === 'calisthenics') {
    gyms.push({
      id: 'gym-calisthenics',
      name: 'Bodyweight / Park',
      equipmentPreset: 'calisthenics',
      barbellWeight: DEFAULT_BARBELL_WEIGHT[unit],
      availablePlates: [...DEFAULT_PLATES[unit]],
      ...hotelRanges,
    });
  }

  return gyms;
}

export function resolveInitialActiveGymId(
  gyms: GymProfile[],
  legacyProfile?: GymEquipmentProfile,
): string {
  if (legacyProfile) {
    const match = gyms.find((g) => g.equipmentPreset === legacyProfile);
    if (match) return match.id;
  }
  return gyms[0]?.id ?? 'gym-main';
}

export function hasExplicitGymInventory(settings: AppSettings | null): boolean {
  return Boolean(settings?.gyms && settings.gyms.length > 0);
}

export function resolveActiveGym(settings: AppSettings | null): GymProfile {
  const unit: WeightUnit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
  if (settings?.gyms && settings.gyms.length > 0) {
    const found = settings.gyms.find((g) => g.id === settings.activeGymId);
    return sanitizeGym(found ?? settings.gyms[0], unit);
  }
  const preset: GymEquipmentProfile = settings?.gymEquipmentProfile || 'full_gym';
  const ranges = defaultRangesForPreset(preset, unit);
  return {
    id: 'gym-main',
    name: preset === 'home_gym' ? 'Home Gym' : preset === 'dumbbells_only' ? 'Hotel / Travel' : preset === 'calisthenics' ? 'Bodyweight / Park' : 'Main Gym',
    equipmentPreset: preset,
    barbellWeight: resolveBarbellWeight(settings?.barbellWeight, unit),
    availablePlates: sanitizePlates(settings?.availablePlates, unit),
    ...ranges,
  };
}

export function mirrorActiveGymToTopLevel(
  base: AppSettings,
  gyms: GymProfile[],
  activeGymId: string,
): AppSettings {
  const active = gyms.find((g) => g.id === activeGymId) ?? gyms[0];
  return {
    ...base,
    gyms,
    activeGymId: active.id,
    gymEquipmentProfile: active.equipmentPreset,
    barbellWeight: active.barbellWeight,
    availablePlates: [...active.availablePlates],
  };
}

export function syncSettingsWithGyms(
  current: AppSettings,
  patch: Partial<AppSettings>,
): AppSettings {
  const prevUnit: WeightUnit = current.weightUnit === 'lbs' ? 'lbs' : 'kg';
  const nextUnit: WeightUnit =
    patch.weightUnit === 'lbs' || patch.weightUnit === 'kg'
      ? patch.weightUnit
      : prevUnit;
  const unitChanged = nextUnit !== prevUnit;

  const merged: AppSettings = { ...current, ...patch, weightUnit: nextUnit };

  // Record the outgoing active-unit inventory before applying edits or switching units.
  const previousGyms = (current.gyms?.length ? current.gyms : createDefaultGyms(prevUnit, {
    barbellWeight: current.barbellWeight,
    availablePlates: current.availablePlates,
    gymEquipmentProfile: patch.gymEquipmentProfile ?? current.gymEquipmentProfile,
  })).map((gym) => sanitizeGym(gym, prevUnit));
  let gyms = previousGyms;
  if (patch.gyms && patch.gyms.length > 0) {
    gyms = patch.gyms.map((gym) => {
      const previous = previousGyms.find((entry) => entry.id === gym.id);
      const hardwareByUnit = { ...previous?.hardwareByUnit, ...gym.hardwareByUnit };
      if (unitChanged && previous?.hardwareByUnit?.[prevUnit]) {
        hardwareByUnit[prevUnit] = previous.hardwareByUnit[prevUnit];
      }
      return sanitizeGym({ ...gym, hardwareByUnit }, nextUnit);
    });
  } else if (unitChanged) {
    gyms = previousGyms.map((gym) => {
      const hardware = gym.hardwareByUnit?.[nextUnit] ?? {
        barbellWeight: DEFAULT_BARBELL_WEIGHT[nextUnit],
        availablePlates: [...DEFAULT_PLATES[nextUnit]],
        ...defaultRangesForPreset(gym.equipmentPreset, nextUnit),
      };
      return sanitizeGym({ ...gym, ...hardware }, nextUnit);
    });
  }

  let activeGymId =
    patch.activeGymId ??
    current.activeGymId ??
    resolveInitialActiveGymId(gyms, patch.gymEquipmentProfile ?? current.gymEquipmentProfile);

  if (!gyms.some((g) => g.id === activeGymId)) {
    activeGymId = gyms[0].id;
  }

  // Mirror direct legacy updates (e.g., PlateCalculatorModal or Settings toggles) into active gym.
  const touchedDirectLegacy =
    !patch.gyms &&
    !patch.activeGymId &&
    !unitChanged &&
    (patch.barbellWeight !== undefined ||
      patch.availablePlates !== undefined ||
      patch.gymEquipmentProfile !== undefined);

  if (touchedDirectLegacy) {
    gyms = gyms.map((g) => {
      if (g.id !== activeGymId) return g;
      return sanitizeGym(
        {
          ...g,
          ...(patch.barbellWeight !== undefined ? { barbellWeight: patch.barbellWeight } : {}),
          ...(patch.availablePlates !== undefined
            ? { availablePlates: patch.availablePlates }
            : {}),
          ...(patch.gymEquipmentProfile !== undefined
            ? { equipmentPreset: patch.gymEquipmentProfile }
            : {}),
        },
        nextUnit,
      );
    });
  }

  return mirrorActiveGymToTopLevel(merged, gyms, activeGymId);
}

export function classifyExerciseLoadSource(
  exerciseName: string,
  explicitEquipment?: ExerciseEquipment,
): EquipmentLoadSource {
  const lower = exerciseName.toLowerCase();
  if (explicitEquipment === 'Bodyweight') return 'bodyweight';
  if (explicitEquipment === 'Cable') return 'cable';
  if (explicitEquipment === 'Kettlebell') return 'kettlebell';
  if (explicitEquipment === 'Dumbbell') return 'dumbbell';
  if (explicitEquipment === 'Barbell') return 'barbell';

  // Plate-loaded machines use the plate inventory and a zero base.
  if (
    /\b(leg\s*press|hack\s*squat|pendulum\s*squat|belt\s*squat|smith|t[\s-]?bar|plate[\s-]?loaded|hammer\s*strength|v[\s-]?squat)\b/.test(
      lower,
    )
  ) {
    return 'plate_loaded_machine';
  }
  if (explicitEquipment === 'Machine') return 'pin_machine';

  // Kettlebell
  if (/\b(kettlebell|kb)\b/.test(lower)) {
    return 'kettlebell';
  }

  // Dumbbell
  if (
    /\b(dumbbell|dumbbells|db|goblet|arnold|hammer\s*curl|concentration\s*curl|zottman|tate\s*press|helms\s*row|lu\s*raise|pinwheel)\b/.test(
      lower,
    )
  ) {
    return 'dumbbell';
  }

  // Cables
  if (
    /\b(cable|pulldown|pull[\s-]?down|pushdown|push[\s-]?down|face\s*pull|rope|crossover|pallof)\b/.test(
      lower,
    )
  ) {
    return 'cable';
  }

  // Pin-stack machines
  if (
    /\b(machine|pec\s*deck|leg\s*curl|leg\s*extension|seated\s*calf|standing\s*calf\s*machine|abductor|adductor|assisted|reverse\s*hyper|preacher.*machine|glute\s*drive\s*machine)\b/.test(
      lower,
    )
  ) {
    return 'pin_machine';
  }

  // Barbell / EZ-bar / Trap bar free weights
  if (
    /\b(barbell|bb|ez[\s-]*bar|trap\s*bar|safety\s*bar|bench\s*press|back\s*squat|front\s*squat|squat|deadlift|overhead\s*press|ohp|military\s*press|incline\s*press|decline\s*press|larsen|pendlay|yates|meadows|bent[\s-]?over\s*row|hip\s*thrust|good\s*morning|rdl|romanian\s*deadlift|skullcrusher|zercher|jefferson|rack\s*pull|pause\s*squat|z[\s-]?press)\b/.test(
      lower,
    )
  ) {
    return 'barbell';
  }

  // Fallback via shared equipment heuristic
  const inferred = inferExerciseEquipment(exerciseName, explicitEquipment);
  switch (inferred) {
    case 'Barbell':
      return 'barbell';
    case 'Dumbbell':
      return 'dumbbell';
    case 'Cable':
      return 'cable';
    case 'Machine':
      return 'pin_machine';
    case 'Kettlebell':
      return 'kettlebell';
    case 'Bodyweight':
      return 'bodyweight';
    default:
      return 'barbell';
  }
}

function buildRangeSteps(min: number, max: number, step: number, target?: number): number[] {
  const lastIndex = Math.floor((max - min + EPS) / step);
  if (lastIndex < 0) return [];
  if (target === undefined) {
    return Array.from({ length: Math.min(lastIndex + 1, MAX_GENERATED_WEIGHTS) }, (_, index) =>
      round3(min + index * step));
  }

  // The neighbors around the target and the endpoints are enough to snap or step.
  const targetIndex = Math.floor((target - min) / step);
  return [0, 1, targetIndex - 1, targetIndex, targetIndex + 1, targetIndex + 2, lastIndex]
    .filter((index) => index >= 0 && index <= lastIndex)
    .map((index) => round3(min + index * step));
}

function sortedPositiveWeights(weights: number[]): number[] {
  return [...new Set(weights.filter((weight) => Number.isFinite(weight) && weight > 0))]
    .sort((a, b) => a - b);
}

export function buildDumbbellWeights(range: DumbbellRackRange, target?: number): number[] {
  const min = Number.isFinite(range.min) ? Math.max(0, range.min) : 0;
  const max = Number.isFinite(range.max) ? Math.max(min, range.max) : min;
  const step = Number.isFinite(range.step) && round3(range.step) > 0 ? round3(range.step) : 2;

  const hasSplit =
    typeof range.splitBelow === 'number' &&
    Number.isFinite(range.splitBelow) &&
    range.splitBelow > min &&
    typeof range.lightStep === 'number' &&
    Number.isFinite(range.lightStep) &&
    round3(range.lightStep) > 0 &&
    round3(range.lightStep) < step;

  if (hasSplit) {
    const splitCap = Math.min(max, range.splitBelow!);
    return sortedPositiveWeights([
      ...buildRangeSteps(min, splitCap, round3(range.lightStep!), target),
      ...buildRangeSteps(splitCap + step, max, step, target),
      round3(max),
    ]);
  }
  return sortedPositiveWeights([...buildRangeSteps(min, max, step, target), round3(max)]);
}

export function buildStackWeights(range: StackWeightRange, target?: number): number[] {
  const min = Number.isFinite(range.min) ? Math.max(0, range.min) : 0;
  const max = Number.isFinite(range.max) ? Math.max(min, range.max) : min;
  const step = Number.isFinite(range.step) && round3(range.step) > 0 ? round3(range.step) : 5;
  const addOn =
    typeof range.addOnStep === 'number' &&
    Number.isFinite(range.addOnStep) &&
    round3(range.addOnStep) > 0 &&
    round3(range.addOnStep) < step
      ? round3(range.addOnStep)
      : 0;

  const base = [...buildRangeSteps(min, max, step, target), round3(max)];
  return sortedPositiveWeights(addOn > 0 ? [...base, ...base.map((weight) => round3(weight + addOn))] : base);
}

function snapToSortedList(
  target: number,
  values: number[],
  source: EquipmentLoadSource,
  direction: SnapDirection,
): GymSnapResult {
  if (values.length === 0) {
    const w = roundHalf(Math.max(0, target));
    return {
      weight: w,
      source,
      hitCeiling: false,
      hitFloor: false,
      maxWeight: null,
      exact: Math.abs(w - target) <= EPS,
    };
  }

  const minVal = values[0];
  const maxVal = values[values.length - 1];

  if (target <= minVal + EPS) {
    return {
      weight: minVal,
      source,
      hitCeiling: false,
      hitFloor: target < minVal - EPS,
      maxWeight: maxVal,
      exact: Math.abs(target - minVal) <= EPS,
    };
  }

  if (target >= maxVal - EPS) {
    return {
      weight: maxVal,
      source,
      hitCeiling: target > maxVal + EPS,
      hitFloor: false,
      maxWeight: maxVal,
      exact: Math.abs(target - maxVal) <= EPS,
    };
  }

  let loIdx = 0;
  let hiIdx = values.length - 1;
  for (let i = 0; i < values.length; i++) {
    if (values[i] <= target + EPS) loIdx = i;
    if (values[i] >= target - EPS) {
      hiIdx = i;
      break;
    }
  }

  const lo = values[loIdx];
  const hi = values[hiIdx];
  if (Math.abs(target - lo) <= EPS) {
    return { weight: lo, source, hitCeiling: false, hitFloor: false, maxWeight: maxVal, exact: true };
  }
  if (Math.abs(target - hi) <= EPS) {
    return { weight: hi, source, hitCeiling: false, hitFloor: false, maxWeight: maxVal, exact: true };
  }

  let chosen: number;
  if (direction === 'up') {
    chosen = hi;
  } else if (direction === 'down') {
    chosen = lo;
  } else {
    chosen = target - lo < hi - target ? lo : hi;
  }

  return {
    weight: chosen,
    source,
    hitCeiling: false,
    hitFloor: false,
    maxWeight: maxVal,
    exact: false,
  };
}

export function snapWeightToGym(
  weight: number,
  exerciseName: string,
  gym: GymProfile,
  unit: WeightUnit,
  options?: { direction?: SnapDirection; explicitEquipment?: ExerciseEquipment },
): GymSnapResult {
  const source = classifyExerciseLoadSource(exerciseName, options?.explicitEquipment);
  const direction = options?.direction ?? 'nearest';

  if (!Number.isFinite(weight) || weight <= 0) {
    return {
      weight: 0,
      source,
      hitCeiling: false,
      hitFloor: false,
      maxWeight: null,
      exact: true,
    };
  }

  if (source === 'dumbbell') {
    return snapToSortedList(weight, buildDumbbellWeights(gym.dumbbellRange, weight), source, direction);
  }
  if (source === 'cable') {
    return snapToSortedList(weight, buildStackWeights(gym.cableRange, weight), source, direction);
  }
  if (source === 'pin_machine') {
    return snapToSortedList(weight, buildStackWeights(gym.machineRange, weight), source, direction);
  }

  if (source === 'barbell' || source === 'plate_loaded_machine') {
    const plates = sanitizePlates(gym.availablePlates, unit);
    const base = source === 'barbell' ? resolveBarbellWeight(gym.barbellWeight, unit) : 0;
    const snapped = findPlateLoad(weight, base, plates, direction).weight;
    return {
      weight: snapped,
      source,
      hitCeiling: false,
      hitFloor: weight < base - EPS,
      maxWeight: null,
      exact: Math.abs(snapped - weight) <= EPS,
    };
  }

  const rounded = roundHalf(weight);
  return {
    weight: rounded,
    source,
    hitCeiling: false,
    hitFloor: false,
    maxWeight: null,
    exact: Math.abs(rounded - weight) <= EPS,
  };
}

export function stepWeightInGym(
  currentWeight: number,
  deltaDir: 1 | -1,
  exerciseName: string,
  gym: GymProfile,
  unit: WeightUnit,
  explicitEquipment?: ExerciseEquipment,
): number {
  const safeCurrent = Number.isFinite(currentWeight) ? Math.max(0, currentWeight) : 0;
  const source = classifyExerciseLoadSource(exerciseName, explicitEquipment);

  if (source === 'dumbbell' || source === 'cable' || source === 'pin_machine') {
    const values =
      source === 'dumbbell'
        ? buildDumbbellWeights(gym.dumbbellRange, safeCurrent)
        : source === 'cable'
          ? buildStackWeights(gym.cableRange, safeCurrent)
          : buildStackWeights(gym.machineRange, safeCurrent);

    if (values.length === 0) {
      const fallbackStep = unit === 'lbs' ? 5 : 2.5;
      return Math.max(0, round2(safeCurrent + deltaDir * fallbackStep));
    }

    if (deltaDir === 1) {
      const next = values.find((v) => v > safeCurrent + EPS);
      return next !== undefined ? next : values[values.length - 1];
    }

    if (safeCurrent <= values[0] + EPS) {
      return 0;
    }
    for (let i = values.length - 1; i >= 0; i--) {
      if (values[i] < safeCurrent - EPS) {
        return values[i];
      }
    }
    return 0;
  }

  if (source === 'barbell' || source === 'plate_loaded_machine') {
    const plates = sanitizePlates(gym.availablePlates, unit);
    const base = source === 'barbell' ? resolveBarbellWeight(gym.barbellWeight, unit) : 0;
    if (deltaDir === -1 && safeCurrent <= base + EPS) return 0;
    return findPlateLoad(safeCurrent, base, plates, deltaDir === 1 ? 'up' : 'down', {
      strict: true,
    }).weight;
  }

  const fallbackStep = unit === 'lbs' ? 5 : 2.5;
  return Math.max(0, round2(safeCurrent + deltaDir * fallbackStep));
}

export function getGymLoadMax(
  exerciseName: string,
  gym: GymProfile,
  explicitEquipment?: ExerciseEquipment,
): number | null {
  const source = classifyExerciseLoadSource(exerciseName, explicitEquipment);
  if (source === 'dumbbell') {
    const values = buildDumbbellWeights(gym.dumbbellRange, gym.dumbbellRange.max);
    return values.length > 0 ? values[values.length - 1] : null;
  }
  if (source === 'cable') {
    const values = buildStackWeights(gym.cableRange, gym.cableRange.max);
    return values.length > 0 ? values[values.length - 1] : null;
  }
  if (source === 'pin_machine') {
    const values = buildStackWeights(gym.machineRange, gym.machineRange.max);
    return values.length > 0 ? values[values.length - 1] : null;
  }
  return null;
}

export function findUnsnappedExercisesForGym(
  exercises: readonly Exercise[],
  gym: GymProfile,
  unit: WeightUnit,
): UnsnappedGymLoadSummary {
  let exerciseCount = 0;
  let setCount = 0;

  for (const ex of exercises) {
    const mode = getExerciseTrackingMode(ex);
    if (mode !== 'weight_reps' && mode !== 'assisted_reps') continue;
    let exHit = false;
    for (const s of ex.sets || []) {
      if (s.completed || isWarmupSet(s) || !s.weight || s.weight <= 0) continue;
      const snapped = snapWeightToGym(s.weight, ex.name, gym, unit, { explicitEquipment: ex.equipment }).weight;
      if (Math.abs(snapped - s.weight) >= 0.005) {
        setCount++;
        exHit = true;
      }
    }
    if (exHit) exerciseCount++;
  }

  return { exerciseCount, setCount };
}

export function formatGymSummary(gym: GymProfile, unit: WeightUnit): string {
  const parts: string[] = [];
  if (gym.equipmentPreset === 'full_gym' || gym.equipmentPreset === 'home_gym') {
    parts.push(`Bar ${gym.barbellWeight}${unit}`);
  }
  if (gym.equipmentPreset !== 'calisthenics') {
    parts.push(`DB ${gym.dumbbellRange.min}–${gym.dumbbellRange.max}`);
  }
  if (gym.equipmentPreset === 'full_gym') {
    parts.push(`Cable ${gym.cableRange.step}`);
    parts.push(`Mach ${gym.machineRange.step}`);
  }
  if (parts.length === 0) return 'Bodyweight only';
  return parts.join(' · ');
}

export function formatWeightPreview(weights: number[], unit: WeightUnit): string {
  if (weights.length === 0) return '—';
  if (weights.length <= 6) {
    return `${weights.join(', ')} ${unit}`;
  }
  const head = weights.slice(0, 3).join(', ');
  const tail = weights.slice(-2).join(', ');
  return `${head} … ${tail} ${unit}`;
}
