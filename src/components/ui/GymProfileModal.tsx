import { useEffect, useState } from 'react';
import { Check, Dumbbell, Trash2 } from 'lucide-react';
import type { GymEquipmentProfile, GymProfile } from '../../types';
import { cn } from '../../utils/cn';
import {
  buildDumbbellWeights,
  buildStackWeights,
  DEFAULT_CABLE_RANGE,
  DEFAULT_MACHINE_RANGE,
  DUMBBELL_PRESETS,
  formatWeightPreview,
  PLATE_CATALOG,
  sanitizeDumbbellRange,
  sanitizeStackRange,
} from '../../utils/gymInventory';
import { EQUIPMENT_PROFILE_META } from '../../utils/programBlueprints';
import {
  BARBELL_PRESETS,
  DEFAULT_BARBELL_WEIGHT,
  DEFAULT_PLATES,
  type WeightUnit,
} from '../../utils/strength';
import { generateId } from '../../utils/uuid';
import { Button } from './Button';
import { AppDialog } from './Dialog';

interface GymProfileModalProps {
  isOpen: boolean;
  gym: GymProfile | null;
  unit: WeightUnit;
  canDelete?: boolean;
  onSave: (gym: GymProfile) => void;
  onDelete?: (gymId: string) => void;
  onClose: () => void;
}

function parseWeight(raw: string): number {
  const value = raw.trim() ? Number(raw) : NaN;
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 1000) / 1000 : NaN;
}

function isValidRange({ min, max, step }: { min: number; max: number; step: number }): boolean {
  return min >= 0 && max > 0 && max >= min && step > 0;
}

function WeightField({
  label,
  min = 0,
  value,
  onChange,
}: {
  label: string;
  min?: number;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted">
        {label}
      </span>
      <input
        type="number"
        inputMode="decimal"
        min={min}
        step="any"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="liquid-input w-full rounded-xl px-2 py-2 text-center font-mono text-sm font-bold text-content outline-none tabular-nums"
      />
    </label>
  );
}

export function GymProfileModal({
  isOpen,
  gym,
  unit,
  canDelete = false,
  onSave,
  onDelete,
  onClose,
}: GymProfileModalProps) {
  const [name, setName] = useState('');
  const [preset, setPreset] = useState<GymEquipmentProfile>('full_gym');
  const [barbellWeight, setBarbellWeight] = useState<number>(DEFAULT_BARBELL_WEIGHT[unit]);
  const [plates, setPlates] = useState<number[]>(DEFAULT_PLATES[unit]);

  // Dumbbell inputs as strings so users can clear & retype cleanly on mobile.
  const [dbMin, setDbMin] = useState('1');
  const [dbMax, setDbMax] = useState('50');
  const [dbStep, setDbStep] = useState('2');
  const [dbSplitEnabled, setDbSplitEnabled] = useState(true);
  const [dbSplitBelow, setDbSplitBelow] = useState('10');
  const [dbLightStep, setDbLightStep] = useState('1');

  // Cable stack inputs
  const [cableMin, setCableMin] = useState('2.5');
  const [cableMax, setCableMax] = useState('80');
  const [cableStep, setCableStep] = useState('2.5');
  const [cableAddOn, setCableAddOn] = useState('1.25');

  // Pin machine stack inputs
  const [machMin, setMachMin] = useState('5');
  const [machMax, setMachMax] = useState('120');
  const [machStep, setMachStep] = useState('5');
  const [machAddOn, setMachAddOn] = useState('2.5');

  useEffect(() => {
    if (!isOpen) return;
    const defDb = DUMBBELL_PRESETS[unit][0].range;
    const setDumbbellFields = (range: GymProfile['dumbbellRange']) => {
      setDbMin(String(range.min));
      setDbMax(String(range.max));
      setDbStep(String(range.step));
      setDbSplitEnabled(range.splitBelow !== undefined && range.lightStep !== undefined);
      setDbSplitBelow(String(range.splitBelow ?? (unit === 'kg' ? 10 : 25)));
      setDbLightStep(String(range.lightStep ?? (unit === 'kg' ? 1 : 2.5)));
    };
    if (gym) {
      setName(gym.name);
      setPreset(gym.equipmentPreset);
      setBarbellWeight(gym.barbellWeight);
      setPlates(gym.availablePlates.length > 0 ? [...gym.availablePlates] : [...DEFAULT_PLATES[unit]]);
      setDumbbellFields(gym.dumbbellRange);
      setCableMin(String(gym.cableRange.min));
      setCableMax(String(gym.cableRange.max));
      setCableStep(String(gym.cableRange.step));
      setCableAddOn(String(gym.cableRange.addOnStep ?? 0));
      setMachMin(String(gym.machineRange.min));
      setMachMax(String(gym.machineRange.max));
      setMachStep(String(gym.machineRange.step));
      setMachAddOn(String(gym.machineRange.addOnStep ?? 0));
    } else {
      const defCable = DEFAULT_CABLE_RANGE[unit];
      const defMach = DEFAULT_MACHINE_RANGE[unit];
      setName('');
      setPreset('full_gym');
      setBarbellWeight(DEFAULT_BARBELL_WEIGHT[unit]);
      setPlates([...DEFAULT_PLATES[unit]]);
      setDumbbellFields(defDb);
      setCableMin(String(defCable.min));
      setCableMax(String(defCable.max));
      setCableStep(String(defCable.step));
      setCableAddOn(String(defCable.addOnStep ?? 0));
      setMachMin(String(defMach.min));
      setMachMax(String(defMach.max));
      setMachStep(String(defMach.step));
      setMachAddOn(String(defMach.addOnStep ?? 0));
    }
  }, [isOpen, gym, unit]);

  const showBarbell = preset === 'full_gym' || preset === 'home_gym';
  const showDumbbells = preset !== 'calisthenics';
  const showStacks = showBarbell;

  const splitBelow = parseWeight(dbSplitBelow);
  const lightStep = parseWeight(dbLightStep);
  const dbRange = {
    min: parseWeight(dbMin),
    max: parseWeight(dbMax),
    step: parseWeight(dbStep),
    ...(dbSplitEnabled ? { splitBelow, lightStep } : {}),
  };
  const cableRange = {
    min: parseWeight(cableMin),
    max: parseWeight(cableMax),
    step: parseWeight(cableStep),
    addOnStep: parseWeight(cableAddOn),
  };
  const machineRange = {
    min: parseWeight(machMin),
    max: parseWeight(machMax),
    step: parseWeight(machStep),
    addOnStep: parseWeight(machAddOn),
  };
  const validDbRange = isValidRange(dbRange);
  const validSplit =
    !dbSplitEnabled ||
    (splitBelow > dbRange.min && splitBelow <= dbRange.max && lightStep > 0 && lightStep < dbRange.step);
  const validCable = isValidRange(cableRange) && cableRange.addOnStep >= 0 && cableRange.addOnStep < cableRange.step;
  const validMachine = isValidRange(machineRange) && machineRange.addOnStep >= 0 && machineRange.addOnStep < machineRange.step;
  const canSave = (!showDumbbells || (validDbRange && validSplit)) && (!showStacks || (validCable && validMachine));

  const togglePlate = (plate: number) => {
    setPlates((prev) => {
      if (prev.includes(plate)) {
        if (prev.length <= 1) return prev;
        return prev.filter((p) => p !== plate);
      }
      return [...prev, plate].sort((a, b) => b - a);
    });
  };

  const applyDbPreset = (presetId: string) => {
    const found = DUMBBELL_PRESETS[unit].find((p) => p.id === presetId);
    if (!found) return;
    setDbMin(String(found.range.min));
    setDbMax(String(found.range.max));
    setDbStep(String(found.range.step));
    setDbSplitEnabled(found.range.splitBelow !== undefined && found.range.lightStep !== undefined);
    setDbSplitBelow(String(found.range.splitBelow ?? (unit === 'kg' ? 10 : 25)));
    setDbLightStep(String(found.range.lightStep ?? (unit === 'kg' ? 1 : 2.5)));
  };

  const handleSave = () => {
    if (!canSave) return;
    const nextGym: GymProfile = {
      ...gym,
      id: gym?.id || `gym-${generateId()}`,
      name: name.trim() || 'New Gym',
      equipmentPreset: preset,
      barbellWeight,
      availablePlates: plates.length > 0 ? [...plates].sort((a, b) => b - a) : [...DEFAULT_PLATES[unit]],
      dumbbellRange: validDbRange && validSplit
        ? sanitizeDumbbellRange(dbRange, unit)
        : gym?.dumbbellRange ?? DUMBBELL_PRESETS[unit][0].range,
      cableRange: validCable ? sanitizeStackRange(cableRange, DEFAULT_CABLE_RANGE[unit]) : gym?.cableRange ?? DEFAULT_CABLE_RANGE[unit],
      machineRange: validMachine ? sanitizeStackRange(machineRange, DEFAULT_MACHINE_RANGE[unit]) : gym?.machineRange ?? DEFAULT_MACHINE_RANGE[unit],
    };
    onSave(nextGym);
    onClose();
  };

  return (
    <AppDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={
        <span className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-500 dark:text-sky-400">
            <Dumbbell size={17} />
          </span>
          {gym ? 'Edit Gym Profile' : 'Add Gym Profile'}
        </span>
      }
      description={`Set available weights in ${unit} so coach, warm-ups & steppers auto-adjust`}
      layout="sheet"
      size="md"
    >
      <div className="space-y-4">
        {/* Name + Equipment Preset */}
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-widest text-muted">
              Gym Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Main Gym, Home Gym, Hotel"
              className="liquid-input w-full rounded-xl px-3 py-2.5 text-sm font-bold text-content outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-muted">
              Equipment Preset
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {EQUIPMENT_PROFILE_META.map((eq) => {
                const active = preset === eq.id;
                return (
                  <button
                    key={eq.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPreset(eq.id)}
                    className={cn(
                      'rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors cursor-pointer',
                      active
                        ? 'border-sky-500/45 bg-sky-500/20 text-sky-700 dark:text-sky-300'
                        : 'border-content/10 bg-surface text-muted hover:text-content',
                    )}
                  >
                    {eq.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Barbell & Plates */}
        {showBarbell && (
          <div className="liquid-glass rounded-2xl p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold text-content">Barbell &amp; Plates</p>
              <span className="font-mono text-[11px] font-bold text-primary-500 dark:text-primary-400 tabular-nums">
                Bar {barbellWeight} {unit}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {BARBELL_PRESETS[unit].map((bar) => (
                <button
                  key={bar}
                  type="button"
                  onClick={() => setBarbellWeight(bar)}
                  className={cn(
                    'rounded-xl py-2 text-xs font-bold transition-all cursor-pointer tabular-nums',
                    barbellWeight === bar
                      ? 'liquid-btn-primary text-white'
                      : 'liquid-btn-glass text-muted hover:text-content',
                  )}
                >
                  {bar} {unit}
                </button>
              ))}
            </div>

            <div>
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted">
                Available Plates ({unit})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PLATE_CATALOG[unit].map((plate) => {
                  const enabled = plates.includes(plate);
                  return (
                    <button
                      key={plate}
                      type="button"
                      onClick={() => togglePlate(plate)}
                      className={cn(
                        'liquid-pill flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition-all cursor-pointer tabular-nums',
                        enabled
                          ? 'border-emerald-500/40 bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                          : 'border-content/10 bg-surface text-muted opacity-60 hover:opacity-100',
                      )}
                    >
                      {enabled && <Check size={11} />}
                      {plate}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Dumbbells */}
        {showDumbbells && (
          <div className="liquid-glass rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-content">Dumbbells</p>
              <span className="truncate font-mono text-[10px] font-semibold text-muted tabular-nums">
                {validDbRange && validSplit && formatWeightPreview(buildDumbbellWeights(dbRange), unit)}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {DUMBBELL_PRESETS[unit].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyDbPreset(p.id)}
                  className="rounded-full border border-content/12 bg-surface px-2.5 py-1 text-[10px] font-bold text-muted hover:text-content hover:border-sky-500/40 transition-colors cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <WeightField label="Min" value={dbMin} onChange={setDbMin} />
              <WeightField label="Max" value={dbMax} onChange={setDbMax} min={0.001} />
              <WeightField label="Step" value={dbStep} onChange={setDbStep} min={0.001} />
            </div>
            {!validDbRange && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                Enter a minimum of 0 or more, a positive maximum at or above the minimum, and a positive step.
              </p>
            )}

            <button
              type="button"
              aria-pressed={dbSplitEnabled}
              onClick={() => setDbSplitEnabled((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer',
                dbSplitEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-content/10 bg-surface text-muted hover:text-content',
              )}
            >
              {dbSplitEnabled && <Check size={12} />}
              <span>Use lighter steps below a split weight</span>
            </button>
            {dbSplitEnabled && (
              <div className="grid grid-cols-2 gap-2">
                <WeightField label="Split weight" value={dbSplitBelow} onChange={setDbSplitBelow} min={0.001} />
                <WeightField label="Light step" value={dbLightStep} onChange={setDbLightStep} min={0.001} />
              </div>
            )}
            {validDbRange && !validSplit && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                Enter a split weight above Min and at or below Max, and a positive light step smaller than Step.
              </p>
            )}
          </div>
        )}

        {/* Cables & Pin Machines (2 separate rows) */}
        {showStacks && (
          <>
            <div className="liquid-glass rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-content">Cables</p>
                <span className="truncate font-mono text-[10px] font-semibold text-muted tabular-nums">
                  {validCable && formatWeightPreview(buildStackWeights(cableRange), unit)}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                <WeightField label="Min" value={cableMin} onChange={setCableMin} />
                <WeightField label="Max" value={cableMax} onChange={setCableMax} min={0.001} />
                <WeightField label="Step" value={cableStep} onChange={setCableStep} min={0.001} />
                <WeightField label="Add-on" value={cableAddOn} onChange={setCableAddOn} />
              </div>
              {!validCable && (
                <p className="text-xs text-rose-600 dark:text-rose-400">
                  Enter a minimum of 0 or more, a positive maximum at or above the minimum, a positive step, and an add-on from 0 to less than Step.
                </p>
              )}
            </div>

            <div className="liquid-glass rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-content">Pin Machines</p>
                <span className="truncate font-mono text-[10px] font-semibold text-muted tabular-nums">
                  {validMachine && formatWeightPreview(buildStackWeights(machineRange), unit)}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                <WeightField label="Min" value={machMin} onChange={setMachMin} />
                <WeightField label="Max" value={machMax} onChange={setMachMax} min={0.001} />
                <WeightField label="Step" value={machStep} onChange={setMachStep} min={0.001} />
                <WeightField label="Add-on" value={machAddOn} onChange={setMachAddOn} />
              </div>
              {!validMachine && (
                <p className="text-xs text-rose-600 dark:text-rose-400">
                  Enter a minimum of 0 or more, a positive maximum at or above the minimum, a positive step, and an add-on from 0 to less than Step.
                </p>
              )}
              <p className="text-[11px] text-muted">
                Leg Press, Hack Squat &amp; Smith Machine automatically use your Plates instead.
              </p>
            </div>
          </>
        )}

        {/* Footer actions */}
        <div className="flex items-center gap-2 pt-1">
          {gym && canDelete && onDelete && (
            <button
              type="button"
              onClick={() => {
                onDelete(gym.id);
                onClose();
              }}
              aria-label={`Delete ${gym.name}`}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition-colors cursor-pointer"
            >
              <Trash2 size={17} />
            </button>
          )}
          <Button type="button" size="lg" onClick={handleSave} disabled={!canSave} className="flex-1 font-bold">
            {gym ? 'Save Gym' : 'Add Gym'}
          </Button>
        </div>
      </div>
    </AppDialog>
  );
}
