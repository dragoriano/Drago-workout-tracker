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
import { refreshGymCoachSets, type SmartCoachContext } from '../../../utils/workoutCoach';

interface SessionGymOptions {
  exercises: Exercise[];
  setExercises: Dispatch<SetStateAction<Exercise[]>>;
  sessions: WorkoutSession[];
  customExercises: CustomExercise[];
  settings: AppSettings | null;
  activeGym: GymProfile;
  setSessionGymId: (id: string) => void;
  sessionUnit: WeightUnit;
  isDeloadDay: boolean;
  coachContextForExercise?: (exercise: Exercise) => SmartCoachContext;
}

export function useSessionGym({
  exercises,
  setExercises,
  sessions,
  customExercises,
  settings,
  activeGym,
  setSessionGymId,
  sessionUnit,
  isDeloadDay,
  coachContextForExercise,
}: SessionGymOptions) {
  const updateSettings = useAppStore((state) => state.updateSettings);
  const [isGymSwitcherOpen, setIsGymSwitcherOpen] = useState(false);
  const [gymEditorOpen, setGymEditorOpen] = useState(false);
  const [editingGym, setEditingGym] = useState<GymProfile | null>(null);
  const [showSnapBanner, setShowSnapBanner] = useState(true);

  const savedSettings = useAppStore((state) => state.settings);
  const savedGyms = useMemo(
    () =>
      savedSettings?.gyms && savedSettings.gyms.length > 0
        ? savedSettings.gyms
        : createDefaultGyms(sessionUnit, savedSettings || undefined),
    [savedSettings, sessionUnit],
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

  const canSwitchTo = (gymId: string) => {
    if (gymId !== activeGym.id && exercises.some(exercise => exercise.sets.some(set => set.completed))) {
      toast.info('This workout stays at its original gym after you log a set.');
      return false;
    }
    return true;
  };

  const switchSessionGym = (gymId: string, gyms: GymProfile[]) => {
    if (gymId === activeGym.id) return;
    const nextSettings = settings && { ...settings, gyms, activeGymId: gymId };
    setExercises(current => current.map(exercise =>
      refreshGymCoachSets(exercise, isDeloadDay, nextSettings, coachContextForExercise?.(exercise)),
    ));
    setSessionGymId(gymId);
    setShowSnapBanner(true);
  };

  const handleSelectGym = async (gym: GymProfile) => {
    if (!canSwitchTo(gym.id)) return;
    setIsGymSwitcherOpen(false);
    if (gym.id === activeGym.id) return;
    try {
      // This profile is already available locally, so the draft can switch immediately.
      switchSessionGym(gym.id, savedGyms);
      await updateSettings({ activeGymId: gym.id });
      toast.success(`Switched gym: ${gym.name}`);
    } catch {
      toast.warning('Switched for this workout. The default gym could not be saved.');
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
    const targetGymId = canSwitchTo(nextGym.id) ? nextGym.id : activeGym.id;
    await updateSettings({ gyms: updatedGyms, activeGymId: targetGymId });
    switchSessionGym(targetGymId, updatedGyms);
    setShowSnapBanner(true);
    toast.success(exists ? `Saved ${nextGym.name}` : `Added ${nextGym.name}`);
  };

  const handleDeleteGymFromSession = async (gymId: string) => {
    if (savedGyms.length <= 1) return;
    const remaining = savedGyms.filter((gym) => gym.id !== gymId);
    const nextActiveId = activeGym.id === gymId ? remaining[0].id : activeGym.id;
    if (!canSwitchTo(nextActiveId)) return;
    await updateSettings({ gyms: remaining, activeGymId: nextActiveId });
    switchSessionGym(nextActiveId, remaining);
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
