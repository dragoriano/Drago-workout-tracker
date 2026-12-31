import { useEffect, useState } from 'react';
import { getNextLocalMidnight } from '../../utils/weeklySchedule';

export function useLocalClock(refreshInterval?: number): number {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let timer: number;
    const refresh = () => {
      const time = Date.now();
      setNow(time);
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, Math.min(getNextLocalMidnight(time) - time, refreshInterval ?? Infinity));
    };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refreshInterval]);

  return now;
}
