import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseTempoCode } from './tempoCoach.ts';

describe('tempoCoach', () => {
  it('parses standard numeric and explosive X tempo prescriptions', () => {
    const control = parseTempoCode('3-1-1-0');
    assert.ok(control);
    assert.equal(control.eccentricSec, 3);
    assert.equal(control.bottomPauseSec, 1);
    assert.equal(control.concentricSec, 1);
    assert.equal(control.totalRepSec, 5);
    assert.ok(control.summary.includes('3s down'));

    const explosive = parseTempoCode('2-0-x-0');
    assert.ok(explosive);
    assert.equal(explosive.code, '2-0-X-0');
    assert.equal(explosive.concentricSec, 1);
    assert.ok(explosive.summary.includes('Explosive lift'));
  });

  it('returns null for empty or invalid tempo formats', () => {
    assert.equal(parseTempoCode(''), null);
    assert.equal(parseTempoCode('fast'), null);
  });
});
