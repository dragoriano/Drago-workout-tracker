import { getExerciseMetadata } from '../data/exercises';
import type {
  Exercise,
  GymEquipmentProfile,
  MesocycleFocus,
  TrainingExperienceLevel,
  WorkoutDay,
  WorkoutProgram,
} from '../types';
import { generateId } from './uuid';

export const EXPERIENCE_LEVEL_META: ReadonlyArray<{
  id: TrainingExperienceLevel;
  label: string;
  subtitle: string;
  weeklyNote: string;
  setFactor: number;
}> = [
  {
    id: 'beginner',
    label: 'Beginner',
    subtitle: '0–1 yr · Learn technique & linear gains',
    weeklyNote: '2–3 working sets / lift · lower MEV',
    setFactor: 0.72,
  },
  {
    id: 'intermediate',
    label: 'Intermediate',
    subtitle: '1–3 yrs · Periodized overload & autoregulation',
    weeklyNote: '3–4 working sets / lift · balanced MAV',
    setFactor: 1.0,
  },
  {
    id: 'pro',
    label: 'Pro / Advanced',
    subtitle: '3+ yrs · High volume tolerance & specialization',
    weeklyNote: '4–5 working sets / lift · higher MRV',
    setFactor: 1.25,
  },
];

export const EQUIPMENT_PROFILE_META: ReadonlyArray<{
  id: GymEquipmentProfile;
  label: string;
  shortLabel: string;
  desc: string;
}> = [
  {
    id: 'full_gym',
    label: 'Full Commercial Gym',
    shortLabel: 'Full Gym',
    desc: 'Barbells, dumbbells, cables, machines & racks',
  },
  {
    id: 'dumbbells_only',
    label: 'Dumbbells + Bench',
    shortLabel: 'Dumbbells',
    desc: 'Adjustable/fixed dumbbells & flat/incline bench',
  },
  {
    id: 'home_gym',
    label: 'Home Bar / Bands / Bodyweight',
    shortLabel: 'Home Gym',
    desc: 'Pull-up bar, dip station, bands & light weights',
  },
  {
    id: 'calisthenics',
    label: 'Pure Calisthenics',
    shortLabel: 'Calisthenics',
    desc: 'Weighted dips, pull-ups, push-ups & bodyweight skills',
  },
];

export function scaleSetsForExperience(
  baseSets: number,
  level: TrainingExperienceLevel = 'intermediate',
): number {
  if (level === 'beginner') {
    return Math.max(2, Math.min(3, Math.round(baseSets * 0.7)));
  }
  if (level === 'pro') {
    return Math.max(baseSets, Math.min(6, Math.round(baseSets * 1.25)));
  }
  return baseSets;
}

/**
 * Adapts an exercise template name cleanly when a restricted equipment profile is chosen.
 */
export function adaptExerciseNameForEquipment(
  name: string,
  equipment: GymEquipmentProfile = 'full_gym',
): string {
  if (equipment === 'full_gym') return name;

  const n = name.toLowerCase();

  if (equipment === 'calisthenics') {
    if (/overhead|shoulder press|ohp|arnold/.test(n)) return 'Pike Push-Up';
    if (/bench|chest press|floor press|fly|flye/.test(n)) {
      return /incline/.test(n) ? 'Decline Push-Up' : 'Push-Up';
    }
    if (/dip/.test(n)) return 'Weighted Dips';
    if (/pulldown|chin/.test(n)) return 'Pull-Up';
    if (/row|face pull/.test(n)) return 'Inverted Row';
    if (/tricep|pushdown|skullcrusher|extension/.test(n)) return 'Tricep Dip';
    if (/curl/.test(n)) return 'Chin-Up';
    if (/squat|leg press|hack/.test(n)) return 'Bodyweight Bulgarian Split Squat';
    if (/deadlift|rdl|leg curl|hip thrust/.test(n)) return 'Bodyweight Glute Bridge';
    if (/calf/.test(n)) return 'Bodyweight Calf Raise';
    if (/lateral raise|front raise/.test(n)) return 'Side Plank';
    if (/plank|crunch|ab|core/.test(n)) return 'Hanging Leg Raise';
    return 'Push-Up';
  }

  if (equipment === 'dumbbells_only') {
    if (/barbell flat.*bench|flat.*bench press|machine chest press/.test(n)) {
      return 'Dumbbell Flat Standard Bench Press';
    }
    if (/incline.*bench|incline press/.test(n)) return 'Dumbbell Incline Standard Bench Press';
    if (/cable.*fly|pec deck/.test(n)) return 'Dumbbell Flat Fly';
    if (/barbell overhead|ohp|shoulder press machine/.test(n)) return 'Dumbbell Overhead Press';
    if (/cable lateral/.test(n)) return 'Dumbbell Lateral Raise';
    if (/barbell.*row|cable seated row|t-bar|chest supported/.test(n)) {
      return 'Dumbbell Single Arm Row';
    }
    if (/pulldown|pull-up|chin-up/.test(n)) return 'Dumbbell Pullover';
    if (/face pull/.test(n)) return 'Dumbbell Rear Delt Raise';
    if (/barbell squat|leg press|hack squat/.test(n)) return 'Dumbbell Goblet Squat';
    if (/leg extension/.test(n)) return 'Dumbbell Bulgarian Split Squat';
    if (/barbell deadlift|barbell romanian|leg curl machine|seated leg curl/.test(n)) {
      return 'Dumbbell Romanian Deadlift';
    }
    if (/standing calf raise machine/.test(n)) return 'Dumbbell Single Leg Calf Raise';
    if (/barbell.*curl|ez-bar.*curl|cable.*curl/.test(n)) return 'Dumbbell Alternate Bicep Curl';
    if (/cable.*tricep|pushdown|cable overhead tricep/.test(n)) {
      return 'Dumbbell Overhead Tricep Extension';
    }
    if (/dip/.test(n)) return 'Dumbbell Floor Press';
    return name;
  }

  // 'home_gym' (Pull-up bar + dip station + dumbbells/bands)
  if (/barbell flat.*bench|machine chest press/.test(n)) return 'Dumbbell Flat Standard Bench Press';
  if (/barbell.*row|cable seated row/.test(n)) return 'Dumbbell Single Arm Row';
  if (/cable front lat pulldown|lat pulldown/.test(n)) return 'Pull-Up';
  if (/cable face pull/.test(n)) return 'Band Face Pull';
  if (/leg press machine|hack squat|barbell squat/.test(n)) return 'Dumbbell Goblet Squat';
  if (/leg extension machine/.test(n)) return 'Bodyweight Bulgarian Split Squat';
  if (/leg curl machine/.test(n) || /barbell deadlift|barbell romanian/.test(n)) {
    return 'Dumbbell Romanian Deadlift';
  }
  if (/cable.*pushdown|cable overhead tricep/.test(n)) return 'Tricep Dip';
  if (/barbell.*curl|ez-bar/.test(n)) return 'Dumbbell Hammer Curl';
  if (/standing calf raise machine/.test(n)) return 'Bodyweight Calf Raise';
  if (/barbell overhead/.test(n)) return 'Dumbbell Overhead Press';
  return name;
}

export interface BlueprintExerciseTemplate {
  name: string;
  sets: number;
  reps: number;
  rest: number;
}

export interface BlueprintDayTemplate {
  name: string;
  exercises: BlueprintExerciseTemplate[];
}

export interface CuratedProgramBlueprint {
  id: string;
  name: string;
  goal: 'Muscle Building' | 'Strength' | 'Fat Loss';
  daysCount: number;
  recommendedLevels: TrainingExperienceLevel[];
  defaultEquipment: GymEquipmentProfile;
  summary: string;
  mesocycleWeeks: 4 | 5 | 6 | 8;
  mesocycleFocus: MesocycleFocus;
  days: BlueprintDayTemplate[];
}

const ex = (name: string, sets: number, reps: number, rest: number): BlueprintExerciseTemplate => ({
  name,
  sets,
  reps,
  rest,
});

export const CURATED_BLUEPRINTS: ReadonlyArray<CuratedProgramBlueprint> = [
  {
    id: 'bp-ppl-6',
    name: 'PPL 6-Day Hypertrophy',
    goal: 'Muscle Building',
    daysCount: 6,
    recommendedLevels: ['intermediate', 'pro'],
    defaultEquipment: 'full_gym',
    summary: 'High-frequency Push/Pull/Legs hitting every muscle 2×/week.',
    mesocycleWeeks: 6,
    mesocycleFocus: 'hypertrophy',
    days: [
      {
        name: 'Push A',
        exercises: [
          ex('Barbell Flat Standard Bench Press', 4, 8, 120),
          ex('Dumbbell Incline Standard Bench Press', 3, 10, 90),
          ex('Dumbbell Lateral Raise', 4, 15, 60),
          ex('Cable Tricep Pushdown', 3, 12, 60),
        ],
      },
      {
        name: 'Pull A',
        exercises: [
          ex('Barbell Bent Over Row', 4, 8, 120),
          ex('Cable Front Lat Pulldown', 4, 10, 90),
          ex('Cable Face Pull', 3, 15, 60),
          ex('Barbell Standard Curl', 3, 12, 60),
        ],
      },
      {
        name: 'Legs A',
        exercises: [
          ex('Barbell Squat', 4, 8, 150),
          ex('Dumbbell Romanian Deadlift', 3, 10, 90),
          ex('Leg Extension Machine', 3, 15, 60),
          ex('Standing Calf Raise Machine', 4, 15, 60),
        ],
      },
      {
        name: 'Push B',
        exercises: [
          ex('Barbell Overhead Press', 4, 8, 120),
          ex('Weighted Chest Dips', 3, 10, 90),
          ex('Machine Chest Press', 3, 12, 90),
          ex('Cable Overhead Tricep Extension', 3, 12, 60),
        ],
      },
      {
        name: 'Pull B',
        exercises: [
          ex('Pull-Up', 4, 8, 120),
          ex('Dumbbell Single Arm Row', 3, 12, 90),
          ex('Seated Leg Curl Machine', 3, 12, 75),
          ex('Dumbbell Hammer Curl', 3, 12, 60),
        ],
      },
      {
        name: 'Legs B',
        exercises: [
          ex('Leg Press Machine', 4, 10, 120),
          ex('Barbell Bulgarian Split Squat', 3, 10, 90),
          ex('Seated Leg Curl Machine', 3, 12, 75),
          ex('Standing Calf Raise Machine', 4, 15, 60),
        ],
      },
    ],
  },
  {
    id: 'bp-ul-4',
    name: 'Upper / Lower 4-Day',
    goal: 'Muscle Building',
    daysCount: 4,
    recommendedLevels: ['beginner', 'intermediate', 'pro'],
    defaultEquipment: 'full_gym',
    summary: 'Balanced 4-day split pairing heavy compounds with crisp accessory volume.',
    mesocycleWeeks: 6,
    mesocycleFocus: 'hypertrophy',
    days: [
      {
        name: 'Upper Power',
        exercises: [
          ex('Barbell Flat Standard Bench Press', 4, 6, 150),
          ex('Barbell Bent Over Row', 4, 6, 150),
          ex('Dumbbell Overhead Press', 3, 8, 90),
          ex('Cable Front Lat Pulldown', 3, 10, 90),
          ex('Dumbbell Lateral Raise', 3, 15, 60),
        ],
      },
      {
        name: 'Lower Power',
        exercises: [
          ex('Barbell Squat', 4, 6, 150),
          ex('Barbell Romanian Deadlift', 4, 8, 120),
          ex('Leg Press Machine', 3, 10, 90),
          ex('Standing Calf Raise Machine', 4, 15, 60),
        ],
      },
      {
        name: 'Upper Volume',
        exercises: [
          ex('Dumbbell Incline Standard Bench Press', 4, 10, 90),
          ex('Pull-Up', 4, 10, 90),
          ex('Weighted Dips', 3, 10, 90),
          ex('Barbell Standard Curl', 3, 12, 60),
          ex('Cable Tricep Pushdown', 3, 12, 60),
        ],
      },
      {
        name: 'Lower Volume',
        exercises: [
          ex('Barbell Bulgarian Split Squat', 3, 10, 90),
          ex('Seated Leg Curl Machine', 4, 12, 75),
          ex('Leg Extension Machine', 3, 15, 60),
          ex('Plank', 3, 60, 45),
        ],
      },
    ],
  },
  {
    id: 'bp-fullbody-3',
    name: 'Full Body Foundations 3-Day',
    goal: 'Muscle Building',
    daysCount: 3,
    recommendedLevels: ['beginner', 'intermediate'],
    defaultEquipment: 'full_gym',
    summary: 'Three 45–60 min sessions maximizing motor skill & steady linear overload.',
    mesocycleWeeks: 4,
    mesocycleFocus: 'hypertrophy',
    days: [
      {
        name: 'Full Body A',
        exercises: [
          ex('Barbell Squat', 3, 8, 120),
          ex('Barbell Flat Standard Bench Press', 3, 8, 120),
          ex('Cable Front Lat Pulldown', 3, 10, 90),
          ex('Dumbbell Lateral Raise', 3, 15, 60),
        ],
      },
      {
        name: 'Full Body B',
        exercises: [
          ex('Barbell Romanian Deadlift', 3, 8, 120),
          ex('Barbell Overhead Press', 3, 8, 120),
          ex('Dumbbell Single Arm Row', 3, 10, 90),
          ex('Dumbbell Alternate Bicep Curl', 2, 12, 60),
        ],
      },
      {
        name: 'Full Body C',
        exercises: [
          ex('Leg Press Machine', 3, 10, 90),
          ex('Dumbbell Incline Standard Bench Press', 3, 10, 90),
          ex('Cable Seated Row', 3, 10, 90),
          ex('Cable Tricep Pushdown', 2, 12, 60),
        ],
      },
    ],
  },
  {
    id: 'bp-531',
    name: '5/3/1 Strength Wave',
    goal: 'Strength',
    daysCount: 4,
    recommendedLevels: ['intermediate', 'pro'],
    defaultEquipment: 'full_gym',
    summary: 'Big 4 main barbell lifts with wave loading + 5×10 assistance balance.',
    mesocycleWeeks: 4,
    mesocycleFocus: 'strength',
    days: [
      {
        name: 'OHP Day',
        exercises: [
          ex('Barbell Overhead Press', 4, 5, 180),
          ex('Weighted Dips', 4, 10, 90),
          ex('Pull-Up', 4, 10, 90),
          ex('Cable Face Pull', 3, 15, 60),
        ],
      },
      {
        name: 'Deadlift Day',
        exercises: [
          ex('Barbell Deadlift', 4, 5, 210),
          ex('Leg Press Machine', 3, 10, 90),
          ex('Seated Leg Curl Machine', 3, 12, 75),
          ex('Hanging Leg Raise', 3, 12, 60),
        ],
      },
      {
        name: 'Bench Day',
        exercises: [
          ex('Barbell Flat Standard Bench Press', 4, 5, 180),
          ex('Dumbbell Incline Standard Bench Press', 3, 10, 90),
          ex('Dumbbell Single Arm Row', 4, 10, 90),
          ex('Barbell Standard Curl', 3, 12, 60),
        ],
      },
      {
        name: 'Squat Day',
        exercises: [
          ex('Barbell Squat', 4, 5, 210),
          ex('Barbell Romanian Deadlift', 3, 10, 120),
          ex('Leg Extension Machine', 3, 12, 75),
          ex('Standing Calf Raise Machine', 4, 15, 60),
        ],
      },
    ],
  },
  {
    id: 'bp-gzclp',
    name: 'GZCLP Tiered Linear',
    goal: 'Strength',
    daysCount: 4,
    recommendedLevels: ['beginner', 'intermediate'],
    defaultEquipment: 'full_gym',
    summary: 'Tier-1 heavy triples paired with Tier-2 volume & targeted back work.',
    mesocycleWeeks: 6,
    mesocycleFocus: 'strength',
    days: [
      {
        name: 'Day A1 (Squat T1)',
        exercises: [
          ex('Barbell Squat', 5, 3, 180),
          ex('Barbell Flat Standard Bench Press', 3, 10, 120),
          ex('Cable Front Lat Pulldown', 3, 15, 75),
        ],
      },
      {
        name: 'Day B1 (OHP T1)',
        exercises: [
          ex('Barbell Overhead Press', 5, 3, 180),
          ex('Barbell Deadlift', 3, 10, 150),
          ex('Dumbbell Single Arm Row', 3, 15, 75),
        ],
      },
      {
        name: 'Day A2 (Bench T1)',
        exercises: [
          ex('Barbell Flat Standard Bench Press', 5, 3, 180),
          ex('Barbell Squat', 3, 10, 120),
          ex('Cable Front Lat Pulldown', 3, 15, 75),
        ],
      },
      {
        name: 'Day B2 (Deadlift T1)',
        exercises: [
          ex('Barbell Deadlift', 5, 3, 210),
          ex('Barbell Overhead Press', 3, 10, 120),
          ex('Dumbbell Single Arm Row', 3, 15, 75),
        ],
      },
    ],
  },
  {
    id: 'bp-powerbuilding-5',
    name: 'Powerbuilding 5-Day',
    goal: 'Strength',
    daysCount: 5,
    recommendedLevels: ['intermediate', 'pro'],
    defaultEquipment: 'full_gym',
    summary: 'Heavy SBD primaries combined with specialization upper/arms & leg hypertrophy.',
    mesocycleWeeks: 8,
    mesocycleFocus: 'strength',
    days: [
      {
        name: 'Squat & Quads',
        exercises: [
          ex('Barbell Squat', 5, 5, 180),
          ex('Leg Press Machine', 3, 10, 90),
          ex('Leg Extension Machine', 3, 15, 60),
          ex('Standing Calf Raise Machine', 4, 15, 60),
        ],
      },
      {
        name: 'Heavy Bench & Back',
        exercises: [
          ex('Barbell Flat Standard Bench Press', 5, 5, 180),
          ex('Barbell Bent Over Row', 4, 6, 150),
          ex('Weighted Dips', 3, 8, 90),
          ex('Cable Face Pull', 4, 15, 60),
        ],
      },
      {
        name: 'Deadlift & Posterior',
        exercises: [
          ex('Barbell Deadlift', 4, 4, 210),
          ex('Barbell Bulgarian Split Squat', 3, 10, 90),
          ex('Seated Leg Curl Machine', 4, 12, 75),
          ex('Hanging Leg Raise', 3, 15, 60),
        ],
      },
      {
        name: 'Shoulders & Chest Pump',
        exercises: [
          ex('Barbell Overhead Press', 4, 6, 150),
          ex('Dumbbell Incline Standard Bench Press', 4, 10, 90),
          ex('Dumbbell Lateral Raise', 4, 15, 60),
        ],
      },
      {
        name: 'Pull & Arms',
        exercises: [
          ex('Pull-Up', 4, 8, 120),
          ex('Cable Seated Row', 4, 10, 90),
          ex('Barbell Standard Curl', 4, 10, 60),
          ex('Cable Overhead Tricep Extension', 4, 12, 60),
        ],
      },
    ],
  },
  {
    id: 'bp-db-hypertrophy',
    name: 'Dumbbell-Only Hypertrophy',
    goal: 'Muscle Building',
    daysCount: 4,
    recommendedLevels: ['beginner', 'intermediate', 'pro'],
    defaultEquipment: 'dumbbells_only',
    summary: 'Complete 4-day muscle builder requiring only dumbbells and an adjustable bench.',
    mesocycleWeeks: 6,
    mesocycleFocus: 'hypertrophy',
    days: [
      {
        name: 'Upper Push Focus',
        exercises: [
          ex('Dumbbell Flat Standard Bench Press', 4, 10, 90),
          ex('Dumbbell Incline Standard Bench Press', 3, 12, 90),
          ex('Dumbbell Overhead Press', 3, 10, 90),
          ex('Dumbbell Lateral Raise', 4, 15, 60),
          ex('Dumbbell Overhead Tricep Extension', 3, 12, 60),
        ],
      },
      {
        name: 'Lower Quad Focus',
        exercises: [
          ex('Dumbbell Goblet Squat', 4, 12, 90),
          ex('Dumbbell Bulgarian Split Squat', 3, 10, 90),
          ex('Dumbbell Romanian Deadlift', 3, 12, 90),
          ex('Dumbbell Single Leg Calf Raise', 4, 15, 60),
        ],
      },
      {
        name: 'Upper Pull Focus',
        exercises: [
          ex('Dumbbell Single Arm Row', 4, 10, 90),
          ex('Dumbbell Pullover', 3, 12, 75),
          ex('Dumbbell Rear Delt Raise', 4, 15, 60),
          ex('Dumbbell Alternate Bicep Curl', 3, 12, 60),
          ex('Dumbbell Hammer Curl', 3, 12, 60),
        ],
      },
      {
        name: 'Lower Hinge Focus',
        exercises: [
          ex('Dumbbell Romanian Deadlift', 4, 10, 120),
          ex('Dumbbell Goblet Squat', 3, 12, 90),
          ex('Dumbbell Bulgarian Split Squat', 3, 12, 90),
          ex('Plank', 3, 60, 45),
        ],
      },
    ],
  },
  {
    id: 'bp-calisthenics',
    name: 'Weighted Calisthenics & Dips',
    goal: 'Strength',
    daysCount: 3,
    recommendedLevels: ['beginner', 'intermediate', 'pro'],
    defaultEquipment: 'calisthenics',
    summary: 'Streetlifting & weighted bodyweight strength built on dips, pull-ups & squats.',
    mesocycleWeeks: 6,
    mesocycleFocus: 'strength',
    days: [
      {
        name: 'Streetlifting A',
        exercises: [
          ex('Weighted Dips', 4, 6, 150),
          ex('Pull-Up', 4, 6, 150),
          ex('Bodyweight Bulgarian Split Squat', 3, 12, 90),
          ex('Push-Up', 3, 15, 60),
          ex('Hanging Leg Raise', 3, 12, 60),
        ],
      },
      {
        name: 'Streetlifting B',
        exercises: [
          ex('Chin-Up', 4, 6, 150),
          ex('Pike Push-Up', 4, 8, 120),
          ex('Bodyweight Glute Bridge', 4, 15, 75),
          ex('Inverted Row', 3, 12, 75),
          ex('Side Plank', 3, 45, 45),
        ],
      },
      {
        name: 'Strength & Volume C',
        exercises: [
          ex('Weighted Dips', 4, 8, 120),
          ex('Pull-Up', 4, 8, 120),
          ex('Bodyweight Squat', 4, 20, 60),
          ex('Tricep Dip', 3, 15, 60),
          ex('Plank', 3, 60, 45),
        ],
      },
    ],
  },
];

function hydrateTemplateExercise(
  tpl: BlueprintExerciseTemplate,
  experienceLevel: TrainingExperienceLevel,
  equipmentProfile: GymEquipmentProfile,
): Exercise {
  const adaptedName = adaptExerciseNameForEquipment(tpl.name, equipmentProfile);
  const metadata = getExerciseMetadata(adaptedName) ?? getExerciseMetadata(tpl.name);
  const scaledSets = scaleSetsForExperience(tpl.sets, experienceLevel);
  return {
    id: generateId(),
    name: adaptedName,
    muscleGroup: metadata?.muscleGroups || [],
    primaryMuscle: metadata?.primaryMuscle || '',
    secondaryMuscles: metadata?.secondaryMuscles || [],
    notes: '',
    sets: Array.from({ length: scaledSets }).map(() => ({
      id: generateId(),
      weight: 0,
      reps: tpl.reps,
      completed: false,
    })),
    history: [],
    restTimerConfig: tpl.rest,
    lastUpdated: Date.now(),
  };
}

/**
 * Generates a complete periodized WorkoutProgram from a curated blueprint ID,
 * adapting exercises to the chosen gym equipment and scaling sets by experience level.
 */
export function buildProgramFromBlueprint(
  blueprintId: string,
  options: {
    experienceLevel?: TrainingExperienceLevel;
    equipmentProfile?: GymEquipmentProfile;
    status?: 'active' | 'paused';
  } = {},
): WorkoutProgram {
  const bp =
    CURATED_BLUEPRINTS.find((b) => b.id === blueprintId) ?? CURATED_BLUEPRINTS[0];
  const experienceLevel = options.experienceLevel ?? 'intermediate';
  const equipmentProfile = options.equipmentProfile ?? bp.defaultEquipment;
  const now = Date.now();

  const days: WorkoutDay[] = bp.days.map((day, order) => ({
    id: generateId(),
    name: day.name,
    order,
    exercises: day.exercises.map((t) =>
      hydrateTemplateExercise(t, experienceLevel, equipmentProfile),
    ),
  }));

  return {
    id: generateId(),
    name: bp.name,
    goal: bp.goal,
    theme: 'from-primary-500 to-primary-700',
    status: options.status ?? 'active',
    createdAt: now,
    updatedAt: now,
    experienceLevel,
    equipmentProfile,
    mesocycle: {
      name: `${bp.name} (${experienceLevel})`,
      totalWeeks: bp.mesocycleWeeks,
      startDate: now,
      includeDeloadWeek: bp.mesocycleWeeks >= 4,
      goalFocus: bp.mesocycleFocus,
    },
    days,
  };
}
