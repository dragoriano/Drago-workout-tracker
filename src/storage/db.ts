import { openDB, DBSchema, IDBPDatabase, IDBPObjectStore } from 'idb';
import {
  Analytics,
  AppSettings,
  CardioLog,
  CoachFeedback,
  CustomExercise,
  DailyFuelLog,
  FormReview,
  Goal,
  Measurement,
  ProgressPhoto,
  ReadinessCheckin,
  WorkoutProgram,
  WorkoutSession,
} from '../types';
import { getEditTimestamp, nextEditTimestamp, stampLocalEdit } from '../utils/editTimestamp';
import { mergeWorkoutRatings, rateExerciseTargets, reconcileEditedTargets, workoutVersion } from '../utils/coachFeedback';
import {
  makeTombstoneKey,
  mergeBackupPayloads,
  type SyncBackupPayload,
  type SyncStoreName,
  type SyncTombstoneMap,
} from '../utils/syncMerge';
import { getDatabaseName } from './accountScope';
import { parseWeightUnit, programInUnit } from '../utils/workoutUnits';
import { compactSession } from '../utils/workoutHistory';
import { restoreLegacyGeneratedHold } from '../utils/programPrescription';

export class SessionConflictError extends Error {}

interface WorkoutDB extends DBSchema {
  programs: {
    key: string;
    value: WorkoutProgram;
  };
  sessions: {
    key: string;
    value: WorkoutSession;
    indexes: {
      'by-date': number;
      'by-program': string;
    };
  };
  analytics: {
    key: string;
    value: Analytics;
  };
  settings: {
    key: string;
    value: AppSettings;
  };
  goals: {
    key: string;
    value: Goal;
  };
  measurements: {
    key: string;
    value: Measurement;
    indexes: {
      'by-type': string;
    };
  };
  customExercises: {
    key: string;
    value: CustomExercise;
  };
  readinessCheckins: {
    key: string;
    value: ReadinessCheckin;
    indexes: {
      'by-date': number;
    };
  };
  progressPhotos: {
    key: string;
    value: ProgressPhoto;
    indexes: {
      'by-date': number;
    };
  };
  formReviews: {
    key: string;
    value: FormReview;
    indexes: {
      'by-date': number;
      'by-session': string;
      'by-exercise': string;
    };
  };
  dailyFuelLogs: {
    key: string;
    value: DailyFuelLog;
    indexes: {
      'by-date': number;
    };
  };
  cardioLogs: {
    key: string;
    value: CardioLog;
    indexes: {
      'by-date': number;
    };
  };
  syncMetadata: {
    key: string;
    value: SyncTombstoneMap;
  };
}

const DB_VERSION = 10;
export const TOMBSTONES_KEY = 'tombstones';
const SYNC_STORES = [
  'programs',
  'sessions',
  'goals',
  'measurements',
  'customExercises',
  'readinessCheckins',
  'dailyFuelLogs',
  'cardioLogs',
  'settings',
  'analytics',
  'syncMetadata',
] as const;
export const MAX_STORED_FORM_VIDEO_CLIPS = 15;

export function getVideoClipIdsToPrune(
  reviews: Pick<FormReview, 'id' | 'date' | 'videoBlob'>[],
  maxClips = MAX_STORED_FORM_VIDEO_CLIPS,
): string[] {
  const withVideo = reviews
    .filter((r) => Boolean(r.videoBlob))
    .sort((a, b) => b.date - a.date);
  if (withVideo.length <= maxClips) return [];
  return withVideo.slice(maxClips).map((r) => r.id);
}

let dbPromise: Promise<IDBPDatabase<WorkoutDB>> | undefined;

export const initDB = () => {
  if (!dbPromise) {
    const opening = openDB<WorkoutDB>(getDatabaseName(), DB_VERSION, {
      terminated() {
        if (dbPromise === opening) dbPromise = undefined;
      },
      upgrade(db, oldVersion, _newVersion, transaction) {
        // Version 1-3 migrations
        if (!db.objectStoreNames.contains('programs')) {
          db.createObjectStore('programs', { keyPath: 'id' });
        }
        
        if (!db.objectStoreNames.contains('sessions')) {
          const sessionStore = db.createObjectStore('sessions', { keyPath: 'id' });
          sessionStore.createIndex('by-date', 'date');
          sessionStore.createIndex('by-program', 'programId');
        } else if (oldVersion < 3) {
          // Add missing indexes to existing sessions store if needed
          const sessionStore = transaction.objectStore('sessions');
          if (!sessionStore.indexNames.contains('by-date')) {
            sessionStore.createIndex('by-date', 'date');
          }
          if (!sessionStore.indexNames.contains('by-program')) {
            sessionStore.createIndex('by-program', 'programId');
          }
        }

        if (!db.objectStoreNames.contains('analytics')) {
          db.createObjectStore('analytics');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
        if (!db.objectStoreNames.contains('goals')) {
          db.createObjectStore('goals', { keyPath: 'id' });
        }
        
        if (!db.objectStoreNames.contains('measurements')) {
          const mStore = db.createObjectStore('measurements', { keyPath: 'id' });
          mStore.createIndex('by-type', 'type');
        } else if (oldVersion < 3) {
          const mStore = transaction.objectStore('measurements');
          if (!mStore.indexNames.contains('by-type')) {
            mStore.createIndex('by-type', 'type');
          }
        }

        if (!db.objectStoreNames.contains('customExercises')) {
          db.createObjectStore('customExercises', { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains('readinessCheckins')) {
          const rStore = db.createObjectStore('readinessCheckins', { keyPath: 'id' });
          rStore.createIndex('by-date', 'date');
        }

        if (!db.objectStoreNames.contains('progressPhotos')) {
          const pStore = db.createObjectStore('progressPhotos', { keyPath: 'id' });
          pStore.createIndex('by-date', 'date');
        }

        if (!db.objectStoreNames.contains('formReviews')) {
          const fStore = db.createObjectStore('formReviews', { keyPath: 'id' });
          fStore.createIndex('by-date', 'date');
          fStore.createIndex('by-session', 'sessionId');
          fStore.createIndex('by-exercise', 'exerciseId');
        }

        if (!db.objectStoreNames.contains('dailyFuelLogs')) {
          const fuelStore = db.createObjectStore('dailyFuelLogs', { keyPath: 'dateKey' });
          fuelStore.createIndex('by-date', 'date');
        }

        if (!db.objectStoreNames.contains('cardioLogs')) {
          const cardioStore = db.createObjectStore('cardioLogs', { keyPath: 'id' });
          cardioStore.createIndex('by-date', 'date');
        }

        if (!db.objectStoreNames.contains('syncMetadata')) {
          db.createObjectStore('syncMetadata');
        }

        if (oldVersion > 0 && oldVersion < 10) {
          // Preserve edit timestamps and set data. Use one cursor pass for either upgrade.
          void (async () => {
            const unit = parseWeightUnit((await transaction.objectStore('settings').get('user'))?.weightUnit) ?? 'kg';
            if (oldVersion < 9) {
              let program = await transaction.objectStore('programs').openCursor();
              while (program) {
                if (!program.value.weightUnit) await program.update({ ...program.value, weightUnit: unit });
                program = await program.continue();
              }
            }
            let cursor = await transaction.objectStore('sessions').openCursor();
            while (cursor) {
              const row = cursor.value;
              const compact = compactSession(row);
              if (!row.weightUnit || compact !== row) {
                await cursor.update({ ...compact, weightUnit: row.weightUnit ?? unit });
              }
              cursor = await cursor.continue();
            }
          })().catch(() => {
            try { transaction.abort(); } catch { /* already aborted by IndexedDB */ }
          });
        }
      },
    });
    dbPromise = opening;
    void opening.catch(() => {
      if (dbPromise === opening) dbPromise = undefined;
    });
  }
  return dbPromise;
};

// Safe closing function for reloads/resets
export const closeDB = async () => {
  if (dbPromise) {
    const opening = dbPromise;
    const database = await opening;
    database.close();
    if (dbPromise === opening) dbPromise = undefined;
  }
};

export const db = {
  async mergeCloudBackup(
    remote: SyncBackupPayload | null,
    legacyTombstones?: SyncTombstoneMap,
  ): Promise<SyncBackupPayload> {
    const database = await initDB();
    const tx = database.transaction(SYNC_STORES, 'readwrite');

    return commitTransaction(tx, async () => {
      const programs = tx.objectStore('programs');
      const sessions = tx.objectStore('sessions');
      const goals = tx.objectStore('goals');
      const measurements = tx.objectStore('measurements');
      const exercises = tx.objectStore('customExercises');
      const checkins = tx.objectStore('readinessCheckins');
      const fuel = tx.objectStore('dailyFuelLogs');
      const cardio = tx.objectStore('cardioLogs');
      const settings = tx.objectStore('settings');
      const analytics = tx.objectStore('analytics');
      const metadata = tx.objectStore('syncMetadata');
      const [
        localPrograms,
        localSessions,
        localGoals,
        localMeasurements,
        localExercises,
        localCheckins,
        localFuel,
        localCardio,
        localSettings,
        localAnalytics,
        tombstones,
      ] = await Promise.all([
        programs.getAll().then((records) => records.map(normalizeProgram)),
        sessions.getAll().then((records) => records.map(normalizeSession)),
        goals.getAll(),
        measurements.getAll(),
        exercises.getAll(),
        checkins.getAll(),
        fuel.getAll(),
        cardio.getAll(),
        settings.get('user'),
        analytics.get('main'),
        metadata.get(TOMBSTONES_KEY),
      ]);

      const remoteUnit = parseWeightUnit(remote?.settings?.weightUnit) ?? 'kg';
      const merged = mergeBackupPayloads({
        programs: localPrograms,
        sessions: localSessions,
        goals: localGoals,
        measurements: localMeasurements,
        customExercises: localExercises,
        readinessCheckins: localCheckins,
        dailyFuelLogs: localFuel,
        cardioLogs: localCardio,
        settings: localSettings,
        analytics: localAnalytics,
        tombstones,
      }, remote && {
        ...remote,
        programs: remote.programs?.map(p => p.weightUnit ? p : { ...p, weightUnit: remoteUnit }),
        sessions: remote.sessions?.map(s => compactSession(s.weightUnit ? s : { ...s, weightUnit: remoteUnit })),
      }, legacyTombstones);

      await metadata.put(merged.tombstones ?? {}, TOMBSTONES_KEY);
      if (merged.settings && merged.settings !== localSettings) {
        await settings.put(merged.settings, 'user');
      }
      if (merged.analytics && merged.analytics !== localAnalytics) {
        await analytics.put(merged.analytics, 'main');
      }
      await Promise.all([
        reconcileRecords(programs, localPrograms, merged.programs, (record) => record.id, normalizeProgram),
        reconcileRecords(sessions, localSessions, merged.sessions, (record) => record.id, normalizeSession),
        reconcileRecords(goals, localGoals, merged.goals, (record) => record.id),
        reconcileRecords(measurements, localMeasurements, merged.measurements, (record) => record.id),
        reconcileRecords(exercises, localExercises, merged.customExercises, (record) => record.id),
        reconcileRecords(checkins, localCheckins, merged.readinessCheckins, (record) => record.id),
        reconcileRecords(fuel, localFuel, merged.dailyFuelLogs, (record) => record.dateKey),
        reconcileRecords(cardio, localCardio, merged.cardioLogs, (record) => record.id),
      ]);
      return merged;
    });
  },
  async getPrograms() {
    const db = await initDB();
    const programs = await db.getAll('programs');
    return programs.map(normalizeProgram);
  },
  async getProgram(id: string) {
    const db = await initDB();
    const program = await db.get('programs', id);
    return program ? normalizeProgram(program) : undefined;
  },
  async saveProgram(program: WorkoutProgram) {
    const normalized = normalizeProgram(program);
    const db = await initDB();
    await db.put('programs', normalized);
    return normalized;
  },
  async deleteProgram(id: string) {
    await deleteSyncRecord('programs', id);
  },
  
  async getSessions() {
    const db = await initDB();
    const sessions = await db.getAll('sessions');
    return sessions.map(normalizeSession);
  },
  async getSession(id: string) {
    const db = await initDB();
    const session = await db.get('sessions', id);
    return session ? normalizeSession(session) : undefined;
  },
  async saveSession(session: WorkoutSession) {
    const normalized = normalizeSession(session);
    const db = await initDB();
    await db.put('sessions', normalized);
    return normalized;
  },
  async editSession(session: WorkoutSession, original: WorkoutSession) {
    const database = await initDB();
    const tx = database.transaction('sessions', 'readwrite');
    return commitTransaction(tx, async () => {
      const current = await tx.store.get(session.id);
      if (!current || current.id !== original.id || workoutVersion(current) !== workoutVersion(original)) {
        throw new SessionConflictError('This workout changed. Review the latest version before editing it again.');
      }
      const merged = mergeWorkoutRatings(normalizeSession(session), current);
      const { workoutUpdatedAt, ...edited } = reconcileEditedTargets(merged, current);
      const updated = stampLocalEdit(edited, getEditTimestamp(current));
      await tx.store.put(updated);
      return updated;
    });
  },
  async rateCoachTarget(
    sessionId: string,
    exerciseId: string,
    feedback: CoachFeedback | undefined,
    expectedUpdatedAt: number | undefined,
  ): Promise<WorkoutSession> {
    const database = await initDB();
    const tx = database.transaction('sessions', 'readwrite');
    return commitTransaction(tx, async () => {
      const current = await tx.store.get(sessionId);
      if (!current || current.updatedAt !== expectedUpdatedAt) {
        throw new SessionConflictError('This workout changed. Review the latest sets and rate again.');
      }
      const updated = rateExerciseTargets(normalizeSession(current), exerciseId, feedback);
      await tx.store.put(updated);
      return updated;
    });
  },
  async finishWorkout(session: WorkoutSession, program: WorkoutProgram | undefined, reviewIds: string[], expectedVersion?: number) {
    const normalizedSession = normalizeSession(session);
    const database = await initDB();
    const tx = database.transaction(['sessions', 'programs', 'formReviews'], 'readwrite');
    const done = tx.done;
    // Keep the transaction rejection handled while awaiting individual requests.
    void done.catch(() => undefined);

    try {
      // An already-finished draft must never overwrite its recorded session.
      await tx.objectStore('sessions').add(normalizedSession);
      let savedProgram: WorkoutProgram | undefined;
      if (program) {
        const programs = tx.objectStore('programs');
        if (program.id !== session.programId) {
          // A freestyle workout explicitly saved as a new program.
          savedProgram = normalizeProgram(program);
          await programs.add(savedProgram);
        } else {
          // The session is still valid if another tab edited or deleted the plan.
          // Only update the workout template on the version we opened.
          const current = await programs.get(program.id);
          savedProgram = current && normalizeProgram(current);
          const completed = program.days.find(d => d.id === session.dayId);
          if (savedProgram && expectedVersion !== undefined && savedProgram.updatedAt === expectedVersion &&
              completed && savedProgram.days.some(d => d.id === completed.id)) {
            const latest = programInUnit(savedProgram, program.weightUnit ?? savedProgram.weightUnit ?? 'kg');
            savedProgram = normalizeProgram({
              ...latest, updatedAt: program.updatedAt,
              days: latest.days.map(d => d.id === completed.id ? { ...d, exercises: completed.exercises } : d),
            });
            await programs.put(savedProgram);
          }
        }
      }
      const assignedReviewIds = await assignReviews(tx.objectStore('formReviews'), reviewIds, session.id);
      await done;
      return { session: normalizedSession, program: savedProgram, assignedReviewIds };
    } catch (error) {
      // A synchronous request error leaves the transaction active.
      try {
        tx.abort();
      } catch {
        // IndexedDB may have already aborted it.
      }
      await done.catch(() => undefined);
      throw error;
    }
  },
  async deleteSession(id: string) {
    await deleteSyncRecord('sessions', id);
  },

  async getAnalytics() {
    const db = await initDB();
    return db.get('analytics', 'main');
  },
  async saveAnalytics(analytics: Analytics) {
    const db = await initDB();
    await db.put('analytics', analytics, 'main');
  },

  async getSettings() {
    const db = await initDB();
    return db.get('settings', 'user');
  },
  async saveSettings(settings: AppSettings) {
    const db = await initDB();
    await db.put('settings', settings, 'user');
  },

  async getGoals() {
    const db = await initDB();
    return db.getAll('goals');
  },
  async saveGoal(goal: Goal) {
    const db = await initDB();
    await db.put('goals', goal);
  },
  async saveAutoGoalProgress(goal: Goal): Promise<Goal | undefined> {
    const database = await initDB();
    const tx = database.transaction('goals', 'readwrite');
    return commitTransaction(tx, async () => {
      const current = await tx.store.get(goal.id);
      if (!current || current.updatedAt !== goal.updatedAt || current.createdAt !== goal.createdAt) return undefined;
      if (current.unit !== goal.unit) return undefined;
      const updated = {
        ...current,
        currentValue: goal.currentValue,
        completed: current.completed || goal.completed,
      };
      await tx.store.put(updated);
      return updated;
    });
  },
  async deleteGoal(id: string) {
    await deleteSyncRecord('goals', id);
  },

  async getMeasurements() {
    const db = await initDB();
    return db.getAll('measurements');
  },
  async saveMeasurement(measurement: Measurement) {
    const db = await initDB();
    await db.put('measurements', measurement);
  },
  async deleteMeasurement(id: string) {
    await deleteSyncRecord('measurements', id);
  },

  async getCustomExercises() {
    const db = await initDB();
    return db.getAll('customExercises');
  },
  async saveCustomExercise(exercise: CustomExercise) {
    const db = await initDB();
    await db.put('customExercises', exercise);
  },
  async deleteCustomExercise(id: string) {
    await deleteSyncRecord('customExercises', id);
  },

  async getReadinessCheckins() {
    const db = await initDB();
    return db.getAll('readinessCheckins');
  },
  async saveReadinessCheckin(checkin: ReadinessCheckin) {
    const db = await initDB();
    await db.put('readinessCheckins', checkin);
  },
  async deleteReadinessCheckin(id: string) {
    await deleteSyncRecord('readinessCheckins', id);
  },

  async getProgressPhotos() {
    const db = await initDB();
    const photos = await db.getAll('progressPhotos');
    return photos.sort((a, b) => b.date - a.date);
  },
  async saveProgressPhoto(photo: ProgressPhoto) {
    const db = await initDB();
    await db.put('progressPhotos', photo);
  },
  async deleteProgressPhoto(id: string) {
    const db = await initDB();
    await db.delete('progressPhotos', id);
  },

  async getFormReviews(): Promise<FormReview[]> {
    const db = await initDB();
    const list = await db.getAll('formReviews');
    return list.sort((a, b) => b.date - a.date);
  },
  async getFormReview(id: string): Promise<FormReview | undefined> {
    const db = await initDB();
    return db.get('formReviews', id);
  },
  async getFormReviewsBySession(sessionId: string, linkedReviewIds: string[] = []): Promise<FormReview[]> {
    const db = await initDB();
    const tx = db.transaction('formReviews');
    return commitTransaction(tx, async () => {
      const list = await tx.store.index('by-session').getAll(sessionId);
      const found = new Set(list.map((review) => review.id));
      const missingIds = [...new Set(linkedReviewIds)].filter((id) => !found.has(id));
      // Legacy sessions can still reference a review through a saved set.
      const linked = await Promise.all(missingIds.map((id) => tx.store.get(id)));
      for (const review of linked) {
        if (review) list.push(review);
      }
      return list.sort((a, b) => b.date - a.date);
    });
  },
  async getFormReviewStorageStats() {
    const db = await initDB();
    const tx = db.transaction('formReviews');
    return commitTransaction(tx, async () => {
      const stats = { reviewCount: 0, clipCount: 0, totalBytes: 0 };
      for (let cursor = await tx.store.openCursor(); cursor; cursor = await cursor.continue()) {
        const { videoBlob, videoSizeBytes } = cursor.value;
        stats.reviewCount++;
        if (videoBlob) {
          stats.clipCount++;
          stats.totalBytes += videoSizeBytes ?? videoBlob.size;
        }
      }
      return stats;
    });
  },
  async saveFormReview(review: FormReview): Promise<string[]> {
    const db = await initDB();
    const tx = db.transaction('formReviews', 'readwrite');
    return commitTransaction(tx, async () => {
      await tx.store.put(review);
      const clips: Pick<FormReview, 'id' | 'date' | 'videoBlob'>[] = [];
      for (let cursor = await tx.store.openCursor(); cursor; cursor = await cursor.continue()) {
        const { id, date, videoBlob } = cursor.value;
        if (videoBlob) clips.push({ id, date, videoBlob });
      }
      const toPrune = getVideoClipIdsToPrune(clips);
      for (const pruneId of toPrune) {
        const existing = await tx.store.get(pruneId);
        if (existing) await tx.store.put(stripFormVideo(existing));
      }
      return toPrune;
    });
  },
  async assignFormReviewsToSession(reviewIds: string[], sessionId: string) {
    if (reviewIds.length === 0) return;
    const db = await initDB();
    const tx = db.transaction('formReviews', 'readwrite');
    await assignReviews(tx.store, reviewIds, sessionId);
    await tx.done;
  },
  async clearAllFormVideoClips(): Promise<number> {
    const db = await initDB();
    const tx = db.transaction('formReviews', 'readwrite');
    return commitTransaction(tx, async () => {
      let cleared = 0;
      for (let cursor = await tx.store.openCursor(); cursor; cursor = await cursor.continue()) {
        const review = cursor.value;
        if (review.videoBlob) {
          await cursor.update(stripFormVideo(review));
          cleared++;
        }
      }
      return cleared;
    });
  },
  async deleteFormReview(id: string) {
    const db = await initDB();
    await db.delete('formReviews', id);
  },

  async getDailyFuelLogs(): Promise<DailyFuelLog[]> {
    const db = await initDB();
    const list = await db.getAll('dailyFuelLogs');
    return list.sort((a, b) => b.date - a.date);
  },
  async saveDailyFuelLog(log: DailyFuelLog) {
    const database = await initDB();
    const tx = database.transaction(['dailyFuelLogs', 'syncMetadata'], 'readwrite');
    return commitTransaction(tx, async () => {
      const fuel = tx.objectStore('dailyFuelLogs');
      const [current, tombstones] = await Promise.all([
        fuel.get(log.dateKey),
        tx.objectStore('syncMetadata').get(TOMBSTONES_KEY),
      ]);
      // Logging the same date after a deletion must advance even a timestamp received from another device.
      const deletedAt = tombstones?.[makeTombstoneKey('dailyFuelLogs', log.dateKey)] ?? 0;
      const previous = Math.max(getEditTimestamp(current), deletedAt);
      const saved = previous > 0 && getEditTimestamp(log) <= previous
        ? { ...log, updatedAt: nextEditTimestamp(previous) }
        : log;
      await fuel.put(saved);
      return saved;
    });
  },
  async deleteDailyFuelLog(dateKey: string) {
    await deleteSyncRecord('dailyFuelLogs', dateKey);
  },

  async getCardioLogs(): Promise<CardioLog[]> {
    const db = await initDB();
    const list = await db.getAll('cardioLogs');
    return list.sort((a, b) => b.date - a.date);
  },
  async saveCardioLog(log: CardioLog) {
    const db = await initDB();
    await db.put('cardioLogs', log);
  },
  async deleteCardioLog(id: string) {
    await deleteSyncRecord('cardioLogs', id);
  },

  async clearAll() {
    await closeDB();
    const { deleteDB } = await import('idb');
    await deleteDB(getDatabaseName());
  }
};

function stripFormVideo(review: FormReview): FormReview {
  const { videoBlob, videoMimeType, videoSizeBytes, ...rest } = review;
  return rest;
}

async function deleteSyncRecord(storeName: SyncStoreName, key: string): Promise<void> {
  const requestedAt = nextEditTimestamp();
  const database = await initDB();
  const tx = database.transaction([storeName, 'syncMetadata'], 'readwrite');

  await commitTransaction(tx, async () => {
    const metadata = tx.objectStore('syncMetadata');
    const store = tx.objectStore(storeName);
    const [storedTombstones, record] = await Promise.all([metadata.get(TOMBSTONES_KEY), store.get(key)]);
    const tombstones = storedTombstones ?? {};
    const tombstoneKey = makeTombstoneKey(storeName, key);
    const previousTimestamp = Math.max(tombstones[tombstoneKey] ?? 0, getEditTimestamp(record));
    tombstones[tombstoneKey] = previousTimestamp > requestedAt ? nextEditTimestamp(previousTimestamp) : requestedAt;
    await metadata.put(tombstones, TOMBSTONES_KEY);
    await store.delete(key);
  });
}

async function reconcileRecords<T>(
  store: { put(record: T): Promise<string>; delete(key: string): Promise<void> },
  localRecords: T[],
  mergedRecords: T[] | undefined,
  getKey: (record: T) => string,
  normalize: (record: T) => T = (record) => record,
): Promise<void> {
  const remaining = new Map(localRecords.map((record) => [getKey(record), record]));
  for (const record of mergedRecords ?? []) {
    const key = getKey(record);
    if (remaining.get(key) !== record) await store.put(normalize(record));
    remaining.delete(key);
  }
  for (const key of remaining.keys()) await store.delete(key);
}

export async function commitTransaction<T>(
  tx: { done: Promise<void>; abort(): void },
  run: () => Promise<T>,
): Promise<T> {
  const done = tx.done;
  void done.catch(() => undefined);
  try {
    const result = await run();
    await done;
    return result;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // A failed IndexedDB request may have already aborted the transaction.
    }
    await done.catch(() => undefined);
    throw error;
  }
}

function normalizeExercise(ex: any): any {
  if (!ex) return ex;
  let muscleGroup = ex.muscleGroup;
  if (typeof muscleGroup === 'string') {
    muscleGroup = muscleGroup ? [muscleGroup] : [];
  } else if (!Array.isArray(muscleGroup)) {
    muscleGroup = [];
  }
  return { ...ex, muscleGroup };
}

export function normalizeSession(session: WorkoutSession): WorkoutSession {
  const normalized = { ...session };
  if (normalized.exercisesSnapshot) {
    normalized.exercisesSnapshot = normalized.exercisesSnapshot.map(normalizeExercise);
  }
  return compactSession(normalized);
}

async function assignReviews(
  store: Pick<IDBPObjectStore<WorkoutDB, ['formReviews'], 'formReviews', 'readwrite'>, 'get' | 'put'>,
  reviewIds: string[],
  sessionId: string,
): Promise<Set<string>> {
  const assignedIds = new Set<string>();
  for (const id of new Set(reviewIds)) {
    const existing = await store.get(id);
    if (existing) {
      await store.put({ ...existing, sessionId });
      assignedIds.add(id);
    }
  }
  return assignedIds;
}

export function normalizeProgram(p: WorkoutProgram): WorkoutProgram {
  return {
    ...p,
    days: p.days.map(d => ({
      ...d,
      exercises: d.exercises.map(ex => normalizeExercise(restoreLegacyGeneratedHold(p, ex)))
    }))
  };
}
