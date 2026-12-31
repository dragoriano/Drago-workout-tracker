import type { Exercise, WorkoutProgram } from '../types';

export interface ActiveWorkoutDraftSummary {
  cacheKey: string;
  route: string;
  title: string;
  isFreestyle: boolean;
  startTime: number;
  elapsedMinutes: number;
  exerciseCount: number;
  completedSets: number;
  totalSets: number;
}

const SESSION_PREFIX = 'dragoriano_session_';
const MAX_DRAFT_AGE_MS = 16 * 60 * 60 * 1000;

export interface WorkoutDraft {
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

      const isFreestyle = key === `${SESSION_PREFIX}freestyle`;
      let route = '/quick-workout';
      let title = (parsed.workoutName || '').trim() || 'Quick Workout';

      if (!isFreestyle) {
        const suffix = key.slice(SESSION_PREFIX.length);
        const matchedProg = programs.find((p) => suffix.startsWith(`${p.id}_`));
        if (matchedProg) {
          const dayId = suffix.slice(matchedProg.id.length + 1);
          const matchedDay = matchedProg.days.find((d) => d.id === dayId);
          if (matchedDay) {
            route = `/workout/${matchedProg.id}/${matchedDay.id}`;
            title = matchedDay.name;
          } else {
            continue;
          }
        } else {
          // Fallback split on first underscore when program metadata is unavailable
          const sep = suffix.indexOf('_');
          if (sep > 0) {
            const progId = suffix.slice(0, sep);
            const dayId = suffix.slice(sep + 1);
            route = `/workout/${progId}/${dayId}`;
            title = 'Active Workout';
          }
        }
      }

      const completedSets = parsed.exercises.reduce(
        (sum, ex) => sum + (ex.sets || []).filter((s) => s.completed).length,
        0,
      );
      const totalSets = parsed.exercises.reduce(
        (sum, ex) => sum + (ex.sets || []).length,
        0,
      );

      if (!latest || startTime > latest.startTime) {
        latest = {
          cacheKey: key,
          route,
          title,
          isFreestyle,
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
