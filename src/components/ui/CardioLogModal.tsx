import { useEffect, useState } from 'react';
import { Activity, Flame, Pause, Play, RotateCcw, SkipForward, Timer } from 'lucide-react';
import { toast } from 'sonner';
import { AppDialog } from './Dialog';
import { Button } from './Button';
import { Progress } from './Progress';
import type { CardioActivityType, CardioIntensity } from '../../types';
import {
  CARDIO_ACTIVITY_META,
  estimateCardioCalories,
} from '../../utils/conditioning';
import {
  advanceIntervalTick,
  computeIntervalTotalSeconds,
  createInitialIntervalState,
  INTERVAL_PRESETS,
  type IntervalTimerConfig,
  type IntervalTimerState,
} from '../../utils/intervalTimer';
import {
  playCountdownTick,
  playRestFinishChime,
  playSetCompleteCue,
  triggerHaptic,
} from '../../utils/workoutAudio';
import { useAppStore } from '../../store/useAppStore';
import { generateId } from '../../utils/uuid';

interface CardioLogModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const DURATION_PRESETS = [15, 20, 30, 45, 60] as const;

export function CardioLogModal({ isOpen, onClose }: CardioLogModalProps) {
  const saveCardioLog = useAppStore((s) => s.saveCardioLog);
  const settings = useAppStore((s) => s.settings);
  const soundEnabled = Boolean(settings?.soundEnabled ?? true);
  const vibrateEnabled = Boolean(settings?.vibrateOnComplete ?? true);

  const [tab, setTab] = useState<'log' | 'interval'>('log');
  const [activity, setActivity] = useState<CardioActivityType>('run');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [intensity, setIntensity] = useState<CardioIntensity>('zone2');
  const [distanceKm, setDistanceKm] = useState('');
  const [note, setNote] = useState('');

  // Interval Timer state
  const [intervalConfig, setIntervalConfig] = useState<IntervalTimerConfig>(INTERVAL_PRESETS[0]);
  const [intervalState, setIntervalState] = useState<IntervalTimerState>(() =>
    createInitialIntervalState(INTERVAL_PRESETS[0]),
  );
  const [intervalRunning, setIntervalRunning] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTab('log');
      setActivity('run');
      setDurationMinutes(30);
      setIntensity('zone2');
      setDistanceKm('');
      setNote('');
      setIntervalConfig(INTERVAL_PRESETS[0]);
      setIntervalState(createInitialIntervalState(INTERVAL_PRESETS[0]));
      setIntervalRunning(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || tab !== 'interval' || !intervalRunning) return;
    const timer = window.setInterval(() => {
      setIntervalState((prev) => {
        const { nextState, cue } = advanceIntervalTick(prev, intervalConfig);
        if (cue === 'countdown') {
          playCountdownTick(nextState.secondsLeft, soundEnabled);
        } else if (cue === 'work_start' || cue === 'rest_start') {
          playSetCompleteCue(soundEnabled);
          triggerHaptic('set', vibrateEnabled);
        } else if (cue === 'finish') {
          playRestFinishChime(soundEnabled);
          triggerHaptic('rest_done', vibrateEnabled);
          setIntervalRunning(false);
        }
        return nextState;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, tab, intervalRunning, intervalConfig, soundEnabled, vibrateEnabled]);

  const applyIntervalPreset = (preset: IntervalTimerConfig) => {
    setIntervalConfig(preset);
    setIntervalState(createInitialIntervalState(preset));
    setIntervalRunning(false);
  };

  const totalIntervalSec = computeIntervalTotalSeconds(intervalConfig);
  const intervalProgressPct = Math.min(
    100,
    Math.round((intervalState.elapsedSeconds / Math.max(1, totalIntervalSec)) * 100),
  );

  const handleSaveIntervalSession = async () => {
    const mins = Math.max(1, Math.round(intervalState.elapsedSeconds / 60) || Math.round(totalIntervalSec / 60));
    const kcal = estimateCardioCalories('hiit', mins, 'hiit');
    await saveCardioLog({
      id: generateId(),
      date: Date.now(),
      activity: 'hiit',
      durationMinutes: mins,
      caloriesBurned: kcal,
      intensity: 'hiit',
      note: `${intervalConfig.label} (${intervalConfig.rounds}x ${intervalConfig.workSeconds}s/${intervalConfig.restSeconds}s)`,
    });
    toast.success(`Saved ${mins} min ${intervalConfig.label} session`);
    onClose();
  };

  const estimatedCalories = estimateCardioCalories(activity, durationMinutes, intensity);

  const handleSave = async () => {
    const mins = Math.max(1, Math.round(durationMinutes));
    const parsedDist = distanceKm.trim() ? Number(distanceKm) : undefined;
    await saveCardioLog({
      id: generateId(),
      date: Date.now(),
      activity,
      durationMinutes: mins,
      ...(parsedDist && Number.isFinite(parsedDist) && parsedDist > 0 ? { distanceKm: parsedDist } : {}),
      caloriesBurned: estimatedCalories,
      intensity,
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    const label = CARDIO_ACTIVITY_META.find((m) => m.id === activity)?.label || 'Cardio';
    toast.success(`Logged ${mins} min ${label}`);
    onClose();
  };

  return (
    <AppDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={
        <span className="inline-flex items-center gap-2">
          <Activity size={18} className="text-emerald-500" />
          <span>Log Cardio &amp; Conditioning</span>
        </span>
      }
      description="Tracks Zone 2, HIIT intervals, walks & mobility work"
    >
      <div className="space-y-4 pb-2">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-content/10 bg-page/40 p-1">
          <button
            type="button"
            onClick={() => setTab('log')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition-colors cursor-pointer ${
              tab === 'log'
                ? 'liquid-btn-primary text-white'
                : 'text-muted hover:text-content'
            }`}
          >
            <Activity size={13} />
            <span>Log Session</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('interval')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition-colors cursor-pointer ${
              tab === 'interval'
                ? 'liquid-btn-primary text-white'
                : 'text-muted hover:text-content'
            }`}
          >
            <Timer size={13} />
            <span>Interval Timer</span>
          </button>
        </div>

        {tab === 'interval' ? (
          <div className="space-y-4">
            {/* Presets */}
            <div className="grid grid-cols-2 gap-1.5">
              {INTERVAL_PRESETS.map((preset) => {
                const active = intervalConfig.id === preset.id;
                return (
                  <button
                    key={preset.id || preset.label}
                    type="button"
                    onClick={() => applyIntervalPreset(preset)}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-content/10 bg-surface/60 text-muted hover:text-content'
                    }`}
                  >
                    <p className="text-xs font-extrabold">{preset.label}</p>
                    <p className="text-[10px] opacity-80 tabular-nums">
                      {preset.rounds} rounds · {Math.round(computeIntervalTotalSeconds(preset) / 60)}m total
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Custom Config Steppers */}
            <div className="grid grid-cols-3 gap-2 text-center">
              {(
                [
                  { label: 'Work (s)', val: intervalConfig.workSeconds, field: 'workSeconds' as const, min: 5, step: 5 },
                  { label: 'Rest (s)', val: intervalConfig.restSeconds, field: 'restSeconds' as const, min: 0, step: 5 },
                  { label: 'Rounds', val: intervalConfig.rounds, field: 'rounds' as const, min: 1, step: 1 },
                ]
              ).map((cfg) => (
                <div key={cfg.field} className="rounded-xl border border-content/10 bg-page/25 p-2">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-muted">
                    {cfg.label}
                  </span>
                  <div className="mt-1 flex items-center justify-between gap-1">
                    <button
                      type="button"
                      disabled={intervalRunning}
                      onClick={() => {
                        const next = { ...intervalConfig, id: 'custom', [cfg.field]: Math.max(cfg.min, cfg.val - cfg.step) };
                        applyIntervalPreset(next);
                      }}
                      className="h-6 w-6 rounded bg-surface/80 text-xs font-black text-content disabled:opacity-40 cursor-pointer"
                    >
                      -
                    </button>
                    <span className="font-mono text-xs font-black text-content tabular-nums">{cfg.val}</span>
                    <button
                      type="button"
                      disabled={intervalRunning}
                      onClick={() => {
                        const next = { ...intervalConfig, id: 'custom', [cfg.field]: cfg.val + cfg.step };
                        applyIntervalPreset(next);
                      }}
                      className="h-6 w-6 rounded bg-surface/80 text-xs font-black text-content disabled:opacity-40 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Live Stage */}
            <div className="liquid-glass rounded-2xl p-4 text-center space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-widest">
                <span
                  className={
                    intervalState.phase === 'work'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : intervalState.phase === 'rest'
                        ? 'text-sky-600 dark:text-sky-400'
                        : intervalState.phase === 'prep'
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-emerald-600 dark:text-emerald-400'
                  }
                >
                  {intervalState.phase === 'prep'
                    ? 'Get Ready'
                    : intervalState.phase === 'work'
                      ? 'Work Hard'
                      : intervalState.phase === 'rest'
                        ? 'Recover'
                        : 'Session Complete'}
                </span>
                <span className="font-mono text-muted tabular-nums">
                  Round {intervalState.round}/{intervalConfig.rounds}
                </span>
              </div>
              <div className="py-1 font-mono text-5xl font-black text-content tabular-nums">
                {intervalState.secondsLeft}s
              </div>
              <Progress value={intervalProgressPct} className="h-1.5" />
              <div className="flex items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant={intervalRunning ? 'secondary' : 'primary'}
                  className="flex-1"
                  onClick={() => {
                    if (intervalState.phase === 'done') {
                      setIntervalState(createInitialIntervalState(intervalConfig));
                      setIntervalRunning(true);
                    } else {
                      setIntervalRunning((r) => !r);
                    }
                  }}
                >
                  {intervalRunning ? <Pause size={15} /> : <Play size={15} />}
                  <span>
                    {intervalState.phase === 'done'
                      ? 'Restart'
                      : intervalRunning
                        ? 'Pause'
                        : 'Start Intervals'}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setIntervalState((prev) =>
                      advanceIntervalTick({ ...prev, secondsLeft: 1 }, intervalConfig).nextState,
                    )
                  }
                  title="Next phase"
                >
                  <SkipForward size={15} />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => applyIntervalPreset(intervalConfig)}
                  title="Reset timer"
                >
                  <RotateCcw size={15} />
                </Button>
              </div>
            </div>

            <Button
              type="button"
              size="lg"
              className="w-full font-extrabold"
              onClick={handleSaveIntervalSession}
            >
              Save Interval Session to Cardio Log
            </Button>
          </div>
        ) : (
          <>
        {/* Activity Grid */}
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">
            Activity
          </p>
          <div className="grid grid-cols-4 gap-1.5">
            {CARDIO_ACTIVITY_META.map((item) => {
              const active = activity === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActivity(item.id)}
                  className={`rounded-xl border px-1.5 py-2 text-[11px] font-bold transition-colors cursor-pointer truncate ${
                    active
                      ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'border-content/10 bg-surface/60 text-muted hover:text-content'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Duration Presets & Custom */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
              Duration (minutes)
            </p>
            <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-orange-700 dark:text-orange-300 tabular-nums">
              <Flame size={12} /> ~{estimatedCalories} kcal
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5 mb-2">
            {DURATION_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDurationMinutes(m)}
                className={`rounded-xl border py-2 font-mono text-xs font-bold transition-colors cursor-pointer tabular-nums ${
                  durationMinutes === m
                    ? 'border-primary-500/50 bg-primary-500/18 text-primary-700 dark:text-primary-300'
                    : 'border-content/10 bg-surface/60 text-muted hover:text-content'
                }`}
              >
                {m}m
              </button>
            ))}
          </div>
          <input
            type="number"
            min={1}
            max={360}
            aria-label="Duration minutes"
            value={durationMinutes || ''}
            onChange={(e) => setDurationMinutes(Math.max(1, Number(e.target.value) || 0))}
            className="liquid-input w-full rounded-xl px-3 py-2 text-sm font-bold text-content outline-none tabular-nums"
          />
        </div>

        {/* Intensity Zone */}
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">
            Intensity Zone
          </p>
          <div className="grid grid-cols-3 gap-1.5">
            {([
              { id: 'zone2', label: 'Zone 2 (Easy)' },
              { id: 'moderate', label: 'Moderate' },
              { id: 'hiit', label: 'HIIT / Peak' },
            ] as const).map((z) => {
              const active = intensity === z.id;
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => setIntensity(z.id)}
                  className={`rounded-xl border py-2 text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'border-sky-500/50 bg-sky-500/18 text-sky-700 dark:text-sky-300'
                      : 'border-content/10 bg-surface/60 text-muted hover:text-content'
                  }`}
                >
                  {z.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Distance & Note */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted">
              Distance (km, opt)
            </label>
            <input
              type="number"
              step="0.1"
              min="0"
              placeholder="e.g. 5.0"
              value={distanceKm}
              onChange={(e) => setDistanceKm(e.target.value)}
              className="liquid-input w-full rounded-xl px-3 py-2 text-sm font-bold text-content outline-none tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted">
              Note (opt)
            </label>
            <input
              type="text"
              placeholder="12% incline, sprints..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="liquid-input w-full rounded-xl px-3 py-2 text-sm font-bold text-content outline-none"
            />
          </div>
        </div>

        <Button type="button" size="lg" className="w-full font-extrabold" onClick={handleSave}>
          Save Cardio Session
        </Button>
          </>
        )}
      </div>
    </AppDialog>
  );
}
