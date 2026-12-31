export interface HardwareWakeLockSentinel {
  release?: () => Promise<void> | void;
  released?: boolean;
}

let activeWakeLock: HardwareWakeLockSentinel | null = null;
let pendingRestNotificationTimeout: ReturnType<typeof setTimeout> | null = null;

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

export async function cancelBackgroundRestAlert(): Promise<void> {
  if (pendingRestNotificationTimeout !== null) {
    clearTimeout(pendingRestNotificationTimeout);
    pendingRestNotificationTimeout = null;
  }
}

export async function scheduleBackgroundRestAlert(
  endTimeMs: number,
  title = 'Rest Complete',
  body = 'Time to hit your next set.',
): Promise<boolean> {
  await cancelBackgroundRestAlert();
  if (typeof window === 'undefined') return false;

  const delayMs = endTimeMs - Date.now();
  if (!Number.isFinite(delayMs) || delayMs <= 500) return false;

  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return false;
  }

  pendingRestNotificationTimeout = setTimeout(() => {
    pendingRestNotificationTimeout = null;
    if (typeof document !== 'undefined' && document.hidden) {
      try {
        new Notification(title, {
          body,
          tag: 'dragoriano-rest-timer',
        });
      } catch {
        // ignore restricted browser notifications
      }
    }
  }, delayMs);

  return true;
}

let pendingWorkoutReminderTimeout: ReturnType<typeof setTimeout> | null = null;

export async function cancelWorkoutReminder(): Promise<void> {
  if (pendingWorkoutReminderTimeout !== null) {
    clearTimeout(pendingWorkoutReminderTimeout);
    pendingWorkoutReminderTimeout = null;
  }
}

export async function scheduleWorkoutReminder(
  timestampMs: number,
  title = 'Time to Train',
  body = 'Your scheduled Dragoriano workout is waiting.',
): Promise<boolean> {
  await cancelWorkoutReminder();
  if (typeof window === 'undefined') return false;

  const delayMs = timestampMs - Date.now();
  if (!Number.isFinite(delayMs) || delayMs <= 500) return false;

  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return false;
  }

  // Cap setTimeout to 24h to stay within JS 32-bit timer limits
  if (delayMs <= 24 * 60 * 60 * 1000) {
    pendingWorkoutReminderTimeout = setTimeout(() => {
      pendingWorkoutReminderTimeout = null;
      try {
        new Notification(title, {
          body,
          tag: 'dragoriano-workout-reminder',
        });
      } catch {
        // ignore restricted notifications
      }
    }, delayMs);
  }

  return true;
}
