import type { WorkoutSession } from '../types';

type SessionTiming = Pick<WorkoutSession, 'date' | 'duration'>;

export function dateTimeLocalInput(timestamp: number): string {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (number: number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function durationMinutesInput(seconds: number): string {
  return String(Math.max(0, Math.round((seconds || 0) / 60)));
}

export function editedSessionTiming(
  original: SessionTiming, dateInput: string, durationInput: string,
): SessionTiming | { error: string } {
  const parsedDate = new Date(dateInput).getTime();
  if (!dateInput || !Number.isFinite(parsedDate)) {
    return { error: 'Please enter a valid workout date and time.' };
  }
  const minutes = Number(durationInput);
  if (!Number.isFinite(minutes) || minutes < 0) {
    return { error: 'Duration must be 0 or more minutes.' };
  }
  // The controls display minutes. Keep the saved seconds unless the value was edited.
  return {
    date: dateInput === dateTimeLocalInput(original.date) ? original.date : parsedDate,
    duration: durationInput.trim() !== '' && minutes === Number(durationMinutesInput(original.duration))
      ? original.duration
      : Math.round(minutes) * 60,
  };
}
