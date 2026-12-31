import { memo, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { toast } from 'sonner';
import { useAppStore } from '../../../store/useAppStore';
import { cancelBackgroundRestAlert, finishBackgroundRestAlert, scheduleBackgroundRestAlert } from '../../../utils/nativeHardware';
import { canFloatTimer, closeFloatingTimer, openFloatingTimer, remainingRestSeconds, updateFloatingTimer, type FloatingTimerStatus } from '../../../utils/floatingTimer';
import { playCountdownTick, playRestFinishChime, triggerHaptic } from '../../../utils/workoutAudio';
import { RestTimerOverlay } from './RestTimerOverlay';

export type RestTimerHandle = { start: (seconds: number, label?: string, nextUp?: string) => void };

/** Keep the live countdown isolated from exercise cards and draft persistence. */
export const SessionRestTimer = memo(function SessionRestTimer({ ref }: { ref: Ref<RestTimerHandle> }) {
  const soundEnabled = useAppStore(s => s.settings?.soundEnabled ?? true);
  const notificationsEnabled = useAppStore(s => s.settings?.restNotificationsEnabled);
  const [restTimer, setRestTimer] = useState<number | null>(null);
  const [initialRestTimer, setInitialRestTimer] = useState<number | null>(null);
  const [restSubtitle, setRestSubtitle] = useState<string>('Recovery');
  const [nextUp, setNextUp] = useState<string | undefined>();
  const [restEndTime, setRestEndTime] = useState<number | null>(null);
  const [pausedRestRemainingMs, setPausedRestRemainingMs] = useState<number | null>(null);
  const [floatStatus, setFloatStatus] = useState<FloatingTimerStatus>('closed');
  const isRestPaused = pausedRestRemainingMs !== null;
  const lastSpokenSecondRef = useRef<number | null>(null);
  const lastTickedSecondRef = useRef<number | null>(null);

  useEffect(() => {
    if (isRestPaused || restEndTime === null || !notificationsEnabled) {
      cancelBackgroundRestAlert();
      return;
    }

    scheduleBackgroundRestAlert(
      restEndTime,
      'Rest Complete — Dragoriano',
      nextUp,
    );
    return () => {
      cancelBackgroundRestAlert();
    };
  }, [restEndTime, isRestPaused, nextUp, notificationsEnabled]);

  // The window stays open between rests, so one tap covers the whole workout.
  useEffect(() => {
    updateFloatingTimer({
      endTimeMs: restEndTime,
      pausedSeconds: pausedRestRemainingMs === null ? null : remainingRestSeconds(pausedRestRemainingMs),
      nextUp,
    });
  }, [restEndTime, pausedRestRemainingMs, nextUp]);
  useEffect(() => closeFloatingTimer, []);

  const handleFloat = () => {
    if (floatStatus === 'open') {
      closeFloatingTimer();
      return;
    }
    openFloatingTimer(setFloatStatus).catch((error: unknown) => {
      toast.error(`The floating timer could not open: ${error instanceof Error ? error.message : String(error)}`);
    });
  };

  const startRestTimer = (seconds: number, label = 'Recovery', next?: string) => {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const end = Date.now() + seconds * 1000;
    lastSpokenSecondRef.current = null;
    lastTickedSecondRef.current = null;
    setPausedRestRemainingMs(null);
    setRestSubtitle(label);
    setNextUp(next);
    setInitialRestTimer(seconds);
    setRestEndTime(end);
    setRestTimer(remainingRestSeconds(seconds * 1000));
  };

  const handleToggleRestPause = () => {
    const now = Date.now();
    if (pausedRestRemainingMs !== null) {
      setRestEndTime(now + pausedRestRemainingMs);
      setPausedRestRemainingMs(null);
      return;
    }
    if (restEndTime === null || restEndTime <= now) return;
    const remainingMs = restEndTime - now;
    setRestEndTime(null);
    setPausedRestRemainingMs(remainingMs);
    setRestTimer(remainingRestSeconds(remainingMs));
  };

  const adjustRest = (seconds: -15 | 15) => {
    const now = Date.now();
    const remainingMs = pausedRestRemainingMs ?? (restEndTime === null ? 0 : restEndTime - now);
    if (remainingMs <= 0) return;
    const nextRemainingMs = Math.max(Math.min(remainingMs, 1000), remainingMs + seconds * 1000);
    if (nextRemainingMs === remainingMs) return;
    lastSpokenSecondRef.current = null;
    lastTickedSecondRef.current = null;
    if (isRestPaused) {
      setPausedRestRemainingMs(nextRemainingMs);
    } else {
      setRestEndTime(now + nextRemainingMs);
    }
    setRestTimer(remainingRestSeconds(nextRemainingMs));
    if (seconds > 0) setInitialRestTimer((prev) => (prev ?? 0) + seconds);
  };

  const handleToggleRestSound = () => {
    const current = useAppStore.getState().settings;
    const nextVal = !(current?.soundEnabled ?? true);
    if (current) {
      useAppStore.getState().updateSettings({ soundEnabled: nextVal }).catch(() => {});
    }
  };

  useEffect(() => {
    if (isRestPaused || restEndTime === null) return;

    let completed = false;
    const tick = () => {
      if (completed) return;
      const remaining = remainingRestSeconds(restEndTime - Date.now());
      const currentSettings = useAppStore.getState().settings;

      if (remaining <= 0) {
        completed = true;
        clearInterval(interval);
        playRestFinishChime(Boolean(currentSettings?.soundEnabled));
        triggerHaptic('rest_done', Boolean(currentSettings?.vibrateOnComplete));
        void finishBackgroundRestAlert();
        lastSpokenSecondRef.current = null;
        lastTickedSecondRef.current = null;
        setRestEndTime(null);
        setRestTimer(null);
        setInitialRestTimer(null);
        setPausedRestRemainingMs(null);
        return;
      }

      setRestTimer((prev) => (prev === remaining ? prev : remaining));

      if (remaining >= 1 && remaining <= 3 && lastTickedSecondRef.current !== remaining) {
        lastTickedSecondRef.current = remaining;
        playCountdownTick(remaining, Boolean(currentSettings?.soundEnabled));
        triggerHaptic('tick', Boolean(currentSettings?.vibrateOnComplete));
      }

      if (currentSettings?.voiceCountdownEnabled && remaining >= 1 && remaining <= 5 && lastSpokenSecondRef.current !== remaining) {
        lastSpokenSecondRef.current = remaining;
        try {
          const utterance = new SpeechSynthesisUtterance(String(remaining));
          utterance.rate = 1.5;
          utterance.pitch = 1.2;
          window.speechSynthesis.speak(utterance);
        } catch {}
      }
    };

    const interval = setInterval(tick, 250);
    tick();
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [restEndTime, isRestPaused]);

  useImperativeHandle(ref, () => ({ start: startRestTimer }));

  return (
    <RestTimerOverlay
      restTimer={restTimer}
      initialRestTimer={initialRestTimer}
      subtitle={restSubtitle}
      nextUp={nextUp}
      isPaused={isRestPaused}
      soundEnabled={soundEnabled}
      onTogglePause={handleToggleRestPause}
      onToggleSound={handleToggleRestSound}
      floatStatus={floatStatus}
      onFloat={floatStatus !== 'closed' || canFloatTimer() ? handleFloat : undefined}
      onSubtract15={() => adjustRest(-15)}
      onAdd15={() => adjustRest(15)}
      onSelectPreset={(seconds) => startRestTimer(seconds, restSubtitle, nextUp)}
      onSkip={() => {
        lastSpokenSecondRef.current = null;
        lastTickedSecondRef.current = null;
        setRestEndTime(null);
        setRestTimer(null);
        setInitialRestTimer(null);
        setPausedRestRemainingMs(null);
      }}
    />
  );
});
