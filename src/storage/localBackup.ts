import { restoreWorkoutRatings } from '../utils/coachFeedback';
import { getEditTimestamp, stampLocalEdit } from '../utils/editTimestamp';
import { countMergedBackupClips, type LocalBackupData } from '../utils/localBackup';
import { makeTombstoneKey, type SyncStoreName } from '../utils/syncMerge';
import {
  commitTransaction, initDB, MAX_STORED_FORM_VIDEO_CLIPS,
  normalizeProgram, normalizeSession, TOMBSTONES_KEY,
} from './db';

const stores = [
  'programs', 'sessions', 'goals', 'measurements', 'customExercises', 'readinessCheckins',
  'dailyFuelLogs', 'cardioLogs', 'progressPhotos', 'formReviews', 'analytics', 'settings',
] as const;

/** Read a single consistent snapshot before encoding any media outside the transaction. */
export async function readLocalBackup(expectedProfile?: string): Promise<LocalBackupData> {
  const database = await initDB();
  if (expectedProfile !== undefined && database.name !== expectedProfile) {
    throw new Error('The workout profile changed. Start the backup again.');
  }
  const tx = database.transaction(stores, 'readonly');
  const [
    programs, sessions, goals, measurements, customExercises, readinessCheckins,
    dailyFuelLogs, cardioLogs, progressPhotos, formReviews, analytics, settings,
  ] = await Promise.all([
    tx.objectStore('programs').getAll(),
    tx.objectStore('sessions').getAll(),
    tx.objectStore('goals').getAll(),
    tx.objectStore('measurements').getAll(),
    tx.objectStore('customExercises').getAll(),
    tx.objectStore('readinessCheckins').getAll(),
    tx.objectStore('dailyFuelLogs').getAll(),
    tx.objectStore('cardioLogs').getAll(),
    tx.objectStore('progressPhotos').getAll(),
    tx.objectStore('formReviews').getAll(),
    tx.objectStore('analytics').get('main'),
    tx.objectStore('settings').get('user'),
    tx.done,
  ]);
  return {
    programs: programs.map(normalizeProgram), sessions: sessions.map(normalizeSession),
    goals, measurements, customExercises, readinessCheckins, dailyFuelLogs, cardioLogs,
    progressPhotos, formReviews, analytics, settings,
  };
}

/** Apply a validated backup or batch of CSV/QR records as one explicit local edit. */
export async function importRecords(data: Partial<LocalBackupData>, expectedProfile?: string): Promise<void> {
  const database = await initDB();
  if (expectedProfile !== undefined && database.name !== expectedProfile) {
    throw new Error('The workout profile changed. Select the backup again.');
  }
  const tx = database.transaction([...stores, 'syncMetadata'], 'readwrite');
  await commitTransaction(tx, async () => {
    const reviews = tx.objectStore('formReviews');
    if (data.formReviews?.length) {
      const existingClipIds: string[] = [];
      for (let cursor = await reviews.openCursor(); cursor; cursor = await cursor.continue()) {
        if (cursor.value.videoBlob) existingClipIds.push(cursor.value.id);
      }
      if (countMergedBackupClips(existingClipIds, data.formReviews) > MAX_STORED_FORM_VIDEO_CLIPS) {
        throw new Error(`Import would exceed the limit of ${MAX_STORED_FORM_VIDEO_CLIPS} video clips. No data was changed.`);
      }
    }

    const tombstones = await tx.objectStore('syncMetadata').get(TOMBSTONES_KEY);
    async function restore<T extends { updatedAt?: number }>(
      name: SyncStoreName,
      store: { get(key: string): Promise<T | undefined>; put(record: T): Promise<string> },
      records: T[] = [],
      keyOf: (record: T) => string,
      prepare: (record: T) => T = record => record,
    ) {
      for (const record of records) {
        const key = keyOf(record);
        const existing = await store.get(key);
        const deletedAt = tombstones?.[makeTombstoneKey(name, key)] ?? 0;
        // A confirmed restore can bring back a deleted workout. Keep unrelated deletion markers.
        const previous = Math.max(getEditTimestamp(existing), getEditTimestamp(record), deletedAt);
        await store.put(prepare(stampLocalEdit(record, previous)));
      }
    }
    const id = (row: { id: string }) => row.id;
    await restore('programs', tx.objectStore('programs'), data.programs?.map(normalizeProgram), id);
    await restore('sessions', tx.objectStore('sessions'),
      data.sessions?.map(normalizeSession), id, restoreWorkoutRatings);
    await restore('goals', tx.objectStore('goals'), data.goals, id);
    await restore('measurements', tx.objectStore('measurements'), data.measurements, id);
    await restore('customExercises', tx.objectStore('customExercises'), data.customExercises, id);
    await restore('readinessCheckins', tx.objectStore('readinessCheckins'), data.readinessCheckins, id);
    await restore('dailyFuelLogs', tx.objectStore('dailyFuelLogs'), data.dailyFuelLogs, row => row.dateKey);
    await restore('cardioLogs', tx.objectStore('cardioLogs'), data.cardioLogs, id);
    for (const photo of data.progressPhotos ?? []) await tx.objectStore('progressPhotos').put(photo);
    for (const review of data.formReviews ?? []) await reviews.put(review);
    if (data.analytics) await tx.objectStore('analytics').put(data.analytics, 'main');
    if (data.settings) {
      const settings = tx.objectStore('settings');
      const current = await settings.get('user');
      await settings.put(stampLocalEdit(data.settings, current?.updatedAt), 'user');
    }
  });
}
