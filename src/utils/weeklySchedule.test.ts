import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Exercise, WorkoutProgram } from '../types/index.ts';
import {
  buildWeekScheduleOverview,
  getNextLocalMidnight,
  getNextReminderTimestamp,
  getValidWeekdaySchedule,
  resolveScheduledDayForDate,
  toLocalDateKey,
} from './weeklySchedule.ts';

const TIMED_EXERCISE: Exercise = {
  id: 'plank', name: 'Plank', notes: '', history: [], restTimerConfig: 90, lastUpdated: 1000,
  sets: [{ id: 'hold', weight: 0, reps: 0, duration: 30, completed: true }],
};

const MOCK_PROGRAM: WorkoutProgram = {
  id: 'prog-1',
  name: 'PPL Split',
  theme: 'emerald',
  status: 'active',
  createdAt: 1000,
  updatedAt: 1000,
  days: [
    { id: 'd-push', name: 'Push', order: 0, exercises: [] },
    { id: 'd-pull', name: 'Pull', order: 1, exercises: [] },
    { id: 'd-legs', name: 'Legs', order: 2, exercises: [] },
  ],
  weekdaySchedule: {
    1: 'd-push', // Monday
    3: 'd-pull', // Wednesday
    5: 'd-legs', // Friday
  },
};

describe('weeklySchedule helper', () => {
  it('resolves pinned workout day for a matching weekday and null for rest day', () => {
    const monday = new Date(2026, 11, 7, 10, 0, 0); // Monday Dec 7 2026
    const tuesday = new Date(2026, 11, 8, 10, 0, 0); // Tuesday

    assert.equal(resolveScheduledDayForDate(MOCK_PROGRAM, monday)?.id, 'd-push');
    assert.equal(resolveScheduledDayForDate(MOCK_PROGRAM, tuesday), null);
  });

  it('builds 7-day Mon-Sun overview with completed, today_due, missed, upcoming, and rest statuses', () => {
    const wednesday = new Date(2026, 11, 9, 14, 0, 0); // Wednesday Dec 9 2026
    const mondaySessionDate = new Date(2026, 11, 7, 18, 0, 0).getTime();

    const overview = buildWeekScheduleOverview(
      MOCK_PROGRAM,
      [{ date: mondaySessionDate, programId: MOCK_PROGRAM.id, dayId: 'd-push', exercisesSnapshot: [TIMED_EXERCISE] }],
      [],
      wednesday,
    );

    assert.equal(overview.days.length, 7);
    assert.equal(overview.plannedCount, 3);
    assert.equal(overview.completedPlannedCount, 1);
    assert.equal(overview.adherencePct, 33);
    assert.equal(overview.todayScheduledDay?.id, 'd-pull');
    assert.equal(overview.todayCompleted, false);

    assert.equal(overview.days[0].status, 'completed'); // Mon
    assert.equal(overview.days[1].status, 'rest'); // Tue
    assert.equal(overview.days[2].status, 'today_due'); // Wed
    assert.equal(overview.days[2].isToday, true);
    assert.equal(overview.days[4].status, 'upcoming'); // Fri
  });

  it('marks earlier skipped pinned day as missed', () => {
    const thursday = new Date(2026, 11, 10, 12, 0, 0);
    const overview = buildWeekScheduleOverview(MOCK_PROGRAM, [], [], thursday);
    assert.equal(overview.days[0].status, 'missed'); // Mon
    assert.equal(overview.days[2].status, 'missed'); // Wed
  });

  it('only counts the pinned workout in this program on the local date, once', () => {
    const date = new Date(2026, 11, 7, 23, 59).getTime();
    const match = { date, programId: MOCK_PROGRAM.id, dayId: 'd-push', exercisesSnapshot: [TIMED_EXERCISE] };
    const unrelated = [
      { ...match, programId: 'other' }, { ...match, dayId: 'd-pull' },
      { ...match, date: date + 60_000 }, { ...match, date: date - 7 * 86400000 },
    ];
    const pending = buildWeekScheduleOverview(MOCK_PROGRAM, unrelated, [{ date }], date);
    assert.equal(pending.adherencePct, 0);
    assert.equal(pending.todayCompleted, false);
    assert.equal(pending.days[0].status, 'today_due');
    const done = buildWeekScheduleOverview(MOCK_PROGRAM, [...unrelated, match, match], [], date);
    assert.equal(done.adherencePct, 33);
    assert.equal(done.todayCompleted, true);
  });

  it('keeps the workout due if older saved sessions have no completed sets', () => {
    const date = new Date(2026, 11, 7, 18).getTime();
    const session = { date, programId: MOCK_PROGRAM.id, dayId: 'd-push' };
    const overview = buildWeekScheduleOverview(MOCK_PROGRAM, [
      { ...session, exercisesSnapshot: [] },
      { ...session, exercisesSnapshot: [{ ...TIMED_EXERCISE, sets: [{ ...TIMED_EXERCISE.sets[0], completed: false }] }] },
    ], [], date);
    assert.equal(overview.todayCompleted, false);
    assert.equal(overview.completedPlannedCount, 0);
    assert.equal(overview.todayScheduledDay?.id, 'd-push');
  });

  it('rolls the calendar and today prompt to the next local day at midnight', () => {
    const lateTuesday = new Date(2026, 11, 8, 23, 59, 59, 800).getTime();
    const midnight = getNextLocalMidnight(lateTuesday);
    assert.equal(midnight, new Date(2026, 11, 9).getTime());
    assert.equal(buildWeekScheduleOverview(MOCK_PROGRAM, [], [], lateTuesday).todayScheduledDay, null);
    assert.equal(buildWeekScheduleOverview(MOCK_PROGRAM, [], [], midnight).todayScheduledDay?.id, 'd-pull');
  });

  it('computes next scheduled reminder timestamp respecting pinned weekdays and HH:MM', () => {
    const mondayMorning = new Date(2026, 11, 7, 9, 0, 0); // Mon 09:00
    const tsSameDay = getNextReminderTimestamp('18:30', MOCK_PROGRAM, mondayMorning);
    assert.ok(tsSameDay !== null);
    assert.equal(toLocalDateKey(tsSameDay!), toLocalDateKey(mondayMorning));

    const mondayNight = new Date(2026, 11, 7, 21, 0, 0); // Mon 21:00 -> next pinned is Wed
    const tsNext = getNextReminderTimestamp('18:30', MOCK_PROGRAM, mondayNight);
    assert.ok(tsNext !== null);
    const wednesday = new Date(2026, 11, 9, 18, 30, 0);
    assert.equal(toLocalDateKey(tsNext!), toLocalDateKey(wednesday));
  });

  it('skips weekdays pinned to deleted workout days', () => {
    const program = { ...MOCK_PROGRAM, days: MOCK_PROGRAM.days.slice(1) };
    assert.deepEqual(getValidWeekdaySchedule(program), { 3: 'd-pull', 5: 'd-legs' });
    assert.equal(getNextReminderTimestamp('18:00', program, new Date(2026, 11, 7, 10)),
      new Date(2026, 11, 9, 18).getTime());
  });
});
