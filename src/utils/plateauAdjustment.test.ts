import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Exercise } from '../types';
import { adjustPlateauSets, undoPlateauSets } from './plateauAdjustment';

test('undo keeps logged, edited and added sets without restoring deleted rows', () => {
  const sets = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, weight: 50, reps: 8, completed: id === 'a' }));
  const adjusted = adjustPlateauSets({ name: 'Row', sets } as Exercise, 'rep_shift', null);
  assert.equal(adjusted[0], sets[0]);
  assert.equal(adjusted[1].reps, 11);
  const logged = { ...adjusted[2], completed: true };
  const edited = { ...adjusted[3], reps: 12 };
  const added = { ...adjusted[4], id: 'new' };
  const current = [adjusted[0], adjusted[1], logged, edited, added];
  assert.deepEqual(undoPlateauSets(current, sets, adjusted), [sets[0], sets[1], logged, edited, added]);
});
