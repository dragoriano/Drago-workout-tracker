import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {
  acquireWorkoutWakeLock,
  cancelBackgroundRestAlert,
  cancelWorkoutReminder,
  canSendRestNotification,
  describeRestAlert,
  finishBackgroundRestAlert,
  readLastRestAlert,
  releaseWorkoutWakeLock,
  requestRestNotificationPermission,
  scheduleBackgroundRestAlert,
  scheduleWorkoutReminder,
  sendTestAlert,
} from './nativeHardware.ts';
import { triggerHaptic } from './workoutAudio.ts';

const globals = ['window', 'document', 'navigator', 'Notification', 'localStorage'] as const;
const originals = new Map(globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
function setGlobal(name: (typeof globals)[number], value: unknown) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

afterEach(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as Record<string, unknown>)[name];
  }
});

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Chrome on Android: the page constructor throws, so only the service worker can show alerts. */
function usePhone(hidden = true) {
  const shown: { title: string; options: any }[] = [];
  const page = { hidden };
  setGlobal('window', {});
  setGlobal('document', page);
  setGlobal('Notification', class { static permission = 'granted'; constructor() { throw new TypeError('Illegal constructor'); } });
  setGlobal('navigator', { serviceWorker: { getRegistration: async () => ({
    active: {}, scope: 'https://example.test/app/',
    showNotification: async (title: string, options: unknown) => { shown.push({ title, options }); },
  }) } });
  return { shown, page };
}

describe('device features', () => {
  it('does nothing without a browser', async () => {
    assert.equal(await acquireWorkoutWakeLock(), false);
    await releaseWorkoutWakeLock();
    assert.equal(await requestRestNotificationPermission(), false);
    assert.equal(canSendRestNotification(), false);
    assert.equal(await scheduleBackgroundRestAlert(Date.now() + 10_000), false);
    await cancelBackgroundRestAlert();
    assert.doesNotThrow(() => triggerHaptic('tick', true));
  });

  it('holds one screen wake lock until released', async () => {
    let requests = 0;
    const lock = { released: false, release: async () => { lock.released = true; } };
    setGlobal('window', {});
    setGlobal('navigator', { wakeLock: { request: async () => { requests += 1; return lock; } } });
    assert.equal(await acquireWorkoutWakeLock(), true);
    assert.equal(await acquireWorkoutWakeLock(), true);
    assert.equal(requests, 1);
    await releaseWorkoutWakeLock();
    assert.equal(lock.released, true);
  });

  it('shows a rest alert only while the app is hidden, and can cancel it', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const shown: string[] = [];
    class FakeNotification {
      static permission = 'default';
      static async requestPermission() { return (FakeNotification.permission = 'granted'); }
      constructor(title: string) { shown.push(title); }
    }
    const page = { hidden: true };
    setGlobal('window', {});
    setGlobal('document', page);
    setGlobal('Notification', FakeNotification);

    assert.equal(await scheduleBackgroundRestAlert(Date.now() + 5000), false);
    assert.equal(await requestRestNotificationPermission(), true);
    assert.equal(canSendRestNotification(), true);

    assert.equal(await scheduleBackgroundRestAlert(Date.now() + 5000, 'Done'), true);
    t.mock.timers.tick(5000);
    await settle();
    assert.deepEqual(shown, ['Done']);

    await scheduleBackgroundRestAlert(Date.now() + 5000, 'Cancelled');
    await cancelBackgroundRestAlert();
    t.mock.timers.tick(5000);
    await scheduleBackgroundRestAlert(Date.now() + 5000, 'Visible');
    page.hidden = false;
    t.mock.timers.tick(5000);
    await settle();
    assert.deepEqual(shown, ['Done']);
  });

  it('shows alerts through the service worker on phones', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const { shown } = usePhone();
    await scheduleBackgroundRestAlert(Date.now() + 5000, 'Done', 'Bench Press');
    t.mock.timers.tick(5000);
    await settle();
    assert.equal(shown.length, 1);
    assert.equal(shown[0].title, 'Done');
    assert.deepEqual(shown[0].options, {
      body: 'Bench Press', tag: 'dragoriano-rest-timer', icon: 'https://example.test/app/icon-192x192.png', renotify: true,
    });
  });

  it('shows the alert once when the countdown finishes before the alert timer', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const { shown } = usePhone();
    await scheduleBackgroundRestAlert(Date.now() + 5000, 'Done');
    void finishBackgroundRestAlert();
    void cancelBackgroundRestAlert();
    t.mock.timers.tick(5000);
    await settle();
    assert.equal(shown.length, 1);
    await finishBackgroundRestAlert();
    assert.equal(shown.length, 1);
  });

  it('records whether the phone paused the app during a rest', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    const { shown, page } = usePhone();
    const values = new Map<string, string>();
    setGlobal('localStorage', {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => { values.set(k, v); },
    });
    assert.equal(readLastRestAlert(), null);

    await scheduleBackgroundRestAlert(now + 10_000);
    now += 10_400;
    await finishBackgroundRestAlert();
    assert.deepEqual(readLastRestAlert(), { lateSeconds: 0, shown: true });
    assert.match(describeRestAlert(readLastRestAlert()!), /on time/);

    // The app resumes on screen 50 seconds after the rest ended.
    await scheduleBackgroundRestAlert(now + 10_000);
    now += 60_000;
    page.hidden = false;
    await finishBackgroundRestAlert();
    assert.deepEqual(readLastRestAlert(), { lateSeconds: 50, shown: false });
    assert.match(describeRestAlert(readLastRestAlert()!), /paused the app, so no alert was sent/);
    assert.equal(shown.length, 1);

    // Watching the countdown on screen is not a background rest.
    await scheduleBackgroundRestAlert(now + 10_000);
    now += 10_000;
    await finishBackgroundRestAlert();
    assert.equal(readLastRestAlert()?.lateSeconds, 50);

    page.hidden = true;
    (navigator as any).serviceWorker = { getRegistration: async () => ({ active: {}, scope: 'https://example.test/', showNotification: async () => { throw new Error('No permission'); } }) };
    await scheduleBackgroundRestAlert(now + 10_000);
    now += 10_000;
    await finishBackgroundRestAlert();
    assert.deepEqual(readLastRestAlert(), { lateSeconds: 0, shown: false, error: 'No permission' });
    assert.equal(await sendTestAlert(), 'No permission');
  });

  it('keeps one reminder, waits out long delays and skips stale ones', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const { shown } = usePhone(false);
    const hour = 60 * 60 * 1000;
    let done = 0;
    void scheduleWorkoutReminder(Date.now() + 48 * hour, 'Replaced');
    void scheduleWorkoutReminder(Date.now() + 48 * hour, 'Train', 'Go', () => { done += 1; });
    t.mock.timers.tick(24 * hour);
    t.mock.timers.tick(23 * hour);
    await settle();
    assert.equal(shown.length, 0);
    t.mock.timers.tick(hour);
    await settle();
    assert.deepEqual(shown.map((alert) => alert.title), ['Train']);
    assert.equal(done, 1);

    await scheduleWorkoutReminder(Date.now() + hour, 'Cancelled');
    await cancelWorkoutReminder();
    t.mock.timers.tick(hour);
    await settle();
    assert.equal(shown.length, 1);
  });

  it('skips a reminder that a paused phone delivers hours late', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    const { shown } = usePhone();
    let done = 0;
    await scheduleWorkoutReminder(Date.now() + 1000, 'Late', 'Go', () => { done += 1; });
    now += 3 * 60 * 60 * 1000;
    t.mock.timers.tick(1000);
    await settle();
    assert.equal(shown.length, 0);
    assert.equal(done, 1);
  });

  it('returns to the open app when an alert is tapped, or opens it', async () => {
    const scope = 'https://example.test/app/';
    const run = async (windows: { url: string; focus: () => string }[]) => {
      let handler: (event: unknown) => void = () => {};
      let result: Promise<unknown> = Promise.resolve();
      let closed = false;
      const self = {
        registration: { scope },
        clients: { matchAll: async () => windows, openWindow: (url: string) => `opened ${url}` },
        addEventListener: (_name: string, listener: typeof handler) => { handler = listener; },
      };
      vm.runInNewContext(fs.readFileSync('public/notification-click.js', 'utf8'), { self });
      handler({ notification: { close: () => { closed = true; } }, waitUntil: (p: Promise<unknown>) => { result = p; } });
      const outcome = await result;
      assert.equal(closed, true);
      return outcome;
    };
    const other = { url: 'https://example.test/other', focus: () => 'wrong' };
    assert.equal(await run([other, { url: `${scope}quick-workout`, focus: () => 'focused' }]), 'focused');
    assert.equal(await run([other]), `opened ${scope}`);
  });

  it('vibrates only when haptics are enabled', () => {
    const patterns: unknown[] = [];
    setGlobal('window', { navigator: { vibrate: (pattern: unknown) => patterns.push(pattern) } });
    triggerHaptic('set', false);
    triggerHaptic('set', true);
    assert.deepEqual(patterns, [35]);
  });
});
