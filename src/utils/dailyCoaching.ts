import type { Goal, WorkoutDay } from '../types';
import type { RecoveryForecast } from './recoveryForecast';
import type { BroadMuscleGroup } from './muscleRecovery';

interface DailyInput {
  day?: WorkoutDay | null;
  forecast: RecoveryForecast;
  activeGoals: Goal[];
  targets: BroadMuscleGroup[];
  draft?: string;
  alternative?: string;
  scheduled: boolean;
}

export function dailyCoaching({ day, forecast, activeGoals, targets, draft, alternative, scheduled }: DailyInput) {
  const { advisory, today, rows } = forecast;
  const focus = activeGoals.find(goal => goal.linkedExerciseName && day?.exercises.some(ex =>
    ex.name.trim().toLowerCase() === goal.linkedExerciseName!.trim().toLowerCase()));
  const limiting = rows.find(row => targets.includes(row.muscle) && row.current < 85);
  const cautious = forecast.priority || Boolean(day?.isDeloadDay || limiting);
  if (draft) return { title: 'Finish your open workout', reason: draft + ' is saved on this device. Resume it before starting another session.', cautious };
  if (forecast.isDeloadWeek || day?.isDeloadDay) return {
    title: 'Keep the planned deload', reason: 'Your program already calls for lighter training. Keep the reduced targets and reassess after the session.', cautious,
  };
  if (advisory) return {
    title: advisory.level === 'deload_recommended' ? 'Consider an early deload' : 'Ease the load today',
    reason: advisory.rationale, cautious,
  };
  if (today && today.score < 60) return {
    title: today.score < 40 ? 'Consider a rest day' : 'Leave a few reps in reserve',
    reason: 'Your check-in scored ' + today.score + '/100. Keep any training easy and check in again tomorrow.', cautious,
  };
  if (!day || day.exercises.length === 0) return {
    title: 'Choose your next workout', reason: 'Start with a quick workout or pick a program. Logged sets build your weekly review.', cautious,
  };
  if (limiting) return {
    title: 'Give ' + limiting.muscle.toLowerCase() + ' more time',
    reason: limiting.muscle + ' is at an estimated ' + limiting.current + '% recovery. ' +
      (alternative ? 'Compare ' + alternative + ' above before starting.' : 'Consider a lighter session or rest, then check again tomorrow.'),
    cautious,
  };
  if (focus) return { title: 'Work toward ' + focus.title, reason: day.name + ' includes ' + focus.linkedExerciseName +
    '. Log your working sets to track this goal.', cautious };
  return {
    title: scheduled ? 'Follow today’s scheduled workout' : 'Review your next workout',
    reason: day.name + (scheduled ? ' is pinned to today.' : ' is selected on Home.') +
      ' Log your working sets' + (today ? ' and compare your results this week.' : ' and check how you feel before increasing weight.'),
    cautious,
  };
}
