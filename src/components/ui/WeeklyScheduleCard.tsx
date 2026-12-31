import React, { useState } from 'react';
import { CalendarDays, CheckCircle2, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { Card } from './Card';
import { cn } from '../../utils/cn';
import type { CardioLog, WeekdayIndex, WorkoutProgram, WorkoutSession } from '../../types';
import {
  buildWeekScheduleOverview,
  getValidWeekdaySchedule,
  WEEKDAYS_MON_FIRST,
} from '../../utils/weeklySchedule';

interface WeeklyScheduleCardProps {
  program: WorkoutProgram;
  sessions: WorkoutSession[];
  cardioLogs?: CardioLog[];
  referenceDate: number;
  onSaveSchedule: (schedule: Partial<Record<WeekdayIndex, string>>) => Promise<void> | void;
  onStartDay?: (dayId: string) => void;
}

export const WeeklyScheduleCard: React.FC<WeeklyScheduleCardProps> = ({
  program,
  sessions,
  cardioLogs,
  referenceDate,
  onSaveSchedule,
  onStartDay,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const overview = React.useMemo(
    () => buildWeekScheduleOverview(program, sessions, cardioLogs, referenceDate),
    [program, sessions, cardioLogs, referenceDate],
  );
  const schedule = React.useMemo(() => getValidWeekdaySchedule(program), [program]);

  const handleAssignDay = async (weekday: WeekdayIndex, dayId: string) => {
    const next: Partial<Record<WeekdayIndex, string>> = {
      ...schedule,
    };
    if (!dayId) {
      delete next[weekday];
    } else {
      next[weekday] = dayId;
    }
    await onSaveSchedule(next);
  };

  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary-500/15 text-primary-600 dark:text-primary-400">
            <CalendarDays size={16} />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-content leading-tight">Weekly Schedule</h3>
            <p className="text-[11px] text-muted tabular-nums">
              {overview.plannedCount > 0
                ? `${overview.completedPlannedCount}/${overview.plannedCount} scheduled workouts · ${overview.adherencePct}% adherence`
                : 'Pin days to automate Today’s workout & reminders'}
            </p>
            {overview.plannedCount > 0 && (
              <p className="text-[11px] text-muted">Complete this program’s workout on its scheduled day to count.</p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsEditing((prev) => !prev)}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-content/10 bg-surface/60 px-2.5 py-1.5 text-[11px] font-bold text-content hover:border-primary-500/35 transition-colors cursor-pointer"
        >
          <span>{isEditing ? 'Done' : 'Pin Days'}</span>
          {isEditing ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>

      {/* Mon–Sun Strip */}
      <div className="grid grid-cols-7 gap-1.5">
        {overview.days.map((cell) => {
          const isCompleted = cell.status === 'completed';
          const isDue = cell.status === 'today_due';
          const isMissed = cell.status === 'missed';
          const isUpcoming = cell.status === 'upcoming';

          const boxClass = isCompleted
            ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
            : isDue
              ? 'border-primary-500/60 bg-primary-500/18 text-primary-700 dark:text-primary-300 ring-1 ring-primary-500/35'
              : isMissed
                ? 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                : isUpcoming
                  ? 'border-content/15 bg-surface/60 text-content'
                  : 'border-content/8 bg-page/25 text-muted/75';

          const clickable = Boolean(cell.scheduledDay && onStartDay);

          return (
            <button
              key={cell.dateKey}
              type="button"
              disabled={!clickable}
              onClick={() => {
                if (cell.scheduledDay && onStartDay) onStartDay(cell.scheduledDay.id);
              }}
              title={
                cell.scheduledDay
                  ? `${cell.full}: ${cell.scheduledDay.name}`
                  : `${cell.full}: Rest`
              }
              className={cn(
                'flex flex-col items-center justify-between rounded-xl border px-1 py-2 text-center transition-all min-h-[62px]',
                boxClass,
                clickable ? 'cursor-pointer hover:scale-[1.03] active:scale-95' : 'cursor-default',
              )}
            >
              <span className="text-[9px] font-black uppercase tracking-wider">
                {cell.short}
              </span>
              <span className="font-mono text-xs font-extrabold tabular-nums">
                {isCompleted ? <CheckCircle2 size={14} className="mx-auto" /> : cell.dayOfMonth}
              </span>
              <span className="w-full truncate text-[8px] font-bold leading-tight">
                {cell.scheduledDay
                  ? cell.scheduledDay.name.split(' ')[0]
                  : cell.completedCardio
                    ? 'Cardio'
                    : 'Rest'}
              </span>
            </button>
          );
        })}
      </div>

      {/* Quick Today Prompt if a pinned workout is waiting */}
      {overview.todayScheduledDay && !overview.todayCompleted && !isEditing && onStartDay && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-primary-500/25 bg-primary-500/10 px-3 py-2">
          <div className="flex min-w-0 items-center gap-1.5 text-xs">
            <Sparkles size={13} className="shrink-0 text-primary-600 dark:text-primary-400" />
            <span className="truncate font-bold text-content">
              Scheduled today: {overview.todayScheduledDay.name}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onStartDay(overview.todayScheduledDay!.id)}
            className="shrink-0 rounded-lg bg-primary-500 px-2.5 py-1 text-[10px] font-black uppercase text-white hover:bg-primary-400 transition-colors cursor-pointer"
          >
            Train
          </button>
        </div>
      )}

      {/* Expandable Weekday Pinning Grid */}
      {isEditing && (
        <div className="mt-3 space-y-2 border-t border-content/10 pt-3">
          <p className="text-[11px] font-semibold text-muted">
            Assign each weekday to a workout day or Rest:
          </p>
          <div className="grid gap-1.5">
            {WEEKDAYS_MON_FIRST.map((wd) => {
              const currentDayId = schedule[wd.index] || '';
              return (
                <div
                  key={wd.index}
                  className="flex items-center justify-between gap-2 rounded-xl border border-content/8 bg-page/30 px-3 py-1.5"
                >
                  <span className="text-xs font-bold text-content w-24 shrink-0">
                    {wd.full}
                  </span>
                  <select
                    aria-label={`Workout for ${wd.full}`}
                    value={currentDayId}
                    onChange={(e) => handleAssignDay(wd.index, e.target.value)}
                    className="flex-1 min-w-0 rounded-lg border border-content/15 bg-card px-2.5 py-1.5 text-xs font-bold text-content outline-none cursor-pointer"
                  >
                    <option value="">Rest / Flexible</option>
                    {program.days.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
};
