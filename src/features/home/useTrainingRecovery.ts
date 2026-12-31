import { useMemo } from 'react';
import { getExerciseMuscleGroups } from '../../data/exercises';
import { useAppStore } from '../../store/useAppStore';
import type { WorkoutProgram } from '../../types';
import { computeMesocycleProgress } from '../../utils/mesocycle';
import { computeMuscleRecovery } from '../../utils/muscleRecovery';
import { forecastRecovery } from '../../utils/recoveryForecast';
import { computeWeeklyVolumeLandmarks } from '../../utils/volumeLandmarks';

export function useTrainingRecovery(program: WorkoutProgram | null, now: number) {
  const sessions = useAppStore(s => s.sessions);
  const customExercises = useAppStore(s => s.customExercises);
  const readinessCheckins = useAppStore(s => s.readinessCheckins);
  const experienceLevel = useAppStore(s => program?.experienceLevel ?? s.settings?.trainingExperience ?? 'intermediate');
  const effortScale = useAppStore(s => s.settings?.effortScale);
  const muscleRecovery = useMemo(() => computeMuscleRecovery(sessions, {
    customExercises, now, resolveFallbackMuscles: getExerciseMuscleGroups,
  }), [sessions, customExercises, now]);
  const volumeLandmarks = useMemo(() => computeWeeklyVolumeLandmarks(sessions, {
    experienceLevel, customExercises, now, resolveFallbackMuscles: getExerciseMuscleGroups,
  }), [sessions, experienceLevel, customExercises, now]);
  const mesocycleProgress = useMemo(
    () => computeMesocycleProgress(program, sessions, now), [program, sessions, now],
  );
  const isDeloadWeek = Boolean(mesocycleProgress && !mesocycleProgress.isCompleted && mesocycleProgress.currentWeekSpec.isDeload);
  const forecast = useMemo(() => forecastRecovery({
    sessions, readinessCheckins, recovery: muscleRecovery, volumeSummary: volumeLandmarks,
    isDeloadWeek, effortScale, now,
  }), [sessions, readinessCheckins, muscleRecovery, volumeLandmarks, isDeloadWeek, effortScale, now]);
  return { muscleRecovery: forecast.personalized, volumeLandmarks, mesocycleProgress, forecast, todayReadiness: forecast.today };
}
