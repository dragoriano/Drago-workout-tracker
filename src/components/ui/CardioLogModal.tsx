import { useEffect, useState } from 'react';
import { Activity, Flame } from 'lucide-react';
import { toast } from 'sonner';
import { AppDialog } from './Dialog';
import { Button } from './Button';
import type { CardioActivityType, CardioIntensity } from '../../types';
import {
  CARDIO_ACTIVITY_META,
  estimateCardioCalories,
} from '../../utils/conditioning';
import { useAppStore } from '../../store/useAppStore';
import { generateId } from '../../utils/uuid';

interface CardioLogModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const DURATION_PRESETS = [15, 20, 30, 45, 60] as const;

export function CardioLogModal({ isOpen, onClose }: CardioLogModalProps) {
  const saveCardioLog = useAppStore((s) => s.saveCardioLog);

  const [activity, setActivity] = useState<CardioActivityType>('run');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [intensity, setIntensity] = useState<CardioIntensity>('zone2');
  const [distanceKm, setDistanceKm] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (isOpen) {
      setActivity('run');
      setDurationMinutes(30);
      setIntensity('zone2');
      setDistanceKm('');
      setNote('');
    }
  }, [isOpen]);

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
      </div>
    </AppDialog>
  );
}
