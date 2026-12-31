import { useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import type { AppSettings, CustomExercise, WorkoutProgram, WorkoutSession } from '../../types';
import { createAdaptiveProgramCopy, previewAdaptiveProgram, type AdaptiveProgramPreview } from '../../utils/adaptiveProgram';
import { WEEKDAYS_MON_FIRST } from '../../utils/weeklySchedule';

interface AdaptiveProgramBuilderProps {
  key?: string;
  program: WorkoutProgram;
  sessions: WorkoutSession[];
  customExercises: CustomExercise[];
  settings: AppSettings;
  recoveryPriority?: boolean;
  onSave: (program: WorkoutProgram) => Promise<void>;
}

export function AdaptiveProgramBuilder({
  program, sessions, customExercises, settings, recoveryPriority, onSave,
}: AdaptiveProgramBuilderProps) {
  const [review, setReview] = useState<{
    preview: AdaptiveProgramPreview;
    program: WorkoutProgram;
    sessions: WorkoutSession[];
    customExercises: CustomExercise[];
    settings: AppSettings;
    recoveryPriority?: boolean;
  } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedCopyId, setSavedCopyId] = useState<string>();
  const [error, setError] = useState(false);
  const pendingCopy = useRef<WorkoutProgram | null>(null);
  const savingRef = useRef(false);

  const preview = review?.preview;
  const isStale = review && (review.program !== program || review.sessions !== sessions
    || review.customExercises !== customExercises || review.settings !== settings
    || review.recoveryPriority !== recoveryPriority);
  const canSave = preview && !isStale && preview.changes.length > 0 && preview.blockers.length === 0;

  const openPreview = () => {
    pendingCopy.current = null;
    const input = { program, sessions, customExercises, settings, recoveryPriority };
    setReview({ ...input, preview: previewAdaptiveProgram(input) });
    setSavedCopyId(undefined);
    setError(false);
  };

  const saveCopy = async () => {
    setConfirming(false);
    if (savingRef.current || !canSave || savedCopyId) return;
    savingRef.current = true;
    setSaving(true);
    setError(false);
    try {
      const copy = pendingCopy.current ?? createAdaptiveProgramCopy(program, preview);
      pendingCopy.current = copy;
      await onSave(copy);
      setSavedCopyId(copy.id);
    } catch {
      setError(true);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary-500/15 text-primary-600 dark:text-primary-400">
          <Sparkles size={16} aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-extrabold text-content">Adaptive Program Builder</h3>
          <p className="text-sm text-muted">Review changes to your training plan based on recently logged workouts.</p>
        </div>
      </div>

      {(!preview || isStale) && (
        <Button type="button" variant="secondary" size="sm" onClick={openPreview} disabled={saving} className="w-full sm:w-auto">
          {isStale ? 'Refresh adaptive preview' : 'Preview adaptive plan'}
        </Button>
      )}

      {preview && !isStale && (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl border border-content/10 bg-surface/60 p-3">
              <dt className="text-xs font-semibold text-muted">{preview.hasWeekdaySchedule ? 'Training days per week' : 'Training days per rotation'}</dt>
              <dd className="mt-1 text-sm font-bold tabular-nums text-content">
                {preview.beforeDays} → {preview.afterDays}
              </dd>
            </div>
            <div className="rounded-2xl border border-content/10 bg-surface/60 p-3">
              <dt className="text-xs font-semibold text-muted">{preview.hasWeekdaySchedule ? 'Working sets per week' : 'Working sets per rotation'}</dt>
              <dd className="mt-1 text-sm font-bold tabular-nums text-content">
                {preview.beforeSets} → {preview.afterSets}
              </dd>
            </div>
          </dl>

          {preview.changes.length > 0 && (
            <ul className="divide-y divide-content/10 rounded-2xl border border-content/10 px-3">
              {preview.changes.map((change, index) => (
                <li key={`${change.title}-${index}`} className="space-y-0.5 break-words py-3">
                  <p className="text-sm font-semibold text-content">{change.title}</p>
                  <p className="text-sm text-muted">{change.reason}</p>
                </li>
              ))}
            </ul>
          )}

          {preview.beforeDays !== preview.afterDays && preview.weekdaySchedule && (
            <p className="text-sm text-muted">
              Scheduled days are {WEEKDAYS_MON_FIRST.filter(({ index }) => preview.weekdaySchedule?.[index]).map(({ short }) => short).join(', ')}.
            </p>
          )}
          {preview.notes.map((note) => <p key={note} className="text-sm text-muted">{note}</p>)}
          {preview.blockers.length > 0 && (
            <ul className="space-y-1 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
              {preview.blockers.map((blocker, index) => <li key={`${blocker}-${index}`}>{blocker}</li>)}
            </ul>
          )}
          {canSave && !savedCopyId && (
            <Button type="button" size="sm" disabled={saving} onClick={() => setConfirming(true)} className="w-full sm:w-auto">
              {saving ? 'Saving…' : 'Save paused copy'}
            </Button>
          )}
          {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">Couldn’t save the copy. Try again.</p>}
        </div>
      )}

      {savedCopyId && (
        <div className="flex flex-wrap items-center gap-2" role="status">
          <p className="text-sm text-content">Paused copy saved.</p>
          <Button asChild variant="secondary" size="sm">
            <Link to={`/workout/${savedCopyId}`}>Open copy</Link>
          </Button>
        </div>
      )}

      <ConfirmModal
        isOpen={confirming}
        title="Save adaptive plan?"
        message={program.mesocycle
          ? 'Save these changes in a paused copy with a new training block. Activate it from Programs when you are ready.'
          : 'Save these changes in a paused copy. Activate it from Programs when you are ready.'}
        confirmText="Save copy"
        onCancel={() => setConfirming(false)}
        onConfirm={() => { void saveCopy(); }}
      />
    </Card>
  );
}
