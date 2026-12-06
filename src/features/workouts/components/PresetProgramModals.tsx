import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Brain,
  ChevronRight,
  Download,
  Dumbbell,
  Flame,
  LayoutGrid,
  Plus,
  Sparkles,
  Weight,
  X,
} from 'lucide-react';
import type { GymEquipmentProfile, TrainingExperienceLevel } from '../../../types';
import {
  CURATED_BLUEPRINTS,
  EQUIPMENT_PROFILE_META,
  EXPERIENCE_LEVEL_META,
} from '../../../utils/programBlueprints';
import { cn } from '../../../utils/cn';

interface AddProgramModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectPreset: () => void;
  onSelectWizard: () => void;
  onSelectBlank: () => void;
  onSelectImport: () => void;
}

export function AddProgramModal({
  isOpen,
  onClose,
  onSelectPreset,
  onSelectWizard,
  onSelectBlank,
  onSelectImport,
}: AddProgramModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-[8px] sm:items-center p-4">
          <motion.div
            initial={{ opacity: 0, y: '100%' }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="liquid-glass-strong w-full max-w-[460px] rounded-t-[28px] p-6 pb-safe"
          >
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-content">Add New Program</h2>
              <button
                onClick={onClose}
                className="rounded-full bg-content/10 p-2 text-content hover:bg-content/20"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-3 pb-2">
              <button
                onClick={onSelectPreset}
                className="w-full flex items-center gap-4 rounded-2xl bg-primary-500/10 p-4 text-left transition-all hover:bg-primary-500/20 group"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary-500/20 text-primary-400 group-hover:scale-110 transition-transform">
                  <LayoutGrid size={24} />
                </div>
                <div>
                  <h3 className="font-bold text-content">Preset Programs &amp; Blueprints</h3>
                  <p className="text-xs text-muted">Curated templates scaled to your level &amp; gym</p>
                </div>
              </button>

              <button
                onClick={onSelectWizard}
                className="w-full flex items-center gap-4 rounded-2xl bg-gradient-to-r from-emerald-500/10 to-sky-500/10 border border-emerald-500/20 p-4 text-left transition-all hover:from-emerald-500/15 hover:to-sky-500/15 group"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400 group-hover:scale-110 transition-transform">
                  <Brain size={24} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-content">AI-Guided Custom</h3>
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-400">
                      Smart
                    </span>
                  </div>
                  <p className="text-xs text-muted">Goal, experience, gym gear &amp; schedule match</p>
                </div>
              </button>

              <button
                onClick={onSelectBlank}
                className="w-full flex items-center gap-4 rounded-2xl bg-content/5 border border-content/5 p-4 text-left transition-all hover:bg-content/10 group"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-content/10 text-muted group-hover:scale-110 transition-transform">
                  <Plus size={24} />
                </div>
                <div>
                  <h3 className="font-bold text-content">Blank Program</h3>
                  <p className="text-xs text-muted">Start from scratch, add your own days & exercises</p>
                </div>
              </button>

              <button
                onClick={onSelectImport}
                className="w-full flex items-center gap-4 rounded-2xl bg-sky-500/10 border border-sky-500/20 p-4 text-left transition-all hover:bg-sky-500/15 group"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400 group-hover:scale-110 transition-transform">
                  <Download size={24} />
                </div>
                <div>
                  <h3 className="font-bold text-content">Import Program</h3>
                  <p className="text-xs text-muted">Scan QR, paste share code, or upload JSON</p>
                </div>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

interface ChooseGoalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectGoal: (goal: string) => void;
}

export function ChooseGoalModal({ isOpen, onClose, onSelectGoal }: ChooseGoalModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-[8px] sm:items-center">
          <motion.div
            initial={{ opacity: 0, y: '100%' }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="liquid-glass-strong w-full max-w-[460px] rounded-t-[28px] p-6 pb-safe"
          >
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-content">Choose a Workout Goal</h2>
              <button
                onClick={onClose}
                className="rounded-full bg-content/10 p-2 text-content hover:bg-content/20"
              >
                <X size={20} />
              </button>
            </div>
            <div className="grid gap-3">
              {[
                {
                  key: 'Muscle Building',
                  icon: <Dumbbell size={24} />,
                  color: 'bg-orange-500/20 text-orange-400',
                  desc: 'Focus on hypertrophy and size',
                },
                {
                  key: 'Fat Loss',
                  icon: <Flame size={24} />,
                  color: 'bg-red-500/20 text-red-400',
                  desc: 'High intensity, calorie burning',
                },
                {
                  key: 'Strength',
                  icon: <Weight size={24} />,
                  color: 'bg-blue-500/20 text-blue-400',
                  desc: 'Focus on heavy compound lifts',
                },
              ].map(({ key, icon, color, desc }) => (
                <button
                  key={key}
                  onClick={() => onSelectGoal(key)}
                  className="flex items-center rounded-2xl bg-content/5 p-4 text-left transition-colors hover:bg-content/10"
                >
                  <div className={cn('mr-4 flex h-12 w-12 items-center justify-center rounded-full', color)}>
                    {icon}
                  </div>
                  <div>
                    <h3 className="font-semibold text-content">{key}</h3>
                    <p className="text-sm text-muted">{desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

interface ChooseSplitModalProps {
  isOpen: boolean;
  selectedGoal: string | null;
  defaultExperience?: TrainingExperienceLevel;
  defaultEquipment?: GymEquipmentProfile;
  onBack: () => void;
  onSelectSplit: (
    name: string,
    days: number,
    goal: string,
    experienceLevel: TrainingExperienceLevel,
    equipmentProfile: GymEquipmentProfile,
  ) => void;
  onSelectBlueprint?: (
    blueprintId: string,
    experienceLevel: TrainingExperienceLevel,
    equipmentProfile: GymEquipmentProfile,
  ) => void;
}

const PRESET_SPLITS = [
  { name: 'Push/Pull/Legs (PPL)', days: 3, desc: '3 days/week • Push, pull, and legs on separate days', icon: <Dumbbell size={24} /> },
  { name: 'Upper/Lower', days: 4, desc: '4 days/week • 2x upper body, 2x lower body per week', icon: <ArrowLeft size={24} className="rotate-90" /> },
  { name: 'Bro Split', days: 5, desc: '5 days/week • One muscle group per day', icon: <Flame size={24} /> },
  { name: 'Full Body', days: 3, desc: '3 days/week • Hit all muscles each session', icon: <Weight size={24} /> },
  { name: 'HIT (Mike Mentzer)', days: 2, desc: '2 days/week • 1 set to failure per exercise', icon: <Flame size={24} /> },
  { name: 'Bodyweight Only', days: 3, desc: '3 days/week • No equipment needed', icon: <Dumbbell size={24} /> },
  { name: 'Powerbuilding', days: 4, desc: '4 days/week • Powerlifting + bodybuilding combined', icon: <Weight size={24} /> },
];

export function ChooseSplitModal({
  isOpen,
  selectedGoal,
  defaultExperience = 'intermediate',
  defaultEquipment = 'full_gym',
  onBack,
  onSelectSplit,
  onSelectBlueprint,
}: ChooseSplitModalProps) {
  const [experienceLevel, setExperienceLevel] =
    useState<TrainingExperienceLevel>(defaultExperience);
  const [equipmentProfile, setEquipmentProfile] =
    useState<GymEquipmentProfile>(defaultEquipment);

  const sortedBlueprints = [...CURATED_BLUEPRINTS].sort((a, b) => {
    const aGoal = a.goal === selectedGoal ? 1 : 0;
    const bGoal = b.goal === selectedGoal ? 1 : 0;
    return bGoal - aGoal;
  });

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-[8px] sm:items-center">
          <motion.div
            initial={{ opacity: 0, y: '100%' }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="liquid-glass-strong w-full max-w-[460px] rounded-t-[28px] p-6 pb-safe max-h-[86dvh] overflow-y-auto"
          >
            <div className="-mx-6 mb-4 flex items-center justify-between sticky top-0 z-10 border-b border-content/10 bg-page/80 px-6 pb-3 pt-1 backdrop-blur-[8px]">
              <button
                onClick={onBack}
                className="liquid-btn-glass flex h-10 w-10 items-center justify-center rounded-full text-content"
              >
                <ArrowLeft size={20} />
              </button>
              <h2 className="text-xl font-bold text-content">Blueprints &amp; Splits</h2>
              <div className="w-10" />
            </div>

            {/* Experience & Equipment Calibration Strip */}
            <div className="mb-5 space-y-2.5 rounded-2xl bg-content/5 border border-content/10 p-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-muted mb-1.5">
                  Experience Level
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {EXPERIENCE_LEVEL_META.map((lvl) => {
                    const active = experienceLevel === lvl.id;
                    return (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() => setExperienceLevel(lvl.id)}
                        className={cn(
                          'rounded-xl py-1.5 px-2 text-xs font-bold border transition-all cursor-pointer',
                          active
                            ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                            : 'bg-surface border-content/10 text-muted hover:text-content',
                        )}
                      >
                        {lvl.label.split(' ')[0]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-muted mb-1.5">
                  Gym Equipment
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {EQUIPMENT_PROFILE_META.map((eq) => {
                    const active = equipmentProfile === eq.id;
                    return (
                      <button
                        key={eq.id}
                        type="button"
                        onClick={() => setEquipmentProfile(eq.id)}
                        className={cn(
                          'rounded-xl py-1.5 px-2.5 text-[11px] font-bold border transition-all text-left truncate cursor-pointer',
                          active
                            ? 'bg-sky-500/20 border-sky-500/45 text-sky-700 dark:text-sky-300'
                            : 'bg-surface border-content/10 text-muted hover:text-content',
                        )}
                      >
                        {eq.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {onSelectBlueprint && (
              <div className="mb-5 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  <Sparkles size={13} />
                  <span>Curated Periodized Blueprints</span>
                </div>
                <div className="grid gap-2.5">
                  {sortedBlueprints.map((bp) => (
                    <button
                      key={bp.id}
                      type="button"
                      onClick={() => onSelectBlueprint(bp.id, experienceLevel, equipmentProfile)}
                      className="flex items-center justify-between rounded-2xl bg-emerald-500/8 border border-emerald-500/20 p-3.5 text-left transition-colors hover:bg-emerald-500/15 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1 pr-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-bold text-sm text-content">{bp.name}</h3>
                          <span className="rounded-full bg-surface border border-content/10 px-2 py-0.5 text-[10px] font-bold text-muted tabular-nums">
                            {bp.daysCount}d · {bp.mesocycleWeeks}w
                          </span>
                        </div>
                        <p className="text-xs text-muted mt-1 leading-snug">{bp.summary}</p>
                      </div>
                      <ChevronRight size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <p className="text-[11px] font-black uppercase tracking-wider text-muted mb-2">
              Classic Goal Splits
            </p>
            <div className="grid gap-3">
              {PRESET_SPLITS.map((split) => (
                <button
                  key={split.name}
                  onClick={() =>
                    onSelectSplit(
                      `${selectedGoal} - ${split.name}`,
                      split.days,
                      selectedGoal || '',
                      experienceLevel,
                      equipmentProfile,
                    )
                  }
                  className="flex items-center justify-between rounded-2xl bg-content/5 p-4 text-left transition-colors hover:bg-content/10 cursor-pointer"
                >
                  <div className="flex items-center gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary-500/20 text-primary-400">
                      {split.icon}
                    </div>
                    <div>
                      <h3 className="font-semibold text-content">{split.name}</h3>
                      <p className="text-xs text-muted mt-1 leading-snug">{split.desc}</p>
                    </div>
                  </div>
                  <ChevronRight size={20} className="text-muted shrink-0 ml-2" />
                </button>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
