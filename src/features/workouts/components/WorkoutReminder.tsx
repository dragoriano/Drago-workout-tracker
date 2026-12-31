import { useEffect } from 'react';
import { useAppStore } from '../../../store/useAppStore';
import { cancelWorkoutReminder, scheduleWorkoutReminder } from '../../../utils/nativeHardware';
import { getNextReminderTimestamp } from '../../../utils/weeklySchedule';

/** Keeps the next reminder scheduled while the app is running, including after a restart. */
export function WorkoutReminder() {
  const enabled = useAppStore((s) => Boolean(s.settings?.workoutReminderEnabled));
  const time = useAppStore((s) => s.settings?.workoutReminderTime || '18:00');
  const program = useAppStore((s) => s.programs.find((p) => p.status === 'active') || s.programs[0] || null);

  useEffect(() => {
    if (!enabled) return;
    const schedule = () => {
      const next = getNextReminderTimestamp(time, program);
      if (next === null) return;
      void scheduleWorkoutReminder(
        next,
        'Time to Train',
        program ? `${program.name} session is ready.` : 'Keep your training streak alive!',
        schedule,
      );
    };
    schedule();
    return () => { void cancelWorkoutReminder(); };
  }, [enabled, time, program]);

  return null;
}
