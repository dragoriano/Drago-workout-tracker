import type {
  Analytics,
  AppSettings,
  CardioLog,
  CustomExercise,
  DailyFuelLog,
  Goal,
  Measurement,
  ReadinessCheckin,
  WorkoutProgram,
  WorkoutSession,
} from '../types';

export type SyncStoreName =
  | 'programs'
  | 'sessions'
  | 'goals'
  | 'measurements'
  | 'customExercises'
  | 'readinessCheckins'
  | 'dailyFuelLogs'
  | 'cardioLogs';

export type SyncTombstoneMap = Record<string, number>;

export interface SyncBackupPayload {
  programs?: WorkoutProgram[];
  sessions?: WorkoutSession[];
  goals?: Goal[];
  measurements?: Measurement[];
  customExercises?: CustomExercise[];
  readinessCheckins?: ReadinessCheckin[];
  dailyFuelLogs?: DailyFuelLog[];
  cardioLogs?: CardioLog[];
  settings?: AppSettings;
  analytics?: Analytics;
  lastSync?: string;
}

const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function makeTombstoneKey(store: SyncStoreName, id: string): string {
  return `${store}:${id}`;
}

export function pruneSyncTombstones(
  tombstones: SyncTombstoneMap,
  nowMs = Date.now(),
): SyncTombstoneMap {
  const cutoff = nowMs - TOMBSTONE_TTL_MS;
  const next: SyncTombstoneMap = {};
  for (const [key, deletedAt] of Object.entries(tombstones)) {
    if (typeof deletedAt === 'number' && deletedAt >= cutoff) {
      next[key] = deletedAt;
    }
  }
  return next;
}

/**
 * Merges two entity collections by unique key, resolving conflicts by newest timestamp
 * and suppressing items deleted more recently in `tombstones`.
 */
export function mergeCollectionsByKey<T>(
  local: readonly T[],
  remote: readonly T[],
  getKey: (item: T) => string,
  getUpdatedAt: (item: T) => number,
  storeName: SyncStoreName,
  tombstones: SyncTombstoneMap = {},
): T[] {
  const byKey = new Map<string, T>();

  const consider = (item: T) => {
    const key = getKey(item);
    if (!key) return;
    const updatedAt = getUpdatedAt(item) || 0;
    const deletedAt = tombstones[makeTombstoneKey(storeName, key)] ?? 0;
    if (deletedAt > 0 && deletedAt >= updatedAt) {
      return;
    }
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
      return;
    }
    const existingTs = getUpdatedAt(existing) || 0;
    if (updatedAt >= existingTs) {
      byKey.set(key, item);
    }
  };

  for (const r of remote) consider(r);
  for (const l of local) consider(l);

  return Array.from(byKey.values());
}

/**
 * Performs bidirectional timestamp-aware merge across all backed-up IndexedDB stores.
 */
export function mergeBackupPayloads(
  local: SyncBackupPayload,
  remote: SyncBackupPayload | null | undefined,
  tombstones: SyncTombstoneMap = {},
): SyncBackupPayload {
  const safeRemote = remote || {};
  return {
    programs: mergeCollectionsByKey(
      local.programs || [],
      safeRemote.programs || [],
      (p) => p.id,
      (p) => p.updatedAt || p.createdAt || 0,
      'programs',
      tombstones,
    ),
    sessions: mergeCollectionsByKey(
      local.sessions || [],
      safeRemote.sessions || [],
      (s) => s.id,
      (s) => s.date || 0,
      'sessions',
      tombstones,
    ),
    goals: mergeCollectionsByKey(
      local.goals || [],
      safeRemote.goals || [],
      (g) => g.id,
      (g) => g.createdAt || 0,
      'goals',
      tombstones,
    ),
    measurements: mergeCollectionsByKey(
      local.measurements || [],
      safeRemote.measurements || [],
      (m) => m.id,
      (m) => m.date || 0,
      'measurements',
      tombstones,
    ),
    customExercises: mergeCollectionsByKey(
      local.customExercises || [],
      safeRemote.customExercises || [],
      (c) => c.id,
      (c) => c.createdAt || 0,
      'customExercises',
      tombstones,
    ),
    readinessCheckins: mergeCollectionsByKey(
      local.readinessCheckins || [],
      safeRemote.readinessCheckins || [],
      (r) => r.id,
      (r) => r.date || 0,
      'readinessCheckins',
      tombstones,
    ),
    dailyFuelLogs: mergeCollectionsByKey(
      local.dailyFuelLogs || [],
      safeRemote.dailyFuelLogs || [],
      (f) => f.dateKey,
      (f) => f.updatedAt || f.date || 0,
      'dailyFuelLogs',
      tombstones,
    ),
    cardioLogs: mergeCollectionsByKey(
      local.cardioLogs || [],
      safeRemote.cardioLogs || [],
      (c) => c.id,
      (c) => c.date || 0,
      'cardioLogs',
      tombstones,
    ),
    settings: local.settings || safeRemote.settings,
    analytics: local.analytics || safeRemote.analytics,
    lastSync: new Date().toISOString(),
  };
}
