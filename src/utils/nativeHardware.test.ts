import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  acquireWorkoutWakeLock,
  cancelBackgroundRestAlert,
  canSendRestNotification,
  releaseWorkoutWakeLock,
  requestRestNotificationPermission,
  scheduleBackgroundRestAlert,
} from './nativeHardware.ts';
import { triggerHaptic } from './workoutAudio.ts';

const globals = ['window', 'document', 'navigator', 'Notification'] as const;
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
    assert.deepEqual(shown, ['Done']);

    await scheduleBackgroundRestAlert(Date.now() + 5000, 'Cancelled');
    await cancelBackgroundRestAlert();
    t.mock.timers.tick(5000);
    await scheduleBackgroundRestAlert(Date.now() + 5000, 'Visible');
    page.hidden = false;
    t.mock.timers.tick(5000);
    assert.deepEqual(shown, ['Done']);
  });

  it('vibrates only when haptics are enabled', () => {
    const patterns: unknown[] = [];
    setGlobal('window', { navigator: { vibrate: (pattern: unknown) => patterns.push(pattern) } });
    triggerHaptic('set', false);
    triggerHaptic('set', true);
    assert.deepEqual(patterns, [35]);
  });
});
