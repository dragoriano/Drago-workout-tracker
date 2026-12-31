import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { authStorageKey, currentUser, readSavedUser, resolveStartupUser } from './savedSession';

const URL_ = 'https://project.example.test';
const KEY = authStorageKey(URL_);
const HOME = 'https://app.example.test/dragotracker/';
const user = { id: 'A', email: 'a@example.test' };
const never = () => new Promise<never>(() => {});

function memoryStorage(entries: [string, string][] = []) {
  const map = new Map(entries);
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  };
}

describe('saved account at startup', () => {
  it('opens an expired account without waiting for Supabase', async () => {
    const storage = memoryStorage([[KEY, JSON.stringify({ user, expires_at: 1 })]]);
    const result = await resolveStartupUser(HOME, () => readSavedUser(storage, KEY), never);
    assert.equal(result?.id, 'A');
  });

  it('finishes a sign-in redirect before choosing a profile', async () => {
    const result = await resolveStartupUser(
      `${HOME}#access_token=token&token_type=bearer`, () => user, async () => ({ user: { id: 'B' } }),
    );
    assert.equal(result?.id, 'B');
  });

  it('uses the guest profile when no account is saved', async () => {
    assert.equal(await resolveStartupUser(HOME, () => null, async () => null), null);
  });

  it('distinguishes a failed refresh from a sign-out and an account switch', () => {
    assert.equal(currentUser(null, () => user)?.id, 'A');
    assert.equal(currentUser(null, () => null), null);
    assert.equal(currentUser({ user: { id: 'B' } }, () => user)?.id, 'B');
  });

  it('ignores missing, damaged and unreadable records', () => {
    for (const value of ['', '{', 'null', '{}', '{"user":{"id":""}}', '{"user":{"id":7}}']) {
      assert.equal(readSavedUser(memoryStorage([[KEY, value]]), KEY), null);
    }
    assert.equal(readSavedUser({ getItem() { throw new Error('blocked'); } }, KEY), null);
  });

  it('matches where the installed Supabase client stores and clears its session', async () => {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const storage = memoryStorage([[KEY, JSON.stringify({
      access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: 'A', exp })}.c2ln`,
      refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600, expires_at: exp, user,
    })]]);
    // No storageKey here: this checks that our key equals the library's default.
    const client = createClient(URL_, 'anon', {
      auth: { storage, persistSession: true, autoRefreshToken: false },
      global: { fetch: async () => new Response(null, { status: 204 }) },
    });
    assert.equal((await client.auth.getSession()).data.session?.user.id, 'A');
    assert.equal(readSavedUser(storage, KEY)?.id, 'A');
    await client.auth.signOut({ scope: 'local' });
    assert.equal(readSavedUser(storage, KEY), null);
  });
});
