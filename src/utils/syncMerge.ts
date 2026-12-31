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
  tombstones?: SyncTombstoneMap;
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
    if (Number.isFinite(deletedAt) && deletedAt >= cutoff) {
      next[key] = deletedAt;
    }
  }
  return next;
}

function editTimestamp(updatedAt?: number, legacyTimestamp?: number): number {
  if (typeof updatedAt === 'number' && Number.isFinite(updatedAt)) return updatedAt;
  if (typeof legacyTimestamp === 'number' && Number.isFinite(legacyTimestamp)) return legacyTimestamp;
  return 0;
}

function combineTombstones(...maps: (SyncTombstoneMap | undefined)[]): SyncTombstoneMap {
  const combined = new Map<string, number>();
  for (const map of maps) {
    for (const [key, deletedAt] of Object.entries(map ?? {})) {
      if (Number.isFinite(deletedAt) && deletedAt > (combined.get(key) ?? 0)) {
        combined.set(key, deletedAt);
      }
    }
  }
  return Object.fromEntries(combined);
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, property) => {
    if (property === null || typeof property !== 'object' || Array.isArray(property)) return property;
    const record = property as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  }) ?? '';
}

function isNewer<T>(candidate: T, current: T, candidateTime: number, currentTime: number): boolean {
  if (candidateTime !== currentTime) return candidateTime > currentTime;

  // Equal timestamps need a device-independent order, including after a JSON round trip.
  return candidate !== current && canonicalJson(candidate) > canonicalJson(current);
}

/**
 * Merges two entity collections by unique key, resolving conflicts by newest timestamp
 * and suppressing items deleted at or after that timestamp.
 */
export function mergeCollectionsByKey<T>(
  local: readonly T[],
  remote: readonly T[],
  getKey: (item: T) => string,
  getUpdatedAt: (item: T) => number,
  storeName: SyncStoreName,
  tombstones: SyncTombstoneMap = {},
): T[] {
  const byKey = new Map<string, { item: T; updatedAt: number }>();

  const consider = (item: T) => {
    const key = getKey(item);
    if (!key) return;
    const updatedAt = editTimestamp(getUpdatedAt(item));
    const deletedAt = tombstones[makeTombstoneKey(storeName, key)] ?? 0;
    if (deletedAt > 0 && deletedAt >= updatedAt) {
      return;
    }
    const existing = byKey.get(key);
    if (!existing || isNewer(item, existing.item, updatedAt, existing.updatedAt)) {
      byKey.set(key, { item, updatedAt });
    }
  };

  for (const l of local) consider(l);
  for (const r of remote) consider(r);

  return Array.from(byKey.values(), ({ item }) => item);
}

/**
 * Performs bidirectional timestamp-aware merge across all backed-up IndexedDB stores.
 */
export function mergeBackupPayloads(
  local: SyncBackupPayload,
  remote: SyncBackupPayload | null | undefined,
  tombstones: SyncTombstoneMap = {},
): SyncBackupPayload {
  const safeRemote = remote ?? {};
  const mergedTombstones = combineTombstones(local.tombstones, safeRemote.tombstones, tombstones);
  let settings = local.settings ?? safeRemote.settings;
  if (local.settings && safeRemote.settings && isNewer(
    safeRemote.settings,
    local.settings,
    editTimestamp(safeRemote.settings.updatedAt),
    editTimestamp(local.settings.updatedAt),
  )) {
    settings = safeRemote.settings;
  }

  return {
    programs: mergeCollectionsByKey(
      local.programs || [],
      safeRemote.programs || [],
      (p) => p.id,
      (p) => editTimestamp(p.updatedAt, p.createdAt),
      'programs',
      mergedTombstones,
    ),
    sessions: mergeCollectionsByKey(
      local.sessions || [],
      safeRemote.sessions || [],
      (s) => s.id,
      (s) => editTimestamp(s.updatedAt, s.date),
      'sessions',
      mergedTombstones,
    ),
    goals: mergeCollectionsByKey(
      local.goals || [],
      safeRemote.goals || [],
      (g) => g.id,
      (g) => editTimestamp(g.updatedAt, g.createdAt),
      'goals',
      mergedTombstones,
    ),
    measurements: mergeCollectionsByKey(
      local.measurements || [],
      safeRemote.measurements || [],
      (m) => m.id,
      (m) => editTimestamp(m.updatedAt, m.date),
      'measurements',
      mergedTombstones,
    ),
    customExercises: mergeCollectionsByKey(
      local.customExercises || [],
      safeRemote.customExercises || [],
      (c) => c.id,
      (c) => editTimestamp(c.updatedAt, c.createdAt),
      'customExercises',
      mergedTombstones,
    ),
    readinessCheckins: mergeCollectionsByKey(
      local.readinessCheckins || [],
      safeRemote.readinessCheckins || [],
      (r) => r.id,
      (r) => editTimestamp(r.updatedAt, r.date),
      'readinessCheckins',
      mergedTombstones,
    ),
    dailyFuelLogs: mergeCollectionsByKey(
      local.dailyFuelLogs || [],
      safeRemote.dailyFuelLogs || [],
      (f) => f.dateKey,
      (f) => editTimestamp(f.updatedAt, f.date),
      'dailyFuelLogs',
      mergedTombstones,
    ),
    cardioLogs: mergeCollectionsByKey(
      local.cardioLogs || [],
      safeRemote.cardioLogs || [],
      (c) => c.id,
      (c) => editTimestamp(c.updatedAt, c.date),
      'cardioLogs',
      mergedTombstones,
    ),
    settings,
    analytics: local.analytics || safeRemote.analytics,
    tombstones: mergedTombstones,
    lastSync: new Date().toISOString(),
  };
}
