import { openDB, DBSchema, IDBPDatabase } from 'idb';
import {
  Analytics,
  AppSettings,
  CardioLog,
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
}

const DB_NAME = 'dragoriano-workout-tracker';
const DB_VERSION = 7;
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
    dbPromise = openDB<WorkoutDB>(DB_NAME, DB_VERSION, {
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
      },
    });
  }
  return dbPromise;
};

// Safe closing function for reloads/resets
export const closeDB = async () => {
  if (dbPromise) {
    const database = await dbPromise;
    database.close();
    dbPromise = undefined as any;
  }
};

export const db = {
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
    const db = await initDB();
    await db.put('programs', normalizeProgram(program));
  },
  async deleteProgram(id: string) {
    const db = await initDB();
    await db.delete('programs', id);
  },
  
  async getSessions() {
    const db = await initDB();
    const sessions = await db.getAll('sessions');
    return sessions.map(s => ({
      ...s,
      exercisesSnapshot: s.exercisesSnapshot?.map(normalizeExercise)
    }));
  },
  async getSession(id: string) {
    const db = await initDB();
    const session = await db.get('sessions', id);
    if (session) {
      session.exercisesSnapshot = session.exercisesSnapshot?.map(normalizeExercise);
    }
    return session;
  },
  async saveSession(session: WorkoutSession) {
    const db = await initDB();
    const sessionToSave = { ...session };
    if (sessionToSave.exercisesSnapshot) {
      sessionToSave.exercisesSnapshot = sessionToSave.exercisesSnapshot.map(normalizeExercise);
    }
    await db.put('sessions', sessionToSave);
  },
  async deleteSession(id: string) {
    const db = await initDB();
    await db.delete('sessions', id);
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
  async deleteGoal(id: string) {
    const db = await initDB();
    await db.delete('goals', id);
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
    const db = await initDB();
    await db.delete('measurements', id);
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
    const db = await initDB();
    await db.delete('customExercises', id);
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
    const db = await initDB();
    await db.delete('readinessCheckins', id);
  },

  async getProgressPhotos() {
    const db = await initDB();
    return db.getAll('progressPhotos');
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
  async getFormReviewsBySession(sessionId: string): Promise<FormReview[]> {
    const db = await initDB();
    const list = await db.getAllFromIndex('formReviews', 'by-session', sessionId);
    return list.sort((a, b) => b.date - a.date);
  },
  async saveFormReview(review: FormReview): Promise<string[]> {
    const db = await initDB();
    await db.put('formReviews', review);
    const all = await db.getAll('formReviews');
    const toPrune = getVideoClipIdsToPrune(all, MAX_STORED_FORM_VIDEO_CLIPS);
    if (toPrune.length > 0) {
      const tx = db.transaction('formReviews', 'readwrite');
      for (const pruneId of toPrune) {
        const existing = await tx.store.get(pruneId);
        if (existing && existing.videoBlob) {
          const { videoBlob: _vb, videoMimeType: _mt, videoSizeBytes: _sz, ...rest } = existing;
          await tx.store.put(rest as FormReview);
        }
      }
      await tx.done;
    }
    return toPrune;
  },
  async assignFormReviewsToSession(reviewIds: string[], sessionId: string) {
    if (reviewIds.length === 0) return;
    const db = await initDB();
    const tx = db.transaction('formReviews', 'readwrite');
    for (const id of reviewIds) {
      const existing = await tx.store.get(id);
      if (existing) {
        await tx.store.put({ ...existing, sessionId });
      }
    }
    await tx.done;
  },
  async clearAllFormVideoClips(): Promise<number> {
    const db = await initDB();
    const all = await db.getAll('formReviews');
    let cleared = 0;
    const tx = db.transaction('formReviews', 'readwrite');
    for (const item of all) {
      if (item.videoBlob) {
        const { videoBlob: _vb, videoMimeType: _mt, videoSizeBytes: _sz, ...rest } = item;
        await tx.store.put(rest as FormReview);
        cleared++;
      }
    }
    await tx.done;
    return cleared;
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
    const db = await initDB();
    await db.put('dailyFuelLogs', log);
  },
  async deleteDailyFuelLog(dateKey: string) {
    const db = await initDB();
    await db.delete('dailyFuelLogs', dateKey);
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
    const db = await initDB();
    await db.delete('cardioLogs', id);
  },

  async clearAll() {
    await closeDB();
    const { deleteDB } = await import('idb');
    await deleteDB(DB_NAME);
  }
};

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

function normalizeProgram(p: WorkoutProgram): WorkoutProgram {
  return {
    ...p,
    days: p.days.map(d => ({
      ...d,
      exercises: d.exercises.map(normalizeExercise)
    }))
  };
}
