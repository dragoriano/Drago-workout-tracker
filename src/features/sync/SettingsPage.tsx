import React, { useState, useEffect, useRef } from 'react';
import { 
  ArrowLeft, BellRing, Cloud, Moon, Palette, Sparkles, AlertTriangle, 
  TrendingDown, Download, RefreshCw, Trash2, ChevronRight, X, QrCode, Upload, Camera, ScanLine, Volume2, ShieldAlert, Activity,
  CloudUpload, CloudDownload, Mic, Calculator, Gauge, FileSpreadsheet, Smartphone, Video, SlidersHorizontal, CheckCircle2, Pencil, Plus, Check
} from 'lucide-react';
import {
  cancelWorkoutReminder,
  requestRestNotificationPermission,
  scheduleWorkoutReminder,
} from '../../utils/nativeHardware';
import { getNextReminderTimestamp } from '../../utils/weeklySchedule';
import { PremiumIcon, FilledIcon } from '../../components/ui/PremiumIcon';
import { QRCodeSVG } from 'qrcode.react';
import { useNavigate } from 'react-router-dom';
import { AppSettings, EffortScale, GymProfile, JointArea } from '../../types';
import { db, MAX_STORED_FORM_VIDEO_CLIPS } from '../../storage/db';
import { clearProfileStorage, profileStorage } from '../../storage/accountScope';
import { importRecords } from '../../storage/localBackup';
import { useLocalBackup } from './useLocalBackup';
import {
  signInWithGoogle,
  signOutUser,
  onAuthChange,
  pushToSupabase,
  pullFromSupabase,
  getLastSyncedAt,
} from '../../storage/supabaseSync';
import { Button } from '../../components/ui/Button';
import { Switch as RadixSwitch } from '../../components/ui/Switch';
import { AppDialog } from '../../components/ui/Dialog';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { toast } from 'sonner';
import { applyThemeColor, applyThemeMode, SELECTABLE_THEME_COLORS, THEME_COLORS } from '../../utils/theme';
import { useAppStore, DEFAULT_SETTINGS } from '../../store/useAppStore';
import { useLocalMedia } from '../../store/useLocalMedia';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import { GymProfileModal } from '../../components/ui/GymProfileModal';
import { PlateCalculatorModal } from '../../components/ui/PlateCalculatorModal';
import {
  createDefaultGyms,
  formatGymSummary,
  resolveActiveGym,
} from '../../utils/gymInventory';
import { downloadCSV, formatSessionsToCSV } from '../../utils/sessionExport';
import {
  decodeProgramSharePayload,
  encodeProgramsShareCode,
  prepareImportedProgram,
} from '../../utils/programShare';
import { BARBELL_PRESETS, DEFAULT_BARBELL_WEIGHT, resolveBarbellWeight, WeightUnit } from '../../utils/strength';
import { EXPERIENCE_LEVEL_META } from '../../utils/programBlueprints';
import { getUiVisibility, UI_MODE_META } from '../../utils/uiMode';
import { JOINT_AREAS } from '../../utils/jointGuard';
import { parseExternalWorkoutCsv } from '../../utils/externalCsvImport';
import {
  buildMonthlyReportData,
  openPrintableMonthlyReport,
} from '../../utils/monthlyReport';
import type { User } from '@supabase/supabase-js';

const QRCodeScanner = React.lazy(() =>
  import('../../components/QRCodeScanner').then((m) => ({ default: m.QRCodeScanner })),
);

export function SettingsPage() {
  const navigate = useNavigate();
  const settings = useAppStore((s) => s.settings) || DEFAULT_SETTINGS;
  const sessions = useAppStore((s) => s.sessions);
  const programs = useAppStore((s) => s.programs);
  const measurements = useAppStore((s) => s.measurements);
  const dailyFuelLogs = useAppStore((s) => s.dailyFuelLogs);
  const cardioLogs = useAppStore((s) => s.cardioLogs);
  const clearAllFormVideoClips = useAppStore((s) => s.clearAllFormVideoClips);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const hydrate = useAppStore((s) => s.hydrate);
  const isHydrated = useAppStore((s) => s.isHydrated);
  const formStorage = useLocalMedia('formReviewsRevision', isHydrated ? db.getFormReviewStorageStats : null);
  const [isClearingClips, setIsClearingClips] = useState(false);

  const [showDataModal, setShowDataModal] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [qrData, setQrData] = useState('');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [alertMessage, setAlertMessage] = useState<{title: string, message: string} | null>(null);
  const backup = useLocalBackup(settings.weightUnit ?? 'kg', setAlertMessage);
  const [user, setUser] = useState<User | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [changingUnit, setChangingUnit] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() => getLastSyncedAt());
  useEffect(() => {
    const refresh = () => setLastSyncedAt(getLastSyncedAt());
    window.addEventListener('workout-profile-synced', refresh);
    return () => window.removeEventListener('workout-profile-synced', refresh);
  }, []);
  const [showQRScanner, setShowQRScanner] = useState(false);
  const [showPlateCalc, setShowPlateCalc] = useState(false);
  const [gymModalOpen, setGymModalOpen] = useState(false);
  const [editingGym, setEditingGym] = useState<GymProfile | null>(null);

  const ui = getUiVisibility(settings);

  useEffect(() => {
    return onAuthChange((newUser) => {
      setUser(newUser);
    });
  }, []);

  const updateSetting = async (key: keyof AppSettings, value: any) => {
    await updateSettings({ [key]: value });
  };

  const handleClearClips = async () => {
    setIsClearingClips(true);
    try {
      const cleared = await clearAllFormVideoClips();
      toast.success(
        cleared > 0
          ? `Cleared ${cleared} video clips (scores & skeleton replays kept)`
          : 'No local video clips to clear',
      );
    } catch {
      toast.error('Could not clear local video clips. Please try again.');
    } finally {
      setIsClearingClips(false);
    }
  };

  const handleWeightUnitChange = async (nextUnit: WeightUnit) => {
    if (changingUnit || settings.weightUnit === nextUnit) return;
    setChangingUnit(true);
    try {
      await updateSettings({ weightUnit: nextUnit });
    } catch {
      toast.error('Could not change the weight unit. Please try again.');
    } finally {
      setChangingUnit(false);
    }
  };

  const handleSaveGym = async (nextGym: GymProfile) => {
    const unit: WeightUnit = settings.weightUnit === 'lbs' ? 'lbs' : 'kg';
    const currentGyms =
      settings.gyms && settings.gyms.length > 0 ? settings.gyms : createDefaultGyms(unit, settings);
    const exists = currentGyms.some((g) => g.id === nextGym.id);
    const updatedGyms = exists
      ? currentGyms.map((g) => (g.id === nextGym.id ? nextGym : g))
      : [...currentGyms, nextGym];
    await updateSettings({
      gyms: updatedGyms,
      activeGymId: exists ? settings.activeGymId || nextGym.id : nextGym.id,
    });
    toast.success(exists ? `Saved ${nextGym.name}` : `Added ${nextGym.name}`);
  };

  const handleDeleteGym = async (gymId: string) => {
    const currentGyms = settings.gyms || [];
    if (currentGyms.length <= 1) return;
    const remaining = currentGyms.filter((g) => g.id !== gymId);
    const nextActiveId =
      settings.activeGymId === gymId ? remaining[0].id : settings.activeGymId;
    await updateSettings({ gyms: remaining, activeGymId: nextActiveId });
    toast.success('Gym removed');
  };

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
    } catch (error: any) {
      console.error('Error signing in:', error);
      setAlertMessage({ 
        title: 'Sign-In Error', 
        message: error?.message || 'Failed to sign in via Supabase.' 
      });
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
    } catch (error) {
      console.error('Error signing out:', error);
    }
  };

  const handleSync = async () => {
    if (!user) {
      setAlertMessage({ title: 'Sign In Required', message: 'Please sign in to sync data.' });
      return;
    }
    setIsSyncing(true);
    try {
      await pushToSupabase(user.id);
      setAlertMessage({ title: 'Success', message: 'Data synced successfully to Supabase!' });
    } catch (error: any) {
      console.error('Error syncing data:', error);
      const detail = error?.message || error?.code || 'Unknown network error.';
      setAlertMessage({ 
        title: 'Cloud Sync Failed', 
        message: `Reason: ${detail}` 
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);

  const handleRestore = async () => {
    if (!user) {
      setAlertMessage({ title: 'Sign In Required', message: 'Please sign in to restore data.' });
      return;
    }
    setShowRestoreConfirm(true);
  };

  const confirmRestore = async () => {
    setShowRestoreConfirm(false);
    if (!user) return;
    setIsSyncing(true);
    try {
      const restored = await pullFromSupabase(user.id);
      setAlertMessage(restored
        ? { title: 'Success', message: 'Cloud changes merged with your local workouts.' }
        : { title: 'No backup found', message: 'This account has no cloud backup yet.' });
    } catch (error: any) {
      console.error('Error restoring data:', error);
      setAlertMessage({ 
        title: 'Restore Failed', 
        message: error?.message || 'Failed to pull data from Supabase.' 
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleExportCSV = async () => {
    const exportSessions = sessions.length > 0 ? sessions : await db.getSessions();
    const exportPrograms = programs.length > 0 ? programs : await db.getPrograms();

    if (exportSessions.length === 0) {
      setAlertMessage({
        title: 'No History to Export',
        message: 'Complete at least one workout session before exporting your history as CSV.',
      });
      return;
    }

    const unit = settings.weightUnit || 'kg';
    const csv = formatSessionsToCSV(exportSessions, exportPrograms, unit);
    downloadCSV(csv, `dragoriano-history-${new Date().toISOString().split('T')[0]}.csv`);
  };

  const handleImportExternalCsv = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const csvText = String(event.target?.result || '');
        const targetUnit = settings.weightUnit === 'lbs' ? 'lbs' : 'kg';
        const res = parseExternalWorkoutCsv(csvText, sessions, targetUnit);
        await importRecords({ sessions: res.sessions });
        await hydrate();
        const label =
          res.format === 'strong'
            ? 'Strong'
            : res.format === 'hevy'
              ? 'Hevy'
              : 'Dragoriano';
        toast.success(
          `Imported ${res.sessions.length} workouts (${res.totalSets} sets) from ${label} CSV${
            res.skippedDuplicates > 0 ? ` · ${res.skippedDuplicates} duplicates skipped` : ''
          }`,
        );
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to parse CSV file');
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleOpenMonthlyReport = () => {
    const report = buildMonthlyReportData({
      sessions,
      cardioLogs,
      dailyFuelLogs,
      measurements,
      settings,
    });
    const mode = openPrintableMonthlyReport(report, settings.weightUnit === 'lbs' ? 'lbs' : 'kg');
    if (mode === 'downloaded') {
      toast.success('Downloaded printable 30-day HTML report');
    }
  };

  const handleToggleJointGuard = async (joint: JointArea) => {
    const current = settings.flaggedJoints || [];
    const next = current.includes(joint)
      ? current.filter((j) => j !== joint)
      : [...current, joint];
    await updateSetting('flaggedJoints', next);
  };

  const handleShareQR = async () => {
    const programs = await db.getPrograms();

    try {
      const { code, fitsQR } = await encodeProgramsShareCode(programs);

      if (!fitsQR) {
        setAlertMessage({
          title: 'Data Too Large',
          message: `Your ${programs.length} program(s) exceed QR capacity even after compression. Share individual programs from the Programs page or use Export Data (JSON) instead.`
        });
        return;
      }

      setQrData(code);
      setShowDataModal(false);
      setShowQR(true);
    } catch (err) {
      console.error('QR compression failed:', err);
      setAlertMessage({ title: 'Error', message: 'Failed to generate QR code. Please use the Export Data (JSON) option.' });
    }
  };

  const handleResetApp = async () => {
    setShowResetConfirm(true);
  };

  const confirmResetApp = async () => {
    setIsSyncing(true);
    try {
      await db.clearAll();
      clearProfileStorage(profileStorage());
      const baseUrl = import.meta.env.BASE_URL;
      window.location.replace(!baseUrl || baseUrl === './' ? '/' : baseUrl);
    } catch {
      setAlertMessage({ title: 'Reset failed', message: 'Close other workout tabs and try again.' });
      setIsSyncing(false);
    }
  };

  const Switch = ({ checked, onChange }: { checked: boolean; onChange: (c: boolean) => void }) => (
    <RadixSwitch checked={checked} onCheckedChange={onChange} />
  );

  return (
    <>
      <PullToRefresh onRefresh={async () => hydrate()} className="flex min-h-[100dvh] flex-col bg-transparent text-content pb-28 font-sans">
        {/* Sticky Liquid Glass Header */}
        <div className="liquid-glass-strong sticky top-0 z-10 flex items-center justify-between border-x-0 border-t-0 px-4 pb-3.5 pt-safe">
          <button
            onClick={() => navigate(-1)}
            aria-label="Back"
            className="liquid-btn-glass flex h-10 w-10 items-center justify-center rounded-full text-content transition-all active:scale-90 cursor-pointer"
          >
            <ArrowLeft size={20} />
          </button>
          <h1 className="text-lg font-extrabold tracking-tight text-content">Settings</h1>
          <div className="w-10" />
        </div>

        <div className="mt-4 space-y-6 px-4">
          {/* INTERFACE MODE */}
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">Interface Mode</h2>
            <div className="liquid-glass rounded-3xl p-4 space-y-3">
              <div className="flex items-center gap-3">
                <PremiumIcon icon={SlidersHorizontal} color="emerald" variant="soft" size="sm" />
                <div>
                  <h3 className="font-bold text-content">Beginner UI vs. Pro UI</h3>
                  <p className="text-xs text-muted">Choose visual simplicity or full training telemetry</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {UI_MODE_META.map((opt) => {
                  const active = ui.mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        if (ui.mode === opt.id) return;
                        updateSetting('uiMode', opt.id);
                        toast.success(`Switched to ${opt.label}`);
                      }}
                      className={`flex flex-col items-start rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                        active
                          ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300 shadow-sm'
                          : 'bg-surface/60 border-content/10 text-content hover:border-content/25'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1.5">
                        <span className="text-sm font-extrabold">{opt.label}</span>
                        {active && <CheckCircle2 size={15} className="shrink-0 text-emerald-600 dark:text-emerald-400" />}
                      </div>
                      <span
                        className={`mt-0.5 text-[10px] font-black uppercase tracking-wider ${
                          active ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted'
                        }`}
                      >
                        {opt.tagline}
                      </span>
                      <p className="mt-1.5 text-[11px] leading-snug text-muted">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted">
                No data is lost when switching. Independent of your Training Experience.
              </p>
            </div>
          </section>

          {/* PREFERENCES */}
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">Preferences</h2>
            <div className="liquid-glass rounded-3xl divide-y divide-content/10">
              <div className="flex items-center justify-between p-4">
                <div className="flex items-center gap-3">
                  <PremiumIcon icon={ShieldAlert} color="primary" variant="soft" size="sm" />
                  <div>
                    <h3 className="font-bold text-content ">Weight Unit</h3>
                    <p className="text-xs text-muted">History converts automatically. Each gym remembers both equipment setups.</p>
                  </div>
                </div>
                <div className="flex shrink-0 rounded-lg bg-page/10 p-1">
                  <button
                    disabled={changingUnit}
                    aria-pressed={settings.weightUnit !== 'lbs'}
                    onClick={() => handleWeightUnitChange('kg')}
                    className={`rounded-md px-3 py-1 text-sm font-bold transition-all ${settings.weightUnit !== 'lbs' ? 'bg-card text-content shadow-sm' : 'text-muted'}`}
                  >kg</button>
                  <button
                    disabled={changingUnit}
                    aria-pressed={settings.weightUnit === 'lbs'}
                    onClick={() => handleWeightUnitChange('lbs')}
                    className={`rounded-md px-3 py-1 text-sm font-bold transition-all ${settings.weightUnit === 'lbs' ? 'bg-card text-content shadow-sm' : 'text-muted'}`}
                  >lbs</button>
                </div>
              </div>

              {ui.showProSettings && (
                <div className="flex items-center justify-between p-4">
                  <div className="flex items-center gap-3">
                    <PremiumIcon icon={Gauge} color="amber" variant="soft" size="sm" />
                    <div>
                      <h3 className="font-bold text-content">Effort Scale</h3>
                      <p className="text-xs text-muted">RPE (6–10) or RIR (0–4 reps in reserve)</p>
                    </div>
                  </div>
                  <div className="flex rounded-lg bg-page/10 p-1">
                    {(['rpe', 'rir'] as EffortScale[]).map((scale) => (
                      <button
                        key={scale}
                        onClick={() => updateSetting('effortScale', scale)}
                        className={`rounded-md px-3 py-1 text-sm font-bold uppercase transition-all ${
                          (settings.effortScale || 'rpe') === scale
                            ? 'bg-card text-content shadow-sm'
                            : 'text-muted'
                        }`}
                      >
                        {scale}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(() => {
                const unit: WeightUnit = settings.weightUnit === 'lbs' ? 'lbs' : 'kg';
                const activeGym = resolveActiveGym(settings);
                const currentBar = resolveBarbellWeight(activeGym.barbellWeight, unit);
                const stdBar = DEFAULT_BARBELL_WEIGHT[unit];
                return (
                  <>
                    <div className="p-4">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <PremiumIcon icon={Calculator} color="primary" variant="soft" size="sm" />
                          <div>
                            <h3 className="font-bold text-content">Barbell Weight</h3>
                            <p className="text-xs text-muted">
                              {activeGym.name} · Standard bar is {stdBar} {unit}
                            </p>
                          </div>
                        </div>
                        <span className="font-mono text-sm font-black text-primary-400 tabular-nums">
                          {currentBar} {unit}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {BARBELL_PRESETS[unit].map((preset) => (
                          <button
                            key={preset}
                            onClick={() => updateSetting('barbellWeight', preset)}
                            className={`rounded-xl py-2.5 text-xs font-bold transition-all cursor-pointer tabular-nums ${
                              currentBar === preset
                                ? 'liquid-btn-primary text-white'
                                : 'liquid-btn-glass text-muted hover:text-content'
                            }`}
                          >
                            {preset} {unit}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      onClick={() => setShowPlateCalc(true)}
                      className="w-full flex items-center justify-between p-4 text-left hover:bg-elevated/60 transition-colors rounded-b-2xl cursor-pointer"
                    >
                      <div>
                        <h3 className="font-bold text-content text-sm">Configure Plate Calculator</h3>
                        <p className="text-xs text-muted">Customize available gym plates & preview loads</p>
                      </div>
                      <ChevronRight size={18} className="text-muted" />
                    </button>
                  </>
                );
              })()}
            </div>
          </section>

          {/* ACCOUNT */}
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">Account</h2>
            <div className="liquid-glass rounded-3xl p-4">
              {user ? (
                <>
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div className="h-12 w-12 overflow-hidden rounded-full bg-zinc-100 dark:bg-elevated">
                        <img src={user.user_metadata?.avatar_url || `https://ui-avatars.com/api/?name=${user.user_metadata?.full_name || 'User'}`} alt="Profile" className="h-full w-full object-cover" />
                      </div>
                      <div>
                        <h3 className="font-bold text-content ">{user.user_metadata?.full_name || 'User'}</h3>
                        <p className="text-sm text-muted">{user.email}</p>
                      </div>
                    </div>
                    <button 
                      onClick={handleSignOut} 
                      className="flex shrink-0 items-center justify-center rounded-xl bg-red-500/10 px-4 py-2 text-xs font-bold text-red-500 hover:bg-red-500/20 transition-colors"
                    >
                      SIGN OUT
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button onClick={handleSync} disabled={isSyncing} className="flex items-center justify-center gap-2 rounded-xl bg-primary-500/10 border border-primary-500/20 py-3 text-sm font-bold text-primary-400 hover:bg-primary-500/20 transition-all disabled:opacity-50 active:scale-95 shadow-sm">
                      <CloudUpload size={22}/> {isSyncing ? 'Syncing...' : 'Sync Now'}
                    </button>
                    <button onClick={handleRestore} disabled={isSyncing} className="flex items-center justify-center gap-2 rounded-xl bg-primary-500/10 border border-primary-500/20 py-3 text-sm font-bold text-primary-400 hover:bg-primary-500/20 transition-all disabled:opacity-50 active:scale-95 shadow-sm">
                      <CloudDownload size={22}/> Restore
                    </button>
                  </div>
                  {lastSyncedAt && (
                    <p className="mt-2.5 text-center text-[11px] font-semibold text-muted">
                      Last synced {new Date(lastSyncedAt).toLocaleString()} (timestamped merge enabled)
                    </p>
                  )}
                </>
              ) : (
                <div className="flex flex-col items-center justify-center py-4 text-center">
                  <div className="mb-3 h-16 w-16 rounded-full bg-zinc-100 dark:bg-elevated flex items-center justify-center">
                    <Cloud className="text-muted" size={32}/>
                  </div>
                  <h3 className="font-bold text-content mb-1">Cloud Sync</h3>
                  <p className="text-sm text-muted mb-4">Sign in with Supabase to backup and restore your workout data.</p>
                  <Button onClick={handleSignIn} className="w-full">
                    Sign In with Google
                  </Button>
                </div>
              )}
            </div>
          </section>

          {/* APPEARANCE */}
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">Appearance</h2>
            <div className="liquid-glass rounded-3xl divide-y divide-content/10">
              <div className="flex items-center justify-between p-4">
                <div className="flex items-center gap-3">
                  <PremiumIcon icon={Moon} color="primary" variant="soft" size="sm" />
                  <div>
                    <h3 className="font-bold text-content ">Dark Mode</h3>
                    <p className="text-xs text-muted">Use dark theme</p>
                  </div>
                </div>
                <Switch 
                  checked={settings.theme === 'dark'} 
                  onChange={(c) => updateSetting('theme', c ? 'dark' : 'light')} 
                />
              </div>
              <div className="p-4">
                <div className="flex items-center gap-3 mb-3">
                  <PremiumIcon icon={Palette} color="primary" variant="soft" size="sm" />
                  <div>
                    <h3 className="font-bold text-content ">Theme Color</h3>
                    <p className="text-xs text-muted">Choose your accent color</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 pl-8">
                  {SELECTABLE_THEME_COLORS.map((color) => {
                    const hex = THEME_COLORS[color][500];
                    const active = settings.themeColor === color;
                    return (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Select ${color} theme`}
                        onClick={() => {
                          updateSetting('themeColor', color);
                          toast.success(`Theme updated to ${color}`);
                        }}
                        style={{ backgroundColor: hex }}
                        className={`h-8 w-8 rounded-full border-2 transition-all cursor-pointer ${
                          active ? 'border-content scale-110 ring-2 ring-content/25' : 'border-transparent hover:scale-105'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* AUDIO & FEEDBACK */}
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">Audio & Feedback</h2>
            <div className="liquid-glass rounded-3xl divide-y divide-content/10">
              <div className="flex items-center justify-between p-4">
                <div className="flex items-center gap-3">
                  <PremiumIcon icon={Volume2} color="primary" variant="soft" size="sm" />
                  <div>
                    <h3 className="font-bold text-content ">Timer Sound</h3>
                    <p className="text-xs text-muted">Beep when rest timer finishes</p>
                  </div>
                </div>
                <Switch 
                  checked={settings.soundEnabled} 
                  onChange={(c) => updateSetting('soundEnabled', c)} 
                />
              </div>
              <div className="flex items-center justify-between p-4">
                <div className="flex items-center gap-3">
                  <PremiumIcon icon={Activity} color="primary" variant="soft" size="sm" />
                  <div>
                    <h3 className="font-bold text-content ">Vibration</h3>
                    <p className="text-xs text-muted">Haptic feedback on set completion</p>
                  </div>
                </div>
                <Switch 
                  checked={!!settings.vibrateOnComplete} 
                  onChange={(c) => updateSetting('vibrateOnComplete', c)} 
                />
              </div>
              {ui.showProSettings && (
                <>
                  <div className="flex items-center justify-between p-4">
                    <div className="flex items-center gap-3">
                      <PremiumIcon icon={Mic} color="primary" variant="soft" size="sm" />
                      <div>
                        <h3 className="font-bold text-content ">Voice Countdown</h3>
                        <p className="text-xs text-muted">Speak the last 5 seconds of rest</p>
                      </div>
                    </div>
                    <Switch 
                      checked={!!settings.voiceCountdownEnabled} 
                      onChange={(c) => updateSetting('voiceCountdownEnabled', c)} 
                    />
                  </div>
                  <div className="flex items-center justify-between p-4">
                    <div className="flex items-center gap-3">
                      <PremiumIcon icon={Smartphone} color="sky" variant="soft" size="sm" />
                      <div>
                        <h3 className="font-bold text-content">Keep Screen Awake</h3>
                        <p className="text-xs text-muted">Prevent screen dim during active workouts</p>
                      </div>
                    </div>
                    <Switch
                      checked={settings.keepAwakeDuringWorkout !== false}
                      onChange={(c) => updateSetting('keepAwakeDuringWorkout', c)}
                    />
                  </div>
                  <div className="flex items-center justify-between p-4">
                    <div className="flex items-center gap-3">
                      <PremiumIcon icon={BellRing} color="amber" variant="soft" size="sm" />
                      <div>
                        <h3 className="font-bold text-content">Background Rest Alerts</h3>
                        <p className="text-xs text-muted">Notify when rest finishes in background</p>
                      </div>
                    </div>
                    <Switch
                      checked={!!settings.restNotificationsEnabled}
                      onChange={async (c) => {
                        if (c) {
                          const granted = await requestRestNotificationPermission();
                          if (!granted) {
                            toast.error('Notification permission denied in browser/device settings');
                            await updateSetting('restNotificationsEnabled', false);
                            return;
                          }
                          toast.success('Background rest notifications enabled');
                        }
                        await updateSetting('restNotificationsEnabled', c);
                      }}
                    />
                  </div>
                </>
              )}
              {!ui.showProSettings && (
                <div className="flex items-center justify-between p-4">
                  <div className="flex items-center gap-3">
                    <PremiumIcon icon={Smartphone} color="sky" variant="soft" size="sm" />
                    <div>
                      <h3 className="font-bold text-content">Keep Screen Awake</h3>
                      <p className="text-xs text-muted">Prevent screen dim during active workouts</p>
                    </div>
                  </div>
                  <Switch
                    checked={settings.keepAwakeDuringWorkout !== false}
                    onChange={(c) => updateSetting('keepAwakeDuringWorkout', c)}
                  />
                </div>
              )}
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <PremiumIcon icon={BellRing} color="emerald" variant="soft" size="sm" />
                    <div>
                      <h3 className="font-bold text-content">Workout Reminders</h3>
                      <p className="text-xs text-muted">Notify on scheduled training days</p>
                    </div>
                  </div>
                  <Switch
                    checked={!!settings.workoutReminderEnabled}
                    onChange={async (c) => {
                      const activeProg =
                        programs.find((p) => p.status === 'active') || programs[0] || null;
                      if (c) {
                        const granted = await requestRestNotificationPermission();
                        if (!granted) {
                          toast.error('Notification permission denied in browser/device settings');
                          await updateSetting('workoutReminderEnabled', false);
                          return;
                        }
                        const ts = getNextReminderTimestamp(
                          settings.workoutReminderTime || '18:00',
                          activeProg,
                        );
                        if (ts) {
                          await scheduleWorkoutReminder(
                            ts,
                            'Time to Train',
                            activeProg
                              ? `${activeProg.name} session is ready.`
                              : 'Keep your training streak alive!',
                          );
                        }
                        toast.success(`Workout reminders set for ${settings.workoutReminderTime || '18:00'}`);
                      } else {
                        await cancelWorkoutReminder();
                      }
                      await updateSetting('workoutReminderEnabled', c);
                    }}
                  />
                </div>
                {settings.workoutReminderEnabled && (
                  <div className="flex items-center justify-between rounded-xl border border-content/10 bg-page/30 px-3 py-2">
                    <span className="text-xs font-bold text-muted">Reminder Time</span>
                    <input
                      type="time"
                      aria-label="Workout reminder time"
                      value={settings.workoutReminderTime || '18:00'}
                      onChange={async (e) => {
                        const nextTime = e.target.value || '18:00';
                        await updateSetting('workoutReminderTime', nextTime);
                        const activeProg =
                          programs.find((p) => p.status === 'active') || programs[0] || null;
                        const ts = getNextReminderTimestamp(nextTime, activeProg);
                        if (ts) {
                          await scheduleWorkoutReminder(
                            ts,
                            'Time to Train',
                            activeProg
                              ? `${activeProg.name} session is ready.`
                              : 'Keep your training streak alive!',
                          );
                        }
                      }}
                      className="rounded-lg border border-content/15 bg-card px-2.5 py-1 font-mono text-xs font-bold text-content outline-none"
                    />
                  </div>
                )}
              </div>
              <div className="p-4 space-y-2.5">
                <div className="flex items-center gap-3">
                  <PremiumIcon icon={ShieldAlert} color="amber" variant="soft" size="sm" />
                  <div>
                    <h3 className="font-bold text-content">Joint &amp; Soreness Guard</h3>
                    <p className="text-xs text-muted">Flag tender joints to highlight risky lifts &amp; offer safe swaps</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 pl-8">
                  {JOINT_AREAS.map((j) => {
                    const active = (settings.flaggedJoints || []).includes(j.id);
                    return (
                      <button
                        key={j.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleToggleJointGuard(j.id)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                          active
                            ? 'border-amber-500/45 bg-amber-500/20 text-amber-800 dark:text-amber-300'
                            : 'border-content/10 bg-surface text-muted hover:text-content'
                        }`}
                      >
                        {j.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* SMART COACH */}
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">Smart Coach</h2>
            <div className="liquid-glass rounded-3xl divide-y divide-content/10">
              <div className="p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-content">Training Experience</h3>
                    <p className="text-xs text-muted">Calibrates MEV/MAV/MRV volume landmarks &amp; splits</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {EXPERIENCE_LEVEL_META.map((lvl) => {
                    const active = (settings.trainingExperience || 'intermediate') === lvl.id;
                    return (
                      <button
                        key={lvl.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateSetting('trainingExperience', lvl.id)}
                        className={`rounded-xl border py-2 text-xs font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                            : 'bg-surface border-content/10 text-muted hover:text-content'
                        }`}
                      >
                        {lvl.label.split(' ')[0]}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-content">Gym Equipment Profile</h3>
                    <p className="text-xs text-muted">
                      Saved gyms with barbell, dumbbell, cable &amp; pin-machine weights
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingGym(null);
                      setGymModalOpen(true);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 rounded-full border border-sky-500/35 bg-sky-500/15 px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-500/25 transition-colors cursor-pointer"
                  >
                    <Plus size={12} />
                    <span>Add Gym</span>
                  </button>
                </div>
                <div className="space-y-1.5">
                  {(() => {
                    const unit: WeightUnit = settings.weightUnit === 'lbs' ? 'lbs' : 'kg';
                    const gymsList =
                      settings.gyms && settings.gyms.length > 0
                        ? settings.gyms
                        : createDefaultGyms(unit, settings);
                    const activeGymId = resolveActiveGym(settings).id;
                    return gymsList.map((gym) => {
                      const active = gym.id === activeGymId;
                      return (
                        <div
                          key={gym.id}
                          className={`flex items-center gap-2 rounded-xl border p-2.5 transition-colors ${
                            active
                              ? 'border-sky-500/45 bg-sky-500/14'
                              : 'border-content/10 bg-surface hover:border-content/20'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              updateSettings({ activeGymId: gym.id });
                              toast.success(`Active gym: ${gym.name}`);
                            }}
                            aria-pressed={active}
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                          >
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                                active
                                  ? 'border-sky-500 bg-sky-500 text-white'
                                  : 'border-content/20 text-transparent'
                              }`}
                            >
                              <Check size={12} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate text-xs font-extrabold text-content">
                                  {gym.name}
                                </p>
                                {active && (
                                  <span className="shrink-0 rounded-full bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-black uppercase text-sky-700 dark:text-sky-300">
                                    Active
                                  </span>
                                )}
                              </div>
                              <p className="truncate text-[10px] font-medium text-muted tabular-nums">
                                {formatGymSummary(gym, unit)}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGym(gym);
                              setGymModalOpen(true);
                            }}
                            aria-label={`Edit ${gym.name}`}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-content/10 bg-card/60 text-muted hover:text-content transition-colors cursor-pointer"
                          >
                            <Pencil size={13} />
                          </button>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
              <div className="flex items-center justify-between p-4">
                <div className="flex items-center gap-3">
                  <PremiumIcon icon={Sparkles} color="amber" variant="soft" size="sm" />
                  <div>
                    <h3 className="font-bold text-content ">Smart Suggestions</h3>
                    <p className="text-xs text-muted">AI-powered weight suggestions</p>
                  </div>
                </div>
                <Switch 
                  checked={settings.smartSuggestions} 
                  onChange={(c) => updateSetting('smartSuggestions', c)} 
                />
              </div>
              {ui.showProSettings && (
                <>
                  <div className="flex items-center justify-between p-4">
                    <div className="flex items-center gap-3">
                      <PremiumIcon icon={AlertTriangle} color="orange" variant="soft" size="sm" />
                      <div>
                        <h3 className="font-bold text-content ">Overload Warnings</h3>
                        <p className="text-xs text-muted">Warn on excessive volume</p>
                      </div>
                    </div>
                    <Switch 
                      checked={settings.overloadWarnings} 
                      onChange={(c) => updateSetting('overloadWarnings', c)} 
                    />
                  </div>
                  <div className="flex items-center justify-between p-4">
                    <div className="flex items-center gap-3">
                      <PremiumIcon icon={TrendingDown} color="emerald" variant="soft" size="sm" />
                      <div>
                        <h3 className="font-bold text-content ">Auto Deload</h3>
                        <p className="text-xs text-muted">Suggest lighter weights on plateau</p>
                      </div>
                    </div>
                    <Switch 
                      checked={settings.autoDeload} 
                      onChange={(c) => updateSetting('autoDeload', c)} 
                    />
                  </div>
                </>
              )}
              <div className="flex items-center justify-between p-4">
                <div className="flex items-center gap-3">
                  <PremiumIcon icon={Mic} color="sky" variant="soft" size="sm" />
                  <div>
                    <h3 className="font-bold text-content">Form Coach Voice Cues</h3>
                    <p className="text-xs text-muted">Speak rep counts & live form fixes</p>
                  </div>
                </div>
                <Switch
                  checked={settings.formCoachVoiceCues !== false}
                  onChange={(c) => updateSetting('formCoachVoiceCues', c)}
                />
              </div>
              <div className="flex items-center justify-between p-4">
                <div className="flex items-center gap-3">
                  <PremiumIcon icon={Video} color="primary" variant="soft" size="sm" />
                  <div>
                    <h3 className="font-bold text-content">Record Form Video Clips</h3>
                    <p className="text-xs text-muted">Keep last 15 local clips + skeleton telemetry</p>
                  </div>
                </div>
                <Switch
                  checked={settings.formCoachRecordVideo !== false}
                  onChange={(c) => updateSetting('formCoachRecordVideo', c)}
                />
              </div>
              {!ui.showProSettings && (
                <div className="flex items-center justify-between gap-3 p-4">
                  <p className="text-xs text-muted">
                    Want RPE/RIR scales, Overload Warnings &amp; Auto-Deload?
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      updateSetting('uiMode', 'pro');
                      toast.success('Switched to Pro UI');
                    }}
                    className="shrink-0 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                  >
                    Switch to Pro UI
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* DATA */}
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">Data</h2>
            <div className="space-y-3">
              <button onClick={backup.exportBackup} disabled={backup.busy} className="w-full flex items-center gap-3 rounded-2xl bg-card p-4 text-left glow-card group">
                <PremiumIcon icon={Download} color="primary" variant="soft" size="sm" className="group-hover:scale-110" />
                <div>
                  <h3 className="font-bold text-content">{backup.busy ? 'Preparing backup…' : 'Export Data'}</h3>
                  <p className="text-xs text-muted">JSON includes private progress photos and form videos</p>
                </div>
              </button>
              <button onClick={handleExportCSV} className="w-full flex items-center gap-3 rounded-2xl bg-card p-4 text-left glow-card group">
                <PremiumIcon icon={FileSpreadsheet} color="emerald" variant="soft" size="sm" className="group-hover:scale-110" />
                <div>
                  <h3 className="font-bold text-content">Export History (CSV)</h3>
                  <p className="text-xs text-muted">Download workout sets as a spreadsheet</p>
                </div>
              </button>
              <label className="w-full flex items-center gap-3 rounded-2xl bg-card p-4 text-left glow-card group cursor-pointer">
                <input type="file" accept=".csv" onChange={handleImportExternalCsv} className="hidden" />
                <PremiumIcon icon={Upload} color="sky" variant="soft" size="sm" className="group-hover:scale-110" />
                <div>
                  <h3 className="font-bold text-content">Import Strong / Hevy CSV</h3>
                  <p className="text-xs text-muted">Migrate workout logs from Strong, Hevy, or CSV</p>
                </div>
              </label>
              <button onClick={handleOpenMonthlyReport} className="w-full flex items-center gap-3 rounded-2xl bg-card p-4 text-left glow-card group">
                <PremiumIcon icon={Activity} color="amber" variant="soft" size="sm" className="group-hover:scale-110" />
                <div>
                  <h3 className="font-bold text-content">Monthly Progress Report</h3>
                  <p className="text-xs text-muted">Printable 30-day PDF summary of lifts, PRs &amp; cardio</p>
                </div>
              </button>
              <button onClick={() => setShowDataModal(true)} className="w-full flex items-center justify-between rounded-2xl bg-card p-4 text-left glow-card group">
                <div className="flex items-center gap-3">
                  <PremiumIcon icon={RefreshCw} color="sky" variant="soft" size="sm" className="group-hover:rotate-180 transition-transform duration-500" />
                  <div>
                    <h3 className="font-bold text-content">Data Transfer</h3>
                    <p className="text-xs text-muted">Import or export backup files</p>
                  </div>
                </div>
                <ChevronRight className="text-muted group-hover:translate-x-1 transition-transform" size={20}/>
              </button>
              <div className="w-full flex items-center justify-between gap-3 rounded-2xl bg-card p-4 text-left glow-card">
                <div className="flex items-center gap-3 min-w-0">
                  <PremiumIcon icon={Camera} color="emerald" variant="soft" size="sm" />
                  <div className="min-w-0">
                    <h3 className="font-bold text-content">Form Coach Storage</h3>
                    <p className="text-xs text-muted truncate tabular-nums">
                      {formStorage && (
                        <>{formStorage.clipCount} / {MAX_STORED_FORM_VIDEO_CLIPS} local clips · {(formStorage.totalBytes / (1024 * 1024)).toFixed(1)} MB ({formStorage.reviewCount} total reviews)</>
                      )}
                      {formStorage === undefined && 'Loading local clips…'}
                      {formStorage === null && 'Clip storage unavailable'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!formStorage?.clipCount || isClearingClips}
                  onClick={handleClearClips}
                  className="shrink-0 rounded-xl bg-surface border border-content/10 px-3 py-1.5 text-xs font-bold text-content hover:border-red-500/40 hover:text-red-500 disabled:opacity-40 cursor-pointer"
                >
                  Clear Clips
                </button>
              </div>
              <button onClick={handleResetApp} className="w-full flex items-center gap-3 rounded-2xl bg-card p-4 text-left glow-card group border-transparent hover:border-red-500 shadow-none hover:shadow-red-500/10">
                <PremiumIcon icon={Trash2} color="red" variant="soft" size="sm" className="group-hover:scale-110" />
                <div>
                  <h3 className="font-bold text-red-500">Reset App</h3>
                  <p className="text-xs text-muted">Delete all data and start fresh</p>
                </div>
              </button>
            </div>
          </section>

          {/* ABOUT */}
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">About</h2>
            <div className="liquid-glass rounded-3xl p-6 text-center">
              <h3 className="font-black text-primary-400 tracking-widest uppercase">Dragoriano</h3>
              <p className="text-sm text-muted mt-1">Workout Tracker v{__APP_VERSION__}</p>
            </div>
          </section>
        </div>
      </PullToRefresh>

      {/* Data Transfer Modal */}
      <AppDialog
        open={showDataModal}
        onOpenChange={setShowDataModal}
        title="Data Transfer"
        layout="center"
        size="sm"
      >
        <div className="grid gap-3">
          <label className="relative block rounded-xl tactile-card tactile-card-interactive cursor-pointer">
            <input type="file" accept=".json" disabled={backup.busy} onChange={(event) => { setShowDataModal(false); void backup.selectBackup(event); }} className="hidden" />
            <div className="flex w-full items-center gap-3 rounded-xl bg-surface p-4 text-left">
              <Upload className="text-primary-400" size={20} />
              <div>
                <h4 className="font-bold text-content text-sm">Import Backup</h4>
                <p className="text-xs font-medium text-muted">Restore from JSON file</p>
              </div>
            </div>
          </label>
          <label className="relative block rounded-xl tactile-card tactile-card-interactive cursor-pointer">
            <input type="file" accept=".csv" onChange={handleImportExternalCsv} className="hidden" />
            <div className="flex w-full items-center gap-3 rounded-xl bg-surface p-4 text-left">
              <FileSpreadsheet className="text-sky-400" size={20} />
              <div>
                <h4 className="font-bold text-content text-sm">Import Strong / Hevy CSV</h4>
                <p className="text-xs font-medium text-muted">Import history from Strong, Hevy, or CSV</p>
              </div>
            </div>
          </label>
          <button
            onClick={handleShareQR}
            className="flex w-full items-center gap-3 rounded-xl border border-content/10 bg-surface p-4 text-left transition-all hover:border-primary-500/35 cursor-pointer"
          >
            <QrCode className="text-sky-400" size={20} />
            <div>
              <h4 className="font-bold text-content text-sm">Share via QR Code</h4>
              <p className="text-xs font-medium text-muted">Share programs with another device</p>
            </div>
          </button>
          <button
            onClick={() => {
              setShowDataModal(false);
              setShowQRScanner(true);
            }}
            className="flex w-full items-center gap-3 rounded-xl border border-content/10 bg-surface p-4 text-left transition-all hover:border-primary-500/35 cursor-pointer"
          >
            <Camera className="text-emerald-400" size={20} />
            <div>
              <h4 className="font-bold text-content text-sm">Scan QR Code</h4>
              <p className="text-xs font-medium text-muted">Import programs by scanning a QR code</p>
            </div>
          </button>
        </div>
      </AppDialog>

      {/* QR Code Modal */}
      <AppDialog
        open={showQR}
        onOpenChange={setShowQR}
        title="Share Programs"
        layout="center"
        size="sm"
      >
        <div className="text-center">
          <div className="mx-auto mb-4 flex aspect-square w-full max-w-[240px] items-center justify-center rounded-2xl border border-black/10 bg-white p-4">
            <QRCodeSVG value={qrData} size={200} />
          </div>
          <p className="text-xs text-muted">
            Scan this code with another device running Dragoriano to import your workout programs.
          </p>
        </div>
      </AppDialog>

      <ConfirmModal
        isOpen={showResetConfirm}
        title="Reset this local profile?"
        message="This deletes the current profile’s local data and drafts. Other profiles and cloud backups are preserved. Synced workouts may return when you reconnect."
        confirmText="Reset"
        isDestructive
        onCancel={() => setShowResetConfirm(false)}
        onConfirm={confirmResetApp}
      />

      <ConfirmModal
        isOpen={showRestoreConfirm}
        title="Merge cloud backup?"
        message="The newest changes from each device will be kept, including deletions."
        confirmText="Merge"
        onCancel={() => setShowRestoreConfirm(false)}
        onConfirm={confirmRestore}
      />

      <ConfirmModal
        isOpen={Boolean(backup.preview)}
        title="Import backup?"
        message={backup.preview}
        confirmText="Import backup"
        onConfirm={backup.confirmImport}
        onCancel={backup.cancelImport}
      />

      {/* Alert Modal */}
      <AppDialog
        open={alertMessage !== null}
        onOpenChange={(open) => {
          if (!open) setAlertMessage(null);
        }}
        title={alertMessage?.title || 'Notice'}
        layout="center"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-muted">{alertMessage?.message}</p>
          <Button variant="primary" className="w-full" onClick={() => setAlertMessage(null)}>
            OK
          </Button>
        </div>
      </AppDialog>

      {/* QR Code Scanner */}
      {showQRScanner && (
        <React.Suspense fallback={null}>
          <QRCodeScanner
            isOpen={showQRScanner}
            onClose={() => setShowQRScanner(false)}
            onScanSuccess={async (decodedText) => {
              setShowQRScanner(false);
              try {
                const { programs: decodedPrograms } = await decodeProgramSharePayload(decodedText);
                const hasActive = programs.some((p) => p.status === 'active');
                const imported = decodedPrograms.map((program, index) =>
                  prepareImportedProgram({ ...program, weightUnit: program.weightUnit ?? settings.weightUnit ?? 'kg' }, {
                    status: !hasActive && index === 0 ? 'active' : 'paused',
                  }));
                await importRecords({ programs: imported });
                await useAppStore.getState().hydrate();
                setAlertMessage({
                  title: 'Success',
                  message: `Imported ${decodedPrograms.length} program(s) successfully!`,
                });
              } catch (err: unknown) {
                setAlertMessage({
                  title: 'Invalid QR',
                  message:
                    err instanceof Error
                      ? err.message
                      : 'Could not parse QR code data. Make sure it was generated by Dragoriano.',
                });
              }
            }}
          />
        </React.Suspense>
      )}

      <PlateCalculatorModal
        isOpen={showPlateCalc}
        onClose={() => setShowPlateCalc(false)}
      />

      <GymProfileModal
        isOpen={gymModalOpen}
        gym={editingGym}
        unit={settings.weightUnit === 'lbs' ? 'lbs' : 'kg'}
        canDelete={(settings.gyms?.length ?? 0) > 1}
        onSave={handleSaveGym}
        onDelete={handleDeleteGym}
        onClose={() => setGymModalOpen(false)}
      />
    </>
  );
}
