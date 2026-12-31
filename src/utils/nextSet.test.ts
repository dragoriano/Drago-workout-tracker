import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Exercise } from '../types';
import { describeNextSet } from './nextSet';

const exercise = (id: string, name: string, sets: [completed: boolean, setType?: string][]) => ({
  id, name, sets: sets.map(([completed, setType], i) => ({ id: `${id}${i}`, completed, setType })),
}) as unknown as Exercise;

describe('next set text', () => {
  const bench = exercise('a', 'Bench Press', [[true, 'warmup'], [true], [false], [false]]);

  it('names the next set and leaves warm-ups out of the count', () => {
    assert.equal(describeNextSet([bench], 'a'), 'Next: Bench Press, set 2 of 3');
    assert.equal(describeNextSet([exercise('b', 'Squat', [[false, 'warmup'], [false]])], 'b'), 'Next: Squat, warm-up set');
  });

  it('moves to the next exercise, then back to skipped ones', () => {
    const done = exercise('b', 'Row', [[true]]);
    const later = exercise('c', 'Curl', [[false]]);
    assert.equal(describeNextSet([bench, done, later], 'b'), 'Next: Curl, set 1 of 1');
    assert.equal(describeNextSet([bench, done], 'b'), 'Next: Bench Press, set 2 of 3');
  });

  it('handles finished and empty workouts', () => {
    assert.match(describeNextSet([exercise('a', 'Row', [[true]])], 'a'), /All sets are done/);
    assert.equal(describeNextSet([], null), 'Time for your next set.');
  });
});
