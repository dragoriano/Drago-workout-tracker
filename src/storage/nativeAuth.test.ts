import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { createNativeAuthHandler, NATIVE_AUTH_REDIRECT, parseNativeAuthUrl } from './nativeAuth';
import { authStorageKey, readSavedUser } from './savedSession';

const link = (suffix: string) => NATIVE_AUTH_REDIRECT + suffix;

describe('Android sign-in link', () => {
  it('reads codes, cancellations and errors', () => {
    assert.deepEqual(parseNativeAuthUrl(link('?code=abc-1')), { code: 'abc-1' });
    assert.deepEqual(parseNativeAuthUrl(link('/?code=abc#')), { code: 'abc' });
    assert.deepEqual(parseNativeAuthUrl(link('?error=access_denied')), { error: 'Sign-in was cancelled.' });
    assert.deepEqual(parseNativeAuthUrl(link('#error=server_error&error_description=Try+again')), { error: 'Try again' });
    assert.ok('error' in parseNativeAuthUrl(link(''))!);
  });

  it('ignores every other link', () => {
    for (const url of ['https://example.test/?code=a', link('.example.test?code=a'), link('/other?code=a'), 'com.other.app://auth-callback?code=a']) {
      assert.equal(parseNativeAuthUrl(url), null, url);
    }
  });

  it('matches the Android manifest', () => {
    const manifest = fs.readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
    const strings = fs.readFileSync('android/app/src/main/res/values/strings.xml', 'utf8');
    const scheme = strings.match(/name="custom_url_scheme">([^<]+)</)?.[1];
    assert.match(manifest, /android:scheme="@string\/custom_url_scheme"/);
    const host = manifest.match(/android:host="([^"]+)"/)?.[1];
    assert.equal(`${scheme}://${host}`, NATIVE_AUTH_REDIRECT);
  });

  it('skips stale and duplicate links and reports failures', async () => {
    let pending = false;
    const codes: string[] = [];
    const errors: string[] = [];
    let finish = () => {};
    const handle = createNativeAuthHandler({
      isPending: () => pending,
      exchange: (code) => new Promise((resolve) => {
        codes.push(code);
        finish = () => resolve({ error: { message: 'offline' } });
      }),
      onError: (message) => errors.push(message),
    });
    await handle(link('?code=stale'));
    await handle(link('?error=access_denied'));
    assert.deepEqual([codes, errors], [[], []]);
    pending = true;
    const first = handle(link('?code=new'));
    await handle(link('?code=new'));
    finish();
    await first;
    assert.deepEqual(codes, ['new']);
    assert.deepEqual(errors, ['offline']);
  });

  it('completes a sign-in with the installed Supabase client', async () => {
    const url = 'https://project.example.test';
    const key = authStorageKey(url);
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
      removeItem: (k: string) => { map.delete(k); },
    };
    const requests: { url: string; body: any }[] = [];
    const client = createClient(url, 'anon', {
      auth: { storage, storageKey: key, flowType: 'pkce', autoRefreshToken: false },
      global: {
        fetch: async (input, init) => {
          requests.push({ url: String(input), body: JSON.parse(String(init?.body ?? 'null')) });
          return Response.json({
            access_token: 'a.b.c', refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600,
            user: { id: 'A', email: 'a@example.test' },
          });
        },
      },
    });
    const isPending = () => map.has(`${key}-code-verifier`);
    const events: string[] = [];
    client.auth.onAuthStateChange((event, session) => { if (session) events.push(`${event}:${session.user.id}`); });

    const { data } = await client.auth.signInWithOAuth({
      provider: 'google', options: { redirectTo: NATIVE_AUTH_REDIRECT, skipBrowserRedirect: true },
    });
    const authorize = new URL(data.url!);
    assert.equal(authorize.searchParams.get('redirect_to'), NATIVE_AUTH_REDIRECT);
    assert.ok(authorize.searchParams.get('code_challenge'));
    assert.equal(isPending(), true);

    const errors: string[] = [];
    const handle = createNativeAuthHandler({
      isPending, exchange: (code) => client.auth.exchangeCodeForSession(code), onError: (m) => errors.push(m),
    });
    await handle(link('?code=abc'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(errors, []);
    assert.match(requests[0].url, /grant_type=pkce/);
    assert.equal(requests[0].body.auth_code, 'abc');
    assert.ok(requests[0].body.code_verifier);
    assert.equal(readSavedUser(storage, key)?.id, 'A');
    assert.ok(events.includes('SIGNED_IN:A'));
    assert.equal(isPending(), false);
    await handle(link('?code=abc'));
    assert.equal(requests.length, 1);
  });
});
