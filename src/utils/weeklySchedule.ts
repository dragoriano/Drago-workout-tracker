import type {
  CardioLog,
  WeekdayIndex,
  WorkoutDay,
  WorkoutProgram,
  WorkoutSession,
} from '../types/index.ts';

export interface WeekdayMeta {
  index: WeekdayIndex;
  short: string;
  full: string;
}

export const WEEKDAYS_MON_FIRST: readonly WeekdayMeta[] = [
  { index: 1, short: 'Mon', full: 'Monday' },
  { index: 2, short: 'Tue', full: 'Tuesday' },
  { index: 3, short: 'Wed', full: 'Wednesday' },
  { index: 4, short: 'Thu', full: 'Thursday' },
  { index: 5, short: 'Fri', full: 'Friday' },
  { index: 6, short: 'Sat', full: 'Saturday' },
  { index: 0, short: 'Sun', full: 'Sunday' },
] as const;

export type WeekDayCellStatus =
  | 'completed'
  | 'today_due'
  | 'upcoming'
  | 'missed'
  | 'rest';

export interface WeekScheduleCell {
  weekday: WeekdayIndex;
  short: string;
  full: string;
  dateKey: string;
  dayOfMonth: number;
  isToday: boolean;
  scheduledDay: WorkoutDay | null;
  completedWorkout: boolean;
  completedCardio: boolean;
  status: WeekDayCellStatus;
}

export interface WeekScheduleOverview {
  days: WeekScheduleCell[];
  plannedCount: number;
  completedPlannedCount: number;
  adherencePct: number;
  todayScheduledDay: WorkoutDay | null;
  todayCompleted: boolean;
}

export function toLocalDateKey(input: Date | number = new Date()): string {
  const d = typeof input === 'number' ? new Date(input) : input;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function resolveScheduledDayForDate(
  program: WorkoutProgram | null | undefined,
  date: Date | number = new Date(),
): WorkoutDay | null {
  if (!program || !program.weekdaySchedule || !Array.isArray(program.days)) {
    return null;
  }
  const d = typeof date === 'number' ? new Date(date) : date;
  const wd = d.getDay() as WeekdayIndex;
  const pinnedDayId = program.weekdaySchedule[wd];
  if (!pinnedDayId) return null;
  return program.days.find((day) => day.id === pinnedDayId) ?? null;
}

export function getValidWeekdaySchedule(
  program: Pick<WorkoutProgram, 'days' | 'weekdaySchedule'> | null | undefined,
): NonNullable<WorkoutProgram['weekdaySchedule']> {
  const schedule: NonNullable<WorkoutProgram['weekdaySchedule']> = {};
  if (!program?.weekdaySchedule || typeof program.weekdaySchedule !== 'object' ||
      Array.isArray(program.weekdaySchedule)) return schedule;
  const dayIds = new Set(program.days.map((day) => day.id));
  for (const { index } of WEEKDAYS_MON_FIRST) {
    const dayId = program.weekdaySchedule[index];
    if (typeof dayId === 'string' && dayIds.has(dayId)) schedule[index] = dayId;
  }
  return schedule;
}

export function hasCompletedSet(session: Pick<WorkoutSession, 'exercisesSnapshot'>): boolean {
  return session.exercisesSnapshot?.some((exercise) =>
    exercise?.sets?.some((set) => set?.completed === true),
  ) ?? false;
}

export function getNextLocalMidnight(now: number): number {
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  return midnight.getTime();
}

export function getMondayOfWeek(referenceDate: Date | number = new Date()): Date {
  const d = typeof referenceDate === 'number' ? new Date(referenceDate) : new Date(referenceDate.getTime());
  d.setHours(0, 0, 0, 0);
  const dow = d.getDay();
  const offset = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + offset);
  return d;
}

export function buildWeekScheduleOverview(
  program: WorkoutProgram | null | undefined,
  sessions: Pick<WorkoutSession, 'date' | 'programId' | 'dayId' | 'exercisesSnapshot'>[],
  cardioLogs: Pick<CardioLog, 'date'>[] = [],
  referenceDate: Date | number = new Date(),
): WeekScheduleOverview {
  const ref = typeof referenceDate === 'number' ? new Date(referenceDate) : new Date(referenceDate.getTime());
  const todayKey = toLocalDateKey(ref);
  const monday = getMondayOfWeek(ref);

  const sessionDateKeys = new Set<string>();
  for (const s of sessions) {
    if (s.date && Number.isFinite(s.date) && program && s.programId === program.id && hasCompletedSet(s) &&
        resolveScheduledDayForDate(program, s.date)?.id === s.dayId) {
      sessionDateKeys.add(toLocalDateKey(s.date));
    }
  }

  const cardioDateKeys = new Set<string>();
  for (const c of cardioLogs) {
    if (c.date && !Number.isNaN(c.date)) {
      cardioDateKeys.add(toLocalDateKey(c.date));
    }
  }

  let plannedCount = 0;
  let completedPlannedCount = 0;
  let todayScheduledDay: WorkoutDay | null = null;
  let todayCompleted = sessionDateKeys.has(todayKey);

  const days: WeekScheduleCell[] = WEEKDAYS_MON_FIRST.map((meta, idx) => {
    const cellDate = new Date(monday.getTime());
    cellDate.setDate(monday.getDate() + idx);
    const dateKey = toLocalDateKey(cellDate);
    const isToday = dateKey === todayKey;
    const isPast = dateKey < todayKey;
    const scheduledDay = resolveScheduledDayForDate(program, cellDate);
    const completedWorkout = sessionDateKeys.has(dateKey);
    const completedCardio = cardioDateKeys.has(dateKey);

    if (scheduledDay) {
      plannedCount++;
      if (completedWorkout) completedPlannedCount++;
    }
    if (isToday) {
      todayScheduledDay = scheduledDay;
      todayCompleted = completedWorkout;
    }

    let status: WeekDayCellStatus = 'rest';
    if (completedWorkout) {
      status = 'completed';
    } else if (scheduledDay) {
      if (isToday) status = 'today_due';
      else if (isPast) status = 'missed';
      else status = 'upcoming';
    }

    return {
      weekday: meta.index,
      short: meta.short,
      full: meta.full,
      dateKey,
      dayOfMonth: cellDate.getDate(),
      isToday,
      scheduledDay,
      completedWorkout,
      completedCardio,
      status,
    };
  });

  const adherencePct =
    plannedCount > 0 ? Math.round((completedPlannedCount / plannedCount) * 100) : 0;

  return {
    days,
    plannedCount,
    completedPlannedCount,
    adherencePct,
    todayScheduledDay,
    todayCompleted,
  };
}

/**
 * Computes the next local timestamp (ms) matching `timeHHMM` ("HH:MM") on any
 * scheduled weekday in `program.weekdaySchedule`, or daily if no days are pinned.
 */
export function getNextReminderTimestamp(
  timeHHMM: string | undefined,
  program: WorkoutProgram | null | undefined,
  now: Date | number = new Date(),
): number | null {
  const match = (timeHHMM || '18:00').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;

  const ref = typeof now === 'number' ? new Date(now) : new Date(now.getTime());
  const schedule = getValidWeekdaySchedule(program);
  const hasPins = Object.keys(schedule).length > 0;

  for (let offset = 0; offset <= 7; offset++) {
    const candidate = new Date(ref.getTime());
    candidate.setDate(ref.getDate() + offset);
    candidate.setHours(hours, minutes, 0, 0);
    if (candidate.getTime() <= ref.getTime()) continue;
    if (!hasPins || schedule[candidate.getDay() as WeekdayIndex]) {
      return candidate.getTime();
    }
  }

  return null;
}
