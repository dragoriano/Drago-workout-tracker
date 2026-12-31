import { openDB } from 'idb';
import type { StorageLike } from '../utils/activeWorkoutDraft';

const LEGACY_DB = 'dragoriano-workout-tracker';
const DIRECTORY = 'dragoriano-profile-directory';
const OWNER_KEY = 'legacy-owner';

export function accountScope(uid: string | null, owner: string | null | undefined) {
  // The original database stays in place, including large local media and existing drafts.
  const legacy = uid ? uid === owner : !owner;
  const suffix = legacy ? '' : uid ? 'user-' + encodeURIComponent(uid) : 'guest';
  return {
    uid,
    database: suffix ? LEGACY_DB + ':' + suffix : LEGACY_DB,
    prefix: suffix ? 'dt:' + suffix + ':' : '',
  };
}

let active: ReturnType<typeof accountScope> | undefined;

export async function initializeAccount(uid: string | null, chooseLegacy: () => Promise<boolean>) {
  if (active) {
    if (active.uid !== uid) throw new Error('Account changed. Reload to continue.');
    return;
  }
  const directory = await openDB(DIRECTORY, 1, {
    upgrade(database) { database.createObjectStore('profiles'); },
  });
  try {
    let owner = await directory.get('profiles', OWNER_KEY) as string | null | undefined;
    if (uid && owner === undefined) {
      const link = await chooseLegacy();
      // Recheck inside a transaction. Another tab may have answered while the dialog was open.
      const tx = directory.transaction('profiles', 'readwrite');
      owner = await tx.store.get(OWNER_KEY);
      if (owner === undefined) {
        owner = link ? uid : null;
        await tx.store.put(owner, OWNER_KEY);
      }
      await tx.done;
    }
    active = accountScope(uid, owner);
  } finally {
    directory.close();
  }
}

function currentScope() {
  if (!active) throw new Error('Local workout profile has not been selected.');
  return active;
}

export const getDatabaseName = () => currentScope().database;
export const getAccountId = () => currentScope().uid;

export function scopedStorage(storage: StorageLike, prefix: string): StorageLike {
  const localKey = (key: string) => prefix + key;
  return {
    get length() { return storage.length; },
    key(index) {
      const key = storage.key(index);
      return key?.startsWith(prefix + 'dragoriano_') ? key.slice(prefix.length) : null;
    },
    getItem: (key) => storage.getItem(localKey(key)),
    setItem: (key, value) => storage.setItem(localKey(key), value),
    removeItem: (key) => storage.removeItem(localKey(key)),
  };
}

export function profileStorage(): StorageLike {
  return scopedStorage(localStorage, currentScope().prefix);
}

export function clearProfileStorage(storage: StorageLike) {
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (key?.startsWith('dragoriano_')) storage.removeItem(key);
  }
}
