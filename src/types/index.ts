export type MesocyclePhase = 'accumulation' | 'intensification' | 'peak' | 'deload';
export type MesocycleFocus = 'hypertrophy' | 'strength' | 'recomp';

export type MesocycleConfig = {
 name: string;
 totalWeeks: 4 | 5 | 6 | 8;
 startDate: number;
 includeDeloadWeek: boolean;
 goalFocus: MesocycleFocus;
 completedAt?: number;
};

export type TrainingExperienceLevel = 'beginner' | 'intermediate' | 'pro';
export type GymEquipmentProfile =
  | 'full_gym'
  | 'dumbbells_only'
  | 'home_gym'
  | 'calisthenics';

export type DumbbellRackRange = {
  min: number;
  max: number;
  step: number;
  /** When set (e.g. commercial kg racks), weights up to splitBelow step by lightStep, above by step. */
  splitBelow?: number;
  lightStep?: number;
};

export type StackWeightRange = {
  min: number;
  max: number;
  step: number;
  /** Optional magnetic add-on weight (e.g. 1.25 or 2.5). */
  addOnStep?: number;
};

export type GymProfile = {
  hardwareByUnit?: Partial<Record<'kg' | 'lbs', GymHardware>>;
  id: string;
  name: string;
  equipmentPreset: GymEquipmentProfile;
  barbellWeight: number;
  availablePlates: number[];
  dumbbellRange: DumbbellRackRange;
  cableRange: StackWeightRange;
  machineRange: StackWeightRange;
};

export type GymHardware = Pick<GymProfile,
  'barbellWeight' | 'availablePlates' | 'dumbbellRange' | 'cableRange' | 'machineRange'>;

export type JointArea = 'shoulder' | 'lower_back' | 'knee' | 'elbow' | 'wrist';

export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type WorkoutProgram = {
 weightUnit?: 'kg' | 'lbs';
 id: string;
 name: string;
 goal?: string; // Muscle Building, Fat Loss, Strength
 theme: string; // splash color / gradient / animation
 status: 'active' | 'paused';
 createdAt: number;
 updatedAt: number;
 days: WorkoutDay[];
 mesocycle?: MesocycleConfig;
 experienceLevel?: TrainingExperienceLevel;
 equipmentProfile?: GymEquipmentProfile;
 weekdaySchedule?: Partial<Record<WeekdayIndex, string>>;
};

export type WorkoutDay = {
 id: string;
 name: string;
 order: number;
 exercises: Exercise[];
 isDeloadDay?: boolean;
};

export type ExerciseTrackingMode =
 | 'weight_reps'
 | 'bodyweight_reps'
 | 'assisted_reps'
 | 'timed';

export type Exercise = {
 needsFixedBar?: boolean;
 generatedTimedTarget?: boolean;
 equipment?: ExerciseEquipment;
 id: string;
 name: string;
 muscleGroup?: string[];
 primaryMuscle?: string;
 secondaryMuscles?: string[];
 notes: string;
 sets: Set[];
 history: ExerciseHistory[];
 restTimerConfig: number; // in seconds
 lastUpdated: number;
 supersetId?: string; // Groups exercises into a superset
 supersetOrder?: number; // Order within the superset
 trackingMode?: ExerciseTrackingMode;
 tempo?: string; // e.g. '3-1-1-0'
};

export type SetType = 'working' | 'warmup' | 'drop' | 'failure';

export type EffortScale = 'rpe' | 'rir';
export type CoachFeedback = 'helpful' | 'too_easy' | 'too_hard';
export type CoachRating = { updatedAt: number; feedback?: CoachFeedback; feedbackAt?: number };

export type UiMode = 'beginner' | 'pro';

export type Set = {
 id: string;
 weight: number;
 reps: number;
 /** Original Smart Coach recommendation in the same unit as weight. */
 coachTarget?: {
   weight: number; reps: number; feedback?: CoachFeedback; feedbackAt?: number;
   sourceLoad?: { actual: number; target: number; differenceKg: number };
 };
 /** Draft-only baseline for preserving manual input when switching gyms. */
 gymAutofill?: { weight: number; reps: number; plannedWeight?: number; plannedReps?: number };
 duration?: number; // in seconds for timed exercises
 completed: boolean;
 setType?: SetType;
 rpe?: number;
 formReviewId?: string;
 formScore?: number;
};

export type ExerciseHistory = {
 startedAt?: number;
 gymId?: string;
 weightUnit?: 'kg' | 'lbs';
 sessionId: string;
 date: number;
 sets: Set[];
};

export type ExerciseEquipment =
 | 'Barbell'
 | 'Dumbbell'
 | 'Machine'
 | 'Cable'
 | 'Bodyweight'
 | 'Kettlebell'
 | 'Other';

export type CustomExercise = {
  updatedAt?: number;
 id: string;
 name: string;
 primaryMuscle: string;
 secondaryMuscles: string[];
 muscleGroups: string[];
 equipment?: ExerciseEquipment;
 trackingMode?: ExerciseTrackingMode;
 defaultRestTimer?: number;
 notes?: string;
 createdAt: number;
};

export type WorkoutSession = {
  /** Latest rating or clear for each exercise, even when its sets are hidden or removed. */
  coachRatings?: Record<string, CoachRating>;
  /** Version of the logged workout when a later rating advances updatedAt. */
  workoutUpdatedAt?: number;
  weightUnit?: 'kg' | 'lbs';
  updatedAt?: number;
 id: string;
 programId: string;
 dayId: string;
 workoutName?: string;
 date: number;
 totalVolume: number;
 PRs: PR[];
 duration: number; // in seconds
 exercisesSnapshot: Exercise[];
 gymId?: string;
 gymName?: string;
};

export type PR = {
 exerciseId: string;
 exerciseName: string;
 type: 'weight' | 'reps' | 'volume' | '1rm' | 'duration';
 value: number;
 previousValue: number;
};

export type Analytics = {
 volumePerExercise: Record<string, number>;
 volumePerWorkout: Record<string, number>;
 weeklyVolume: Record<string, number>;
 streaks: {
 current: number;
 longest: number;
 lastWorkoutDate: number | null;
 };
 PRHistory: PR[];
};

export type AppSettings = {
  updatedAt?: number;
 theme: 'light' | 'dark' | 'system';
 themeColor: string;
 smartSuggestions: boolean;
 overloadWarnings: boolean;
 autoDeload: boolean;
 soundEnabled: boolean;
 vibrateOnComplete?: boolean;
 voiceCountdownEnabled: boolean;
 keepAwakeDuringWorkout?: boolean;
 restNotificationsEnabled?: boolean;
 heightCm?: number;
 biologicalSex?: 'male' | 'female';
 syncEnabled: boolean;
 weightUnit?: 'kg' | 'lbs';
 effortScale?: EffortScale;
 barbellWeight?: number;
 availablePlates?: number[];
 hasSeenOnboarding?: boolean;
 formCoachVoiceCues?: boolean;
 formCoachRecordVideo?: boolean;
 trainingExperience?: TrainingExperienceLevel;
 gymEquipmentProfile?: GymEquipmentProfile;
 gyms?: GymProfile[];
 activeGymId?: string;
 uiMode?: UiMode;
 flaggedJoints?: JointArea[];
 workoutReminderEnabled?: boolean;
 workoutReminderTime?: string;
 hydrationGoalMl?: number;
};

export type DailyFuelLog = {
  dateKey: string; // YYYY-MM-DD local
  date: number;
  waterMl: number;
  proteinGrams: number;
  calories: number;
  creatineTaken: boolean;
  updatedAt: number;
};

export type CardioActivityType =
  | 'run'
  | 'walk'
  | 'cycle'
  | 'row'
  | 'hiit'
  | 'stairmaster'
  | 'mobility'
  | 'other';

export type CardioIntensity = 'zone2' | 'moderate' | 'hiit';

export type CardioLog = {
  updatedAt?: number;
  id: string;
  date: number;
  activity: CardioActivityType;
  durationMinutes: number;
  distanceKm?: number;
  caloriesBurned?: number;
  intensity: CardioIntensity;
  note?: string;
};

export type ReadinessCheckin = {
  updatedAt?: number;
  id: string;
  date: number;
  sleep: number; // 1-5
  energy: number; // 1-5
  soreness: number; // 1-5 (5 = fresh / low soreness)
  stress: number; // 1-5 (5 = calm / low stress)
  score: number; // 0-100
  note?: string;
};

export type ProgressPhotoPose = 'front' | 'side' | 'back';

export type ProgressPhoto = {
  id: string;
  date: number;
  pose: ProgressPhotoPose;
  dataUrl: string;
  weight?: number;
  note?: string;
};

export type GoalTrackingType =
 | 'manual'
 | 'exercise_e1rm'
 | 'exercise_weight'
 | 'monthly_workouts'
 | 'weekly_volume'
 | 'streak_days'
 | 'body_weight';

export type GoalDirection = 'increase' | 'decrease';

export type Goal = {
  updatedAt?: number;
 id: string;
 title: string;
 targetValue: number;
 currentValue: number;
 unit: string; // 'kg', 'reps', 'workouts', 'days', etc.
 deadline: number | null; // timestamp
 completed: boolean;
 createdAt: number;
 trackingType?: GoalTrackingType;
 linkedExerciseName?: string;
 startValue?: number;
 direction?: GoalDirection;
};

export type Measurement = {
  updatedAt?: number;
  id: string;
  type: string;
  value: number;
  unit: string;
  date: number;
  note?: string;
};

export type MovementProfileId =
  | 'squat'
  | 'bench'
  | 'deadlift'
  | 'ohp'
  | 'dip'
  | 'pull'
  | 'curl'
  | 'raise'
  | 'generic';

export type PosePoint2D = {
  x: number;
  y: number;
  v?: number;
};

export type PoseFrameSample = {
  tMs: number;
  points: Record<number, PosePoint2D>;
  primaryAngleDeg: number | null;
  status: 'good' | 'caution' | 'fault';
  barPoint?: { x: number; y: number };
};

export type FormFaultFlag = {
  code: string;
  label: string;
  severity: 'caution' | 'fault';
  repNumber: number;
  timestampMs: number;
  cue: string;
};

export type FormRepBreakdown = {
  repNumber: number;
  startMs: number;
  bottomMs: number;
  endMs: number;
  romPct: number;
  minAngleDeg: number;
  maxAngleDeg: number;
  eccentricSec: number;
  pauseSec: number;
  concentricSec: number;
  peakVelocity: number;
  score: number;
  faults: FormFaultFlag[];
};

export type FormReview = {
  id: string;
  sessionId: string;
  exerciseId: string;
  exerciseName: string;
  setId?: string;
  profileId: MovementProfileId;
  date: number;
  durationMs: number;
  repCount: number;
  overallScore: number;
  avgRomPct: number;
  avgEccentricSec: number;
  avgConcentricSec: number;
  velocityDropPct: number;
  estimatedRpe: number | null;
  topCues: string[];
  reps: FormRepBreakdown[];
  faults: FormFaultFlag[];
  frames: PoseFrameSample[];
  snapshotDataUrl?: string;
  videoBlob?: Blob;
  videoMimeType?: string;
  videoSizeBytes?: number;
  cameraFacing?: 'user' | 'environment';
};
