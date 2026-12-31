import { useId, useMemo, useState } from 'react';
import { addDays, format } from 'date-fns';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card } from '../../components/ui/Card';
import type { CustomExercise, Measurement, WorkoutSession } from '../../types';
import { type WeightUnit } from '../../utils/strength';
import {
  computeTrainingTrends,
  TREND_PERIOD_DAYS,
  type TrendPeriodDays,
  type TrendSeries,
} from '../../utils/trainingTrends';

interface TrainingTrendsProps {
  sessions: WorkoutSession[];
  measurements: Measurement[];
  customExercises: CustomExercise[];
  unit: WeightUnit;
}

const METRICS = [
  { key: 'volume', label: 'Volume' },
  { key: 'muscles', label: 'Muscles' },
  { key: 'strength', label: 'Strength' },
  { key: 'measurements', label: 'Measurements' },
] as const;

type Metric = (typeof METRICS)[number]['key'];

const METRIC_HELP: Record<Metric, string> = {
  volume: 'Total logged load × reps from completed working sets.',
  muscles: 'Each working set counts once for the primary muscle and half for each assisting muscle.',
  strength: 'Best estimated one-rep max from logged working sets for this exercise.',
  measurements: 'Most recent measurement in each period.',
};

const EMPTY_TEXT: Record<Metric, string> = {
  volume: 'No workouts logged in either period.',
  muscles: 'No working sets with muscle groups logged in either period.',
  strength: 'No weighted working sets logged in either period.',
  measurements: 'No measurements logged in either period.',
};

const DETAIL_LABEL = { muscles: 'Muscle group', strength: 'Exercise', measurements: 'Measurement type' };

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const signed = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const selectClass = 'min-h-11 w-full min-w-0 rounded-xl border border-content/15 bg-elevated px-3 text-sm text-content focus-visible:outline-2 focus-visible:outline-primary-500';

function formatRange(start: number, end: number) {
  const startYear = format(start, 'yyyy');
  const endYear = format(end, 'yyyy');
  const startLabel = format(start, startYear === endYear ? 'MMM d' : 'MMM d, yyyy');
  return `${startLabel} – ${format(end, 'MMM d, yyyy')}`;
}

function formatValue(value: number | null, unit: string) {
  if (value === null) return 'No data';
  return unit ? `${number.format(value)} ${unit}` : number.format(value);
}

const seriesKey = (series: TrendSeries) => JSON.stringify([series.label, series.unit]);

export function TrainingTrends({ sessions, measurements, customExercises, unit }: TrainingTrendsProps) {
  const headingId = useId();
  const [days, setDays] = useState<TrendPeriodDays>(28);
  const [metric, setMetric] = useState<Metric>('volume');
  const [selectedOptions, setSelectedOptions] = useState<Partial<Record<Metric, string>>>({});
  const trends = useMemo(
    () => computeTrainingTrends(sessions, measurements, customExercises, { days, unit }),
    [sessions, measurements, customExercises, days, unit],
  );
  const options = metric === 'volume' ? [] : trends[metric];
  const series = metric === 'volume'
    ? trends.volume
    : options.find((entry) => seriesKey(entry) === selectedOptions[metric]) ?? options[0];
  const change = series && series.current !== null && series.previous !== null
    ? series.current - series.previous
    : null;
  const additive = metric === 'volume' || metric === 'muscles';
  const hasData = series && (series.current !== null || series.previous !== null);

  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id={headingId} className="text-base font-bold tracking-tight text-content">Training trends</h2>
            <p className="text-xs text-muted">Compare recent training with the previous period.</p>
          </div>
          <label className="block w-full space-y-1 sm:w-44">
            <span className="text-xs font-semibold text-muted">Comparison period</span>
            <select
              className={selectClass}
              value={days}
              onChange={(event) => setDays(Number(event.target.value) as TrendPeriodDays)}
            >
              {TREND_PERIOD_DAYS.map((period) => (
                <option key={period} value={period}>Last {period} days</option>
              ))}
            </select>
          </label>
        </div>

        <div role="group" aria-label="Trend metric" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {METRICS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={metric === key}
              onClick={() => setMetric(key)}
              className="min-h-11 rounded-xl border border-content/15 bg-elevated px-2 text-sm font-semibold text-muted hover:text-content focus-visible:outline-2 focus-visible:outline-primary-500 aria-pressed:border-primary-500 aria-pressed:bg-primary-500/12 aria-pressed:text-content"
            >
              {label}
            </button>
          ))}
        </div>

        {metric !== 'volume' && options.length > 0 && (
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-muted">{DETAIL_LABEL[metric]}</span>
            <select
              className={selectClass}
              value={seriesKey(series)}
              onChange={(event) => setSelectedOptions({ ...selectedOptions, [metric]: event.target.value })}
            >
              {options.map((entry) => (
                <option key={seriesKey(entry)} value={seriesKey(entry)}>
                  {metric === 'measurements' && entry.unit ? `${entry.label} (${entry.unit})` : entry.label}
                </option>
              ))}
            </select>
          </label>
        )}

        {hasData ? (
          <div className="space-y-3">
            <dl className="grid grid-cols-2 gap-2">
              <div className="min-w-0 rounded-xl border border-content/10 bg-elevated p-2.5 sm:p-3">
                <dt className="text-xs font-semibold text-muted">Current</dt>
                <dd className="break-words text-sm font-semibold tabular-nums text-content sm:text-base">
                  {formatValue(series.current, series.unit)}
                </dd>
                <dd className="text-[11px] text-muted">{formatRange(trends.current.start, trends.current.end)}</dd>
              </div>
              <div className="min-w-0 rounded-xl border border-content/10 bg-elevated p-2.5 sm:p-3">
                <dt className="text-xs font-semibold text-muted">Previous</dt>
                <dd className="break-words text-sm font-semibold tabular-nums text-content sm:text-base">
                  {formatValue(series.previous, series.unit)}
                </dd>
                <dd className="text-[11px] text-muted">{formatRange(trends.previous.start, trends.previous.end)}</dd>
              </div>
            </dl>

            {change !== null && (
              <p className="text-xs text-muted">
                <span className="font-semibold text-content">{signed.format(change)} {series.unit}</span> change
              </p>
            )}

            <div className="min-w-0 text-xs text-muted">
              <ResponsiveContainer width="100%" height={155} minWidth={0}>
                <ComposedChart
                  data={series.buckets}
                  aria-label={`${series.label} by ${trends.bucketDays === 1 ? 'day' : 'week'} for each comparison period`}
                  margin={{ top: 4, right: 8, bottom: 4, left: 0 }}
                >
                  <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="index"
                    tickFormatter={(index: number) => `${trends.bucketDays === 1 ? 'Day' : 'Wk'} ${index + 1}`}
                    tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={16}
                    interval={trends.bucketDays === 1 ? 0 : 'preserveStartEnd'}
                  />
                  <YAxis
                    tickFormatter={(value: number) => compact.format(value)}
                    tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    width={36}
                    domain={additive ? [0, 'auto'] : ['auto', 'auto']}
                  />
                  <Tooltip
                    labelFormatter={(index) => {
                      const offset = Number(index) * trends.bucketDays;
                      const previousDate = format(addDays(trends.previous.start, offset), 'MMM d');
                      const currentDate = format(addDays(trends.current.start, offset), 'MMM d');
                      return `${trends.bucketDays === 1 ? 'Dates' : 'Weeks of'} ${previousDate} and ${currentDate}`;
                    }}
                    formatter={(value) => typeof value === 'number' ? formatValue(value, series.unit) : 'No data'}
                    contentStyle={{
                      backgroundColor: 'var(--bg-page)',
                      borderColor: 'var(--border-default)',
                      borderRadius: 12,
                      color: 'var(--text-primary)',
                    }}
                    cursor={{ fill: 'var(--bg-elevated)' }}
                  />
                  {additive ? (
                    <>
                      <Bar dataKey="previous" name="Previous" fill="var(--text-muted)" maxBarSize={18} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                      <Bar dataKey="current" name="Current" fill="var(--theme-500)" maxBarSize={18} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                    </>
                  ) : (
                    <>
                      <Line dataKey="previous" name="Previous" stroke="var(--text-muted)" strokeDasharray="4 3" strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
                      <Line dataKey="current" name="Current" stroke="var(--theme-500)" strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
                    </>
                  )}
                </ComposedChart>
              </ResponsiveContainer>
              <div className="flex flex-wrap gap-x-4 gap-y-1 pl-9">
                <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-primary-500" /> Current</span>
                <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-muted" /> Previous</span>
              </div>
            </div>

            <p className="text-xs text-muted">
              {METRIC_HELP[metric]}
              {(metric === 'measurements' && trends.bucketDays > 1) && ' The chart shows the latest log in each week.'}
            </p>
          </div>
        ) : (
          <p className="rounded-xl border border-content/10 bg-elevated p-3 text-sm text-muted">
            {EMPTY_TEXT[metric]}
          </p>
        )}
      </Card>
    </section>
  );
}
