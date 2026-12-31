// Browser fixture for device-sync.mjs. Only the remote row is simulated.
import { initializeAccount, getAccountId, profileStorage } from '../src/storage/accountScope';
import { closeDB, db } from '../src/storage/db';
import { importRecords, readLocalBackup } from '../src/storage/localBackup';
import { syncProfile, type SyncTransport } from '../src/storage/syncProtocol';
import { decodeLocalBackup, encodeLocalBackup } from '../src/utils/localBackup';

const uid = 'smoke-user';
type CloudRow = Awaited<ReturnType<SyncTransport['read']>>;
const draftKey = 'dragoriano_session_freestyle';
const fuel = {
  dateKey: '2026-12-31', date: Date.UTC(2026, 11, 31), waterMl: 150,
  proteinGrams: 10, calories: 400, creatineTaken: false, updatedAt: Date.now(),
};

export async function seed(id: string) {
  await initializeAccount(uid, async () => false);
  profileStorage().setItem(draftKey, id);
  // Concurrent offline edits on different devices must preserve the active
  // program, the proposed copy and its remapped schedule independently.
  const date = Date.now();
  const dayId = id + '-day';
  await db.saveProgram({
    id, name: id, status: id === 'phone' ? 'active' : 'paused',
    createdAt: date, updatedAt: date, theme: 'blue', weightUnit: id === 'phone' ? 'kg' : 'lbs',
    weekdaySchedule: { 1: dayId }, days: [{ id: dayId, name: 'Pull', order: 0, exercises: [] }],
  });
  if (id === 'phone') await db.saveReadinessCheckin({
    id: 'morning', updatedAt: date, date, sleep: 4, energy: 4, soreness: 4, stress: 4, score: 75,
  });
  await db.saveProgressPhoto({ id, date: Date.now(), pose: 'front', dataUrl: 'data:image/png;base64,AAAA' });
  await db.saveSession({
    id, programId: 'p', dayId: 'd', weightUnit: id === 'phone' ? 'kg' : 'lbs',
    date, updatedAt: date, totalVolume: 1000, PRs: [], duration: 60,
    exercisesSnapshot: [{
      id: 'squat', name: 'Squat', trackingMode: 'weight_reps', notes: '', history: [],
      restTimerConfig: 90, lastUpdated: date,
      sets: [{ id: 'set', weight: 200, reps: 5, completed: true, coachTarget: { weight: 205, reps: 5 } }],
    }],
  });
}

export async function sync(remote: CloudRow, upload: boolean, staleRead?: CloudRow) {
  await initializeAccount(uid, async () => false);
  let attempts = 0;
  await syncProfile(uid, getAccountId(), upload, {
    account: async () => uid,
    read: async () => attempts === 0 && staleRead !== undefined ? staleRead : remote,
    merge: data => db.mergeCloudBackup(data),
    async write(previous, data, updated_at) {
      attempts++;
      if (previous?.updated_at !== remote?.updated_at) return false;
      remote = { data, updated_at };
      return true;
    },
  });
  return { remote, attempts };
}

export async function removeOnFastClock() {
  await db.deleteSession('phone');
  const now = Date.now;
  try {
    Date.now = () => now() + 60_000;
    await db.saveDailyFuelLog({ ...fuel, updatedAt: Date.now() });
    await db.deleteDailyFuelLog(fuel.dateKey);
  } finally {
    Date.now = now;
  }
}

export async function recreateFuel() {
  await db.saveDailyFuelLog({ ...fuel, waterMl: 700, updatedAt: Date.now() });
}

export async function rateAndRestoreWorkout(id: string) {
  const original = await db.getSession(id);
  if (!original) throw new Error('Workout fixture is missing');

  const [rated, stale] = await Promise.allSettled([
    db.rateCoachTarget(id, 'squat', 'too_easy', original.updatedAt),
    db.rateCoachTarget(id, 'squat', 'too_hard', original.updatedAt),
  ]);
  if (rated.status !== 'fulfilled') throw rated.reason;

  const backup = await encodeLocalBackup(await readLocalBackup());
  await db.deleteSession(id);
  const [deleted] = await Promise.allSettled([
    db.rateCoachTarget(id, 'squat', 'too_hard', rated.value.updatedAt),
  ]);
  await importRecords(await decodeLocalBackup(await backup.text(), 'kg'));

  return {
    staleRejected: stale.status === 'rejected',
    deletedRejected: deleted.status === 'rejected',
    timestampAdvanced: (rated.value.updatedAt ?? 0) > (original.updatedAt ?? 0),
    restored: (await db.getSession(id))?.exercisesSnapshot[0].sets[0].coachTarget,
  };
}

export async function retryFailedOpen() {
  await closeDB();
  const open = indexedDB.open;
  let rejected = false;
  try {
    // Opening an existing database at an earlier version rejects asynchronously.
    indexedDB.open = (name) => open.call(indexedDB, name, 1);
    await db.getSessions();
  } catch (error) {
    rejected = error instanceof DOMException && error.name === 'VersionError';
  } finally {
    indexedDB.open = open;
  }
  return { rejected, workouts: (await db.getSessions()).map(s => s.id) };
}

export async function clearWorkoutRating(id: string) {
  await initializeAccount(uid, async () => false);
  const session = await db.getSession(id);
  if (!session) throw new Error('Workout fixture is missing');
  await db.rateCoachTarget(id, 'squat', undefined, session.updatedAt);
}

export async function editLoggedSet(id: string) {
  const original = await db.getSession(id);
  if (!original) throw new Error('Workout fixture is missing');
  const edited = structuredClone(original);
  Object.assign(edited.exercisesSnapshot[0].sets[0], { weight: 210, reps: 6 });
  edited.totalVolume = 1260;
  await db.editSession(edited, original);
}

export async function checkConcurrentFinish() {
  const original = await db.getProgram('pc');
  const workout = await db.getSession('pc');
  if (!original || !workout) throw new Error('Missing concurrent finish fixture');
  const session = { ...workout, programId: 'pc', dayId: original.days[0].id };
  const proposed = { ...original, updatedAt: original.updatedAt + 10 };
  await db.saveProgram({ ...original, name: 'Edited elsewhere', updatedAt: original.updatedAt + 1 });
  await db.finishWorkout({ ...session, id: 'first' }, proposed, [], original.updatedAt);
  const keptEdit = (await db.getProgram('pc'))?.name === 'Edited elsewhere';
  await db.deleteProgram('pc');
  await db.finishWorkout({ ...session, id: 'second' }, proposed, [], original.updatedAt);
  return { keptEdit, keptDeletion: !(await db.getProgram('pc')),
    savedBoth: Boolean(await db.getSession('first') && await db.getSession('second')) };
}

export async function snapshot() {
  const sessions = await db.getSessions();
  return {
    workouts: sessions.map(s => [s.id, s.weightUnit]),
    ratings: sessions.flatMap(s => {
      const target = s.exercisesSnapshot[0]?.sets[0]?.coachTarget;
      return target?.feedback ? [[s.id, target]] : [];
    }),
    plans: (await db.getPrograms()).map(p => [p.id, p.status, p.weekdaySchedule?.[1], p.days[0].id]),
    readiness: (await db.getReadinessCheckins()).map(c => c.score),
    water: (await db.getDailyFuelLogs()).map(log => log.waterMl),
    photos: (await db.getProgressPhotos()).map(p => p.id),
    draft: profileStorage().getItem(draftKey),
  };
}
