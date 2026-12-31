import { ArrowUpRight, CalendarDays, Target } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { Progress } from '../../components/ui/Progress';
import { useAppStore } from '../../store/useAppStore';
import type { Goal, WorkoutProgram } from '../../types';
import { computeGoalProgressPercent } from '../../utils/goalsSync';
import type { RecoveryForecast } from '../../utils/recoveryForecast';
import type { dailyCoaching } from '../../utils/dailyCoaching';
import { AdaptiveProgramBuilder } from '../workouts/AdaptiveProgramBuilder';
import { WeeklyCoaching } from './WeeklyCoaching';
import { LiftReview } from './LiftReview';

interface DashboardProps {
  now: number;
  program: WorkoutProgram | null;
  forecast: RecoveryForecast;
  goals: Goal[];
  decision: ReturnType<typeof dailyCoaching>;
}

const linkStyle = 'inline-flex items-center gap-1 text-sm font-bold text-primary-700 dark:text-primary-300';

function Forecast({ forecast }: { forecast: RecoveryForecast }) {
  const { rows, margin, advisory, today, isDeloadWeek } = forecast;
  return (
    <Card className="space-y-3">
      <h2 className="text-base font-extrabold tracking-tight">Recovery forecast</h2>
      {rows.length ? (
        <>
          <p className="text-xs leading-relaxed text-muted">Estimated recovery if you rest. The forecast uses your latest sets, effort and time since training.</p>
          <table className="w-full text-right text-xs tabular-nums">
            <thead className="text-muted"><tr><th className="text-left">Muscle</th><th>Now</th><th>+24h</th><th>+48h</th></tr></thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.muscle} className="border-b border-content/10">
                  <th scope="row" className="py-2 text-left">{row.muscle}</th>
                  {[row.current, row.tomorrow, row.later].map((value, i) => (
                    <td key={i} className={value < 85 ? 'font-bold text-amber-800 dark:text-amber-300' : 'text-muted'}>{value}%</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs leading-relaxed text-muted">
            {margin.gap === null
              ? 'For a personal estimate, check in on at least three days after training and three other days within six weeks.'
              : margin.hours
                ? 'Readiness averaged ' + margin.gap + ' points lower across ' + margin.after + ' days after training than on ' +
                  margin.other + ' other days. Your recovery estimates include ' + margin.hours + ' extra hours.'
                : 'Your last six weeks of check-ins show less than a 10-point drop after training. Standard estimates apply.'}
          </p>
        </>
      ) : <p className="text-sm text-muted">Log a working set this week to see a two-day forecast.</p>}
      <div className="rounded-2xl bg-content/5 p-3 text-xs leading-relaxed">
        <p className="mb-1 font-bold">{today ? 'Today’s check-in · ' + today.score + '/100' : 'Deload guidance'}</p>
        {isDeloadWeek ? 'Follow your planned lighter week.' : advisory ? advisory.rationale :
          'Watch for low readiness across the week alongside repeated hard sets or unusually high volume. When signals overlap, consider a lighter week.'}
      </div>
    </Card>
  );
}

export default function CoachingDashboard({ now, program, forecast, goals, decision }: DashboardProps) {
  const sessions = useAppStore(s => s.sessions);
  const customExercises = useAppStore(s => s.customExercises);
  const settings = useAppStore(s => s.settings);
  const saveProgram = useAppStore(s => s.saveProgram);
  return (
    <div className="space-y-4 text-content">
      <p className="px-2 text-sm leading-relaxed text-muted break-words">{decision.reason}</p>
      <WeeklyCoaching sessions={sessions} customExercises={customExercises} unit={settings?.weightUnit ?? 'kg'}
        now={now} recoveryPriority={decision.cautious} />
      {settings?.smartSuggestions && <LiftReview sessions={sessions} now={now} unit={settings.weightUnit ?? 'kg'} />}
      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-extrabold"><Target size={17} /> Active goals</h2>
          <Link className={linkStyle} to="/goals">{goals.length ? 'Manage' : 'Set a goal'} <ArrowUpRight size={15} /></Link>
        </div>
        {!goals.length && <p className="text-sm text-muted">Link an exercise goal to see it when that lift comes up.</p>}
        {goals.slice(0, 3).map(goal => (
          <div key={goal.id} className="space-y-1.5">
            <p className="text-sm font-semibold break-words">{goal.title}</p>
            <Progress value={computeGoalProgressPercent(goal)} aria-label={goal.title} />
            <p className="text-xs tabular-nums text-muted">{goal.currentValue} / {goal.targetValue} {goal.unit}</p>
          </div>
        ))}
        <Link className={linkStyle} to="/stats">Compare training trends <ArrowUpRight size={15} /></Link>
      </Card>
      <Forecast forecast={forecast} />
      <h2 className="flex items-center gap-2 px-1 font-extrabold"><CalendarDays size={18} />Next week</h2>
      {program && settings && program.days.length > 0 ? (
        <>
          <p className="px-1 text-sm text-muted break-words">{program.name} · Review a separate copy before changing your routine.</p>
          <AdaptiveProgramBuilder key={program.id} program={program} sessions={sessions} customExercises={customExercises}
            settings={settings} recoveryPriority={forecast.priority} onSave={saveProgram} />
        </>
      ) : <Link className={linkStyle} to="/workouts">Choose a program to adapt <ArrowUpRight size={15} /></Link>}
      <Link className={linkStyle} to="/workouts?build=smart">Build a program for your schedule <ArrowUpRight size={15} /></Link>
    </div>
  );
}
