import { create } from 'zustand';
import { db, SessionConflictError } from '../storage/db';
import {
  AppSettings,
  CardioLog,
  CoachFeedback,
  CustomExercise,
  DailyFuelLog,
  FormReview,
  Goal,
  Measurement,
  ProgressPhoto,
  ReadinessCheckin,
  WorkoutProgram,
  WorkoutSession,
} from '../types';
import { applyThemeColor, applyThemeMode } from '../utils/theme';
import { getEditTimestamp, stampLocalEdit } from '../utils/editTimestamp';
import { reconcileAutoGoals } from '../utils/goalsSync';
import { createDefaultGyms, syncSettingsWithGyms } from '../utils/gymInventory';
import { DEFAULT_PLATES, type WeightUnit } from '../utils/strength';
import { programInUnit, sessionInUnit, goalInUnit, measurementInUnit } from '../utils/workoutUnits';
import { tagLegacyDraftUnits } from '../utils/activeWorkoutDraft';
import { profileStorage } from '../storage/accountScope';

// ── App Store ────────────────────────────────────────────────────────
// Centralised state for the entire application. Every page reads from
// this store, and every mutation writes through it so that changes
// automatically propagate across tabs/pages without prop-drilling.

interface AppState {
  // ── Data ─────────────────────────────────────────────────────────
  programs: WorkoutProgram[];
  sessions: WorkoutSession[];
  settings: AppSettings | null;
  goals: Goal[];
  measurements: Measurement[];
  customExercises: CustomExercise[];
  readinessCheckins: ReadinessCheckin[];
  progressPhotosRevision: number;
  formReviewsRevision: number;
  dailyFuelLogs: DailyFuelLog[];
  cardioLogs: CardioLog[];
  isLoading: boolean;
  isHydrated: boolean;

  // ── Hydrate shared state from IndexedDB ──────────────────────────
  hydrate: () => Promise<void>;

  // ── Program actions ──────────────────────────────────────────────
  loadPrograms: () => Promise<void>;
  saveProgram: (program: WorkoutProgram) => Promise<void>;
  deleteProgram: (id: string) => Promise<void>;

  // ── Session actions ──────────────────────────────────────────────
  loadSessions: () => Promise<void>;
  saveSession: (session: WorkoutSession, original: WorkoutSession) => Promise<void>;
  rateCoachTarget: (session: WorkoutSession, exerciseId: string, feedback?: CoachFeedback) => Promise<void>;
  finishWorkout: (session: WorkoutSession, program: WorkoutProgram | undefined, reviewIds: string[], expectedVersion?: number) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;

  // ── Settings actions ─────────────────────────────────────────────
  loadSettings: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;

  // ── Goal actions ─────────────────────────────────────────────────
  loadGoals: () => Promise<void>;
  saveGoal: (goal: Goal) => Promise<void>;
  deleteGoal: (id: string) => Promise<void>;
  syncAutoGoals: (source?: Pick<AppState, 'goals' | 'sessions' | 'measurements'>) => Promise<Goal[]>;

  // ── Measurement actions ──────────────────────────────────────────
  loadMeasurements: () => Promise<void>;
  saveMeasurement: (m: Measurement) => Promise<void>;
  deleteMeasurement: (id: string) => Promise<void>;

  // ── Custom exercise actions ──────────────────────────────────────
  loadCustomExercises: () => Promise<void>;
  saveCustomExercise: (ex: CustomExercise) => Promise<void>;
  deleteCustomExercise: (id: string) => Promise<void>;

  // ── Readiness & Progress Photo actions ───────────────────────────
  saveReadinessCheckin: (checkin: ReadinessCheckin) => Promise<void>;
  deleteReadinessCheckin: (id: string) => Promise<void>;
  saveProgressPhoto: (photo: ProgressPhoto) => Promise<void>;
  deleteProgressPhoto: (id: string) => Promise<void>;

  // ── Form Review actions ──────────────────────────────────────────
  saveFormReview: (review: FormReview) => Promise<void>;
  assignFormReviewsToSession: (reviewIds: string[], sessionId: string) => Promise<void>;
  clearAllFormVideoClips: () => Promise<number>;
  deleteFormReview: (id: string) => Promise<void>;

  // ── Fuel & Cardio actions ────────────────────────────────────────
  saveDailyFuelLog: (log: DailyFuelLog) => Promise<void>;
  saveCardioLog: (log: CardioLog) => Promise<void>;
  deleteCardioLog: (id: string) => Promise<void>;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  themeColor: 'emerald',
  smartSuggestions: true,
  overloadWarnings: true,
  autoDeload: true,
  soundEnabled: true,
  vibrateOnComplete: true,
  voiceCountdownEnabled: false,
  keepAwakeDuringWorkout: true,
  restNotificationsEnabled: false,
  biologicalSex: 'male',
  syncEnabled: false,
  weightUnit: 'kg',
  effortScale: 'rpe',
  barbellWeight: 20,
  availablePlates: DEFAULT_PLATES.kg,
  formCoachVoiceCues: true,
  formCoachRecordVideo: true,
  trainingExperience: 'intermediate',
  gymEquipmentProfile: 'full_gym',
  gyms: createDefaultGyms('kg'),
  activeGymId: 'gym-main',
  uiMode: 'pro',
  workoutReminderEnabled: false,
  workoutReminderTime: '18:00',
  hydrationGoalMl: 3000,
};

function displayUnit(state: AppState): WeightUnit {
  return state.settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
}

function upsertProgram(programs: WorkoutProgram[], program: WorkoutProgram): WorkoutProgram[] {
  return programs.some((p) => p.id === program.id)
    ? programs.map((p) => (p.id === program.id ? program : p))
    : [...programs, program];
}

function upsertSession(sessions: WorkoutSession[], session: WorkoutSession): WorkoutSession[] {
  return sessions.some((s) => s.id === session.id)
    ? sessions.map((s) => (s.id === session.id ? session : s))
    : [...sessions, session].sort((a, b) => a.date - b.date);
}

export const useAppStore = create<AppState>((set, get) => ({
  // ── Initial state ────────────────────────────────────────────────
  programs: [],
  sessions: [],
  settings: null,
  goals: [],
  measurements: [],
  customExercises: [],
  readinessCheckins: [],
  progressPhotosRevision: 0,
  formReviewsRevision: 0,
  dailyFuelLogs: [],
  cardioLogs: [],
  isLoading: false,
  isHydrated: false,

  // ── Hydrate ──────────────────────────────────────────────────────
  hydrate: async () => {
    console.log('[Store] Hydration started...');
    set((s) => ({
      isLoading: true,
      progressPhotosRevision: s.progressPhotosRevision + 1,
      formReviewsRevision: s.formReviewsRevision + 1,
    }));

    // Safety timeout: if hydration takes longer than 6s, proceed anyway
    // (Aligned with 5s splash video duration + 1s buffer)
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Hydration timeout')), 6000)
    );

    try {
      console.log('[Store] Fetching data from IndexedDB...');
      
      // Wrap the hydration in a Race with the timeout
      const result = await Promise.race([
        Promise.all([
          db.getPrograms().then(res => { console.debug('[Store] Programs loaded'); return res; }).catch(() => [] as WorkoutProgram[]),
          db.getSessions().then(res => { console.debug('[Store] Sessions loaded'); return res; }).catch(() => [] as WorkoutSession[]),
          db.getSettings().then(res => { console.debug('[Store] Settings loaded'); return res; }).catch(() => null),
          db.getGoals().then(res => { console.debug('[Store] Goals loaded'); return res; }).catch(() => [] as Goal[]),
          db.getMeasurements().then(res => { console.debug('[Store] Measurements loaded'); return res; }).catch(() => [] as Measurement[]),
          db.getCustomExercises().then(res => { console.debug('[Store] Custom exercises loaded'); return res; }).catch(() => [] as CustomExercise[]),
          db.getReadinessCheckins().then(res => { console.debug('[Store] Readiness loaded'); return res; }).catch(() => [] as ReadinessCheckin[]),
          db.getDailyFuelLogs().then(res => { console.debug('[Store] Fuel logs loaded'); return res; }).catch(() => [] as DailyFuelLog[]),
          db.getCardioLogs().then(res => { console.debug('[Store] Cardio logs loaded'); return res; }).catch(() => [] as CardioLog[]),
        ]),
        timeoutPromise
      ]) as [WorkoutProgram[], WorkoutSession[], AppSettings | null, Goal[], Measurement[], CustomExercise[], ReadinessCheckin[], DailyFuelLog[], CardioLog[]];

      const [programs, sessions, settings, goals, measurements, customExercises, readinessCheckins, dailyFuelLogs, cardioLogs] = result;

      // Keep the original units in IndexedDB. All consumers of the store see one display unit.
      const unit = settings?.weightUnit === 'lbs' ? 'lbs' : 'kg';
      try { tagLegacyDraftUnits(profileStorage(), unit); } catch { /* localStorage unavailable */ }
      set({
        programs: programs.map(p => programInUnit(p, unit)),
        sessions: sessions.map(s => sessionInUnit(s, unit)).sort((a, b) => a.date - b.date),
        settings: syncSettingsWithGyms(settings || DEFAULT_SETTINGS, {}),
        goals: goals.map(g => goalInUnit(g, unit)),
        measurements: measurements.map(m => measurementInUnit(m, unit)).sort((a, b) => a.date - b.date),
        customExercises: [...customExercises].sort((a, b) => b.createdAt - a.createdAt),
        readinessCheckins: [...readinessCheckins].sort((a, b) => a.date - b.date),
        dailyFuelLogs: [...dailyFuelLogs].sort((a, b) => b.date - a.date),
        cardioLogs: [...cardioLogs].sort((a, b) => b.date - a.date),
      });
      await get().syncAutoGoals({ goals, sessions, measurements });
      console.log('[Store] Hydration complete');
    } catch (e) {
      console.error('[Store] Failed to hydrate app store or timed out:', e);
    } finally {
      set({ isLoading: false, isHydrated: true });
      console.log('[Store] isHydrated set to true');
    }
  },

  // ── Programs ─────────────────────────────────────────────────────
  loadPrograms: async () => {
    const programs = await db.getPrograms();
    set({ programs: programs.map(p => programInUnit(p, displayUnit(get()))) });
  },
  saveProgram: async (program) => {
    const previous = get().programs.find((p) => p.id === program.id);
    const tagged = { ...program, weightUnit: program.weightUnit ?? displayUnit(get()) };
    const saved = await db.saveProgram(stampLocalEdit(tagged, getEditTimestamp(previous)));
    set((s) => ({ programs: upsertProgram(s.programs, programInUnit(saved, displayUnit(s))) }));
  },
  deleteProgram: async (id) => {
    await db.deleteProgram(id);
    set((s) => ({ programs: s.programs.filter((p) => p.id !== id) }));
  },

  // ── Sessions ─────────────────────────────────────────────────────
  loadSessions: async () => {
    const sessions = await db.getSessions();
    set({ sessions: sessions.map(s => sessionInUnit(s, displayUnit(get()))).sort((a, b) => a.date - b.date) });
  },
  saveSession: async (session, original) => {
    const tagged = { ...session, weightUnit: session.weightUnit ?? displayUnit(get()) };
    const saved = await db.editSession(tagged, original).catch(async error => {
      if (error instanceof SessionConflictError) await get().loadSessions();
      throw error;
    });
    set((s) => ({ sessions: upsertSession(s.sessions, sessionInUnit(saved, displayUnit(s))) }));
    await get().syncAutoGoals();
  },
  rateCoachTarget: async (session, exerciseId, feedback) => {
    const saved = await db.rateCoachTarget(session.id, exerciseId, feedback, session.updatedAt)
      .catch(async error => {
        if (error instanceof SessionConflictError) await get().loadSessions();
        throw error;
      });
    // Never replace a newer edit or reinsert a session that was deleted during the write.
    set(state => {
      const current = state.sessions.find(row => row.id === session.id);
      if (!current || current.updatedAt !== session.updatedAt) return state;
      return { sessions: upsertSession(state.sessions, sessionInUnit(saved, displayUnit(state))) };
    });
  },
  finishWorkout: async (session, program, reviewIds, expectedVersion) => {
    const current = get();
    const previousSession = current.sessions.find((s) => s.id === session.id);
    const previousProgram = program && current.programs.find((p) => p.id === program.id);
    const unit = displayUnit(current);
    const saved = await db.finishWorkout(
      stampLocalEdit({ ...session, weightUnit: unit }, getEditTimestamp(previousSession)),
      program ? stampLocalEdit({ ...program, weightUnit: unit }, getEditTimestamp(previousProgram)) : undefined,
      reviewIds,
      expectedVersion,
    );
    set((s) => ({
      sessions: upsertSession(s.sessions, sessionInUnit(saved.session, displayUnit(s))),
      programs: saved.program ? upsertProgram(s.programs, programInUnit(saved.program, displayUnit(s)))
        : program ? s.programs.filter(p => p.id !== program.id) : s.programs,
      formReviewsRevision: s.formReviewsRevision + (saved.assignedReviewIds.size > 0 ? 1 : 0),
    }));
    try {
      await get().syncAutoGoals();
    } catch (error) {
      console.error('[Store] Failed to update goals after saving workout:', error);
    }
  },
  deleteSession: async (id) => {
    await db.deleteSession(id);
    set((s) => ({ sessions: s.sessions.filter((ss) => ss.id !== id) }));
  },

  // ── Settings ─────────────────────────────────────────────────────
  loadSettings: async () => {
    const settings = await db.getSettings();
    if ((settings?.weightUnit ?? 'kg') !== displayUnit(get())) return get().hydrate();
    set({ settings: syncSettingsWithGyms(settings || DEFAULT_SETTINGS, {}) });
  },
  updateSettings: async (patch) => {
    const current = get().settings || DEFAULT_SETTINGS;
    const updated = stampLocalEdit(syncSettingsWithGyms(current, patch), current.updatedAt);
    if (updated.weightUnit !== displayUnit(get())) {
      // Reload from original records to avoid cumulative rounding on kg/lbs round trips.
      await db.saveSettings(updated);
      await get().hydrate();
      return;
    }
    set({ settings: updated });
    try {
      await db.saveSettings(updated);
    } catch (error) {
      const persisted = await db.getSettings().catch(() => current);
      if (get().settings === updated) {
        set({ settings: syncSettingsWithGyms(persisted || DEFAULT_SETTINGS, {}) });
      }
      throw error;
    }
  },

  // ── Goals ────────────────────────────────────────────────────────
  loadGoals: async () => {
    const goals = await db.getGoals();
    set({ goals: goals.map(g => goalInUnit(g, displayUnit(get()))) });
  },
  saveGoal: async (goal) => {
    const previous = get().goals.find((g) => g.id === goal.id);
    const record = stampLocalEdit(goal, getEditTimestamp(previous));
    await db.saveGoal(record);
    set((s) => {
      const saved = goalInUnit(record, displayUnit(s));
      return { goals: s.goals.some((g) => g.id === saved.id)
        ? s.goals.map((g) => (g.id === saved.id ? saved : g))
        : [...s.goals, saved] };
    });
  },
  deleteGoal: async (id) => {
    await db.deleteGoal(id);
    set((s) => ({ goals: s.goals.filter((g) => g.id !== id) }));
  },
  syncAutoGoals: async (source) => {
    if (!(source ?? get()).goals.some(g => g.trackingType && g.trackingType !== 'manual')) return [];
    // Evaluate completion against the saved targets. Display rounding must never unlock a goal.
    const [goals, sessions, measurements] = source
      ? [source.goals, source.sessions, source.measurements] as const
      : await Promise.all([db.getGoals(), db.getSessions(), db.getMeasurements()]);
    const { changedGoals, newlyCompleted } = reconcileAutoGoals(
      goals,
      sessions,
      measurements,
    );
    if (changedGoals.length === 0) return [];

    const persisted = await Promise.all(changedGoals.map(async (goal) => {
      const saved = await db.saveAutoGoalProgress(goal);
      if (saved) {
        set((state) => ({
          goals: state.goals.map((current) => (
            current.id === saved.id && current.updatedAt === saved.updatedAt && current.createdAt === saved.createdAt
              ? goalInUnit(saved, displayUnit(state))
              : current
          )),
        }));
      }
      return saved;
    }));
    return newlyCompleted.filter((goal) => persisted.some((saved) => saved?.id === goal.id))
      .map(goal => goalInUnit(goal, displayUnit(get())));
  },

  // ── Measurements ─────────────────────────────────────────────────
  loadMeasurements: async () => {
    const measurements = await db.getMeasurements();
    set({ measurements: measurements.map(m => measurementInUnit(m, displayUnit(get()))).sort((a, b) => a.date - b.date) });
  },
  saveMeasurement: async (measurement) => {
    const previous = get().measurements.find((m) => m.id === measurement.id);
    const record = stampLocalEdit(measurement, getEditTimestamp(previous));
    await db.saveMeasurement(record);
    set((s) => {
      const saved = measurementInUnit(record, displayUnit(s));
      return { measurements: s.measurements.some((m) => m.id === saved.id)
        ? s.measurements.map((m) => (m.id === saved.id ? saved : m))
        : [...s.measurements, saved].sort((a, b) => a.date - b.date) };
    });
    await get().syncAutoGoals();
  },
  deleteMeasurement: async (id) => {
    await db.deleteMeasurement(id);
    set((s) => ({ measurements: s.measurements.filter((mm) => mm.id !== id) }));
  },

  // ── Custom Exercises ─────────────────────────────────────────────
  loadCustomExercises: async () => {
    const customExercises = await db.getCustomExercises();
    set({ customExercises: [...customExercises].sort((a, b) => b.createdAt - a.createdAt) });
  },
  saveCustomExercise: async (exercise) => {
    const previous = get().customExercises.find((c) => c.id === exercise.id);
    const saved = stampLocalEdit(exercise, getEditTimestamp(previous));
    await db.saveCustomExercise(saved);
    set((s) => ({
      customExercises: s.customExercises.some((c) => c.id === saved.id)
        ? s.customExercises.map((c) => (c.id === saved.id ? saved : c))
        : [saved, ...s.customExercises].sort((a, b) => b.createdAt - a.createdAt),
    }));
  },
  deleteCustomExercise: async (id) => {
    await db.deleteCustomExercise(id);
    set((s) => ({ customExercises: s.customExercises.filter((c) => c.id !== id) }));
  },

  // ── Readiness & Progress Photos ──────────────────────────────────
  saveReadinessCheckin: async (checkin) => {
    const previous = get().readinessCheckins.find((r) => r.id === checkin.id);
    const saved = stampLocalEdit(checkin, getEditTimestamp(previous));
    await db.saveReadinessCheckin(saved);
    set((s) => ({
      readinessCheckins: s.readinessCheckins.some((r) => r.id === saved.id)
        ? s.readinessCheckins.map((r) => (r.id === saved.id ? saved : r))
        : [...s.readinessCheckins, saved].sort((a, b) => a.date - b.date),
    }));
  },
  deleteReadinessCheckin: async (id) => {
    await db.deleteReadinessCheckin(id);
    set((s) => ({ readinessCheckins: s.readinessCheckins.filter((r) => r.id !== id) }));
  },
  saveProgressPhoto: async (photo) => {
    await db.saveProgressPhoto(photo);
    set((s) => ({ progressPhotosRevision: s.progressPhotosRevision + 1 }));
  },
  deleteProgressPhoto: async (id) => {
    await db.deleteProgressPhoto(id);
    set((s) => ({ progressPhotosRevision: s.progressPhotosRevision + 1 }));
  },

  // ── Form Reviews ─────────────────────────────────────────────────
  saveFormReview: async (review) => {
    await db.saveFormReview(review);
    set((s) => ({ formReviewsRevision: s.formReviewsRevision + 1 }));
  },
  assignFormReviewsToSession: async (reviewIds, sessionId) => {
    if (reviewIds.length === 0) return;
    await db.assignFormReviewsToSession(reviewIds, sessionId);
    set((s) => ({ formReviewsRevision: s.formReviewsRevision + 1 }));
  },
  clearAllFormVideoClips: async () => {
    const cleared = await db.clearAllFormVideoClips();
    if (cleared > 0) {
      set((s) => ({ formReviewsRevision: s.formReviewsRevision + 1 }));
    }
    return cleared;
  },
  deleteFormReview: async (id) => {
    await db.deleteFormReview(id);
    set((s) => ({ formReviewsRevision: s.formReviewsRevision + 1 }));
  },

  // ── Fuel & Cardio ────────────────────────────────────────────────
  saveDailyFuelLog: async (log) => {
    const previous = get().dailyFuelLogs.find((f) => f.dateKey === log.dateKey);
    const updated = stampLocalEdit(log, getEditTimestamp(previous));
    set((s) => ({
      dailyFuelLogs: s.dailyFuelLogs.some((f) => f.dateKey === updated.dateKey)
        ? s.dailyFuelLogs.map((f) => (f.dateKey === updated.dateKey ? updated : f))
        : [updated, ...s.dailyFuelLogs].sort((a, b) => b.date - a.date),
    }));
    try {
      const saved = await db.saveDailyFuelLog(updated);
      if (saved !== updated) {
        set((state) => ({ dailyFuelLogs: state.dailyFuelLogs.map((log) => log === updated ? saved : log) }));
      }
    } catch (error) {
      const persistedLogs = await db.getDailyFuelLogs().catch(() => undefined);
      const persisted = persistedLogs ? persistedLogs.find((f) => f.dateKey === updated.dateKey) : previous;
      if (get().dailyFuelLogs.includes(updated)) {
        set((state) => ({
          dailyFuelLogs: persisted
            ? state.dailyFuelLogs.map((log) => (log === updated ? persisted : log))
            : state.dailyFuelLogs.filter((log) => log !== updated),
        }));
      }
      throw error;
    }
  },
  saveCardioLog: async (log) => {
    const previous = get().cardioLogs.find((c) => c.id === log.id);
    const saved = stampLocalEdit(log, getEditTimestamp(previous));
    await db.saveCardioLog(saved);
    set((s) => ({
      cardioLogs: s.cardioLogs.some((c) => c.id === saved.id)
        ? s.cardioLogs.map((c) => (c.id === saved.id ? saved : c))
        : [saved, ...s.cardioLogs].sort((a, b) => b.date - a.date),
    }));
  },
  deleteCardioLog: async (id) => {
    await db.deleteCardioLog(id);
    set((s) => ({ cardioLogs: s.cardioLogs.filter((c) => c.id !== id) }));
  },
}));
