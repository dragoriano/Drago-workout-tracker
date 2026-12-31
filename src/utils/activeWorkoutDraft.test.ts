import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkoutProgram } from '../types/index.ts';
import {
  discardWorkoutDraft,
  findActiveWorkoutDraft,
  parseWorkoutDraft,
  serializeWorkoutDraft,
  tagLegacyDraftUnits,
  type StorageLike,
} from './activeWorkoutDraft.ts';
import { exerciseInUnit } from './workoutUnits';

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
});
