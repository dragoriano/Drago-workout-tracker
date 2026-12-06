import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseVoiceSetCommand } from './voiceSetParser.ts';

describe('voiceSetParser', () => {
  it('parses weight, reps, and RPE in Pro UI mode', () => {
    const res = parseVoiceSetCommand('80 kg for 8 reps rpe 8.5', {
      defaultUnit: 'kg',
      allowEffort: true,
    });
    assert.deepEqual(res, {
      kind: 'log_set',
      weight: 80,
      unit: 'kg',
      reps: 8,
      rpe: 8.5,
      summary: '80 kg × 8 reps @ RPE 8.5',
    });
  });

  it('converts RIR to RPE in Pro UI and omits effort tags in Beginner UI', () => {
    const pro = parseVoiceSetCommand('one hundred and? no eighty five pounds 6 reps rir 2', {
      defaultUnit: 'kg',
      allowEffort: true,
    });
    assert.equal(pro?.kind, 'log_set');
    if (pro?.kind === 'log_set') {
      assert.equal(pro.weight, 85);
      assert.equal(pro.unit, 'lbs');
      assert.equal(pro.reps, 6);
      assert.equal(pro.rpe, 8);
    }

    const beginner = parseVoiceSetCommand('80 kg for 8 reps rpe 9', {
      defaultUnit: 'kg',
      allowEffort: false,
    });
    assert.equal(beginner?.kind, 'log_set');
    if (beginner?.kind === 'log_set') {
      assert.equal(beginner.weight, 80);
      assert.equal(beginner.reps, 8);
      assert.equal(beginner.rpe, undefined);
    }
  });

  it('parses bodyweight sets, rest timers, and set completion commands', () => {
    const bw = parseVoiceSetCommand('bodyweight 15 reps', {
      defaultUnit: 'kg',
      allowEffort: false,
    });
    assert.equal(bw?.kind, 'log_set');
    if (bw?.kind === 'log_set') {
      assert.equal(bw.isBodyweight, true);
      assert.equal(bw.weight, 0);
      assert.equal(bw.reps, 15);
    }

    const rest = parseVoiceSetCommand('rest two minutes', {
      defaultUnit: 'kg',
      allowEffort: true,
    });
    assert.deepEqual(rest, {
      kind: 'start_rest',
      seconds: 120,
      summary: 'Start 120s rest timer',
    });

    const done = parseVoiceSetCommand('done', {
      defaultUnit: 'kg',
      allowEffort: true,
    });
    assert.deepEqual(done, {
      kind: 'complete_set',
      summary: 'Completed active set',
    });
  });

  it('returns null on unparseable background chatter', () => {
    assert.equal(
      parseVoiceSetCommand('hello how are you', { defaultUnit: 'kg', allowEffort: true }),
      null,
    );
  });
});
