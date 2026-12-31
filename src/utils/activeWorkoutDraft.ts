import type { Exercise, WorkoutProgram } from '../types';

export interface ActiveWorkoutDraftSummary {
  cacheKey: string;
  route: string | null;
  title: string;
  startTime: number;
  elapsedMinutes: number;
  exerciseCount: number;
  completedSets: number;
  totalSets: number;
}

const SESSION_PREFIX = 'dragoriano_session_';
const FREESTYLE_KEY = `${SESSION_PREFIX}freestyle`;
const RECOVERED_PREFIX = `${SESSION_PREFIX}recovered:`;
const MAX_DRAFT_AGE_MS = 16 * 60 * 60 * 1000;

export interface WorkoutDraft {
  sessionId?: string;
  gymId?: string;
  gymName?: string;
  adjustmentHandled?: boolean;
  weightUnit?: 'kg' | 'lbs';
  startTime: number;
  workoutName?: string;
  exercises: Omit<Exercise, 'history'>[];
  pendingReviewIds?: string[];
  routeKey?: string;
}

/** Home and the session screen must agree on which drafts are safe to resume. */
export function parseWorkoutDraft(raw: string | null, nowMs = Date.now()): WorkoutDraft | null {
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw) as WorkoutDraft;
    if (!Number.isFinite(draft?.startTime) || draft.startTime <= 0) return null;
    const age = nowMs - draft.startTime;
    if (age < -60_000 || age > MAX_DRAFT_AGE_MS) return null;
    if (!Array.isArray(draft.exercises) || !draft.exercises.length) return null;
    if (!draft.exercises.every((ex) =>
      typeof ex?.name === 'string' && Array.isArray(ex.sets) &&
      ex.sets.every((set) => set && typeof set === 'object')
    )) return null;
    return {
      sessionId: typeof draft.sessionId === 'string' && /^[\w-]+$/.test(draft.sessionId) ? draft.sessionId : undefined,
      gymId: typeof draft.gymId === 'string' ? draft.gymId : undefined,
      gymName: typeof draft.gymName === 'string' ? draft.gymName : undefined,
      weightUnit: draft.weightUnit === 'lbs' || draft.weightUnit === 'kg' ? draft.weightUnit : undefined,
      startTime: draft.startTime,
      adjustmentHandled: draft.adjustmentHandled === true,
      workoutName: typeof draft.workoutName === 'string' ? draft.workoutName : undefined,
      exercises: draft.exercises,
      pendingReviewIds: Array.isArray(draft.pendingReviewIds)
        ? draft.pendingReviewIds.filter((id) => typeof id === 'string')
        : [],
      routeKey: typeof draft.routeKey === 'string' ? draft.routeKey : undefined,
    };
  } catch {
    return null;
  }
}

export function serializeWorkoutDraft(draft: Omit<WorkoutDraft, 'exercises'> & {
  exercises: (Omit<Exercise, 'history'> & Partial<Pick<Exercise, 'history'>>)[];
}): string {
  // History is rebuilt from IndexedDB on resume. Avoid copying it into localStorage on every edit.
  return JSON.stringify({
    ...draft,
    exercises: draft.exercises.map(({ history, ...exercise }) => exercise),
  });
}

export interface StorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function tagLegacyDraftUnits(storage: StorageLike, weightUnit: 'kg' | 'lbs') {
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(SESSION_PREFIX)) continue;
    const raw = storage.getItem(key);
    const draft = parseWorkoutDraft(raw);
    if (raw && draft && !draft.weightUnit) {
      storage.setItem(key, JSON.stringify({ ...JSON.parse(raw), weightUnit }));
    }
  }
}

function findDraftProgramDay(cacheKey: string, programs: readonly WorkoutProgram[]) {
  const suffix = cacheKey.slice(SESSION_PREFIX.length);
  for (const program of programs) {
    const prefix = `${program.id}_`;
    if (!suffix.startsWith(prefix)) continue;
    const day = program.days.find((item) => item.id === suffix.slice(prefix.length));
    if (day) return { day, route: `/workout/${program.id}/${day.id}` };
  }
  return null;
}

function recoveredWorkoutRoute(id: string) {
  return `/quick-workout?recovered=${encodeURIComponent(id)}`;
}

function recoveredWorkoutId(cacheKey: string, startTime: number) {
  return `${startTime}:${cacheKey.slice(SESSION_PREFIX.length)}`;
}

export function findRecoveredWorkoutKey(
  storage: Pick<StorageLike, 'getItem'>,
  id: string,
  nowMs = Date.now(),
): string | null {
  if (!id) return null;
  const cacheKey = RECOVERED_PREFIX + id;
  return parseWorkoutDraft(storage.getItem(cacheKey), nowMs) ? cacheKey : null;
}

/** Move an orphaned draft into its own standalone slot after the user confirms recovery. */
export function recoverWorkoutDraft(
  storage: Pick<StorageLike, 'getItem' | 'setItem' | 'removeItem'>,
  source: Pick<ActiveWorkoutDraftSummary, 'cacheKey' | 'startTime'>,
  programs: readonly WorkoutProgram[],
  nowMs = Date.now(),
): string | null {
  const { cacheKey, startTime } = source;
  if (!cacheKey.startsWith(SESSION_PREFIX) || cacheKey === FREESTYLE_KEY ||
      cacheKey.startsWith(RECOVERED_PREFIX)) return null;

  const raw = storage.getItem(cacheKey);
  const draft = parseWorkoutDraft(raw, nowMs);
  if (draft?.startTime !== startTime) return null;

  const programDay = findDraftProgramDay(cacheKey, programs);
  if (programDay) return programDay.route;

  const id = recoveredWorkoutId(cacheKey, startTime);
  const destination = RECOVERED_PREFIX + id;
  const recovered = serializeWorkoutDraft({
    ...draft,
    workoutName: draft.workoutName?.trim() || 'Recovered Workout',
  });
  const existing = storage.getItem(destination);
  if (existing === null) {
    storage.setItem(destination, recovered);
  } else if (existing !== recovered) {
    return null;
  }
  // The source is only safe to remove once an exact copy is in the standalone slot.
  if (storage.getItem(cacheKey) === raw) storage.removeItem(cacheKey);
  return recoveredWorkoutRoute(id);
}

/**
 * Scans localStorage for active workout drafts created within the last 16 hours.
 */
export function findActiveWorkoutDraft(
  storage: Pick<StorageLike, 'length' | 'key' | 'getItem'> | null | undefined,
  programs: readonly WorkoutProgram[] = [],
  nowMs = Date.now(),
): ActiveWorkoutDraftSummary | null {
  if (!storage) return null;

  let latest: ActiveWorkoutDraftSummary | null = null;

  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key || !key.startsWith(SESSION_PREFIX)) continue;

    try {
      const parsed = parseWorkoutDraft(storage.getItem(key), nowMs);
      if (!parsed) continue;
      const { startTime } = parsed;
      const ageMs = nowMs - startTime;

      const isFreestyle = key === FREESTYLE_KEY;
      const isRecovered = key.startsWith(RECOVERED_PREFIX);
      const programDay = isFreestyle || isRecovered ? null : findDraftProgramDay(key, programs);
      const route = isFreestyle ? '/quick-workout'
        : isRecovered ? recoveredWorkoutRoute(key.slice(RECOVERED_PREFIX.length))
        : programDay?.route ?? null;
      const title = programDay?.day.name || parsed.workoutName?.trim() ||
        (isFreestyle ? 'Quick Workout' : isRecovered ? 'Recovered Workout' : 'Active Workout');

      const completedSets = parsed.exercises.reduce(
        (sum, ex) => sum + (ex.sets || []).filter((s) => s.completed).length,
        0,
      );
      const totalSets = parsed.exercises.reduce(
        (sum, ex) => sum + (ex.sets || []).length,
        0,
      );

      if (!latest || startTime > latest.startTime ||
          (startTime === latest.startTime && isRecovered &&
            key === RECOVERED_PREFIX + recoveredWorkoutId(latest.cacheKey, startTime))) {
        latest = {
          cacheKey: key,
          route,
          title,
          startTime,
          elapsedMinutes: Math.max(0, Math.round(ageMs / 60_000)),
          exerciseCount: parsed.exercises.length,
          completedSets,
          totalSets,
        };
      }
    } catch {
      // ignore corrupted draft payload
    }
  }

  return latest;
}

/**
 * Removes an active draft key from storage and returns its raw serialized payload for undo.
 */
export function discardWorkoutDraft(
  storage: Pick<StorageLike, 'getItem' | 'removeItem'> | null | undefined,
  cacheKey: string,
): string | null {
  if (!storage) return null;
  const existing = storage.getItem(cacheKey);
  storage.removeItem(cacheKey);
  return existing;
}
