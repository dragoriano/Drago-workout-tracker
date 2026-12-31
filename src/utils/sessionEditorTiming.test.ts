import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Set } from '../types';
import { liftResponse } from './progressionProfile';
import { dateTimeLocalInput, durationMinutesInput, editedSessionTiming } from './sessionEditorTiming';

test('saving unchanged date and duration preserves the start time and feedback outcome', () => {
  const feedbackAt = new Date(2026, 11, 31, 12, 0).getTime();
  const session = { date: feedbackAt + 45_250, duration: 40 };
  const timing = editedSessionTiming(session, dateTimeLocalInput(session.date), durationMinutesInput(session.duration));
  assert.ok(!('error' in timing));
  assert.deepEqual(timing, session);

  const set: Set = { id: 'set', weight: 60, reps: 8, completed: true, coachTarget: { weight: 60, reps: 8 } };
  const response = liftResponse([
    {
      sessionId: 'prior', date: feedbackAt - 60_000,
      sets: [{ ...set, coachTarget: { ...set.coachTarget!, feedback: 'too_hard', feedbackAt } }],
    },
    { sessionId: 'next', date: timing.date, startedAt: timing.date - timing.duration * 1000, sets: [set] },
  ]);
  assert.deepEqual(response.priorOutcome, { feedback: 'too_hard', outcome: 'met' });
});

test('updating either timing input preserves the other saved value', () => {
  const session = { date: new Date(2026, 11, 31, 12, 0, 45).getTime(), duration: 40 };
  const nextDay = '2027-01-01T11:00';
  assert.deepEqual(editedSessionTiming(session, nextDay, '1'), { date: new Date(nextDay).getTime(), duration: 40 });
  assert.deepEqual(editedSessionTiming(session, dateTimeLocalInput(session.date), '2'), { ...session, duration: 120 });
});
