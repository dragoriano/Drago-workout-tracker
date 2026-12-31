import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeTombstoneKey,
  mergeBackupPayloads,
  mergeCollectionsByKey,
  pruneSyncTombstones,
} from './syncMerge.ts';
import { getEditTimestamp, stampLocalEdit } from './editTimestamp';
import { rateExerciseTargets, reconcileEditedTargets, restoreWorkoutRatings, workoutVersion } from './coachFeedback';
import { compactSession, withExerciseHistory } from './workoutHistory';
import type { AppSettings, Goal, WorkoutProgram, WorkoutSession } from '../types/index.ts';

function coachedWorkout(weight: number, updatedAt: number): WorkoutSession {
  return {
    id: 'workout', programId: 'program', dayId: 'day', date: 1000, updatedAt,
    duration: 40, totalVolume: weight * 5, PRs: [],
    exercisesSnapshot: [{
      id: 'press', name: 'Press', notes: '', history: [], lastUpdated: 1000, restTimerConfig: 90,
      sets: [{ id: 'first', weight, reps: 5, completed: true, coachTarget: { weight: 90, reps: 5 } }],
    }],
  };
}

function mergeWorkouts(a: WorkoutSession, b: WorkoutSession): WorkoutSession {
  return mergeBackupPayloads({ sessions: [a] }, { sessions: [b] }).sessions![0];
}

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
      (p) => p.updatedAt ?? p.createdAt,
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

  it('uses edit time for backdated sessions and falls back to event and creation dates for older backups', () => {
    const original: WorkoutSession = {
      id: 'session',
      programId: 'program',
      dayId: 'day',
      date: 3000,
      totalVolume: 0,
      PRs: [],
      duration: 0,
      exercisesSnapshot: [],
    };
    const earlierLegacy = { ...original, date: 2000 };
    const backdatedEdit = { ...original, date: 1000, updatedAt: 4000 };
    const goal: Goal = {
      id: 'goal',
      title: 'Squat',
      targetValue: 100,
      currentValue: 0,
      unit: 'kg',
      deadline: null,
      completed: false,
      createdAt: 1000,
    };
    const laterGoal = { ...goal, createdAt: 2000, currentValue: 10 };

    const legacy = mergeBackupPayloads(
      { sessions: [earlierLegacy], goals: [goal] },
      { sessions: [original], goals: [laterGoal] },
    );
    assert.deepEqual(legacy.sessions, [original]);
    assert.deepEqual(legacy.goals, [laterGoal]);

    const edited = { sessions: [backdatedEdit] };
    assert.deepEqual(mergeBackupPayloads(legacy, edited).sessions, [backdatedEdit]);
    assert.deepEqual(mergeBackupPayloads(edited, legacy).sessions, [backdatedEdit]);
  });

  it('keeps an edit to a legacy workout when its event date is ahead of the editing device clock', (t) => {
    t.mock.method(Date, 'now', () => 1_800_000_000_000);
    const legacy: WorkoutSession = {
      id: 'legacy-session',
      programId: 'program',
      dayId: 'day',
      date: 1_900_000_000_000,
      totalVolume: 0,
      PRs: [],
      duration: 0,
      exercisesSnapshot: [],
    };
    const edited = stampLocalEdit({ ...legacy, date: Date.now() }, getEditTimestamp(legacy));
    assert.ok(edited.updatedAt! > legacy.date);
    assert.deepEqual(mergeBackupPayloads({ sessions: [edited] }, { sessions: [legacy] }).sessions, [edited]);
    assert.deepEqual(mergeBackupPayloads({ sessions: [legacy] }, { sessions: [edited] }).sessions, [edited]);
  });

  it('keeps coach targets when syncing compact sessions and rebuilding history', () => {
    const loggedSet = { id: 's1', weight: 20, reps: 8, completed: true, coachTarget: { weight: 22.5, reps: 10 } };
    const exercise = {
      id: 'e1', name: 'Press', sets: [loggedSet], restTimerConfig: 90, lastUpdated: 3000, notes: '',
      history: [{ sessionId: 'older', date: 2000, sets: [] }],
    };
    const session: WorkoutSession = {
      id: 'session', programId: 'program', dayId: 'day', date: 3000, totalVolume: 160,
      PRs: [], duration: 120, exercisesSnapshot: [exercise], weightUnit: 'kg',
    };
    const compacted = compactSession(session);
    const remote = JSON.parse(JSON.stringify({ sessions: [compacted] }));
    const synced = mergeBackupPayloads({}, remote).sessions ?? [];

    assert.deepEqual(synced[0].exercisesSnapshot[0].history, []);
    assert.deepEqual(synced[0].exercisesSnapshot[0].sets, [loggedSet]);
    assert.deepEqual(withExerciseHistory(exercise, synced).history, [{
      sessionId: 'session', date: 3000, weightUnit: 'kg', sets: [loggedSet],
    }]);
  });

  it('merges independent edits, votes and clears without reviving deleted workouts', () => {
    const original = {
      id: 'w', date: 1000, updatedAt: 1100,
      exercisesSnapshot: ['a', 'b'].map(id => ({ id, name: id, sets: [{
        id, weight: 100, reps: 5, completed: true, coachTarget: { weight: 100, reps: 5 },
      }] })),
    } as WorkoutSession;
    const logged = structuredClone(original);
    logged.updatedAt = 1300;
    Object.assign(logged.exercisesSnapshot[0].sets[0], { weight: 110, reps: 6 });
    const rated = rateExerciseTargets(original, 'a', 'helpful');
    const other = rateExerciseTargets(original, 'b', 'too_easy');
    const merge = (a: WorkoutSession, b: WorkoutSession) =>
      mergeBackupPayloads({ sessions: [a] }, { sessions: [b] }).sessions![0];
    const first = merge(logged, rated);
    assert.deepEqual(merge(rated, logged), first);
    assert.equal(workoutVersion(first), 1300);
    assert.deepEqual(first.exercisesSnapshot[0].sets[0], {
      ...logged.exercisesSnapshot[0].sets[0], coachTarget: rated.exercisesSnapshot[0].sets[0].coachTarget,
    });
    const both = merge(other, first);
    assert.deepEqual(merge(first, other), both);
    assert.deepEqual(both.exercisesSnapshot.map(ex => ex.sets[0].coachTarget?.feedback), ['helpful', 'too_easy']);
    const clear = rateExerciseTargets(rated, 'a', undefined);
    const cleared = merge(both, clear);
    assert.deepEqual(merge(clear, both), cleared);
    assert.deepEqual(merge(cleared, rated), cleared);
    assert.deepEqual(cleared.exercisesSnapshot.map(ex => ex.sets[0].coachTarget?.feedback), [undefined, 'too_easy']);
    assert.deepEqual(mergeBackupPayloads({ sessions: [rated] }, { tombstones: { 'sessions:w': 1200 } }).sessions, []);
    assert.deepEqual(mergeBackupPayloads({ sessions: [rated] }, { sessions: [logged], tombstones: { 'sessions:w': 1200 } }).sessions, [logged]);
  });

  it('chooses the same equal-time workout edit regardless of when an independent rating arrives', () => {
    const a = coachedWorkout(100, 2000);
    const b = coachedWorkout(110, 2000);
    const rated = rateExerciseTargets(coachedWorkout(90, 1500), 'press', 'helpful');
    const results = [
      mergeWorkouts(mergeWorkouts(a, rated), b),
      mergeWorkouts(mergeWorkouts(b, rated), a),
      mergeWorkouts(mergeWorkouts(a, b), rated),
    ];
    for (const row of results) {
      assert.deepEqual(row, results[0]);
      assert.equal(row.exercisesSnapshot[0].sets[0].weight, 110);
      assert.equal(row.exercisesSnapshot[0].sets[0].coachTarget?.feedback, 'helpful');
      assert.equal(workoutVersion(row), 2000);
    }
  });

  it('keeps a simultaneous clear when the workout edit hides or deletes the only rated set', () => {
    const base = rateExerciseTargets(coachedWorkout(90, 1500), 'press', 'too_hard');
    const cleared = rateExerciseTargets(base, 'press', undefined);
    for (const removeSet of [false, true]) {
      const edited = structuredClone(base);
      edited.updatedAt = cleared.updatedAt! + 1;
      edited.workoutUpdatedAt = edited.updatedAt;
      const hiddenSet = edited.exercisesSnapshot[0].sets[0];
      hiddenSet.completed = false;
      if (removeSet) edited.exercisesSnapshot[0].sets = [];
      const synced = mergeWorkouts(reconcileEditedTargets(edited), cleared);
      assert.deepEqual(synced.coachRatings?.press, { updatedAt: cleared.updatedAt });
      if (removeSet) {
        synced.exercisesSnapshot[0].sets = [{ ...hiddenSet, id: 'replacement', completed: true }];
      } else {
        synced.exercisesSnapshot[0].sets[0].completed = true;
      }
      assert.deepEqual(reconcileEditedTargets(synced).exercisesSnapshot[0].sets[0].coachTarget, {
        weight: 90, reps: 5, feedbackAt: cleared.updatedAt,
      });
    }
  });

  it('restores old ratings or their absence over stale sync while preserving their original times', () => {
    const base = coachedWorkout(90, 1500);
    const helpful = rateExerciseTargets(base, 'press', 'helpful');
    const cloud = rateExerciseTargets(helpful, 'press', 'too_hard');
    for (const backup of [base, helpful]) {
      const restored = restoreWorkoutRatings(stampLocalEdit(backup, getEditTimestamp(cloud)));
      const synced = mergeWorkouts(restored, cloud);
      assert.deepEqual(synced, mergeWorkouts(cloud, restored));
      const originalTarget = backup.exercisesSnapshot[0].sets[0].coachTarget!;
      const syncedTarget = synced.exercisesSnapshot[0].sets[0].coachTarget!;
      assert.equal(syncedTarget.feedback, originalTarget.feedback);
      assert.equal(syncedTarget.feedbackAt, originalTarget.feedbackAt ?? restored.updatedAt);
      assert.equal(synced.coachRatings?.press.updatedAt, restored.updatedAt);
    }
  });

  it('propagates durable deletions between devices and restores only strictly newer edits', () => {
    const log = {
      id: 'cardio',
      date: 1000,
      activity: 'walk' as const,
      durationMinutes: 20,
      intensity: 'zone2' as const,
    };
    const key = makeTombstoneKey('cardioLogs', log.id);
    const other = makeTombstoneKey('goals', 'other');
    const originalBackup = { cardioLogs: [{ ...log, updatedAt: 2000 }] };
    const cloudBackup = mergeBackupPayloads(
      { tombstones: { [key]: 4000 } },
      { ...originalBackup, tombstones: { [key]: 3500, [other]: 3000 } },
      { [key]: 4500 },
    );
    assert.deepEqual(cloudBackup.tombstones, { [key]: 4500, [other]: 3000 });
    assert.deepEqual(cloudBackup.cardioLogs, []);

    const staleDevice = { cardioLogs: [log] };
    const downloaded = mergeBackupPayloads(staleDevice, cloudBackup);
    assert.deepEqual(downloaded.cardioLogs, []);
    assert.deepEqual(downloaded.tombstones, cloudBackup.tombstones);
    const tiedEdit = { ...log, updatedAt: 4500 };
    assert.deepEqual(mergeBackupPayloads(downloaded, { cardioLogs: [tiedEdit] }).cardioLogs, []);

    const recreated = { ...log, updatedAt: 5000 };
    const restored = mergeBackupPayloads(downloaded, { cardioLogs: [recreated] });
    assert.deepEqual(restored.cardioLogs, [recreated]);
    assert.deepEqual(restored.tombstones, cloudBackup.tombstones);
    assert.deepEqual(mergeBackupPayloads(staleDevice, restored).cardioLogs, [recreated]);
  });

  it('resolves equal edit times consistently regardless of merge direction and JSON property order', () => {
    const other: WorkoutProgram = {
      name: 'Alpha',
      id: 'program',
      theme: 'emerald',
      status: 'active',
      createdAt: 1000,
      updatedAt: 2000,
      days: [],
    };
    const { id, ...details } = other;
    const winner = { id, ...details, name: 'Zulu' };
    const first = { programs: [other] };
    const second = { programs: [winner] };

    assert.deepEqual(mergeBackupPayloads(first, second).programs, [winner]);
    assert.deepEqual(mergeBackupPayloads(second, first).programs, [winner]);
  });

  it('picks the newest settings on both devices and resolves unstamped settings consistently', () => {
    const legacy: AppSettings = {
      theme: 'system',
      themeColor: 'emerald',
      smartSuggestions: true,
      overloadWarnings: true,
      autoDeload: false,
      soundEnabled: true,
      voiceCountdownEnabled: false,
      syncEnabled: true,
    };
    const older: AppSettings = { ...legacy, theme: 'light', updatedAt: 2000 };
    const newer: AppSettings = { ...legacy, theme: 'dark', updatedAt: 3000 };
    assert.deepEqual(mergeBackupPayloads({ settings: legacy }, { settings: newer }).settings, newer);
    assert.deepEqual(mergeBackupPayloads({ settings: older }, { settings: newer }).settings, newer);
    assert.deepEqual(mergeBackupPayloads({ settings: newer }, { settings: older }).settings, newer);

    const otherLegacy: AppSettings = { ...legacy, theme: 'light' };
    assert.deepEqual(
      mergeBackupPayloads({ settings: legacy }, { settings: otherLegacy }).settings,
      mergeBackupPayloads({ settings: otherLegacy }, { settings: legacy }).settings,
    );
  });
});
