import { format, startOfDay, subDays } from 'date-fns';
import type { WorkoutSession } from '../types';

// Match the seven date labels in Stats, even across DST and year boundaries.
export function trainingWeek(sessions: WorkoutSession[], now: number) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = startOfDay(subDays(now, 6 - index));
    return { date: format(date, 'MMM d'), volume: 0, timestamp: date.getTime() };
  });
  const byDay = new Map(days.map(day => [day.timestamp, day]));
  const recent = sessions.filter(session => {
    if (!(session.date >= days[0].timestamp && session.date <= now)) return false;
    const day = byDay.get(startOfDay(session.date).getTime());
    if (!day) return false;
    if (Number.isFinite(session.totalVolume)) day.volume += session.totalVolume;
    return true;
  });
  return { days, recent, totalVolume: days.reduce((sum, day) => sum + day.volume, 0) };
}
