import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canFloatTimer, describeFloatingTimer } from './floatingTimer';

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
    assert.deepEqual([view.heading, view.time, view.detail], ['REST COMPLETE', 'GO', nextUp]);
    assert.equal(describeFloatingTimer({ endTimeMs: null, pausedSeconds: null }, 0).detail, 'Time for your next set.');
  });

  it('holds the time while paused', () => {
    const view = describeFloatingTimer({ endTimeMs: null, pausedSeconds: 65, nextUp }, 999_999);
    assert.deepEqual([view.heading, view.time], ['PAUSED', '1:05']);
  });

  it('is unavailable without a browser', () => assert.equal(canFloatTimer(), false));
});
