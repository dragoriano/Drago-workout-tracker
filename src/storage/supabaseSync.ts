import { supabase } from '../supabase/supabaseClient';
import { db } from './db';
import {
  makeTombstoneKey,
  mergeBackupPayloads,
  pruneSyncTombstones,
  type SyncBackupPayload,
  type SyncStoreName,
  type SyncTombstoneMap,
} from '../utils/syncMerge';

const TOMBSTONES_STORAGE_KEY = 'dragoriano_sync_tombstones';
const LAST_SYNC_STORAGE_KEY = 'dragoriano_last_sync_at';

export function readSyncTombstones(): SyncTombstoneMap {
  try {
    const raw = localStorage.getItem(TOMBSTONES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SyncTombstoneMap;
    const pruned = pruneSyncTombstones(parsed);
    if (Object.keys(pruned).length !== Object.keys(parsed).length) {
      localStorage.setItem(TOMBSTONES_STORAGE_KEY, JSON.stringify(pruned));
    }
    return pruned;
  } catch {
    return {};
  }
}

export function recordSyncDeletion(store: SyncStoreName, id: string): void {
  if (!id) return;
  try {
    const current = readSyncTombstones();
    current[makeTombstoneKey(store, id)] = Date.now();
    localStorage.setItem(TOMBSTONES_STORAGE_KEY, JSON.stringify(pruneSyncTombstones(current)));
  } catch {
    // ignore storage quota errors
  }
}

export function getLastSyncedAt(): number | null {
  try {
    const raw = localStorage.getItem(LAST_SYNC_STORAGE_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function recordLastSyncedNow(): void {
  try {
    localStorage.setItem(LAST_SYNC_STORAGE_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

async function readLocalBackupPayload(): Promise<SyncBackupPayload> {
  const [
    programs,
    sessions,
    goals,
    measurements,
    customExercises,
    readinessCheckins,
    dailyFuelLogs,
    cardioLogs,
    settings,
    analytics,
  ] = await Promise.all([
    db.getPrograms(),
    db.getSessions(),
    db.getGoals(),
    db.getMeasurements(),
    db.getCustomExercises(),
    db.getReadinessCheckins(),
    db.getDailyFuelLogs(),
    db.getCardioLogs(),
    db.getSettings(),
    db.getAnalytics(),
  ]);

  return {
    programs,
    sessions,
    goals,
    measurements,
    customExercises,
    readinessCheckins,
    dailyFuelLogs,
    cardioLogs,
    settings: settings || undefined,
    analytics: analytics || undefined,
  };
}

async function applyMergedPayloadLocally(merged: SyncBackupPayload): Promise<void> {
  for (const p of merged.programs || []) await db.saveProgram(p);
  for (const s of merged.sessions || []) await db.saveSession(s);
  for (const g of merged.goals || []) await db.saveGoal(g);
  for (const m of merged.measurements || []) await db.saveMeasurement(m);
  for (const ce of merged.customExercises || []) await db.saveCustomExercise(ce);
  for (const rc of merged.readinessCheckins || []) await db.saveReadinessCheckin(rc);
  for (const df of merged.dailyFuelLogs || []) await db.saveDailyFuelLog(df);
  for (const cl of merged.cardioLogs || []) await db.saveCardioLog(cl);
  if (merged.settings) await db.saveSettings(merged.settings);
  if (merged.analytics) await db.saveAnalytics(merged.analytics);
}

// ── Auth helpers ───────────────────────────────────────────────────
export async function signInWithGoogle() {
  if (!supabase) throw new Error('Cloud sync is not configured for this build.');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin + window.location.pathname
    }
  });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  if (!supabase) throw new Error('Cloud sync is not configured for this build.');
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export function onAuthChange(cb: (user: any) => void) {
  if (!supabase) {
    cb(null);
    return () => {};
  }
  const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
    cb(session?.user ?? null);
  });
  return () => subscription.unsubscribe();
}

// ── Push: merge local ↔ remote, persist remote additions locally & upsert ──
export async function pushToSupabase(uid: string): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured for this build.');

  let remoteBackup: SyncBackupPayload | null = null;
  const { data: remoteRow, error: fetchError } = await supabase
    .from('user_backups')
    .select('data')
    .eq('user_id', uid)
    .maybeSingle();
  if (fetchError && fetchError.code !== 'PGRST116') throw fetchError;
  if (remoteRow?.data) {
    remoteBackup = remoteRow.data as SyncBackupPayload;
  }

  const localPayload = await readLocalBackupPayload();
  const merged = mergeBackupPayloads(localPayload, remoteBackup, readSyncTombstones());

  await applyMergedPayloadLocally(merged);

  const { error } = await supabase
    .from('user_backups')
    .upsert({
      user_id: uid,
      data: merged,
      updated_at: new Date().toISOString(),
    });

  if (error) throw error;
  recordLastSyncedNow();
}

// ── Pull: Supabase → merge into local DB ───────────────────────────
export async function pullFromSupabase(uid: string): Promise<void> {
  if (!supabase) throw new Error('Cloud sync is not configured for this build.');
  const { data, error } = await supabase
    .from('user_backups')
    .select('data')
    .eq('user_id', uid)
    .single();

  if (error) {
    if (error.code === 'PGRST116') return; // No data found
    throw error;
  }

  const remoteBackup = data.data as SyncBackupPayload;
  const localPayload = await readLocalBackupPayload();
  const merged = mergeBackupPayloads(localPayload, remoteBackup, readSyncTombstones());

  await applyMergedPayloadLocally(merged);
  recordLastSyncedNow();
}
