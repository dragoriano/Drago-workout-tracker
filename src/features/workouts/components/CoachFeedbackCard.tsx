import { useRef, useState } from 'react';
import { Check, MessageSquare } from 'lucide-react';
import type { CoachFeedback, WorkoutSession } from '../../../types';
import { feedbackLabels, rateableTargets } from '../../../utils/coachFeedback';
import { useAppStore } from '../../../store/useAppStore';
import { SessionConflictError } from '../../../storage/db';

export function CoachFeedbackCard({ session, unit }: { session: WorkoutSession; unit: 'kg' | 'lbs' }) {
  const save = useAppStore(state => state.rateCoachTarget);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const writing = useRef(false);
  const exercises = (session.exercisesSnapshot ?? []).map(exercise => ({
    exercise, sets: rateableTargets(exercise),
  })).filter(row => row.sets.length > 0);
  if (!exercises.length) return null;

  const rate = async (id: string, feedback?: CoachFeedback) => {
    if (writing.current) return;
    writing.current = true;
    setBusy(id);
    setError('');
    try {
      await save(session, id, feedback);
    } catch (error) {
      setError(error instanceof SessionConflictError ? error.message : 'Couldn’t save the rating. Please try again.');
    } finally {
      writing.current = false;
      setBusy(null);
    }
  };

  return (
    <section className="rounded-2xl border border-content/10 bg-card p-4 text-content" aria-label="Coach feedback">
      <h2 className="flex items-center gap-2 text-base font-extrabold">
        <MessageSquare size={17} aria-hidden="true" /> How were the targets?
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-muted">Rate each lift once. Smart Coach uses your rating alongside your logged sets when planning the next workout.</p>
      {exercises.map(({ exercise, sets }) => {
        const first = sets[0].coachTarget!;
        const rating = first.feedback;
        return (
          <fieldset key={exercise.id} disabled={busy !== null} className="mt-4 min-w-0">
            <legend className="max-w-full break-words text-sm font-bold">{exercise.name}</legend>
            <p className="mt-0.5 text-xs tabular-nums text-muted">
              {sets.length > 1 ? 'First target' : 'Target'} {first.weight} {unit} × {first.reps} · Logged {sets[0].weight} {unit} × {sets[0].reps}
            </p>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {(['too_easy', 'helpful', 'too_hard'] as const).map(value => (
                <button key={value} type="button" aria-pressed={rating === value}
                  className="flex min-h-11 flex-wrap items-center justify-center gap-1 rounded-xl border border-content/15 bg-content/5 px-1 text-xs font-bold aria-pressed:border-primary-500 aria-pressed:bg-primary-500/15 aria-pressed:text-primary-700 dark:aria-pressed:text-primary-300"
                  onClick={() => void rate(exercise.id, rating === value ? undefined : value)}>
                  {rating === value && <Check size={13} aria-hidden="true" />}{feedbackLabels[value]}
                </button>
              ))}
            </div>
            <p role="status" className="mt-1 text-xs text-muted">
              {busy === exercise.id ? 'Saving…' : rating ? 'Saved with this workout. Tap again to clear.' : ''}
            </p>
          </fieldset>
        );
      })}
      {error && <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
    </section>
  );
}
