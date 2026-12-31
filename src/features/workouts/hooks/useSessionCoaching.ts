import { useMemo } from 'react';
import { getExerciseMuscleGroups } from '../../../data/exercises';
import type {
  AppSettings,
  CustomExercise,
  Exercise,
  ReadinessCheckin,
  WorkoutProgram,
  WorkoutSession,
} from '../../../types';
import { detectLiftPlateaus, type PlateauAlert } from '../../../utils/coachingInsights';
import { computeMesocycleProgress } from '../../../utils/mesocycle';
import {
  computeMuscleRecovery,
  resolveExerciseBroadMuscles,
  type MuscleRecoveryStatus,
} from '../../../utils/muscleRecovery';
import { evaluateProactiveFatigue } from '../../../utils/proactiveFatigue';
import { evaluateReadinessPrescription, getTodayReadinessCheckin } from '../../../utils/readinessCoach';
import { computeWeeklyVolumeLandmarks } from '../../../utils/volumeLandmarks';

interface SessionCoachingOptions {
  exercises: Exercise[];
  sessions: WorkoutSession[];
  customExercises: CustomExercise[];
  readinessCheckins: ReadinessCheckin[];
  settings: AppSettings | null;
  program?: WorkoutProgram;
  isDeloadDay: boolean;
}

export function useSessionCoaching({
  exercises,
  sessions,
  customExercises,
  readinessCheckins,
  settings,
  program,
  isDeloadDay,
}: SessionCoachingOptions) {
  const weightUnit = settings?.weightUnit;
  const trainingExperience = program?.experienceLevel ?? settings?.trainingExperience;
  const effortScale = settings?.effortScale;
  const muscleRecovery = useMemo(
    () =>
      computeMuscleRecovery(sessions, {
        readinessCheckins,
        customExercises,
        resolveFallbackMuscles: getExerciseMuscleGroups,
      }),
    [sessions, customExercises, readinessCheckins],
  );

  const muscleReadinessMap = useMemo(() => {
    const map: Record<string, MuscleRecoveryStatus> = {};
    for (const exercise of exercises) {
      const { primary } = resolveExerciseBroadMuscles(
        exercise,
        customExercises,
        getExerciseMuscleGroups,
      );
      if (!primary) continue;
      const status = muscleRecovery.find((recovery) => recovery.muscle === primary);
      if (status) map[exercise.id] = status;
    }
    return map;
  }, [exercises, muscleRecovery, customExercises]);

  const plateauByExerciseName = useMemo(() => {
    const unit = weightUnit === 'lbs' ? 'lbs' : 'kg';
    const alerts = detectLiftPlateaus(sessions, { unit });
    const alertsByName: Record<string, PlateauAlert> = {};
    for (const alert of alerts) {
      alertsByName[alert.exerciseName.toLowerCase().trim()] = alert;
    }
    return alertsByName;
  }, [sessions, weightUnit]);

  const weeklyVolumeSummary = useMemo(
    () =>
      computeWeeklyVolumeLandmarks(sessions, {
        experienceLevel: trainingExperience || 'intermediate',
        customExercises,
        resolveFallbackMuscles: getExerciseMuscleGroups,
      }),
    [sessions, trainingExperience, customExercises],
  );

  const mesocycleProgress = useMemo(
    () => computeMesocycleProgress(program, sessions),
    [program, sessions],
  );
  const todayReadiness = useMemo(
    () => getTodayReadinessCheckin(readinessCheckins),
    [readinessCheckins],
  );
  const readinessPrescription = useMemo(
    () => evaluateReadinessPrescription(todayReadiness, mesocycleProgress),
    [todayReadiness, mesocycleProgress],
  );
  const proactiveFatigue = useMemo(
    () =>
      evaluateProactiveFatigue({
        sessions,
        readinessCheckins,
        volumeSummary: weeklyVolumeSummary,
        isDeloadWeek: Boolean(isDeloadDay || (mesocycleProgress && !mesocycleProgress.isCompleted && mesocycleProgress.currentWeekSpec.isDeload)),
        effortScale: effortScale || 'rpe',
      }),
    [sessions, readinessCheckins, weeklyVolumeSummary, isDeloadDay, mesocycleProgress, effortScale],
  );

  return {
    muscleRecovery,
    muscleReadinessMap,
    plateauByExerciseName,
    mesocycleProgress,
    todayReadiness,
    readinessPrescription,
    proactiveFatigue,
  };
}
