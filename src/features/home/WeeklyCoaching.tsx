import { useMemo } from 'react';
import { Card } from '../../components/ui/Card';
import type { CustomExercise, WorkoutSession } from '../../types';
import { formatDurationCompact } from '../../utils/exerciseModes';
import type { WeightUnit } from '../../utils/strength';
import { computeWeeklyCoaching, type WeeklyExerciseProgress } from '../../utils/weeklyCoaching';

interface WeeklyCoachingProps {
  sessions: WorkoutSession[];
  customExercises: CustomExercise[];
  unit: WeightUnit;
  now: number;
  recoveryPriority?: boolean;
}

function formatProgress(item: WeeklyExerciseProgress, unit: WeightUnit): string {
  const weightUnit = item.unitKnown ? unit : 'recorded units';
  if (item.metric === 'estimated_1rm') {
    return `Estimated max for 1 rep rose from ${item.previous} to ${item.current} ${weightUnit}.`;
  }
  const value = item.metric === 'hold_seconds'
    ? `Longest hold rose from ${formatDurationCompact(item.previous)} to ${formatDurationCompact(item.current)}`
    : `Best set rose from ${item.previous} to ${item.current} reps`;
  if (!item.load) return `${value} at bodyweight.`;
  const loadType = item.assisted ? 'assistance' : 'added weight';
  return `${value} with the same ${item.load} ${weightUnit} of ${loadType}.`;
}

export function WeeklyCoaching({ sessions, customExercises, unit, now, recoveryPriority }: WeeklyCoachingProps) {
  const review = useMemo(
    () => computeWeeklyCoaching(sessions, { customExercises, unit, now }),
    [sessions, customExercises, unit, now],
  );
  const { current, previous, muscleGaps, exerciseProgress } = review;
  const focus = muscleGaps[0];
  const topExercise = exerciseProgress[0];
  let nextStep: string;
  if (recoveryPriority) {
    nextStep = 'Keep your next session easy. Wait until your recovery improves or your lighter week ends before adding sets or load.';
  } else if (focus) {
    nextStep = `If ${focus.muscle.toLowerCase()} is a priority and you feel recovered, bring back one set of ${focus.exerciseName} on your next suitable day.`;
  } else if (topExercise) {
    nextStep = `Keep ${topExercise.exerciseName} in your next suitable session and see if you can repeat the result with good form.`;
  } else if (current.effort.workingSetsCount > 0 && current.effort.ratedSetsCount === 0) {
    nextStep = 'Rate the effort of a few working sets next time so you can compare how hard each week felt.';
  } else if (current.sessionsCount > 0) {
    nextStep = 'Repeat an exercise from this week with the same setup to build a comparison.';
  } else {
    nextStep = 'Log your next workout to start a weekly comparison.';
  }

  return (
    <Card className="space-y-4">
      <header>
        <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-content">Weekly Training Review</h2>
        <p className="mt-0.5 text-xs font-medium text-muted">{review.dateRangeLabel} · Compared with the prior 7 days</p>
      </header>

      <dl className="grid grid-cols-2 gap-2.5">
        <div className="min-w-0 rounded-2xl bg-page/40 p-3">
          <dt className="text-xs font-medium text-muted">Workouts</dt>
          <dd className="mt-0.5 text-base font-bold text-content tabular-nums">
            {current.sessionsCount} <span className="text-xs font-medium text-muted">vs {previous.sessionsCount}</span>
          </dd>
        </div>
        <div className="min-w-0 rounded-2xl bg-page/40 p-3">
          <dt className="text-xs font-medium text-muted">Working sets</dt>
          <dd className="mt-0.5 text-base font-bold text-content tabular-nums">
            {current.effort.workingSetsCount} <span className="text-xs font-medium text-muted">vs {previous.effort.workingSetsCount}</span>
          </dd>
        </div>
      </dl>

      {current.effort.avgRpe !== null && (
        <p className="text-xs leading-relaxed text-muted">
          <span className="font-bold text-content">Effort</span>{' '}
          averaged {current.effort.avgRpe}/10 across {current.effort.ratedSetsCount} rated sets.
          {previous.effort.avgRpe !== null && (
            <> Previously {previous.effort.avgRpe}/10 across {previous.effort.ratedSetsCount} rated sets.</>
          )}
        </p>
      )}

      {exerciseProgress.length > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-sm font-bold text-content">Exercises showing progress</h3>
          <ul className="space-y-1.5">
            {exerciseProgress.map((item) => (
              <li key={item.exerciseName} className="text-xs leading-relaxed text-muted break-words">
                <span className="font-bold text-content">{item.exerciseName}</span> · {formatProgress(item, unit)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {muscleGaps.length > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-sm font-bold text-content">Muscles with less direct work</h3>
          <ul className="space-y-1">
            {muscleGaps.map((gap) => (
              <li key={gap.muscle} className="text-xs leading-relaxed text-muted">
                <span className="font-bold text-content">{gap.muscle}</span> · {gap.currentSets} direct sets, down from {gap.previousSets}.
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-2xl border border-content/10 bg-page/40 p-3">
        <h3 className="text-sm font-bold text-content">Next step</h3>
        <p className="mt-0.5 text-xs leading-relaxed text-muted break-words">{nextStep}</p>
      </section>
    </Card>
  );
}
