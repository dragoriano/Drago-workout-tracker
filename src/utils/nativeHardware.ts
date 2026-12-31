export interface HardwareWakeLockSentinel {
  release?: () => Promise<void> | void;
  released?: boolean;
}

let activeWakeLock: HardwareWakeLockSentinel | null = null;

export async function acquireWorkoutWakeLock(): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<HardwareWakeLockSentinel> };
    };
    if (!nav.wakeLock?.request) return false;
    if (activeWakeLock && activeWakeLock.released === false) return true;
    activeWakeLock = await nav.wakeLock.request('screen');
    return true;
  } catch {
    return false;
  }
}

export async function releaseWorkoutWakeLock(): Promise<void> {
  if (activeWakeLock?.release) {
    try {
      await activeWakeLock.release();
    } catch {
      // ignore browser cleanup errors
    }
    activeWakeLock = null;
  }
}

export async function requestRestNotificationPermission(): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;

  try {
    const perm = await Notification.requestPermission();
    return perm === 'granted';
  } catch {
    return false;
  }
}

export function canSendRestNotification(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Phones only allow alerts from the service worker. The constructor covers browsers without one.
 * Returns the reason if the browser refused the alert, or null if it accepted it.
 */
async function showAlert(title: string, options: NotificationOptions): Promise<string | null> {
  let workerError: string | null = null;
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.active) {
      const icon = new URL('icon-192x192.png', registration.scope).href;
      // `renotify` alerts again when a previous alert with the same tag is still showing.
      await registration.showNotification(title, { ...options, icon, renotify: true } as NotificationOptions);
      return null;
    }
  } catch (error) {
    workerError = errorText(error); // then fall back to the page notification
  }
  try {
    new Notification(title, options);
    return null;
  } catch (error) {
    return workerError ?? errorText(error);
  }
}

export async function sendTestAlert(): Promise<string | null> {
  if (!(await requestRestNotificationPermission())) return 'Notifications are not allowed for this app.';
  return showAlert('Test alert', { body: 'Rest alerts can appear on this device.', tag: 'dragoriano-test' });
}

/** What happened when a rest ended while the app was in the background. */
export interface RestAlertRecord {
  lateSeconds: number;
  shown: boolean;
  error?: string;
}

// Describes this device, so it is shared by every profile on it.
const REST_ALERT_KEY = 'dragoriano_last_rest_alert';

function saveRestAlert(record: RestAlertRecord) {
  try {
    localStorage.setItem(REST_ALERT_KEY, JSON.stringify(record));
  } catch {
    // diagnostics are optional
  }
}

export function readLastRestAlert(): RestAlertRecord | null {
  try {
    const record = JSON.parse(localStorage.getItem(REST_ALERT_KEY) ?? 'null');
    return typeof record?.lateSeconds === 'number' && typeof record.shown === 'boolean' ? record : null;
  } catch {
    return null;
  }
}

export function describeRestAlert({ lateSeconds, shown, error }: RestAlertRecord): string {
  if (error) return `the alert failed: ${error}`;
  if (!shown) return `your phone paused the app, so no alert was sent. It resumed ${lateSeconds}s after the rest ended.`;
  if (lateSeconds > PAUSED_AFTER_SECONDS) return `your phone paused the app, so the alert was ${lateSeconds}s late.`;
  return 'the alert was sent on time.';
}

// Background timers normally run up to a second or two late. Longer gaps mean the app was paused.
const PAUSED_AFTER_SECONDS = 3;

let pendingRestAlert: { timer: ReturnType<typeof setTimeout>; endTimeMs: number; title: string; body: string } | null = null;

export async function cancelBackgroundRestAlert(): Promise<void> {
  if (pendingRestAlert) clearTimeout(pendingRestAlert.timer);
  pendingRestAlert = null;
}

/**
 * Shows the pending alert if the app is in the background. The on-screen countdown calls this when it
 * reaches zero, because background timers run late and it can get there before the alert's own timer.
 */
export async function finishBackgroundRestAlert(): Promise<void> {
  const alert = pendingRestAlert;
  void cancelBackgroundRestAlert();
  if (!alert || typeof document === 'undefined') return;
  const lateSeconds = Math.max(0, Math.round((Date.now() - alert.endTimeMs) / 1000));
  if (document.hidden) {
    const error = await showAlert(alert.title, { body: alert.body, tag: 'dragoriano-rest-timer' });
    saveRestAlert({ lateSeconds, shown: error === null, ...(error ? { error } : {}) });
  } else if (lateSeconds > PAUSED_AFTER_SECONDS) {
    saveRestAlert({ lateSeconds, shown: false });
  }
}

export async function scheduleBackgroundRestAlert(
  endTimeMs: number,
  title = 'Rest Complete',
  body = 'Time to hit your next set.',
): Promise<boolean> {
  void cancelBackgroundRestAlert();
  const delayMs = endTimeMs - Date.now();
  if (!Number.isFinite(delayMs) || delayMs <= 500 || !canSendRestNotification()) return false;

  pendingRestAlert = { timer: setTimeout(() => { void finishBackgroundRestAlert(); }, delayMs), endTimeMs, title, body };
  return true;
}

const MAX_TIMER_MS = 24 * 60 * 60 * 1000; // Browsers overflow timers longer than about 24 days.
const REMINDER_GRACE_MS = 60 * 60 * 1000;
let pendingWorkoutReminderTimeout: ReturnType<typeof setTimeout> | null = null;

export async function cancelWorkoutReminder(): Promise<void> {
  if (pendingWorkoutReminderTimeout !== null) clearTimeout(pendingWorkoutReminderTimeout);
  pendingWorkoutReminderTimeout = null;
}

/** Works only while the app is running. `onDone` runs once the reminder time has passed. */
export async function scheduleWorkoutReminder(
  timestampMs: number,
  title = 'Time to Train',
  body = 'Your scheduled Dragoriano workout is waiting.',
  onDone?: () => void,
): Promise<boolean> {
  void cancelWorkoutReminder();
  if (!Number.isFinite(timestampMs) || timestampMs - Date.now() <= 500 || !canSendRestNotification()) return false;

  const wait = () => {
    const remaining = timestampMs - Date.now();
    pendingWorkoutReminderTimeout = setTimeout(() => {
      pendingWorkoutReminderTimeout = null;
      const late = Date.now() - timestampMs;
      if (late < 0) {
        wait();
        return;
      }
      // A phone can pause the app for hours. Skip reminders that are no longer useful.
      if (late <= REMINDER_GRACE_MS) void showAlert(title, { body, tag: 'dragoriano-workout-reminder' });
      onDone?.();
    }, Math.min(Math.max(remaining, 0), MAX_TIMER_MS));
  };
  wait();
  return true;
}
