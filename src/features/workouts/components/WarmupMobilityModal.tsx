import { useEffect, useState } from 'react';
import { CheckCircle2, Flame, Pause, Play, SkipForward, Youtube } from 'lucide-react';
import { AppDialog } from '../../../components/ui/Dialog';
import { Button } from '../../../components/ui/Button';
import { Progress } from '../../../components/ui/Progress';
import {
  WARMUP_ROUTINES,
  type WarmupRoutine,
  type WarmupRoutineId,
} from '../../../utils/conditioning';
import { getWarmupTutorialUrl } from '../../../utils/tutorialLinks';
import { playCountdownTick, playRestFinishChime } from '../../../utils/workoutAudio';

interface WarmupMobilityModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialRoutineId?: WarmupRoutineId;
  soundEnabled?: boolean;
}

export function WarmupMobilityModal({
  isOpen,
  onClose,
  initialRoutineId = 'full_body',
  soundEnabled = true,
}: WarmupMobilityModalProps) {
  const [selectedId, setSelectedId] = useState<WarmupRoutineId>(initialRoutineId);
  const [drillIdx, setDrillIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [isRunning, setIsRunning] = useState(false);

  const routine: WarmupRoutine =
    WARMUP_ROUTINES.find((r) => r.id === selectedId) ?? WARMUP_ROUTINES[0];
  const currentDrill = routine.drills[drillIdx] ?? routine.drills[0];

  useEffect(() => {
    if (isOpen) {
      setSelectedId(initialRoutineId);
      const r = WARMUP_ROUTINES.find((item) => item.id === initialRoutineId) ?? WARMUP_ROUTINES[0];
      setDrillIdx(0);
      setSecondsLeft(r.drills[0]?.durationSec ?? 45);
      setIsRunning(false);
    }
  }, [isOpen, initialRoutineId]);

  const handleSelectRoutine = (id: WarmupRoutineId) => {
    const r = WARMUP_ROUTINES.find((item) => item.id === id) ?? WARMUP_ROUTINES[0];
    setSelectedId(id);
    setDrillIdx(0);
    setSecondsLeft(r.drills[0]?.durationSec ?? 45);
    setIsRunning(false);
  };

  useEffect(() => {
    if (!isOpen || !isRunning) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (drillIdx + 1 < routine.drills.length) {
            const nextIdx = drillIdx + 1;
            setDrillIdx(nextIdx);
            playCountdownTick(1, soundEnabled);
            return routine.drills[nextIdx].durationSec;
          }
          setIsRunning(false);
          playRestFinishChime(soundEnabled);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, isRunning, drillIdx, routine.drills, soundEnabled]);

  const handleNextDrill = () => {
    if (drillIdx + 1 < routine.drills.length) {
      const nextIdx = drillIdx + 1;
      setDrillIdx(nextIdx);
      setSecondsLeft(routine.drills[nextIdx].durationSec);
    } else {
      setIsRunning(false);
      onClose();
    }
  };

  const progressPct = Math.round(((drillIdx + (secondsLeft === 0 ? 1 : 0)) / routine.drills.length) * 100);
  const finished = drillIdx === routine.drills.length - 1 && secondsLeft === 0;

  return (
    <AppDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={
        <span className="inline-flex items-center gap-2">
          <Flame size={18} className="text-amber-500" />
          <span>Guided Warm-Up &amp; Mobility</span>
        </span>
      }
      description={`~${routine.totalMinutes} min prep flow before heavy working sets`}
    >
      <div className="space-y-4 pb-2">
        {/* Routine Switcher */}
        <div className="grid grid-cols-4 gap-1.5">
          {WARMUP_ROUTINES.map((item) => {
            const active = item.id === selectedId;
            const shortLabel =
              item.id === 'upper_push'
                ? 'Push'
                : item.id === 'upper_pull'
                  ? 'Pull'
                  : item.id === 'lower_body'
                    ? 'Lower'
                    : 'Full Body';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectRoutine(item.id)}
                className={`rounded-xl border py-2 text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-content/10 bg-surface/60 text-muted hover:text-content'
                }`}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>

        {/* Active Drill Stage */}
        <div className="liquid-glass rounded-2xl p-4 text-center space-y-2.5">
          <p className="text-[10px] font-black uppercase tracking-widest text-primary-600 dark:text-primary-400">
            Drill {drillIdx + 1} of {routine.drills.length}
          </p>
          <h3 className="text-lg font-extrabold text-content">
            {finished ? 'Warm-Up Complete!' : currentDrill.name}
          </h3>
          <p className="text-xs text-muted">
            {finished ? 'Joints primed and nervous system ready for Set 1.' : currentDrill.cue}
          </p>
          {!finished && (
            <div className="pt-0.5">
              <a
                href={getWarmupTutorialUrl(currentDrill.name)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-red-500/25 bg-red-500/10 px-3 py-1 text-[11px] font-bold text-red-600 dark:text-red-400 hover:bg-red-500/15 transition-colors"
              >
                <Youtube size={14} />
                <span>Watch Form Demo</span>
              </a>
            </div>
          )}
          <div className="py-1 font-mono text-4xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
            {finished ? <CheckCircle2 size={40} className="mx-auto" /> : `${secondsLeft}s`}
          </div>
          <Progress value={progressPct} className="h-1.5" />

          <div className="flex items-center gap-2 pt-1">
            <Button
              type="button"
              variant={isRunning ? 'secondary' : 'primary'}
              className="flex-1"
              onClick={() => {
                if (finished) {
                  handleSelectRoutine(selectedId);
                  setIsRunning(true);
                } else {
                  setIsRunning((prev) => !prev);
                }
              }}
            >
              {isRunning ? <Pause size={15} /> : <Play size={15} />}
              <span>{finished ? 'Restart' : isRunning ? 'Pause' : 'Start Flow'}</span>
            </Button>
            <Button type="button" variant="secondary" onClick={handleNextDrill}>
              <SkipForward size={15} />
              <span>{drillIdx + 1 < routine.drills.length ? 'Next' : 'Finish'}</span>
            </Button>
          </div>
        </div>

        {/* Compact Drill Checklist */}
        <div className="space-y-1.5">
          {routine.drills.map((drill, idx) => {
            const isCurrent = idx === drillIdx && !finished;
            const isDone = idx < drillIdx || finished;
            return (
              <div
                key={drill.name}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs transition-colors ${
                  isCurrent
                    ? 'border-primary-500/40 bg-primary-500/12 font-bold text-content'
                    : isDone
                      ? 'border-emerald-500/25 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300'
                      : 'border-content/8 bg-page/25 text-muted hover:text-content'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setDrillIdx(idx);
                    setSecondsLeft(drill.durationSec);
                    setIsRunning(false);
                  }}
                  className="min-w-0 flex-1 py-0.5 text-left truncate cursor-pointer"
                >
                  {idx + 1}. {drill.name}
                </button>
                <div className="flex shrink-0 items-center gap-1.5">
                  <a
                    href={getWarmupTutorialUrl(drill.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Watch ${drill.name} tutorial on YouTube`}
                    title={`Watch ${drill.name} tutorial on YouTube`}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-red-600/80 dark:text-red-400/85 hover:bg-red-500/12 hover:text-red-600 dark:hover:text-red-300 transition-colors"
                  >
                    <Youtube size={16} />
                  </a>
                  <span className="min-w-[28px] text-right font-mono font-bold tabular-nums">
                    {drill.durationSec}s
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </AppDialog>
  );
}
