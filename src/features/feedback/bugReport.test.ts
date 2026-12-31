import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPrivateScreenshot, readyToSend, reportScreen, sendBugReport, type BugReport } from './bugReport';

const report: BugReport = {
  id: 'd'.repeat(32), title: 'Missed set', description: 'I tapped Complete twice.',
  screenshot: null, consent: true, screen: 'Stats', version: '2.13.1', mode: 'pro',
  theme: 'light', viewport: '390x844',
};

test('report diagnostics omit program and session identifiers, queries and auth fragments', () => {
  assert.equal(reportScreen('/dragotracker/workout/a/b?name=user#access_token=hidden', '/dragotracker/'), 'Active workout');
  assert.equal(reportScreen('/workout/summary/private-id', '/'), 'Workout summary');
  assert.equal(reportScreen('/settings?email=private', '/'), 'Settings');
  assert.equal(reportScreen('/dragotracker/', '/dragotracker/'), 'Home');
  assert.equal(reportScreen('/unknown-secret', '/'), 'App');
});

test('consent, nonempty report and current sign-in are required before any request', async () => {
  const never = async () => { throw new Error('unexpected fetch'); };
  assert.equal(readyToSend({ ...report, title: '   x' }), false);
  assert.equal(readyToSend({ ...report, description: '    ' }), false);
  await assert.rejects(sendBugReport({ ...report, consent: false }, 'session', 'key', '/', never), /confirm/);
  await assert.rejects(sendBugReport(report, '', 'key', '/', never), /Sign in/);
});

test('retry keeps the request ID, distinguishes queued and published, and only submits allowlisted fields', async () => {
  const extra = { ...report, email: 'secret', history: ['private'], screenshot: 'data:image/jpeg;base64,abc' };
  for (const issueNumber of [null, 17]) {
    const requests: RequestInit[] = [];
    const request: typeof fetch = async (url, init) => {
      assert.equal(url, '/dragotracker/bug-reports.php');
      requests.push(init!);
      return Response.json({ ok: true, id: '2'.repeat(32), issueNumber });
    };
    assert.equal(await sendBugReport(extra, 'auth', 'key', '/dragotracker/', request), issueNumber);
    assert.deepEqual(JSON.parse(String(requests[0].body)), { ...report, screenshot: extra.screenshot, action: 'submit' });
    assert.equal(requests[0].redirect, 'error');
    assert.equal(requests[0].mode, 'same-origin');
    assert.equal(requests[0].referrerPolicy, 'no-referrer');
    assert.equal(new Headers(requests[0].headers).get('X-Report-Session'), 'auth');
  }
});

test('HTML fallback, malformed acknowledgements and auth failures never look like success', async () => {
  for (const response of [new Response('<html>'), Response.json({ ok: true, id: report.id }), new Response(null, { status: 503 })]) {
    await assert.rejects(sendBugReport(report, 'auth', 'key', '/', async () => response), /unavailable/);
  }
  await assert.rejects(sendBugReport(report, 'auth', 'key', '/', async () => new Response(null, { status: 429 })), /limit/);
  await assert.rejects(sendBugReport(report, 'auth', 'key', '/', async () => new Response(null, { status: 401 })), /Sign in/);
});

test('private screenshots require an authenticated uncached POST and an image response', async () => {
  const load = (request: typeof fetch) => loadPrivateScreenshot(report.id, 'auth', 'key', '/', request);
  await assert.rejects(load(async () => new Response(null, { status: 403 })), /owner/);
  await assert.rejects(load(async () => new Response('<html>')), /unavailable/);
  const image = await load(async (url, init) => {
    assert.equal(url, '/bug-reports.php');
    assert.equal(init?.method, 'POST');
    assert.equal(init.cache, 'no-store');
    assert.deepEqual(JSON.parse(String(init.body)), { action: 'image', id: report.id });
    return new Response('test', { headers: { 'Content-Type': 'image/jpeg' } });
  });
  assert.equal(image.type, 'image/jpeg');
});
