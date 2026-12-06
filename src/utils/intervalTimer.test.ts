import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceIntervalTick,
  computeIntervalTotalSeconds,
  createInitialIntervalState,
  type IntervalTimerConfig,
} from './intervalTimer.ts';

describe('intervalTimer', () => {
  it('computes total working+rest seconds excluding final trailing rest', () => {
    assert.equal(
      computeIntervalTotalSeconds({ label: 'Tabata', workSeconds: 20, restSeconds: 10, rounds: 8 }),
      8 * 20 + 7 * 10,
    );
    assert.equal(
      computeIntervalTotalSeconds({ label: 'Zero rest', workSeconds: 30, restSeconds: 0, rounds: 4 }),
      120,
    );
  });

  it('transitions prep -> work -> rest -> work -> done and emits expected cues', () => {
    const config: IntervalTimerConfig = {
      label: 'Mini',
      workSeconds: 2,
      restSeconds: 2,
      rounds: 2,
      prepSeconds: 1,
    };

    let state = createInitialIntervalState(config);
    assert.equal(state.phase, 'prep');

    // prep 1 -> work round 1 (2s)
    let res = advanceIntervalTick(state, config);
    state = res.nextState;
    assert.equal(state.phase, 'work');
    assert.equal(state.round, 1);
    assert.equal(res.cue, 'work_start');

    // work 2s -> 1s
    res = advanceIntervalTick(state, config);
    state = res.nextState;
    assert.equal(state.secondsLeft, 1);
    assert.equal(res.cue, 'countdown');

    // work round 1 ends -> rest (2s)
    res = advanceIntervalTick(state, config);
    state = res.nextState;
    assert.equal(state.phase, 'rest');
    assert.equal(res.cue, 'rest_start');

    // rest ticks twice -> work round 2
    res = advanceIntervalTick(state, config);
    state = res.nextState;
    res = advanceIntervalTick(state, config);
    state = res.nextState;
    assert.equal(state.phase, 'work');
    assert.equal(state.round, 2);
    assert.equal(res.cue, 'work_start');

    // work round 2 ticks twice -> done
    res = advanceIntervalTick(state, config);
    state = res.nextState;
    res = advanceIntervalTick(state, config);
    state = res.nextState;
    assert.equal(state.phase, 'done');
    assert.equal(state.elapsedSeconds, 6);
    assert.equal(res.cue, 'finish');
  });

  it('skips rest phase when restSeconds is 0', () => {
    const config: IntervalTimerConfig = {
      label: 'Continuous',
      workSeconds: 1,
      restSeconds: 0,
      rounds: 2,
      prepSeconds: 0,
    };
    const s1 = createInitialIntervalState(config);
    const { nextState: s2, cue } = advanceIntervalTick(s1, config);
    assert.equal(s2.phase, 'work');
    assert.equal(s2.round, 2);
    assert.equal(cue, 'work_start');
  });
});
