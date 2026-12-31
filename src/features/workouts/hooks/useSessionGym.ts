import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { toast } from 'sonner';
import { EXERCISE_DATABASE } from '../../../data/exercises';
import { useAppStore } from '../../../store/useAppStore';
import type { AppSettings, CustomExercise, Exercise, GymProfile, Set, WorkoutSession } from '../../../types';
import { buildExerciseSwap, mergeExerciseCatalog } from '../../../utils/customExercises';
import { findEquipmentMismatches } from '../../../utils/equipmentAdapter';
import { getExerciseTrackingMode } from '../../../utils/exerciseModes';
import { createDefaultGyms, findUnsnappedExercisesForGym, snapWeightToGym } from '../../../utils/gymInventory';
import { EQUIPMENT_PROFILE_META } from '../../../utils/programBlueprints';
import { isWarmupSet, type WeightUnit } from '../../../utils/strength';

interface SessionGymOptions {
  exercises: Exercise[];
  setExercises: Dispatch<SetStateAction<Exercise[]>>;
  sessions: WorkoutSession[];
  customExercises: CustomExercise[];
  settings: AppSettings | null;
  activeGym: GymProfile;
  sessionUnit: WeightUnit;
  isDeloadDay: boolean;
}

export function useSessionGym({
  exercises,
  setExercises,
  sessions,
  customExercises,
  settings,
  activeGym,
  sessionUnit,
  isDeloadDay,
}: SessionGymOptions) {
  const updateSettings = useAppStore((state) => state.updateSettings);
  const [isGymSwitcherOpen, setIsGymSwitcherOpen] = useState(false);
  const [gymEditorOpen, setGymEditorOpen] = useState(false);
  const [editingGym, setEditingGym] = useState<GymProfile | null>(null);
  const [showSnapBanner, setShowSnapBanner] = useState(true);

  const savedGyms = useMemo(
    () =>
      settings?.gyms && settings.gyms.length > 0
        ? settings.gyms
        : createDefaultGyms(sessionUnit, settings || undefined),
    [settings, sessionUnit],
  );
  const activeProfile = activeGym.equipmentPreset;
  const activeProfileMeta =
    EQUIPMENT_PROFILE_META.find((profile) => profile.id === activeProfile) ?? EQUIPMENT_PROFILE_META[0];
  const fullCatalog = useMemo(
    () => mergeExerciseCatalog(EXERCISE_DATABASE, customExercises),
    [customExercises],
  );
  const equipmentMismatches = useMemo(
    () => findEquipmentMismatches(exercises, activeProfile, fullCatalog, settings?.flaggedJoints),
    [exercises, activeProfile, fullCatalog, settings?.flaggedJoints],
  );
  const unsnappedSummary = useMemo(
    () => findUnsnappedExercisesForGym(exercises, activeGym, sessionUnit),
    [exercises, activeGym, sessionUnit],
  );

  const handleSelectGym = (gym: GymProfile) => {
    const changed = gym.id !== activeGym.id;
    updateSettings({ activeGymId: gym.id });
    setIsGymSwitcherOpen(false);
    if (changed) {
      setShowSnapBanner(true);
      toast.success(`Switched gym: ${gym.name}`);
    }
  };

  const handleOpenGymEditor = (gym: GymProfile | null) => {
    setIsGymSwitcherOpen(false);
    setEditingGym(gym);
    setGymEditorOpen(true);
  };

  const handleCloseGymEditor = () => setGymEditorOpen(false);

  const handleSaveGymFromSession = async (nextGym: GymProfile) => {
    const exists = savedGyms.some((gym) => gym.id === nextGym.id);
    const updatedGyms = exists
      ? savedGyms.map((gym) => (gym.id === nextGym.id ? nextGym : gym))
      : [...savedGyms, nextGym];
    await updateSettings({
      gyms: updatedGyms,
      activeGymId: nextGym.id,
    });
    setShowSnapBanner(true);
    toast.success(exists ? `Saved ${nextGym.name}` : `Added ${nextGym.name}`);
  };

  const handleDeleteGymFromSession = async (gymId: string) => {
    if (savedGyms.length <= 1) return;
    const remaining = savedGyms.filter((gym) => gym.id !== gymId);
    const nextActiveId = activeGym.id === gymId ? remaining[0].id : activeGym.id;
    await updateSettings({ gyms: remaining, activeGymId: nextActiveId });
    toast.success('Gym removed');
  };

  const handleSnapLoadsToGym = () => {
    const originalWeights = new Map<Set, number>();
    const adjusted = exercises.map((exercise) => {
      const mode = getExerciseTrackingMode(exercise);
      if (mode !== 'weight_reps' && mode !== 'assisted_reps') return exercise;
      const sets = exercise.sets.map((set) => {
        if (set.completed || isWarmupSet(set) || !(set.weight > 0)) return set;
        const { weight } = snapWeightToGym(set.weight, exercise.name, activeGym, sessionUnit, {
          explicitEquipment: exercise.equipment,
        });
        if (Math.abs(weight - set.weight) < 0.005) return set;
        const changed = { ...set, weight };
        originalWeights.set(changed, set.weight);
        return changed;
      });
      return { ...exercise, sets };
    });
    setShowSnapBanner(false);
    if (!originalWeights.size) return;
    setExercises(adjusted);
    toast(`Adjusted ${originalWeights.size} ${originalWeights.size === 1 ? 'set' : 'sets'} to ${activeGym.name}`, {
      duration: 5000,
      action: {
        label: 'Undo',
        // Leave any subsequent edits and newly completed sets alone.
        onClick: () => setExercises((current) => current.map((exercise) => ({
          ...exercise,
          sets: exercise.sets.map((set) => {
            const originalWeight = originalWeights.get(set);
            return originalWeight === undefined ? set : { ...set, weight: originalWeight };
          }),
        }))),
      },
    });
  };

  const handleAdaptAllToProfile = () => {
    const originals = new Map<Exercise, Exercise>();
    const adapted = exercises.map((exercise) => {
      const replacement = equipmentMismatches.find((mismatch) => mismatch.exercise.id === exercise.id)?.replacement;
      if (!replacement) return exercise;
      const next = buildExerciseSwap(exercise, replacement, sessions, settings, isDeloadDay);
      if (next === exercise) return exercise;
      originals.set(next, exercise);
      return next;
    });
    if (!originals.size) {
      toast.info('Use manual Swap for remaining gear-specific lifts');
      return;
    }
    setExercises(adapted);
    setShowSnapBanner(true);
    toast(`Adapted ${originals.size} ${originals.size === 1 ? 'exercise' : 'exercises'} to ${activeProfileMeta.shortLabel}`, {
      duration: 5000,
      action: {
        label: 'Undo',
        onClick: () => setExercises((current) => current.map((exercise) => originals.get(exercise) ?? exercise)),
      },
    });
  };

  return {
    isGymSwitcherOpen,
    setIsGymSwitcherOpen,
    gymEditorOpen,
    editingGym,
    showSnapBanner,
    setShowSnapBanner,
    savedGyms,
    fullCatalog,
    equipmentMismatches,
    unsnappedSummary,
    handleSelectGym,
    handleOpenGymEditor,
    handleCloseGymEditor,
    handleSaveGymFromSession,
    handleDeleteGymFromSession,
    handleSnapLoadsToGym,
    handleAdaptAllToProfile,
  };
}
