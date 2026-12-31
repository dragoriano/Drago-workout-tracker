import { useState } from 'react';
import { Activity, ArrowLeftRight, Clock, Layers } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { AppDialog } from '../../components/ui/Dialog';
import type { WorkoutDay } from '../../types';
import type { AdaptiveDaySuggestion } from '../../utils/adaptiveDay';
import { isWorkingSet } from '../../utils/strength';
import { estimateWorkoutDurationMinutes } from '../../utils/workoutCoach';

function explainSets({ highEffortSets, belowTargetSets }: AdaptiveDaySuggestion) {
  const phrases: string[] = [];
  if (highEffortSets) phrases.push(`${highEffortSets} high-effort set${highEffortSets === 1 ? '' : 's'}`);
  if (belowTargetSets) phrases.push(`${belowTargetSets} set${belowTargetSets === 1 ? '' : 's'} below target`);
  return phrases.join(' and ');
}

function WorkoutSummary({ day }: { day: WorkoutDay }) {
  const time = estimateWorkoutDurationMinutes(day);
  const sets = day.exercises.reduce((count, exercise) => count + exercise.sets.filter(isWorkingSet).length, 0);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-muted">
        {time && <span className="flex items-center gap-1"><Clock size={13} />{time.min}–{time.max} min</span>}
        <span className="flex items-center gap-1"><Layers size={13} />{sets} working {sets === 1 ? 'set' : 'sets'}</span>
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer py-1 font-bold text-content">
          {day.exercises.length} {day.exercises.length === 1 ? 'exercise' : 'exercises'}
        </summary>
        <ul className="divide-y divide-content/10">
          {day.exercises.map(exercise => (
            <li key={exercise.id} className="flex justify-between gap-2 py-2">
              <span>{exercise.name}</span>
              <span className="shrink-0 text-muted">
                {exercise.sets.length} {exercise.sets.length === 1 ? 'set' : 'sets'}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

interface Props {
  key?: string;
  planned: WorkoutDay;
  options: AdaptiveDaySuggestion[];
  preview?: AdaptiveDaySuggestion;
  onPreview: (dayId: string | null) => void;
}

export function AdaptiveWorkoutOptions({ planned, options, preview, onPreview }: Props) {
  const [comparing, setComparing] = useState(false);
  const first = options[0];
  if (!first) return null;

  const choose = (dayId: string | null) => {
    setComparing(false);
    onPreview(dayId);
  };
  const reason = `${first.muscle} recovery is estimated at ${first.recoveryPercent}%. You logged ${explainSets(first)} in the last 72 hours.`;
  const action = preview ? 'Restore ' + planned.name : 'Preview ' + first.day.name;

  return (
    <div className="rounded-2xl border border-content/10 bg-content/5 p-3 [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-bold text-content">
          <Activity size={16} className="shrink-0 text-primary-500" />
          {preview ? 'Alternative workout' : 'Another option today'}
        </p>
        <button type="button" aria-label="Compare workouts" aria-haspopup="dialog" onClick={() => setComparing(true)}
          className="-my-1 flex min-h-10 shrink-0 items-center gap-1 text-xs font-bold text-primary-700 dark:text-primary-300">
          <ArrowLeftRight size={14} />Compare
        </button>
      </div>
      {preview && (
        <p className="mt-1 text-sm font-medium text-content">
          {preview.day.exercises.slice(0, 3).map(exercise => exercise.name).join(' · ')}
          {preview.day.exercises.length > 3 && ` + ${preview.day.exercises.length - 3} more`}
        </p>
      )}
      <p className="mt-1 text-xs leading-relaxed text-muted" aria-live="polite">
        {preview ? 'Your program stays unchanged. Finishing this workout advances the rotation from this day.' : reason}
      </p>
      <Button type="button" variant="secondary" size="sm" className="mt-2 w-full min-w-0"
        aria-label={action} onClick={() => choose(preview ? null : first.day.id)}>
        <span className="truncate">{action}</span>
      </Button>

      <AppDialog open={comparing} onOpenChange={setComparing} title="Compare workouts"
        description="Preview a day without changing your program or schedule.">
        <div className="space-y-3 pb-4 text-content [overflow-wrap:anywhere]">
          <section className="space-y-2 rounded-2xl bg-content/5 p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold">{planned.name}</h3>
              <Badge variant="default" className="shrink-0">Planned</Badge>
            </div>
            <WorkoutSummary day={planned} />
            <p className="text-xs leading-relaxed text-muted">{reason}</p>
            {preview && <Button type="button" variant="secondary" className="w-full" size="sm"
              onClick={() => choose(null)}>Restore planned workout</Button>}
          </section>
          <p className="px-1 text-xs font-semibold text-muted">Alternatives ranked by estimated muscle recovery</p>
          {options.map(option => (
            <section key={option.day.id} className="space-y-2 rounded-2xl border border-content/10 bg-content/5 p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold">{option.day.name}</h3>
                <Badge variant="success" className="shrink-0">{option.lowestReadyPercent}% ready</Badge>
              </div>
              <p className="text-xs font-semibold text-primary-700 dark:text-primary-300">{option.targetMuscles.join(' · ')}</p>
              <WorkoutSummary day={option.day} />
              <Button type="button" className="w-full min-w-0" size="sm"
                variant={option === first ? 'primary' : 'secondary'}
                aria-label={(option === preview ? 'Keep ' : 'Preview ') + option.day.name}
                onClick={() => choose(option.day.id)}>
                <span className="truncate">{option === preview ? 'Keep ' : 'Preview '}{option.day.name}</span>
              </Button>
            </section>
          ))}
          <p className="px-1 text-xs leading-relaxed text-muted">
            The lowest estimate among a workout’s main muscle groups sets its score. Estimates use your logged sets and time since training.
          </p>
        </div>
      </AppDialog>
    </div>
  );
}
