import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkoutProgram } from '../types/index.ts';
import {
  discardWorkoutDraft,
  findActiveWorkoutDraft,
  type StorageLike,
} from './activeWorkoutDraft.ts';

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
