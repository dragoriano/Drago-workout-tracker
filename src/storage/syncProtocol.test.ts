import { it } from 'node:test';
import assert from 'node:assert/strict';
import { syncProfile, type SyncTransport } from './syncProtocol';
import { mergeBackupPayloads, type SyncBackupPayload } from '../utils/syncMerge';
import { accountScope, scopedStorage, clearProfileStorage } from './accountScope';

it('keeps legacy data in exactly one profile and isolates drafts, reset and sync metadata', () => {
  const linked = accountScope('A', 'A');
  const guest = accountScope(null, 'A');
  const other = accountScope('B', 'A');
  assert.equal(linked.database, accountScope(null, undefined).database);
  assert.notEqual(accountScope('A', null).database, accountScope(null, null).database);
  assert.equal(new Set([linked.database, guest.database, other.database]).size, 3);
  const map = new Map([['unrelated', 'preserve']]);
  const storage = {
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem(k: string, v: string) { map.set(k, v); },
    removeItem(k: string) { map.delete(k); },
  };
  const views = [linked, guest, other].map(s => scopedStorage(storage, s.prefix));
  const draft = 'dragoriano_session_freestyle';
  const last = 'dragoriano_last_sync_at';
  for (const [i, view] of views.entries()) {
    assert.equal(view.getItem(draft), null);
    view.setItem(draft, 'draft' + i);
    view.setItem(last, String(i));
  }
  for (const view of views) {
    assert.equal(Array.from({length: view.length}, (_, i) => view.key(i)).filter(Boolean).length, 2);
  }
  clearProfileStorage(views[0]);
  assert.equal(views[1].getItem(last), '1');
  assert.equal(views[2].getItem(draft), 'draft2');
  assert.equal(views[0].getItem(draft), null);
  assert.equal(map.get('unrelated'), 'preserve');
});

function transport(): SyncTransport {
  return {
    account: async () => 'A',
    read: async () => null,
    merge: async (remote) => remote ?? {},
    write: async () => true,
  };
}

it('refuses mismatched local profiles and sign-out between fetch, merge and upload', async () => {
  for (const changeAt of [0, 1, 2]) {
    let checks = 0;
    let merges = 0;
    const client = transport();
    client.account = async () => ++checks > changeAt ? null : 'A';
    client.merge = async () => { merges++; return {}; };
    client.write = async () => assert.fail('must not upload');
    await assert.rejects(syncProfile('A', 'A', true, client), /account changed/);
    assert.equal(merges, changeAt === 2 ? 1 : 0);
  }
  await assert.rejects(syncProfile('B', 'A', true, {
    ...transport(), read: async () => assert.fail('must not fetch another profile'),
  }), /account changed/);
});

it('re-reads the cloud row after an insert race and an update conflict', async () => {
  let local: SyncBackupPayload = { tombstones: { 'sessions:x': 12 } };
  let attempts = 0;
  const client = transport();
  client.read = async () => attempts ? {
    data: { tombstones: { ['goals:' + attempts]: 34 } }, updated_at: '2030-01-01T00:00:00Z',
  } : null;
  client.merge = async (remote) => local = mergeBackupPayloads(local, remote);
  client.write = async (previous, _data, version) => {
    if (previous) assert.ok(Date.parse(version) > Date.parse(previous.updated_at!));
    return ++attempts === 3;
  };
  assert.ok(await syncProfile('A', 'A', true, client));
  assert.deepEqual(local.tombstones, { 'sessions:x': 12, 'goals:1': 34, 'goals:2': 34 });
  assert.equal(attempts, 3);
});

it('never uploads during restore or reports an absent backup as restored', async () => {
  const client = transport();
  client.write = async () => assert.fail('restore is read-only on the server');
  assert.equal(await syncProfile('A', 'A', false, client), false);
  client.read = async () => ({ data: {}, updated_at: null });
  assert.equal(await syncProfile('A', 'A', false, client), true);
});

it('rejects a restore when the account changes during lookup or local merge', async () => {
  let account: string | null = 'A';
  const client = transport();
  client.account = async () => account;
  client.read = async () => { account = null; return null; };
  client.merge = async () => assert.fail('must not merge after sign-out');
  await assert.rejects(syncProfile('A', 'A', false, client), /account changed/);

  account = 'A';
  client.read = async () => ({ data: {}, updated_at: null });
  client.merge = async () => { account = 'B'; return {}; };
  await assert.rejects(syncProfile('A', 'A', false, client), /account changed/);
});
