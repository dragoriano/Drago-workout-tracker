import { getSavedUser, supabase } from '../supabase/supabaseClient';
import { isNativeApp, NATIVE_AUTH_REDIRECT } from './nativeAuth';
import { currentUser } from './savedSession';
import { db } from './db';
import { getAccountId, profileStorage } from './accountScope';
import type { SyncTombstoneMap } from '../utils/syncMerge';
import { syncProfile } from './syncProtocol';

const TOMBSTONES_STORAGE_KEY = 'dragoriano_sync_tombstones';
const LAST_SYNC_STORAGE_KEY = 'dragoriano_last_sync_at';

function legacyDeletions(): SyncTombstoneMap {
  try {
    return JSON.parse(profileStorage().getItem(TOMBSTONES_STORAGE_KEY) || '{}') ?? {};
  } catch {
    return {};
  }
}

export function getLastSyncedAt(): number | null {
  try {
    const n = Number(profileStorage().getItem(LAST_SYNC_STORAGE_KEY));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

// ── Auth helpers ───────────────────────────────────────────────────
export async function signInWithGoogle() {
  if (!supabase) throw new Error('Cloud sync is not configured for this build.');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: isNativeApp() ? NATIVE_AUTH_REDIRECT : window.location.origin + window.location.pathname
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
  // Supabase can spend a long time retrying offline before its first event.
  cb(getSavedUser());
  const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
    cb(currentUser(session, getSavedUser));
  });
  return () => subscription.unsubscribe();
}

async function synchronize(uid: string, upload: boolean): Promise<boolean> {
  const client = supabase;
  if (!client) throw new Error('Cloud sync is not configured for this build.');
  const synced = await syncProfile(uid, getAccountId(), upload, {
    async account() {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      return data.session?.user.id ?? null;
    },
    async read() {
      const { data, error } = await client.from('user_backups')
        .select('data, updated_at').eq('user_id', uid).maybeSingle();
      if (error) throw error;
      return data;
    },
    async merge(remote) {
      const merged = await db.mergeCloudBackup(remote, legacyDeletions());
      try { profileStorage().removeItem(TOMBSTONES_STORAGE_KEY); } catch { /* already in IndexedDB */ }
      window.dispatchEvent(new Event('workout-profile-merged'));
      return merged;
    },
    async write(previous, data, updated_at) {
      if (!previous) {
        const { error } = await client.from('user_backups').insert({ user_id: uid, data, updated_at });
        if (error?.code === '23505') return false;
        if (error) throw error;
        return true;
      }
      const request = client.from('user_backups').update({ data, updated_at }).eq('user_id', uid);
      const conditional = previous.updated_at === null
        ? request.is('updated_at', null)
        : request.eq('updated_at', previous.updated_at);
      const result = await conditional.select('user_id').maybeSingle();
      if (result.error) throw result.error;
      return Boolean(result.data);
    },
  });
  if (synced) {
    try { profileStorage().setItem(LAST_SYNC_STORAGE_KEY, String(Date.now())); } catch { /* optional */ }
    window.dispatchEvent(new Event('workout-profile-synced'));
  }
  return synced;
}

// Serialize sync attempts from startup, connectivity events, manual actions and workout saves.
let queue = Promise.resolve();
function enqueue(uid: string, upload: boolean) {
  const task = queue.then(() => synchronize(uid, upload));
  queue = task.then(() => undefined, () => undefined);
  return task;
}

export const pushToSupabase = (uid: string) => enqueue(uid, true);
export const pullFromSupabase = (uid: string) => enqueue(uid, false);
