import { getExerciseMetadata } from '../data/exercises';
import type {
  Exercise, ExerciseEquipment, GymEquipmentProfile, JointArea, TrainingExperienceLevel,
  WeekdayIndex, WorkoutDay, WorkoutProgram,
} from '../types';
import { isExerciseCompatibleWithProfile } from './equipmentAdapter';
import { inferTrackingModeFromName } from './exerciseModes';
import { inferExerciseEquipment } from './exerciseTechnique';
import { evaluateExerciseJointRisk } from './jointGuard';
import { generateId } from './uuid';
import { estimateWorkoutDurationMinutes } from './workoutCoach';

export const SMART_PROGRAM_GOALS = ['Strength', 'Muscle Building', 'Fat Loss', 'General Fitness'] as const;
export const SMART_PROGRAM_MINUTES = [15, 20, 30, 45, 60, 75, 90] as const;

type Goal = (typeof SMART_PROGRAM_GOALS)[number];
type DaysPerWeek = 1 | 2 | 3 | 4 | 5 | 6;
type Movement = 'press' | 'row' | 'squat' | 'hinge' | 'core' | 'overhead' | 'pulldown' | 'calf';
type Split = 'Full Body' | 'Upper Body' | 'Lower Body' | 'Push' | 'Pull';

export interface SmartProgramOptions {
  goal: Goal;
  equipmentProfile: GymEquipmentProfile;
  experienceLevel: TrainingExperienceLevel;
  daysPerWeek: DaysPerWeek;
  minutes: (typeof SMART_PROGRAM_MINUTES)[number];
  flaggedJoints?: JointArea[];
  weightUnit?: WorkoutProgram['weightUnit'];
}

export type SmartProgramPreview = {
  program: WorkoutProgram;
  estimatedMinutes: NonNullable<ReturnType<typeof estimateWorkoutDurationMinutes>>[];
  notes: string[];
} | {
  program: null;
  notes: string[];
};

type Candidate = {
  name: string;
  equipment?: ExerciseEquipment;
  perSide?: boolean;
  advanced?: boolean;
  needsFixedBar?: boolean;
  avoidWith?: JointArea[];
  notes?: string;
};

// Ordered from entry-level options to alternatives for equipment and joint flags.
const MOVEMENTS: Record<Movement, readonly Candidate[]> = {
  press: [
    { name: 'Machine Chest Press (Selectorized)' },
    { name: 'Dumbbell Floor Press' },
    { name: 'Barbell Flat Standard Bench Press', advanced: true, avoidWith: ['wrist'] },
    { name: 'Incline Push-Up', notes: 'Use a stable, fixed surface.' },
    { name: 'Push-Up' },
  ],
  row: [
    { name: 'Machine Seated Row' },
    { name: 'Seated Cable Row (Close Grip)' },
    { name: 'Chest-Supported Dumbbell Row' },
    { name: 'Inverted Row', equipment: 'Bodyweight', needsFixedBar: true, notes: 'Use a low fixed bar. Bend your knees to make the movement easier.' },
  ],
  squat: [
    { name: 'Leg Press' },
    { name: 'Dumbbell Goblet Squat' },
    { name: 'Barbell Squat', advanced: true },
    { name: 'Leg Extension' },
    { name: 'Box Squat (Barbell)', advanced: true },
    { name: 'Bodyweight Squat' },
  ],
  hinge: [
    { name: 'Dumbbell Romanian Deadlift' },
    { name: 'Barbell Romanian Deadlift', advanced: true },
    { name: 'Seated Leg Curl' },
    { name: 'Glute Bridge (BW)', equipment: 'Bodyweight' },
  ],
  core: [
    { name: 'Plank' },
    { name: 'Dead Bug', perSide: true },
  ],
  overhead: [
    { name: 'Machine Shoulder Press' },
    { name: 'Dumbbell Shoulder Press' },
    { name: 'Pike Push-Up', advanced: true, avoidWith: ['shoulder'] },
    { name: 'Push-Up' },
  ],
  pulldown: [
    { name: 'Neutral Grip Lat Pulldown' },
    { name: 'Neutral Grip Pull-Up', advanced: true, needsFixedBar: true, notes: 'Use a fixed bar with neutral handles.' },
    { name: 'Scapular Pull-Up', needsFixedBar: true, notes: 'Use a fixed overhead bar.' },
    { name: 'Dumbbell Pullover' },
  ],
  calf: [
    { name: 'Leg Press Calf Raise' },
    { name: 'Calf Raise (BW)', equipment: 'Bodyweight' },
  ],
};

const WEEK_PLAN: Record<DaysPerWeek, readonly [WeekdayIndex, Split][]> = {
  1: [[3, 'Full Body']],
  2: [[1, 'Full Body'], [4, 'Full Body']],
  3: [[1, 'Full Body'], [3, 'Full Body'], [5, 'Full Body']],
  4: [[1, 'Upper Body'], [2, 'Lower Body'], [4, 'Upper Body'], [5, 'Lower Body']],
  5: [[1, 'Upper Body'], [2, 'Lower Body'], [4, 'Push'], [5, 'Pull'], [6, 'Lower Body']],
  6: [[1, 'Push'], [2, 'Pull'], [3, 'Lower Body'], [4, 'Push'], [5, 'Pull'], [6, 'Lower Body']],
};

const MAIN_MOVEMENTS: Record<Split, readonly Movement[]> = {
  'Full Body': ['squat', 'press', 'row', 'hinge'],
  'Upper Body': ['press', 'row', 'overhead', 'pulldown'],
  'Lower Body': ['squat', 'hinge', 'core', 'calf'],
  Push: ['press', 'overhead'],
  Pull: ['row', 'pulldown'],
};

const EXTRA_MOVEMENTS: Record<Split, readonly Movement[]> = {
  'Full Body': ['core', 'pulldown', 'overhead', 'calf'],
  'Upper Body': ['core'],
  'Lower Body': [],
  Push: ['core'],
  Pull: ['core'],
};

const MOVEMENT_LABELS: Record<Movement, string> = {
  press: 'chest press', row: 'row', squat: 'knee-dominant exercise', hinge: 'posterior-chain exercise',
  core: 'core exercise', overhead: 'additional press', pulldown: 'additional pull', calf: 'calf exercise',
};

const GOAL_TARGETS: Record<Goal, { reps: number; rest: number; hold: number }> = {
  Strength: { reps: 5, rest: 150, hold: 20 },
  'Muscle Building': { reps: 10, rest: 105, hold: 30 },
  'Fat Loss': { reps: 12, rest: 75, hold: 30 },
  'General Fitness': { reps: 8, rest: 90, hold: 25 },
};

type PlannedExercise = { exercise: Exercise; secondsPerSet: number; setLimit: number };

function pickExercise(movement: Movement, options: SmartProgramOptions, used: ReadonlySet<string>, variation: number) {
  const matching = MOVEMENTS[movement].flatMap((candidate) => {
    const metadata = getExerciseMetadata(candidate.name);
    if (!metadata || used.has(candidate.name)) return [];
    const equipment = inferExerciseEquipment(candidate.name, candidate.equipment);
    if (candidate.advanced && options.experienceLevel === 'beginner') return [];
    if (candidate.needsFixedBar && options.equipmentProfile !== 'calisthenics' && options.equipmentProfile !== 'full_gym') return [];
    if (candidate.avoidWith?.some((joint) => options.flaggedJoints?.includes(joint))) return [];
    if (options.equipmentProfile === 'dumbbells_only' && equipment !== 'Bodyweight' && equipment !== 'Dumbbell') return [];
    if (!isExerciseCompatibleWithProfile(candidate.name, options.equipmentProfile, equipment, candidate.needsFixedBar)
      || evaluateExerciseJointRisk(candidate.name, options.flaggedJoints, equipment)) return [];
    return [{ candidate, metadata, equipment }];
  });
  if (options.goal === 'Strength' && options.experienceLevel !== 'beginner') {
    const barbell = matching.find(({ equipment }) => equipment === 'Barbell');
    if (barbell) return barbell;
  }
  return matching.length ? matching[variation % matching.length] : undefined;
}

function planExercise(pick: NonNullable<ReturnType<typeof pickExercise>>, options: SmartProgramOptions, main: boolean, now: number): PlannedExercise {
  const { candidate, metadata, equipment } = pick;
  const trackingMode = inferTrackingModeFromName(metadata.name, equipment);
  const target = GOAL_TARGETS[options.goal];
  const beginner = options.experienceLevel === 'beginner';
  const easyStrengthTarget = beginner || !main || equipment === 'Bodyweight';
  const reps = options.goal === 'Strength' && easyStrengthTarget ? 8 : target.reps;
  const rest = options.goal === 'Strength' && easyStrengthTarget ? 105 : target.rest;
  const hold = beginner ? Math.min(target.hold, 20) : target.hold;
  const setLimit = beginner ? 2 : options.experienceLevel === 'pro' && main && options.daysPerWeek < 4 ? 4 : 3;
  const exercise: Exercise = {
    id: generateId(), name: metadata.name, equipment, trackingMode,
    ...(candidate.needsFixedBar ? { needsFixedBar: true } : {}),
    ...(trackingMode === 'timed' ? { generatedTimedTarget: true } : {}),
    muscleGroup: [...metadata.muscleGroups], primaryMuscle: metadata.primaryMuscle,
    secondaryMuscles: [...metadata.secondaryMuscles],
    notes: [candidate.perSide && 'Reps per side.', candidate.notes].filter(Boolean).join(' '),
    sets: [], history: [], restTimerConfig: rest, lastUpdated: now,
  };
  const secondsPerSet = Math.max(50, (trackingMode === 'timed' ? hold : reps * 4) * (candidate.perSide ? 2 : 1));
  const planned = { exercise, secondsPerSet, setLimit };
  addSet(planned, reps, hold);
  return planned;
}

function addSet({ exercise }: PlannedExercise, reps: number, hold: number) {
  exercise.sets.push({
    id: generateId(), weight: 0, reps: exercise.trackingMode === 'timed' ? 0 : reps,
    ...(exercise.trackingMode === 'timed' ? { duration: hold } : {}),
    completed: false, setType: 'working',
  });
}

function workoutSeconds(plans: readonly PlannedExercise[]): number {
  // Match the app's five-minute warm-up and allow 90 seconds to set up each exercise.
  return plans.reduce((seconds, { exercise, secondsPerSet }) => seconds + 90
    + exercise.sets.length * secondsPerSet + (exercise.sets.length - 1) * exercise.restTimerConfig, 300);
}

export function generateSmartProgram(options: SmartProgramOptions, now = Date.now()): SmartProgramPreview {
  const missing = new Set<Movement>();
  const weekdaySchedule: NonNullable<WorkoutProgram['weekdaySchedule']> = {};
  const days: WorkoutDay[] = [];
  const estimatedMinutes: NonNullable<ReturnType<typeof estimateWorkoutDurationMinutes>>[] = [];
  const budgetSeconds = options.minutes * 60;

  for (const [order, [weekday, split]] of WEEK_PLAN[options.daysPerWeek].entries()) {
    const planned: PlannedExercise[] = [];
    const used = new Set<string>();
    const occurrence = days.filter((day) => day.name.startsWith(split)).length;
    // Keep the same main lifts for comparison, but rotate which lifts get
    // the first sets and the remaining time on repeated days.
    const rotate = (list: readonly Movement[]) => {
      if (!list.length) return [];
      const offset = occurrence % list.length;
      return [...list.slice(offset), ...list.slice(0, offset)];
    };
    const main = rotate(MAIN_MOVEMENTS[split]);
    const day: WorkoutDay = {
      id: generateId(), name: `${split} ${String.fromCharCode(65 + occurrence)}`, order, exercises: [],
    };
    const fitsTimeLimit = () => workoutSeconds(planned) <= budgetSeconds
      && (estimateWorkoutDurationMinutes(day)?.max ?? 0) <= options.minutes;
    const addExercises = (movements: readonly Movement[], required: boolean) => {
      for (const movement of movements) {
        const pick = pickExercise(movement, options, used, required ? 0 : occurrence);
        if (!pick) {
          if (required) missing.add(movement);
          continue;
        }
        const exercise = planExercise(pick, options, required, now);
        planned.push(exercise);
        day.exercises.push(exercise.exercise);
        if (!fitsTimeLimit()) {
          planned.pop();
          day.exercises.pop();
          continue;
        }
        used.add(pick.candidate.name);
      }
    };
    const addRound = (plans: readonly PlannedExercise[]) => {
      let added = false;
      for (const exercise of plans) {
        const { sets, restTimerConfig } = exercise.exercise;
        if (sets.length >= exercise.setLimit || workoutSeconds(planned) + exercise.secondsPerSet + restTimerConfig > budgetSeconds) continue;
        addSet(exercise, sets[0].reps, sets[0].duration ?? 0);
        if (!fitsTimeLimit()) {
          sets.pop();
          continue;
        }
        added = true;
      }
      return added;
    };

    addExercises(main, true);
    if (!planned.length) {
      return { program: null, notes: [`No ${split.toLowerCase()} exercises fit your equipment and joint flags. Try a different weekly schedule or equipment option.`] };
    }
    addRound(planned);
    addExercises(rotate(EXTRA_MOVEMENTS[split]), false);
    while (addRound(planned)) {
      // Add sets evenly before adding another round.
    }

    const estimate = estimateWorkoutDurationMinutes(day);
    if (!estimate) return { program: null, notes: ['No workouts fit the selected duration. Try allowing more minutes per workout.'] };
    weekdaySchedule[weekday] = day.id;
    days.push(day);
    estimatedMinutes.push(estimate);
  }

  const notes = [...missing].map((movement) => `No ${MOVEMENT_LABELS[movement]} matched your equipment and joint flags.`);
  return {
    program: {
      id: generateId(), name: `${options.goal} · ${options.daysPerWeek}-day plan`,
      goal: options.goal, theme: 'from-primary-500 to-primary-700', status: 'paused',
      days, weekdaySchedule, createdAt: now, updatedAt: now,
      weightUnit: options.weightUnit ?? 'kg',
      experienceLevel: options.experienceLevel, equipmentProfile: options.equipmentProfile,
    },
    estimatedMinutes, notes,
  };
}
