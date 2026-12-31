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

/** Phones only allow alerts from the service worker. The constructor covers browsers without one. */
async function showAlert(title: string, options: NotificationOptions): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.active) {
      const icon = new URL('icon-192x192.png', registration.scope).href;
      // `renotify` alerts again when a previous alert with the same tag is still showing.
      await registration.showNotification(title, { ...options, icon, renotify: true } as NotificationOptions);
      return;
    }
  } catch {
    // fall back to the page notification
  }
  try {
    new Notification(title, options);
  } catch {
    // ignore restricted browser notifications
  }
}

let pendingRestAlert: { timer: ReturnType<typeof setTimeout>; title: string; body: string } | null = null;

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
  if (alert && typeof document !== 'undefined' && document.hidden) {
    await showAlert(alert.title, { body: alert.body, tag: 'dragoriano-rest-timer' });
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

  pendingRestAlert = { timer: setTimeout(() => { void finishBackgroundRestAlert(); }, delayMs), title, body };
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
