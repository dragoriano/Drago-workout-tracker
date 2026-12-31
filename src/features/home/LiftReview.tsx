import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { Card } from '../../components/ui/Card';
import { feedbackLabels } from '../../utils/coachFeedback';
import { reviewRecentLifts } from '../../utils/liftReview';
import type { WorkoutSession } from '../../types';

const outcomeLabel = { met: 'met', short: 'fell short of', exceeded: 'exceeded' };

export function LiftReview({ sessions, now, unit }: { sessions: WorkoutSession[]; now: number; unit: 'kg' | 'lbs' }) {
  const rows = useMemo(() => reviewRecentLifts(sessions, now), [sessions, now]);
  if (!rows.length) return null;
  return (
    <Card>
      <h2 className="text-base font-extrabold">Lift progress</h2>
      <ul className="divide-y divide-content/10">
        {rows.map(({ name, sessionId, date, plateau, latestFeedback, priorOutcome, canRate }, index) => (
          <li key={index} className="pt-3 pb-2 last:pb-0">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="min-w-0 break-words text-sm font-bold">{name}</h3>
              <span className="shrink-0 text-xs text-muted">{format(date, 'MMM d')}</span>
            </div>
            {plateau && <p className="mt-1 text-xs leading-relaxed text-muted">
              Plateau detected · Same work at {plateau.weight} {unit} across {plateau.sessions} workouts. Check your next target before adding weight.
            </p>}
            {priorOutcome && <p className="mt-1 text-xs leading-relaxed text-muted">
              After “{feedbackLabels[priorOutcome.feedback]}”, you {outcomeLabel[priorOutcome.outcome]} the next target.
            </p>}
            <Link to={'/workout/summary/' + encodeURIComponent(sessionId)}
              className="inline-flex min-h-10 items-center text-xs font-bold text-primary-700 dark:text-primary-300">
              {latestFeedback ? feedbackLabels[latestFeedback] + ' · Edit rating' : canRate ? 'Rate the last target' : 'View workout'} →
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
