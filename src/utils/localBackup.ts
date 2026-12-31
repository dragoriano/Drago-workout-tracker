import type {
  Analytics,
  AppSettings,
  CardioLog,
  CoachRating,
  CustomExercise,
  DailyFuelLog,
  DumbbellRackRange,
  Exercise,
  ExerciseHistory,
  FormFaultFlag,
  FormRepBreakdown,
  FormReview,
  Goal,
  GymHardware,
  GymProfile,
  Measurement,
  MesocycleConfig,
  PoseFrameSample,
  PosePoint2D,
  PR,
  ProgressPhoto,
  ReadinessCheckin,
  Set as WorkoutSet,
  StackWeightRange,
  WorkoutDay,
  WorkoutProgram,
  WorkoutSession,
} from '../types';
import { parseWeightUnit } from './workoutUnits';

export interface LocalBackupData {
  programs: WorkoutProgram[];
  sessions: WorkoutSession[];
  goals: Goal[];
  measurements: Measurement[];
  customExercises: CustomExercise[];
  readinessCheckins: ReadinessCheckin[];
  progressPhotos: ProgressPhoto[];
  formReviews: FormReview[];
  dailyFuelLogs: DailyFuelLog[];
  cardioLogs: CardioLog[];
  analytics?: Analytics;
  settings?: AppSettings;
}

export function describeLocalBackup(data: LocalBackupData): string {
  const collectionCounts = [
    `${data.programs.length} programs`,
    `${data.sessions.length} workouts`,
    `${data.goals.length} goals`,
    `${data.measurements.length} measurements`,
    `${data.customExercises.length} custom exercises`,
    `${data.readinessCheckins.length} check-ins`,
    `${data.dailyFuelLogs.length} fuel logs`,
    `${data.cardioLogs.length} cardio logs`,
    `${data.progressPhotos.length} photos`,
    `${data.formReviews.length} form reviews`,
  ];
  const clips = data.formReviews.filter((review) => review.videoBlob).length;
  if (clips) collectionCounts.push(`${clips} video clips in those reviews`);
  if (data.analytics) collectionCounts.push('saved statistics');
  if (data.settings) collectionCounts.push('app settings');
  const list = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(collectionCounts);
  return `Import into this workout profile. The file contains ${list}. Matching items will be replaced. Other records and workout drafts will stay in place.`;
}

export function countMergedBackupClips(
  existingClipIds: Iterable<string>,
  reviews: Pick<FormReview, 'id' | 'videoBlob'>[],
): number {
  const merged = new Set(existingClipIds);
  for (const review of reviews) {
    if (review.videoBlob) merged.add(review.id);
    else merged.delete(review.id);
  }
  return merged.size;
}

type Decoder<T> = (value: unknown, path: string) => T;
type Schema<T> = { [K in keyof T]-?: Decoder<T[K]> };

const FORMAT_VERSION = 1;
// Divisible by three so adjacent encoded chunks need no internal padding.
const VIDEO_CHUNK_BYTES = 24 * 1024;

function invalid(path: string, expected: string): never {
  throw new Error(`Invalid Dragoriano backup at ${path}. Expected ${expected}.`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    invalid(path, 'an object');
  }
  return value as Record<string, unknown>;
}

function shape<T extends object>(schema: Schema<T>): Decoder<T> {
  const fields = Object.entries<Decoder<unknown>>(schema);
  return (value, path) => {
    const input = record(value, path);
    return Object.fromEntries(fields.flatMap(([key, decode]) => {
      const parsed = decode(Object.hasOwn(input, key) ? input[key] : undefined, `${path}.${key}`);
      return parsed === undefined ? [] : [[key, parsed]];
    })) as T;
  };
}

function optional<T>(decode: Decoder<T>): Decoder<T | undefined> {
  return (value, path) => value === undefined ? undefined : decode(value, path);
}

function nullable<T>(decode: Decoder<T>): Decoder<T | null> {
  return (value, path) => value === null ? null : decode(value, path);
}

function array<T>(decode: Decoder<T>): Decoder<T[]> {
  return (value, path) => {
    if (!Array.isArray(value)) invalid(path, 'an array');
    return value.map((item, index) => decode(item, `${path}[${index}]`));
  };
}

function keyedArray<K extends string, T extends Record<K, string>>(
  key: K,
  decode: Decoder<T>,
): Decoder<T[]> {
  const decodeArray = array(decode);
  return (value, path) => {
    const items = decodeArray(value, path);
    const seen = new Set<string>();
    for (const [index, item] of items.entries()) {
      if (seen.has(item[key])) invalid(`${path}[${index}].${key}`, 'a unique identifier');
      seen.add(item[key]);
    }
    return items;
  };
}

function dictionary<T>(decode: Decoder<T>): Decoder<Record<string, T>> {
  return (value, path) => Object.fromEntries(
    Object.entries(record(value, path)).map(([key, item]) => [key, decode(item, `${path}.${key}`)]),
  );
}

function choice<const T extends string | number>(...values: T[]): Decoder<T> {
  return (value, path) => {
    if (!values.includes(value as T)) invalid(path, values.join(', '));
    return value as T;
  };
}

const string: Decoder<string> = (value, path) => {
  if (typeof value !== 'string') invalid(path, 'text');
  return value;
};

const id: Decoder<string> = (value, path) => {
  const parsed = string(value, path);
  if (parsed.trim().length === 0) invalid(path, 'a nonempty identifier');
  return parsed;
};

const boolean: Decoder<boolean> = (value, path) => {
  if (typeof value !== 'boolean') invalid(path, 'a boolean');
  return value;
};

const number: Decoder<number> = (value, path) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid(path, 'a finite number');
  return value;
};

const nonnegativeNumber: Decoder<number> = (value, path) => {
  const parsed = number(value, path);
  if (parsed < 0) invalid(path, 'a nonnegative number');
  return parsed;
};

const positiveNumber: Decoder<number> = (value, path) => {
  const parsed = number(value, path);
  if (parsed <= 0) invalid(path, 'a positive number');
  return parsed;
};

const timestamp: Decoder<number> = (value, path) => {
  const parsed = number(value, path);
  if (!Number.isInteger(parsed) || Math.abs(parsed) > 8.64e15) invalid(path, 'a timestamp in milliseconds');
  return parsed;
};

const dateKey: Decoder<string> = (value, path) => {
  const parsed = string(value, path);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(parsed)) invalid(path, 'a calendar date in YYYY-MM-DD format');
  const date = new Date(parsed);
  if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(parsed)) {
    invalid(path, 'a valid calendar date');
  }
  return parsed;
};

const weightUnit: Decoder<'kg' | 'lbs'> = (value, path) => (
  parseWeightUnit(value) ?? invalid(path, 'a kg or lbs weight unit')
);

const optionalString = optional(string);
const optionalId = optional(id);
const optionalBoolean = optional(boolean);
const optionalNumber = optional(number);
const optionalTimestamp = optional(timestamp);
const optionalWeightUnit = optional(weightUnit);
const strings = array(string);
const equipment = optional(choice('Barbell', 'Dumbbell', 'Machine', 'Cable', 'Bodyweight', 'Kettlebell', 'Other'));
const trackingMode = optional(choice('weight_reps', 'bodyweight_reps', 'assisted_reps', 'timed'));
const experience = choice('beginner', 'intermediate', 'pro');
const equipmentPreset = choice('full_gym', 'dumbbells_only', 'home_gym', 'calisthenics');
const timestampedId = { id, date: timestamp, updatedAt: optionalTimestamp };

const sets = keyedArray('id', shape<WorkoutSet>({
  id,
  weight: number,
  reps: nonnegativeNumber,
  gymAutofill: () => undefined,
  coachTarget: optional(shape<NonNullable<WorkoutSet['coachTarget']>>({
    weight: positiveNumber,
    reps: positiveNumber,
    feedback: optional(choice('helpful', 'too_easy', 'too_hard')),
    feedbackAt: optionalTimestamp,
    sourceLoad: optional(shape({ actual: number, target: positiveNumber, differenceKg: number })),
  })),
  completed: boolean,
  duration: optional(nonnegativeNumber),
  setType: optional(choice('working', 'warmup', 'drop', 'failure')),
  rpe: optionalNumber,
  formReviewId: optionalId,
  formScore: optionalNumber,
}));

const exerciseHistory = array(shape<ExerciseHistory>({
  sessionId: id, date: timestamp, startedAt: optionalTimestamp, sets, gymId: optionalId, weightUnit: optionalWeightUnit,
}));
const optionalMuscleGroup = optional(strings);

const exercises = keyedArray('id', shape<Exercise>({
  needsFixedBar: optionalBoolean,
  generatedTimedTarget: optionalBoolean,
  id,
  name: string,
  equipment,
  muscleGroup: (value, path) => typeof value === 'string'
    ? (value ? [value] : [])
    : optionalMuscleGroup(value, path),
  primaryMuscle: optionalString,
  secondaryMuscles: optional(strings),
  notes: string,
  sets,
  history: (value, path) => value === undefined ? [] : exerciseHistory(value, path),
  restTimerConfig: nonnegativeNumber,
  lastUpdated: timestamp,
  supersetId: optionalId,
  supersetOrder: optionalNumber,
  trackingMode,
  tempo: optionalString,
}));

const programs = keyedArray('id', shape<WorkoutProgram>({
  id,
  name: string,
  weightUnit: optionalWeightUnit,
  goal: optionalString,
  theme: string,
  status: choice('active', 'paused'),
  createdAt: timestamp,
  updatedAt: timestamp,
  days: keyedArray('id', shape<WorkoutDay>({
    id, name: string, order: nonnegativeNumber, exercises, isDeloadDay: optionalBoolean,
  })),
  mesocycle: optional(shape<MesocycleConfig>({
    name: string,
    totalWeeks: choice(4, 5, 6, 8),
    startDate: timestamp,
    includeDeloadWeek: boolean,
    goalFocus: choice('hypertrophy', 'strength', 'recomp'),
    completedAt: optionalTimestamp,
  })),
  experienceLevel: optional(experience),
  equipmentProfile: optional(equipmentPreset),
  weekdaySchedule: optional(dictionary(id)),
}));

const prs = array(shape<PR>({
  exerciseId: id,
  exerciseName: string,
  type: choice('weight', 'reps', 'volume', '1rm', 'duration'),
  value: number,
  previousValue: number,
}));

const sessions = keyedArray('id', shape<WorkoutSession>({
  coachRatings: optional(dictionary(shape<CoachRating>({
    updatedAt: timestamp,
    feedbackAt: optionalTimestamp,
    feedback: optional(choice('helpful', 'too_easy', 'too_hard')),
  }))),
  workoutUpdatedAt: optionalTimestamp,
  ...timestampedId,
  programId: id,
  dayId: id,
  workoutName: optionalString,
  weightUnit: optionalWeightUnit,
  totalVolume: number,
  PRs: prs,
  duration: nonnegativeNumber,
  exercisesSnapshot: exercises,
  gymId: optionalId,
  gymName: optionalString,
}));

const goals = keyedArray('id', shape<Goal>({
  id,
  title: string,
  targetValue: number,
  currentValue: number,
  unit: string,
  deadline: nullable(timestamp),
  completed: boolean,
  createdAt: timestamp,
  updatedAt: optionalTimestamp,
  trackingType: optional(choice('manual', 'exercise_e1rm', 'exercise_weight', 'monthly_workouts', 'weekly_volume', 'streak_days', 'body_weight')),
  linkedExerciseName: optionalString,
  startValue: optionalNumber,
  direction: optional(choice('increase', 'decrease')),
}));

const measurements = keyedArray('id', shape<Measurement>({
  ...timestampedId, type: id, value: number, unit: string, note: optionalString,
}));

const customExercises = keyedArray('id', shape<CustomExercise>({
  id,
  createdAt: timestamp,
  updatedAt: optionalTimestamp,
  name: string,
  primaryMuscle: string,
  secondaryMuscles: strings,
  muscleGroups: strings,
  equipment,
  trackingMode,
  defaultRestTimer: optional(nonnegativeNumber),
  notes: optionalString,
}));

const readinessCheckins = keyedArray('id', shape<ReadinessCheckin>({
  ...timestampedId,
  sleep: choice(1, 2, 3, 4, 5),
  energy: choice(1, 2, 3, 4, 5),
  soreness: choice(1, 2, 3, 4, 5),
  stress: choice(1, 2, 3, 4, 5),
  score: nonnegativeNumber,
  note: optionalString,
}));

const dailyFuelLogs = keyedArray('dateKey', shape<DailyFuelLog>({
  dateKey,
  date: timestamp,
  waterMl: nonnegativeNumber,
  proteinGrams: nonnegativeNumber,
  calories: nonnegativeNumber,
  creatineTaken: boolean,
  updatedAt: timestamp,
}));

const cardioLogs = keyedArray('id', shape<CardioLog>({
  ...timestampedId,
  activity: choice('run', 'walk', 'cycle', 'row', 'hiit', 'stairmaster', 'mobility', 'other'),
  durationMinutes: nonnegativeNumber,
  distanceKm: optional(nonnegativeNumber),
  caloriesBurned: optional(nonnegativeNumber),
  intensity: choice('zone2', 'moderate', 'hiit'),
  note: optionalString,
}));

function base64Length(value: string, path: string): number {
  const padding = value.endsWith('==') ? 2 : Number(value.endsWith('='));
  const contentLength = value.length - padding;
  const last = value[contentLength - 1] ?? '';
  if (
    value.length === 0 || value.length % 4 !== 0 ||
    /[^A-Za-z0-9+/]/.test(value.slice(0, contentLength)) ||
    (padding === 2 && !'AQgw'.includes(last)) ||
    (padding === 1 && !'AEIMQUYcgkosw048'.includes(last))
  ) {
    invalid(path, 'valid base64 media');
  }
  return (value.length / 4) * 3 - padding;
}

const imageUrl: Decoder<string> = (value, path) => {
  const parsed = string(value, path);
  const comma = parsed.indexOf(',');
  if (comma < 0 || !/^data:image\/(jpeg|png|webp|gif|avif|bmp);base64$/i.test(parsed.slice(0, comma))) {
    invalid(path, 'an embedded image');
  }
  base64Length(parsed.slice(comma + 1), path);
  return parsed;
};

const progressPhotos = keyedArray('id', shape<ProgressPhoto>({
  id,
  date: timestamp,
  pose: choice('front', 'side', 'back'),
  dataUrl: imageUrl,
  weight: optional(nonnegativeNumber),
  note: optionalString,
}));

const faults = array(shape<FormFaultFlag>({
  code: string, label: string, severity: choice('caution', 'fault'),
  repNumber: nonnegativeNumber, timestampMs: number, cue: string,
}));

const reps = array(shape<FormRepBreakdown>({
  repNumber: nonnegativeNumber,
  startMs: number,
  bottomMs: number,
  endMs: number,
  romPct: number,
  minAngleDeg: number,
  maxAngleDeg: number,
  eccentricSec: number,
  pauseSec: number,
  concentricSec: number,
  peakVelocity: number,
  score: number,
  faults,
}));

const frames = array(shape<PoseFrameSample>({
  tMs: number,
  points: dictionary(shape<PosePoint2D>({ x: number, y: number, v: optionalNumber })),
  primaryAngleDeg: nullable(number),
  status: choice('good', 'caution', 'fault'),
  barPoint: optional(shape<{ x: number; y: number }>({ x: number, y: number })),
}));

interface EncodedVideo {
  base64: string;
  mimeType: string;
}

type EncodedReview = Omit<FormReview, 'videoBlob'> & { video?: EncodedVideo };

const videoMimeType: Decoder<string> = (value, path) => {
  const parsed = string(value, path);
  if (parsed && !/^(?:video\/[a-z\d.+-]+|application\/(?:octet-stream|mp4|ogg))(?:;[ -~]+)?$/i.test(parsed)) {
    invalid(path, 'a video MIME type');
  }
  return parsed;
};

const formReviews = keyedArray('id', shape<EncodedReview>({
  id,
  sessionId: id,
  exerciseId: id,
  exerciseName: string,
  setId: optionalId,
  profileId: choice('squat', 'bench', 'deadlift', 'ohp', 'dip', 'pull', 'curl', 'raise', 'generic'),
  date: timestamp,
  durationMs: nonnegativeNumber,
  repCount: nonnegativeNumber,
  overallScore: number,
  avgRomPct: number,
  avgEccentricSec: number,
  avgConcentricSec: number,
  velocityDropPct: number,
  estimatedRpe: nullable(number),
  topCues: strings,
  reps,
  faults,
  frames,
  snapshotDataUrl: optional(imageUrl),
  video: optional(shape<EncodedVideo>({ base64: string, mimeType: videoMimeType })),
  videoMimeType: optional(videoMimeType),
  videoSizeBytes: optional(nonnegativeNumber),
  cameraFacing: optional(choice('user', 'environment')),
}));

const analytics = optional(shape<Analytics>({
  volumePerExercise: dictionary(number),
  volumePerWorkout: dictionary(number),
  weeklyVolume: dictionary(number),
  streaks: shape<Analytics['streaks']>({
    current: nonnegativeNumber, longest: nonnegativeNumber, lastWorkoutDate: nullable(timestamp),
  }),
  PRHistory: prs,
}));

const range = { min: nonnegativeNumber, max: nonnegativeNumber, step: nonnegativeNumber };
const stackRange = shape<StackWeightRange>({ ...range, addOnStep: optionalNumber });
const hardware: Schema<GymHardware> = {
  barbellWeight: nonnegativeNumber,
  availablePlates: array(nonnegativeNumber),
  dumbbellRange: shape<DumbbellRackRange>({ ...range, splitBelow: optionalNumber, lightStep: optionalNumber }),
  cableRange: stackRange,
  machineRange: stackRange,
};
const decodeHardware = optional(shape<GymHardware>(hardware));

const settingsFields: Schema<AppSettings> = {
  updatedAt: optionalTimestamp,
  theme: choice('light', 'dark', 'system'),
  themeColor: string,
  smartSuggestions: boolean,
  overloadWarnings: boolean,
  autoDeload: boolean,
  soundEnabled: boolean,
  vibrateOnComplete: optionalBoolean,
  voiceCountdownEnabled: boolean,
  keepAwakeDuringWorkout: optionalBoolean,
  restNotificationsEnabled: optionalBoolean,
  heightCm: optionalNumber,
  biologicalSex: optional(choice('male', 'female')),
  syncEnabled: boolean,
  weightUnit: optionalWeightUnit,
  effortScale: optional(choice('rpe', 'rir')),
  barbellWeight: optional(nonnegativeNumber),
  availablePlates: optional(array(nonnegativeNumber)),
  hasSeenOnboarding: optionalBoolean,
  formCoachVoiceCues: optionalBoolean,
  formCoachRecordVideo: optionalBoolean,
  trainingExperience: optional(experience),
  gymEquipmentProfile: optional(equipmentPreset),
  gyms: optional(keyedArray('id', shape<GymProfile>({
    ...hardware,
    id,
    name: string,
    equipmentPreset,
    hardwareByUnit: optional(shape<NonNullable<GymProfile['hardwareByUnit']>>({
      kg: decodeHardware, lbs: decodeHardware,
    })),
  }))),
  activeGymId: optionalId,
  uiMode: optional(choice('beginner', 'pro')),
  flaggedJoints: optional(array(choice('shoulder', 'lower_back', 'knee', 'elbow', 'wrist'))),
  workoutReminderEnabled: optionalBoolean,
  workoutReminderTime: optionalString,
  hydrationGoalMl: optional(nonnegativeNumber),
};
const settings = optional(shape<AppSettings>(settingsFields));

const legacySettingsDefaults = {
  theme: 'dark',
  themeColor: 'emerald',
  smartSuggestions: true,
  overloadWarnings: true,
  autoDeload: true,
  soundEnabled: true,
  voiceCountdownEnabled: false,
  syncEnabled: false,
} satisfies Partial<AppSettings>;

function legacySettings(value: unknown): unknown {
  if (value === undefined) return undefined;
  const input = record(value, 'backup.settings');
  if (!Object.keys(settingsFields).some((key) => Object.hasOwn(input, key))) {
    invalid('backup.settings', 'recognized app settings');
  }
  return { ...legacySettingsDefaults, ...input };
}

type EncodedBackup = Omit<LocalBackupData, 'formReviews'> & { formReviews: EncodedReview[] };
const collections = {
  programs, sessions, goals, measurements, customExercises, readinessCheckins, progressPhotos, formReviews,
  dailyFuelLogs, cardioLogs,
} satisfies Omit<Schema<EncodedBackup>, 'settings' | 'analytics'>;
const readBackup = shape<EncodedBackup>({ ...collections, settings, analytics });

async function encodeReview(review: FormReview): Promise<EncodedReview> {
  const { videoBlob, ...fields } = review;
  if (videoBlob === undefined) return fields;

  const bytes = new Uint8Array(await videoBlob.arrayBuffer());
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += VIDEO_CHUNK_BYTES) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + VIDEO_CHUNK_BYTES))));
  }
  return { ...fields, video: { base64: chunks.join(''), mimeType: videoBlob.type } };
}

function videoSize({ video, videoMimeType, videoSizeBytes }: EncodedReview, index: number): number | undefined {
  const path = `backup.formReviews[${index}]`;
  if (!video) {
    if (videoMimeType !== undefined || videoSizeBytes !== undefined) {
      invalid(`${path}.video`, 'video data matching the video metadata');
    }
    return undefined;
  }

  const size = base64Length(video.base64, `${path}.video.base64`);
  if (videoSizeBytes !== undefined && videoSizeBytes !== size) {
    invalid(`${path}.videoSizeBytes`, 'the size of the encoded video');
  }
  return size;
}

function decodeReview({ video, ...review }: EncodedReview, size: number | undefined): FormReview {
  if (!video || size === undefined) return review;
  const bytes = new Uint8Array(size);
  const chunkLength = (VIDEO_CHUNK_BYTES / 3) * 4;
  let byteOffset = 0;
  for (let offset = 0; offset < video.base64.length; offset += chunkLength) {
    const chunk = atob(video.base64.slice(offset, offset + chunkLength));
    for (let i = 0; i < chunk.length; i++) bytes[byteOffset++] = chunk.charCodeAt(i);
  }
  return { ...review, videoBlob: new Blob([bytes], { type: video.mimeType }) };
}

export async function encodeLocalBackup(data: LocalBackupData): Promise<Blob> {
  const reviews: EncodedReview[] = [];
  for (const review of data.formReviews) reviews.push(await encodeReview(review));
  const backup = readBackup({ ...data, formReviews: reviews, settings: legacySettings(data.settings) }, 'backup');
  backup.formReviews.forEach(videoSize);
  return new Blob([JSON.stringify({
    formatVersion: FORMAT_VERSION,
    exportDate: new Date().toISOString(),
    ...backup,
  })], { type: 'application/json' });
}

export async function decodeLocalBackup(
  text: string,
  fallbackUnit: 'kg' | 'lbs',
): Promise<LocalBackupData> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim());
  } catch {
    throw new Error('Invalid Dragoriano backup. The file is not valid JSON.');
  }

  const input = record(parsed, 'backup');
  const versioned = Object.hasOwn(input, 'formatVersion');
  if (versioned && input.formatVersion !== FORMAT_VERSION) {
    throw new Error('Unsupported Dragoriano backup version.');
  }

  const collectionKeys = Object.keys(collections);
  if (![...collectionKeys, 'settings', 'analytics'].some((key) => Object.hasOwn(input, key))) {
    throw new Error('Unrecognized Dragoriano backup. No workout data or settings were found.');
  }
  if (versioned || Object.hasOwn(input, 'exportDate')) {
    const exportDate = string(input.exportDate, 'backup.exportDate');
    const date = new Date(exportDate);
    if (!Number.isFinite(date.getTime()) || date.toISOString() !== exportDate) {
      invalid('backup.exportDate', 'an ISO export timestamp');
    }
  }

  if (!versioned) {
    for (const key of collectionKeys) {
      if (!Object.hasOwn(input, key)) input[key] = [];
    }
    input.settings = legacySettings(input.settings);
  }

  // Earlier exports did not represent media blobs. Reject a raw JSON stand-in
  // instead of accepting a restore that silently discards the video.
  if (Array.isArray(input.formReviews)) {
    for (const [index, item] of input.formReviews.entries()) {
      if (item && Object.hasOwn(item, 'videoBlob')) {
        invalid(`backup.formReviews[${index}].videoBlob`, 'encoded video data');
      }
    }
  }

  const data = readBackup(input, 'backup');
  const unit = data.settings?.weightUnit ?? fallbackUnit;
  const videoSizes = data.formReviews.map(videoSize);
  return {
    ...data,
    programs: data.programs.map((program) => ({ ...program, weightUnit: program.weightUnit ?? unit })),
    sessions: data.sessions.map((session) => ({ ...session, weightUnit: session.weightUnit ?? unit })),
    formReviews: data.formReviews.map((review, index) => decodeReview(review, videoSizes[index])),
  };
}
