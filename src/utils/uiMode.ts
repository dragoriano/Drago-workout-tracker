import type { AppSettings, UiMode } from '../types/index.ts';

export type { UiMode };

export interface UiModeMeta {
  id: UiMode;
  label: string;
  tagline: string;
  description: string;
}

export const UI_MODE_META: readonly UiModeMeta[] = [
  {
    id: 'beginner',
    label: 'Beginner UI',
    tagline: 'Clean & Guided',
    description: 'Essential 3-column logging, streaks & recovery without telemetry overload.',
  },
  {
    id: 'pro',
    label: 'Pro UI',
    tagline: 'Full Power',
    description: 'RPE/RIR, W/D/F sets, MEV/MAV/MRV landmarks, mesocycles & readiness coaching.',
  },
] as const;

export interface UiVisibility {
  mode: UiMode;
  isBeginner: boolean;
  isPro: boolean;
  // Home
  showMesocycleBanner: boolean;
  showReadinessCheckin: boolean;
  showNutritionTargets: boolean;
  showFuelMacroAndSupplements: boolean;
  showVolumeLandmarksPulse: boolean;
  // Active Session
  showMesocycleHeaderBanner: boolean;
  showReadinessAutoTune: boolean;
  showTrackingModeSelector: boolean;
  showEffortColumn: boolean;
  showSetTypeTagging: boolean;
  showEstimated1RMPill: boolean;
  showLiveAutoregulation: boolean;
  showSupersetControls: boolean;
  showWarmupGenerator: boolean;
  showHistoryPeekExpand: boolean;
  // Analytics
  showVolumeLandmarksCard: boolean;
  showFormTrendsCard: boolean;
  showTrainingEffortCard: boolean;
  showBodyCompositionCard: boolean;
  showStrengthStandardsCard: boolean;
  showCoachingInsightsCard: boolean;
  showStrengthBenchmarksCard: boolean;
  showPRTimelineToggle: boolean;
  // Settings
  showProSettings: boolean;
}

/**
 * Resolves the active UI mode from persisted settings, defaulting to `'pro'`
 * so existing users keep their full dashboard unless they choose Beginner UI.
 */
export function resolveUiMode(settings?: Pick<AppSettings, 'uiMode'> | null): UiMode {
  return settings?.uiMode === 'beginner' ? 'beginner' : 'pro';
}

/**
 * Returns a centralized feature-visibility map for all screens based on UI mode.
 */
export function getUiVisibility(settings?: Pick<AppSettings, 'uiMode'> | null): UiVisibility {
  const mode = resolveUiMode(settings);
  const isPro = mode === 'pro';

  return {
    mode,
    isBeginner: !isPro,
    isPro,
    // Home
    showMesocycleBanner: isPro,
    showReadinessCheckin: isPro,
    showNutritionTargets: isPro,
    showFuelMacroAndSupplements: isPro,
    showVolumeLandmarksPulse: isPro,
    // Active Session
    showMesocycleHeaderBanner: isPro,
    showReadinessAutoTune: isPro,
    showTrackingModeSelector: isPro,
    showEffortColumn: isPro,
    showSetTypeTagging: isPro,
    showEstimated1RMPill: isPro,
    showLiveAutoregulation: isPro,
    showSupersetControls: isPro,
    showWarmupGenerator: isPro,
    showHistoryPeekExpand: isPro,
    // Analytics
    showVolumeLandmarksCard: isPro,
    showFormTrendsCard: isPro,
    showTrainingEffortCard: isPro,
    showBodyCompositionCard: isPro,
    showStrengthStandardsCard: isPro,
    showCoachingInsightsCard: isPro,
    showStrengthBenchmarksCard: isPro,
    showPRTimelineToggle: isPro,
    // Settings
    showProSettings: isPro,
  };
}
