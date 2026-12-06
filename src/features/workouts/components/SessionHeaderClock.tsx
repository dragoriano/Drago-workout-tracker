import React, { useEffect, useState } from 'react';

function formatClockSeconds(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

interface SessionHeaderClockProps {
  startTime: number;
}

/**
 * Isolated 1-second workout clock so parent session state and set inputs do not re-render every second.
 */
export const SessionHeaderClock = React.memo(function SessionHeaderClock({
  startTime,
}: SessionHeaderClockProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(() =>
    Math.max(0, Math.floor((Date.now() - startTime) / 1000)),
  );

  useEffect(() => {
    setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
    const interval = window.setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [startTime]);

  return (
    <div className="liquid-glass shrink-0 rounded-xl px-2.5 py-1.5 font-mono text-xs font-bold text-primary-400 tabular-nums">
      {formatClockSeconds(elapsedSeconds)}
    </div>
  );
});
