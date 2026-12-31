import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkoutProgram } from '../types/index.ts';
import {
  discardWorkoutDraft,
  findActiveWorkoutDraft,
  findRecoveredWorkoutKey,
  parseWorkoutDraft,
  recoverWorkoutDraft,
  serializeWorkoutDraft,
  tagLegacyDraftUnits,
  type StorageLike,
} from './activeWorkoutDraft.ts';
import { exerciseInUnit } from './workoutUnits';
import { DraftConflictError, openDraftGuard } from './draftGuard';

describe('draft revisions', () => {
  it('refuses stale edits, deletion and duplicate finish with the same start time', async () => {
    const storage = createMemoryStorage({ draft: '{"startTime":1,"sets":1}' });
    const a = openDraftGuard(storage, 'draft', 'local');
    const b = openDraftGuard(storage, 'draft', 'local');
    const next = '{"startTime":1,"sets":2}';
    await b.save(next);
    assert.equal(a.current(), false);
    await assert.rejects(a.save(null), DraftConflictError);
    await assert.rejects(a.save(a.raw!), DraftConflictError);
    let commits = 0;
    const commit = async () => { commits++; };
    await assert.rejects(a.finish(commit), DraftConflictError);
    assert.equal(storage.getItem('draft'), next);
    const c = openDraftGuard(storage, 'draft', 'local');
    await b.finish(commit);
    await assert.rejects(c.finish(commit), DraftConflictError);
    assert.equal(commits, 1);
    assert.equal(storage.getItem('draft'), null);
  });

  it('keeps a failed save retryable and preserves a newer draft during cleanup', async () => {
    const storage = createMemoryStorage({ draft: 'unchanged' });
    const guard = openDraftGuard(storage, 'draft', 'local');
    await assert.rejects(guard.finish(async () => { throw new Error('abort'); }), /abort/);
    assert.equal(guard.current(), true);
    await guard.finish(async () => storage.setItem('draft', 'another draft'));
    assert.equal(storage.getItem('draft'), 'another draft');
  });

  it('lets an in-memory workout finish when draft storage is unavailable', async () => {
    const guard = openDraftGuard(undefined, 'draft', 'local');
    await assert.rejects(guard.save('test'), /unavailable/);
    let finished = false;
    await guard.finish(async () => { finished = true; });
    assert.equal(finished, true);
  });
});

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };
}

describe('activeWorkoutDraft', () => {
  it('records the original unit of untagged drafts only once', () => {
    const draft = { startTime: Date.now(), exercises: [{ name: 'Row', sets: [] }] };
    const key = 'dragoriano_session_freestyle';
    const storage = createMemoryStorage({ [key]: JSON.stringify(draft) });
    tagLegacyDraftUnits(storage, 'lbs');
    tagLegacyDraftUnits(storage, 'kg');
    assert.equal(parseWorkoutDraft(storage.getItem(key))?.weightUnit, 'lbs');
  });

  it('keeps logged sets, title, start time and pending reviews without duplicating history', () => {
    const startTime = 1_700_000_000_000;
    const sets = [{ id: 's1', weight: 38, reps: 8, completed: true, rpe: 8 }];
    const raw = serializeWorkoutDraft({
      startTime,
      workoutName: 'Morning workout',
      adjustmentHandled: true,
      routeKey: 'route1',
      pendingReviewIds: ['clip1'],
      exercises: [{
        id: 'e1', name: 'Press', sets, restTimerConfig: 90, lastUpdated: startTime,
        notes: 'Pause', history: [{ sessionId: 'old', date: startTime - 1, sets }],
      }],
    });
    assert.equal('history' in JSON.parse(raw).exercises[0], false);
    const restored = parseWorkoutDraft(raw, startTime + 30_000);
    assert.equal(restored?.startTime, startTime);
    assert.equal(restored?.workoutName, 'Morning workout');
    assert.equal(restored?.adjustmentHandled, true);
    assert.equal(restored?.routeKey, 'route1');
    assert.deepEqual(restored?.pendingReviewIds, ['clip1']);
    assert.deepEqual(restored?.exercises[0].sets, sets);
    assert.equal(restored?.exercises[0].notes, 'Pause');
  });

  it('preserves the original coach target and converts it when resuming in a different unit', () => {
    const startTime = 1_700_000_000_000;
    const loggedSet = { id: 's1', weight: 20, reps: 8, completed: true, coachTarget: { weight: 22.5, reps: 10 } };
    const raw = serializeWorkoutDraft({
      startTime,
      weightUnit: 'kg',
      exercises: [{ id: 'e1', name: 'Press', sets: [loggedSet], restTimerConfig: 90, lastUpdated: startTime, notes: '' }],
    });
    const draft = parseWorkoutDraft(raw, startTime + 30_000);
    assert.ok(draft?.weightUnit);
    const exercise = { ...draft.exercises[0], history: [] };
    const resumed = exerciseInUnit(exercise, draft.weightUnit, 'lbs');

    assert.deepEqual(exercise.sets, [loggedSet]);
    assert.deepEqual(resumed.sets, [{ ...loggedSet, weight: 44.09, coachTarget: { weight: 49.6, reps: 10 } }]);
  });

  it('supports legacy drafts and applies the same expiration rules on Home and resume', () => {
    const now = 1_700_000_000_000;
    const legacy = JSON.stringify({
      startTime: now, exercises: [{ id: 'e1', name: 'Bench Press', sets: [], history: [] }],
    });
    const storage = createMemoryStorage({ dragoriano_session_freestyle: legacy });
    const expiry = now + 16 * 60 * 60 * 1000;
    assert.deepEqual(parseWorkoutDraft(legacy, expiry)?.pendingReviewIds, []);
    assert.equal(findActiveWorkoutDraft(storage, [], expiry)?.route, '/quick-workout');
    assert.equal(parseWorkoutDraft(legacy, expiry + 1), null);
    assert.equal(findActiveWorkoutDraft(storage, [], expiry + 1), null);
    assert.equal(parseWorkoutDraft(legacy, now - 61_000), null);
  });

  it('ignores malformed drafts before rendering exercise cards', () => {
    const now = Date.now();
    for (const raw of [null, '{', 'null', JSON.stringify({ startTime: now, exercises: [null] }),
      JSON.stringify({ startTime: now, exercises: [{ name: 'Squat', sets: [null] }] })]) {
      assert.equal(parseWorkoutDraft(raw, now), null);
    }
  });

  it('detects the most recent non-stale draft and resolves program day routes', () => {
    const now = 1_700_000_000_000;
    const programs: WorkoutProgram[] = [
      {
        id: 'prog_1',
        name: 'Push Pull Legs',
        theme: 'emerald',
        status: 'active',
        createdAt: now,
        updatedAt: now,
        days: [
          {
            id: 'day_a',
            name: 'Push A',
            order: 0,
            exercises: [],
          },
        ],
      },
    ];

    const storage = createMemoryStorage({
      dragoriano_session_prog_1_day_a: JSON.stringify({
        startTime: now - 12 * 60_000,
        exercises: [
          {
            id: 'e1',
            name: 'Bench Press',
            sets: [
              { id: 's1', weight: 80, reps: 8, completed: true },
              { id: 's2', weight: 80, reps: 8, completed: false },
            ],
          },
        ],
      }),
      dragoriano_session_stale: JSON.stringify({
        startTime: now - 20 * 60 * 60 * 1000,
        exercises: [{ id: 'e2', name: 'Squat', sets: [] }],
      }),
    });

    const draft = findActiveWorkoutDraft(storage, programs, now);
    assert.ok(draft);
    assert.equal(draft.route, '/workout/prog_1/day_a');
    assert.equal(draft.title, 'Push A');
    assert.equal(draft.completedSets, 1);
    assert.equal(draft.totalSets, 2);
    assert.equal(draft.elapsedMinutes, 12);

    const raw = discardWorkoutDraft(storage, draft.cacheKey);
    assert.ok(raw);
    assert.equal(findActiveWorkoutDraft(storage, programs, now), null);
  });

  it('offers recovery for a deleted program or removed day without changing either draft', () => {
    const now = 1_700_000_000_000;
    const program: WorkoutProgram = {
      id: 'original_program', name: 'Original Program', theme: 'emerald', status: 'active',
      createdAt: now, updatedAt: now, days: [],
    };
    const sourceKey = 'dragoriano_session_original_program_removed_day';
    const freestyleKey = 'dragoriano_session_freestyle';
    const draft = {
      startTime: now - 120_000, weightUnit: 'lbs', workoutName: 'Training Day',
      adjustmentHandled: true, pendingReviewIds: ['clip1'],
      exercises: [{
        id: 'e1', name: 'Squat', notes: 'Pause', restTimerConfig: 90, lastUpdated: now,
        sets: [
          { id: 's1', weight: 135, reps: 8, completed: true },
          { id: 's2', weight: 140, reps: 8, completed: false },
        ],
      }],
    } as const;
    const sourceRaw = JSON.stringify(draft);
    const freestyleRaw = JSON.stringify({ ...draft, startTime: now - 180_000, workoutName: 'Other workout' });
    const storage = createMemoryStorage({ [sourceKey]: sourceRaw, [freestyleKey]: freestyleRaw });

    for (const programs of [[], [program]]) {
      const orphan = findActiveWorkoutDraft(storage, programs, now);
      assert.ok(orphan);
      assert.equal(orphan.cacheKey, sourceKey);
      assert.equal(orphan.route, null);
      assert.equal(orphan.title, 'Training Day');
      assert.equal(orphan.completedSets, 1);
      assert.equal(orphan.totalSets, 2);
      assert.equal(orphan.elapsedMinutes, 2);
      assert.equal(storage.getItem(sourceKey), sourceRaw);
      assert.equal(storage.getItem(freestyleKey), freestyleRaw);
    }

    const route = recoverWorkoutDraft(storage, { cacheKey: sourceKey, startTime: draft.startTime }, [program], now);
    assert.ok(route);
    const url = new URL(route, 'https://tracker.test');
    assert.equal(url.pathname, '/quick-workout');
    const recoveryId = url.searchParams.get('recovered');
    assert.ok(recoveryId);
    const recoveredKey = findRecoveredWorkoutKey(storage, recoveryId, now);
    assert.ok(recoveredKey);
    assert.deepEqual(parseWorkoutDraft(storage.getItem(recoveredKey), now), parseWorkoutDraft(sourceRaw, now));
    assert.equal(storage.getItem(sourceKey), null);
    assert.equal(storage.getItem(freestyleKey), freestyleRaw);
    const restoredProgram = { ...program, days: [{ id: 'removed_day', name: 'Restored', exercises: [], order: 0 }] };
    assert.equal(findActiveWorkoutDraft(storage, [restoredProgram], now)?.route, route);

    discardWorkoutDraft(storage, recoveredKey);
    assert.equal(findRecoveredWorkoutKey(storage, recoveryId, now), null);
    assert.equal(findActiveWorkoutDraft(storage, [program], now)?.cacheKey, freestyleKey);
  });

  it('keeps the original when recovery cannot write or the draft has been replaced', () => {
    const now = 1_700_000_000_000;
    const key = 'dragoriano_session_some_removed_day';
    const raw = JSON.stringify({ startTime: now, exercises: [{ name: 'Squat', sets: [] }] });
    const storage = createMemoryStorage({ [key]: raw });
    const failing = { ...storage, setItem: () => { throw new Error('Storage full'); } };

    assert.throws(() => recoverWorkoutDraft(failing, { cacheKey: key, startTime: now }, [], now), /Storage full/);
    assert.equal(storage.getItem(key), raw);
    assert.equal(recoverWorkoutDraft(storage, { cacheKey: key, startTime: now - 1 }, [], now), null);
    assert.equal(storage.length, 1);
  });

  it('can retry a recovery interrupted after the standalone copy was written', () => {
    const now = 1_700_000_000_000;
    const key = 'dragoriano_session_some_removed_day';
    const raw = JSON.stringify({ startTime: now, exercises: [{ name: 'Squat', sets: [] }] });
    const storage = createMemoryStorage({ [key]: raw });
    const source = { cacheKey: key, startTime: now };
    const failing = { ...storage, removeItem: () => { throw new Error('Draft could not be removed'); } };

    assert.throws(() => recoverWorkoutDraft(failing, source, [], now), /Draft could not be removed/);
    assert.equal(storage.getItem(key), raw);
    const resumed = findActiveWorkoutDraft(storage, [], now);
    assert.ok(resumed?.route);

    assert.equal(recoverWorkoutDraft(storage, source, [], now), resumed.route);
    assert.equal(storage.getItem(key), null);
    assert.equal(storage.length, 1);
  });
});
