import type {
  AppSettings,
  CardioLog,
  DailyFuelLog,
  Measurement,
  WorkoutSession,
} from '../types';
import { computeStreaks, computeTopEstimated1RMs, flattenPRs } from './analytics';
import { estimateCardioCalories } from './conditioning';
import { extractLatestBodyweightKg } from './bodyComposition';

export interface MonthlyReportData {
  periodDays: number;
  generatedAt: number;
  workoutsCount: number;
  totalVolume: number;
  avgDurationMin: number;
  prsCount: number;
  currentStreak: number;
  topLifts: Array<{ exercise: string; e1rm: number }>;
  cardioSessions: number;
  cardioMinutes: number;
  cardioCalories: number;
  hydrationDaysHit: number;
  hydrationTrackedDays: number;
  creatineDaysTaken: number;
  latestBodyweightKg: number | null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Aggregates trailing `days` (default 30) of resistance, cardio, hydration, PR, and body metrics.
 */
export function buildMonthlyReportData(params: {
  sessions: WorkoutSession[];
  cardioLogs?: CardioLog[];
  dailyFuelLogs?: DailyFuelLog[];
  measurements?: Measurement[];
  settings?: AppSettings | null;
  now?: number;
  days?: number;
}): MonthlyReportData {
  const {
    sessions,
    cardioLogs = [],
    dailyFuelLogs = [],
    measurements = [],
    settings,
    now = Date.now(),
    days = 30,
  } = params;

  const cutoff = now - days * 86_400_000;
  const periodSessions = sessions.filter((s) => s.date >= cutoff && s.date <= now);
  const totalVolume = Math.round(
    periodSessions.reduce((sum, s) => sum + (s.totalVolume || 0), 0),
  );
  const avgDurationMin =
    periodSessions.length > 0
      ? Math.round(
          periodSessions.reduce((sum, s) => sum + (s.duration || 0), 0) /
            periodSessions.length /
            60,
        )
      : 0;

  const prsCount = flattenPRs(periodSessions).length;
  const streaks = computeStreaks(sessions);
  const topLifts = computeTopEstimated1RMs(periodSessions)
    .slice(0, 5)
    .map((item) => ({
      exercise: item.exerciseName,
      e1rm: item.e1rm,
    }));

  const periodCardio = cardioLogs.filter((c) => c.date >= cutoff && c.date <= now + 60_000);
  const cardioMinutes = Math.round(
    periodCardio.reduce((sum, c) => sum + (c.durationMinutes || 0), 0),
  );
  const cardioCalories = Math.round(
    periodCardio.reduce(
      (sum, c) =>
        sum +
        (c.caloriesBurned ??
          estimateCardioCalories(c.activity, c.durationMinutes || 0, c.intensity)),
      0,
    ),
  );
  const hydrationGoal = settings?.hydrationGoalMl ?? 3000;
  const periodFuel = dailyFuelLogs.filter((f) => f.date >= cutoff && f.date <= now);
  const hydrationDaysHit = periodFuel.filter((f) => f.waterMl >= hydrationGoal).length;
  const creatineDaysTaken = periodFuel.filter((f) => f.creatineTaken).length;
  const latestBw = extractLatestBodyweightKg(measurements);

  return {
    periodDays: days,
    generatedAt: now,
    workoutsCount: periodSessions.length,
    totalVolume,
    avgDurationMin,
    prsCount,
    currentStreak: streaks.current,
    topLifts,
    cardioSessions: periodCardio.length,
    cardioMinutes,
    cardioCalories,
    hydrationDaysHit,
    hydrationTrackedDays: periodFuel.length,
    creatineDaysTaken,
    latestBodyweightKg: latestBw ? latestBw.kg : null,
  };
}

/**
 * Generates standalone print/PDF-ready HTML for the monthly training progress report.
 */
export function renderMonthlyReportHtml(
  report: MonthlyReportData,
  unit: 'kg' | 'lbs' = 'kg',
): string {
  const dateLabel = new Date(report.generatedAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const liftsHtml =
    report.topLifts.length > 0
      ? report.topLifts
          .map(
            (l) =>
              `<li><span>${escapeHtml(l.exercise)}</span><strong>${l.e1rm} ${escapeHtml(unit)} e1RM</strong></li>`,
          )
          .join('')
      : '<li><span>No weighted lifts recorded in this window</span><strong>—</strong></li>';

  const bwLine =
    report.latestBodyweightKg !== null
      ? `${unit === 'lbs' ? Math.round(report.latestBodyweightKg * 2.20462 * 10) / 10 : report.latestBodyweightKg} ${escapeHtml(unit)}`
      : 'Not logged';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Dragoriano ${report.periodDays}-Day Progress Report</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 32px auto; max-width: 720px; padding: 0 20px; }
  h1 { margin: 0; font-size: 24px; }
  .sub { color: #475569; font-size: 13px; margin: 4px 0 20px; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 20px; }
  .card { border: 1px solid #cbd5e1; border-radius: 12px; padding: 14px; background: #f8fafc; }
  .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; font-weight: 700; }
  .val { font-size: 22px; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
  h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.08em; color: #059669; margin: 22px 0 10px; }
  ul { list-style: none; padding: 0; margin: 0; border: 1px solid #cbd5e1; border-radius: 12px; overflow: hidden; }
  li { display: flex; justify-content: space-between; padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
  li:last-child { border-bottom: none; }
  @media print { body { margin: 0; } .no-print { display: none; } }
</style>
</head>
<body>
  <div style="display:flex;justify-content:space-between;align-items:center;">
    <div>
      <h1>Dragoriano ${report.periodDays}-Day Training Report</h1>
      <p class="sub">Generated ${escapeHtml(dateLabel)} · Current Streak: ${report.currentStreak}d · Bodyweight: ${bwLine}</p>
    </div>
    <button class="no-print" onclick="window.print()" style="padding:8px 14px;border-radius:8px;border:1px solid #059669;background:#10b981;color:#fff;font-weight:700;cursor:pointer;">Print / Save PDF</button>
  </div>

  <div class="grid">
    <div class="card"><div class="label">Workouts</div><div class="val">${report.workoutsCount}</div></div>
    <div class="card"><div class="label">Total Volume</div><div class="val">${report.totalVolume.toLocaleString()} ${escapeHtml(unit)}</div></div>
    <div class="card"><div class="label">PRs Set</div><div class="val">${report.prsCount}</div></div>
    <div class="card"><div class="label">Avg Duration</div><div class="val">${report.avgDurationMin} min</div></div>
    <div class="card"><div class="label">Cardio &amp; HIIT</div><div class="val">${report.cardioMinutes} min (${report.cardioSessions})</div></div>
    <div class="card"><div class="label">Hydration Goals Hit</div><div class="val">${report.hydrationDaysHit}/${report.hydrationTrackedDays || 0} days</div></div>
  </div>

  <h2>Top Estimated 1RMs</h2>
  <ul>${liftsHtml}</ul>

  <h2>Conditioning &amp; Fuel Summary</h2>
  <ul>
    <li><span>Estimated Cardio Energy Burn</span><strong>${report.cardioCalories.toLocaleString()} kcal</strong></li>
    <li><span>Creatine 5g Days Completed</span><strong>${report.creatineDaysTaken} days</strong></li>
  </ul>
</body>
</html>`;
}

/**
 * Opens a printable report window or downloads an HTML report fallback if popups are blocked.
 */
export function openPrintableMonthlyReport(
  report: MonthlyReportData,
  unit: 'kg' | 'lbs' = 'kg',
): 'printed' | 'downloaded' {
  const html = renderMonthlyReportHtml(report, unit);
  const popup = typeof window !== 'undefined' ? window.open('', '_blank', 'width=820,height=920') : null;
  if (popup) {
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    return 'printed';
  }

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dragoriano-report-${new Date(report.generatedAt).toISOString().split('T')[0]}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return 'downloaded';
}
