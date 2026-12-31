import type { StorageLike } from './activeWorkoutDraft';

export class DraftConflictError extends Error {}

/** Keep the last exact revision this tab read or wrote. The same start time can
 * belong to several different edits of a workout. */
export function openDraftGuard(storage: StorageLike | undefined, key: string, profile: string) {
  let expected: string | null | undefined;
  try { expected = storage?.getItem(key); } catch { /* Logging can still continue in memory. */ }
  const raw = expected;
  const current = () => expected === undefined || storage?.getItem(key) === expected;
  const check = () => {
    if (!current()) throw new DraftConflictError('The saved workout changed in another tab.');
  };
  const lock = <T>(work: () => Promise<T>): Promise<T> => {
    // Serialize read/check/write and keep autosaves out of the completion transaction.
    if (typeof navigator !== 'undefined' && navigator.locks) {
      return navigator.locks.request('workout:' + profile + ':' + key, work);
    }
    return work();
  };
  return {
    raw,
    current,
    save: (value: string | null) => lock(async () => {
      if (!storage || expected === undefined) throw new Error('Draft storage unavailable');
      check();
      if (value === expected) return;
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      expected = value;
    }),
    finish: (commit: () => Promise<void>) => lock(async () => {
      check();
      await commit();
      // Never report a committed workout as failed because draft cleanup failed.
      try {
        if (storage && expected != null && current()) storage.removeItem(key);
        return true;
      } catch {
        return false;
      }
    }),
  };
}

export type DraftGuard = ReturnType<typeof openDraftGuard>;
