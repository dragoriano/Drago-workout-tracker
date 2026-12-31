import { useRef, useState, type FormEvent } from 'react';
import { Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import type { AppSettings, WorkoutProgram } from '../../types';
import { resolveActiveGym } from '../../utils/gymInventory';
import { JOINT_AREAS } from '../../utils/jointGuard';
import { EXPERIENCE_LEVEL_META } from '../../utils/programBlueprints';
import {
  generateSmartProgram, SMART_PROGRAM_GOALS, SMART_PROGRAM_MINUTES,
  type SmartProgramOptions, type SmartProgramPreview,
} from '../../utils/smartProgram';
import { WEEKDAYS_MON_FIRST } from '../../utils/weeklySchedule';

interface SmartProgramGeneratorProps {
  settings: AppSettings;
  onSave: (program: WorkoutProgram) => Promise<void>;
}

const EQUIPMENT_OPTIONS: ReadonlyArray<{ value: SmartProgramOptions['equipmentProfile']; label: string }> = [
  { value: 'full_gym', label: 'Full gym' },
  { value: 'dumbbells_only', label: 'Dumbbells and bench' },
  { value: 'home_gym', label: 'Barbell, rack, dumbbells and bench' },
  { value: 'calisthenics', label: 'Calisthenics with fixed bars' },
];
const TRAINING_DAYS = [1, 2, 3, 4, 5, 6];
const SELECT_CLASS = 'h-11 w-full min-w-0 rounded-xl border border-content/15 bg-surface px-2 text-base font-normal text-content focus-visible:outline-2 focus-visible:outline-primary-500 sm:text-sm';

export function SmartProgramGenerator({ settings, onSave }: SmartProgramGeneratorProps) {
  const [choices, setChoices] = useState<Partial<SmartProgramOptions>>({});
  const [review, setReview] = useState<{ key: string; preview: SmartProgramPreview }>();
  const [saved, setSaved] = useState<WorkoutProgram>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const savingRef = useRef(false);
  const options: SmartProgramOptions = {
    goal: choices.goal ?? 'General Fitness',
    equipmentProfile: choices.equipmentProfile ?? resolveActiveGym(settings).equipmentPreset,
    experienceLevel: choices.experienceLevel ?? settings.trainingExperience ?? 'beginner',
    daysPerWeek: choices.daysPerWeek ?? 3,
    minutes: choices.minutes ?? 30,
    flaggedJoints: settings.flaggedJoints,
    weightUnit: settings.weightUnit,
  };
  const optionsKey = JSON.stringify(options);
  const preview = review?.key === optionsKey ? review.preview : undefined;
  const flags = JOINT_AREAS.filter(({ id }) => settings.flaggedJoints?.includes(id));

  const updateChoice = (choice: Partial<SmartProgramOptions>) => {
    setChoices((previous) => ({ ...previous, ...choice }));
    setReview(undefined);
    setSaved(undefined);
    setError(false);
  };

  const showPreview = (event: FormEvent) => {
    event.preventDefault();
    if (savingRef.current) return;
    setReview({ key: optionsKey, preview: generateSmartProgram(options) });
    setSaved(undefined);
    setError(false);
  };

  const saveProgram = async () => {
    if (!preview?.program || saved || savingRef.current) return;
    savingRef.current = true;
    setError(false);
    setSaving(true);
    try {
      await onSave(preview.program);
      setSaved(preview.program);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary-500/15 text-primary-600 dark:text-primary-400">
          <Sparkles size={16} aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-extrabold text-content">Smart Program Generator</h2>
          <p className="text-sm text-muted">Build a weekly plan that fits your goal, equipment, and time.</p>
        </div>
      </div>

      <form onSubmit={showPreview} className="space-y-3">
        <fieldset disabled={saving} className="grid min-w-0 grid-cols-1 gap-3 text-sm font-semibold text-content sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1">
            Goal
            <select className={SELECT_CLASS} value={options.goal} onChange={(event) => updateChoice({ goal: event.target.value as SmartProgramOptions['goal'] })}>
              {SMART_PROGRAM_GOALS.map((goal) => <option key={goal} value={goal}>{goal}</option>)}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            Equipment
            <select className={SELECT_CLASS} value={options.equipmentProfile} onChange={(event) => updateChoice({ equipmentProfile: event.target.value as SmartProgramOptions['equipmentProfile'] })}>
              {EQUIPMENT_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            Training days per week
            <select className={SELECT_CLASS} value={options.daysPerWeek} onChange={(event) => updateChoice({ daysPerWeek: Number(event.target.value) as SmartProgramOptions['daysPerWeek'] })}>
              {TRAINING_DAYS.map((days) => <option key={days} value={days}>{days}</option>)}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            Minutes per workout
            <select className={SELECT_CLASS} value={options.minutes} onChange={(event) => updateChoice({ minutes: Number(event.target.value) as SmartProgramOptions['minutes'] })}>
              {SMART_PROGRAM_MINUTES.map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            Experience
            <select className={SELECT_CLASS} value={options.experienceLevel} onChange={(event) => updateChoice({ experienceLevel: event.target.value as SmartProgramOptions['experienceLevel'] })}>
              {EXPERIENCE_LEVEL_META.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </fieldset>
        {flags.length > 0 && <p className="text-sm text-muted">Joint flags applied from Settings ({flags.map(({ label }) => label).join(', ')}).</p>}
        <Button type="submit" variant="secondary" size="sm" disabled={saving} className="w-full sm:w-auto">
          Preview smart program
        </Button>
      </form>

      {preview && (
        <div data-testid="smart-program-preview" className="space-y-3 border-t border-content/10 pt-4">
          {preview.notes.length > 0 && (
            <ul aria-label="Program notes" className="space-y-1 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
              {preview.notes.map((note) => <li key={note}>{note}</li>)}
            </ul>
          )}
          {preview.program && (
            <>
              <h3 className="text-sm font-bold text-content">{preview.program.name}</h3>
              <p className="text-sm text-muted">Estimates include a warm-up, setup, and rest. Set your working weights when you train.</p>
              <ul className="space-y-2">
                {preview.program.days.map((day, index) => (
                  <li key={day.id} className="rounded-2xl border border-content/10 bg-surface/60 p-3">
                    <h4 className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm font-bold text-content">
                      <span>{WEEKDAYS_MON_FIRST.find(({ index }) => preview.program?.weekdaySchedule?.[index] === day.id)?.short} · {day.name}</span>
                      <span className="shrink-0 text-xs font-medium text-muted">{preview.estimatedMinutes[index].min}–{preview.estimatedMinutes[index].max} min</span>
                    </h4>
                    <ul className="mt-2 space-y-1 text-sm text-muted">
                      {day.exercises.map((exercise) => {
                        const { duration, reps } = exercise.sets[0];
                        return (
                          <li key={exercise.id} className="flex items-baseline justify-between gap-2">
                            <span className="min-w-0 break-words">{exercise.name}</span>
                            <span className="shrink-0 tabular-nums">{exercise.sets.length} × {duration ? `${duration}s` : reps}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                ))}
              </ul>
              {!saved && (
                <Button type="button" size="sm" disabled={saving} onClick={() => void saveProgram()} className="w-full sm:w-auto">
                  {saving ? 'Saving…' : 'Save paused program'}
                </Button>
              )}
              {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">Couldn’t save the program. Try again.</p>}
            </>
          )}
        </div>
      )}
      {saved && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-content">
          <p>Program saved as paused.</p>
          <Button asChild variant="secondary" size="sm"><Link to={`/workout/${saved.id}`}>Open program</Link></Button>
        </div>
      )}
    </Card>
  );
}
