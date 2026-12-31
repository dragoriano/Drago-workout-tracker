import { describe, it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { canFloatTimer, closeFloatingTimer, describeFloatingTimer, openFloatingTimer, remainingRestSeconds, updateFloatingTimer, type FloatingTimerStatus } from './floatingTimer';

function useBrowser(t: TestContext) {
  const videos: FakeVideo[] = [];
  const draws: string[] = [];
  const settings = { request: async (video: FakeVideo) => { page.pictureInPictureElement = video; } };
  class FakeVideo extends EventTarget {
    style = {};
    srcObject: unknown;
    removed = false;
    setAttribute() {}
    async play() {}
    requestPictureInPicture() { return settings.request(this); }
    remove() { this.removed = true; }
  }
  const track = { stop: t.mock.fn() };
  class FakeCanvas {
    getContext() {
      return {
        fillRect() {},
        fillText(text: string) { draws.push(text); },
        measureText(text: string) { return { width: text.length * 16 }; },
      };
    }
    captureStream() { return { getTracks: () => [track] }; }
  }
  const page = Object.assign(new EventTarget(), {
    pictureInPictureEnabled: true,
    pictureInPictureElement: null as FakeVideo | null,
    body: { append: (video: FakeVideo) => videos.push(video) },
    createElement: (tag: string) => tag === 'canvas' ? new FakeCanvas() : new FakeVideo(),
    exitPictureInPicture: t.mock.fn(async () => {
      const video = page.pictureInPictureElement;
      page.pictureInPictureElement = null;
      video?.dispatchEvent(new Event('leavepictureinpicture'));
    }),
  });
  const browserWindow = new EventTarget();
  const globals = { document: page, window: browserWindow, HTMLVideoElement: FakeVideo, HTMLCanvasElement: FakeCanvas };
  const originals = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  t.after(() => {
    closeFloatingTimer();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as Record<string, unknown>)[name];
    }
  });
  return { page, browserWindow, draws, videos, track, settings };
}

describe('floating rest timer', () => {
  const nextUp = 'Next: Bench Press, set 2 of 3';

  it('counts down from the end time, so a late redraw is still right', () => {
    const state = { endTimeMs: 100_000, pausedSeconds: null, nextUp };
    assert.equal(describeFloatingTimer(state, 10_000).time, '1:30');
    assert.equal(describeFloatingTimer(state, 94_500).time, '0:06');
    assert.notEqual(describeFloatingTimer(state, 94_500).color, describeFloatingTimer(state, 10_000).color);
  });

  it('shows the next set when the rest is over', () => {
    const view = describeFloatingTimer({ endTimeMs: 100_000, pausedSeconds: null, nextUp }, 100_000);
    assert.deepEqual(
      [view.heading, view.time, view.detail, view.setDetail],
      ['REST COMPLETE', 'GO', 'Next: Bench Press', 'Set 2 of 3'],
    );
    assert.equal(describeFloatingTimer({ endTimeMs: null, pausedSeconds: null }, 0).detail, 'Time for your next set.');
  });

  it('holds the time while paused', () => {
    const view = describeFloatingTimer({ endTimeMs: null, pausedSeconds: 65, nextUp }, 999_999);
    assert.deepEqual([view.heading, view.time], ['PAUSED', '1:05']);
  });

  it('rounds only for display and does not show negative time', () => {
    assert.deepEqual([1001, 1000, 1, 0, -30].map(remainingRestSeconds), [2, 1, 1, 0, 0]);
  });

  it('is unavailable without a browser', () => assert.equal(canFloatTimer(), false));

  it('redraws on visibility changes, keeps the set count readable, and reopens after dismissal', async (t) => {
    const { page, browserWindow, draws, videos, track } = useBrowser(t);
    let now = 10_000;
    t.mock.method(Date, 'now', () => now);
    const statuses: FloatingTimerStatus[] = [];
    const onStatus = (status: FloatingTimerStatus) => statuses.push(status);
    const longName = 'Single-Arm Incline Neutral-Grip Dumbbell Chest Press';
    updateFloatingTimer({ endTimeMs: 70_000, pausedSeconds: null, nextUp: `Next: ${longName}, set 2 of 3` });
    await openFloatingTimer(onStatus);
    assert.deepEqual(statuses, ['opening', 'open']);
    assert.equal(draws[1], '1:00');
    assert.match(draws[2], /^Next: .*…$/);
    assert.equal(draws[3], 'Set 2 of 3');

    now = 80_000;
    page.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual(draws.slice(-4, -2), ['REST COMPLETE', 'GO']);

    updateFloatingTimer({ endTimeMs: null, pausedSeconds: 30, nextUp: 'Next: Squat, warm-up set' });
    browserWindow.dispatchEvent(new Event('focus'));
    assert.deepEqual(draws.slice(-4), ['PAUSED', '0:30', 'Next: Squat', 'Warm-up set']);
    await page.exitPictureInPicture();
    assert.equal(videos[0].removed, true);
    assert.equal(track.stop.mock.callCount(), 1);
    assert.equal(statuses.at(-1), 'closed');
    await openFloatingTimer(onStatus);
    assert.equal(page.pictureInPictureElement, videos[1]);
    browserWindow.dispatchEvent(new Event('pagehide'));
    assert.equal(track.stop.mock.callCount(), 2);
    assert.equal(statuses.at(-1), 'closed');
  });

  it('cleans up a rejected open and ignores an older request when a new window is open', async (t) => {
    const { page, videos, track, settings } = useBrowser(t);
    const statuses: FloatingTimerStatus[] = [];
    const onStatus = (status: FloatingTimerStatus) => statuses.push(status);
    const requestOriginally = settings.request;
    settings.request = async () => { throw new Error('Picture-in-picture declined'); };
    await assert.rejects(openFloatingTimer(onStatus), /Picture-in-picture declined/);
    assert.deepEqual(statuses, ['opening', 'closed']);
    assert.equal(videos[0].removed, true);
    assert.equal(track.stop.mock.callCount(), 1);

    let resolveOldRequest!: () => void;
    settings.request = () => new Promise<void>((resolve) => { resolveOldRequest = resolve; });
    const pendingOpen = openFloatingTimer(onStatus);
    await Promise.resolve();
    closeFloatingTimer();
    settings.request = requestOriginally;
    await openFloatingTimer(onStatus);
    resolveOldRequest();
    await pendingOpen;

    assert.equal(videos[1].removed, true);
    assert.equal(track.stop.mock.callCount(), 2);
    assert.equal(statuses.at(-1), 'open');
    assert.equal(page.pictureInPictureElement, videos[2]);
    assert.equal(page.exitPictureInPicture.mock.callCount(), 0);
  });
});
