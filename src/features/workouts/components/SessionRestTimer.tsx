import { memo, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { toast } from 'sonner';
import { useAppStore } from '../../../store/useAppStore';
import { cancelBackgroundRestAlert, finishBackgroundRestAlert, scheduleBackgroundRestAlert } from '../../../utils/nativeHardware';
import { canFloatTimer, closeFloatingTimer, openFloatingTimer, updateFloatingTimer } from '../../../utils/floatingTimer';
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
  const [isRestPaused, setIsRestPaused] = useState(false);
  const [pausedRestRemaining, setPausedRestRemaining] = useState<number | null>(null);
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
    updateFloatingTimer({ endTimeMs: restEndTime, pausedSeconds: isRestPaused ? pausedRestRemaining : null, nextUp });
  }, [restEndTime, isRestPaused, pausedRestRemaining, nextUp]);
  useEffect(() => closeFloatingTimer, []);

  const handleFloat = () => {
    openFloatingTimer().catch((error: unknown) => {
      toast.error(`The floating timer could not open: ${error instanceof Error ? error.message : String(error)}`);
    });
  };

  const startRestTimer = (seconds: number, label = 'Recovery', next?: string) => {
    if (seconds <= 0) return;
    const end = Date.now() + seconds * 1000;
    lastSpokenSecondRef.current = null;
    lastTickedSecondRef.current = null;
    setIsRestPaused(false);
    setPausedRestRemaining(null);
    setRestSubtitle(label);
    setNextUp(next);
    setInitialRestTimer(seconds);
    setRestEndTime(end);
    setRestTimer(seconds);
  };

  const handleToggleRestPause = () => {
    if (isRestPaused) {
      const resumeSec = Math.max(1, pausedRestRemaining ?? restTimer ?? 1);
      lastSpokenSecondRef.current = null;
      lastTickedSecondRef.current = null;
      setRestEndTime(Date.now() + resumeSec * 1000);
      setPausedRestRemaining(null);
      setIsRestPaused(false);
    } else {
      const remaining =
        restEndTime !== null
          ? Math.max(1, Math.ceil((restEndTime - Date.now()) / 1000))
          : Math.max(1, restTimer ?? 1);
      setRestEndTime(null);
      setPausedRestRemaining(remaining);
      setRestTimer(remaining);
      setIsRestPaused(true);
    }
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
      const remaining = Math.max(0, Math.ceil((restEndTime - Date.now()) / 1000));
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
        setIsRestPaused(false);
        setPausedRestRemaining(null);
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
      isPaused={isRestPaused}
      soundEnabled={soundEnabled}
      onTogglePause={handleToggleRestPause}
      onToggleSound={handleToggleRestSound}
      onFloat={canFloatTimer() ? handleFloat : undefined}
      onSubtract15={() => {
        if (isRestPaused) {
          const nextRem = Math.max(1, (pausedRestRemaining ?? restTimer ?? 15) - 15);
          setPausedRestRemaining(nextRem);
          setRestTimer(nextRem);
          return;
        }
        if (restEndTime === null) return;
        const nextEnd = Math.max(Date.now() + 1000, restEndTime - 15000);
        const nextRemaining = Math.max(1, Math.ceil((nextEnd - Date.now()) / 1000));
        lastSpokenSecondRef.current = null;
        lastTickedSecondRef.current = null;
        setRestEndTime(nextEnd);
        setRestTimer(nextRemaining);
      }}
      onAdd15={() => {
        if (isRestPaused) {
          const nextRem = (pausedRestRemaining ?? restTimer ?? 0) + 15;
          setPausedRestRemaining(nextRem);
          setRestTimer(nextRem);
          setInitialRestTimer((prev) => (prev || 0) + 15);
          return;
        }
        const baseEnd = restEndTime ?? Date.now();
        const nextEnd = baseEnd + 15000;
        const nextRemaining = Math.max(1, Math.ceil((nextEnd - Date.now()) / 1000));
        lastSpokenSecondRef.current = null;
        lastTickedSecondRef.current = null;
        setRestEndTime(nextEnd);
        setRestTimer(nextRemaining);
        setInitialRestTimer((prev) => (prev || 0) + 15);
      }}
      onSelectPreset={(seconds) => startRestTimer(seconds, restSubtitle, nextUp)}
      onSkip={() => {
        lastSpokenSecondRef.current = null;
        lastTickedSecondRef.current = null;
        setRestEndTime(null);
        setRestTimer(null);
        setInitialRestTimer(null);
        setIsRestPaused(false);
        setPausedRestRemaining(null);
      }}
    />
  );
});
