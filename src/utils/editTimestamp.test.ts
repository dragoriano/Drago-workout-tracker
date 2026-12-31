import assert from 'node:assert/strict';
import { it } from 'node:test';
import { nextEditTimestamp, stampLocalEdit } from './editTimestamp';

it('orders edits made in the same millisecond and after a clock rollback', (t) => {
  const now = 1_800_000_000_000;
  const clock = t.mock.method(Date, 'now', () => now);
  const draft: { id: string; updatedAt?: number } = { id: 'one' };

  const created = stampLocalEdit(draft);
  const edited = stampLocalEdit(draft, created.updatedAt);
  clock.mock.mockImplementation(() => now - 1000);
  const deleted = nextEditTimestamp(edited.updatedAt);

  assert.deepEqual(draft, { id: 'one' });
  assert.equal(created.updatedAt, now);
  assert.equal(edited.updatedAt, now + 1);
  assert.equal(deleted, now + 2);
  assert.equal(stampLocalEdit(draft).updatedAt, now + 3);
});

it('orders a local edit after a previously imported timestamp', () => {
  const previous = 1_900_000_000_000;
  const saved = stampLocalEdit({ id: 'one', updatedAt: previous - 100 }, previous);
  assert.equal(saved.updatedAt, previous + 1);
});
