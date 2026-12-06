import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeTombstoneKey,
  mergeBackupPayloads,
  mergeCollectionsByKey,
  pruneSyncTombstones,
} from './syncMerge.ts';
import type { WorkoutProgram } from '../types/index.ts';

describe('syncMerge', () => {
  it('merges entities by newest timestamp and prevents deleted items from resurrecting', () => {
    const p1Old: WorkoutProgram = {
      id: 'p1',
      name: 'Old Name',
      theme: 'emerald',
      status: 'active',
      createdAt: 1000,
      updatedAt: 2000,
      days: [],
    };
    const p1New: WorkoutProgram = { ...p1Old, name: 'Remote Updated', updatedAt: 5000 };
    const p2Deleted: WorkoutProgram = {
      id: 'p2',
      name: 'Deleted Locally',
      theme: 'emerald',
      status: 'paused',
      createdAt: 1000,
      updatedAt: 2000,
      days: [],
    };

    const tombstones = {
      [makeTombstoneKey('programs', 'p2')]: 4000,
    };

    const merged = mergeCollectionsByKey(
      [p1Old],
      [p1New, p2Deleted],
      (p) => p.id,
      (p) => p.updatedAt,
      'programs',
      tombstones,
    );

    assert.equal(merged.length, 1);
    assert.equal(merged[0].name, 'Remote Updated');
  });

  it('prunes tombstones older than 30 days and merges fuel/cardio backup payloads', () => {
    const now = 1_750_000_000_000;
    const pruned = pruneSyncTombstones(
      {
        'sessions:old': now - 35 * 24 * 60 * 60 * 1000,
        'sessions:recent': now - 2 * 24 * 60 * 60 * 1000,
      },
      now,
    );
    assert.equal('sessions:old' in pruned, false);
    assert.equal('sessions:recent' in pruned, true);

    const payload = mergeBackupPayloads(
      {
        dailyFuelLogs: [
          { dateKey: '2026-12-06', date: 1000, waterMl: 500, proteinGrams: 50, calories: 500, creatineTaken: false, updatedAt: 2000 },
        ],
      },
      {
        dailyFuelLogs: [
          { dateKey: '2026-12-06', date: 1000, waterMl: 1500, proteinGrams: 120, calories: 1800, creatineTaken: true, updatedAt: 4000 },
        ],
        cardioLogs: [
          { id: 'c1', date: 3000, activity: 'hiit', durationMinutes: 20, intensity: 'hiit' },
        ],
      },
    );

    assert.equal(payload.dailyFuelLogs?.[0].waterMl, 1500);
    assert.equal(payload.cardioLogs?.length, 1);
  });
});
