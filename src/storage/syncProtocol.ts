import type { SyncBackupPayload } from '../utils/syncMerge';

interface BackupRow {
  data: SyncBackupPayload;
  updated_at: string | null;
}

export interface SyncTransport {
  account(): Promise<string | null>;
  read(): Promise<BackupRow | null>;
  merge(remote: SyncBackupPayload | null): Promise<SyncBackupPayload>;
  write(previous: BackupRow | null, data: SyncBackupPayload, version: string): Promise<boolean>;
}

export async function syncProfile(
  uid: string,
  activeUid: string | null,
  upload: boolean,
  transport: SyncTransport,
): Promise<boolean> {
  async function checkAccount() {
    if (!uid || uid !== activeUid || (await transport.account()) !== uid) {
      throw new Error('The signed-in account changed. Reopen the app before syncing.');
    }
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    await checkAccount();
    const previous = await transport.read();
    if (!previous && !upload) return false;
    await checkAccount();
    const merged = await transport.merge(previous?.data ?? null);
    if (!upload) return true;

    await checkAccount();
    const previousMs = Date.parse(previous?.updated_at ?? '') || 0;
    const version = new Date(Math.max(Date.now(), previousMs + 1)).toISOString();
    if (await transport.write(previous, merged, version)) return true;
    // Another device won the conditional write. Re-read and merge its changes before retrying.
  }
  throw new Error('The backup changed during sync. Please retry.');
}
