// Browser fixture for device-sync.mjs. Only the remote row is simulated.
import { initializeAccount, getAccountId, profileStorage } from '../src/storage/accountScope';
import { db } from '../src/storage/db';
import { syncProfile, type SyncTransport } from '../src/storage/syncProtocol';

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
    date: Date.now(), updatedAt: Date.now(), totalVolume: 0, PRs: [], duration: 60, exercisesSnapshot: [],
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

export async function snapshot() {
  return {
    workouts: (await db.getSessions()).map(s => [s.id, s.weightUnit]),
    plans: (await db.getPrograms()).map(p => [p.id, p.status, p.weekdaySchedule?.[1], p.days[0].id]),
    readiness: (await db.getReadinessCheckins()).map(c => c.score),
    water: (await db.getDailyFuelLogs()).map(log => log.waterMl),
    photos: (await db.getProgressPhotos()).map(p => p.id),
    draft: profileStorage().getItem(draftKey),
  };
}
