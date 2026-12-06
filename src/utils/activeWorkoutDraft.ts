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

export interface StorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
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

    const raw = storage.getItem(key);
    if (!raw) continue;

    try {
      const parsed = JSON.parse(raw) as {
        startTime?: number;
        workoutName?: string;
        exercises?: Exercise[];
      };
      if (!Array.isArray(parsed.exercises) || parsed.exercises.length === 0) continue;

      const startTime = typeof parsed.startTime === 'number' ? parsed.startTime : 0;
      const ageMs = nowMs - startTime;
      if (startTime <= 0 || ageMs < -60_000 || ageMs > MAX_DRAFT_AGE_MS) continue;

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
