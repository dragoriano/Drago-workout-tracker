export type IntervalPhase = 'prep' | 'work' | 'rest' | 'done';

export interface IntervalTimerConfig {
  id?: string;
  label: string;
  workSeconds: number;
  restSeconds: number;
  rounds: number;
  prepSeconds?: number;
}

export interface IntervalTimerState {
  phase: IntervalPhase;
  round: number;
  secondsLeft: number;
  elapsedSeconds: number;
}

export type IntervalCueEvent = 'countdown' | 'work_start' | 'rest_start' | 'finish' | null;

export const INTERVAL_PRESETS: readonly IntervalTimerConfig[] = [
  { id: 'tabata', label: 'Tabata 20/10', workSeconds: 20, restSeconds: 10, rounds: 8, prepSeconds: 3 },
  { id: 'hiit_40_20', label: 'HIIT 40/20', workSeconds: 40, restSeconds: 20, rounds: 10, prepSeconds: 3 },
  { id: 'emom_60', label: 'EMOM 60s', workSeconds: 45, restSeconds: 15, rounds: 10, prepSeconds: 3 },
  { id: 'sprint_30_30', label: 'Sprint 30/30', workSeconds: 30, restSeconds: 30, rounds: 8, prepSeconds: 3 },
] as const;

export function createInitialIntervalState(config: IntervalTimerConfig): IntervalTimerState {
  const prep = Math.max(0, Math.round(config.prepSeconds ?? 3));
  if (prep > 0) {
    return { phase: 'prep', round: 1, secondsLeft: prep, elapsedSeconds: 0 };
  }
  return {
    phase: 'work',
    round: 1,
    secondsLeft: Math.max(1, Math.round(config.workSeconds)),
    elapsedSeconds: 0,
  };
}

export function computeIntervalTotalSeconds(config: IntervalTimerConfig): number {
  const rounds = Math.max(1, Math.round(config.rounds));
  const work = Math.max(1, Math.round(config.workSeconds));
  const rest = Math.max(0, Math.round(config.restSeconds));
  return rounds * work + Math.max(0, rounds - 1) * rest;
}

/**
 * Advances the HIIT / Tabata / EMOM interval state machine by 1 second.
 */
export function advanceIntervalTick(
  state: IntervalTimerState,
  config: IntervalTimerConfig,
): { nextState: IntervalTimerState; cue: IntervalCueEvent } {
  if (state.phase === 'done') {
    return { nextState: state, cue: null };
  }

  const rounds = Math.max(1, Math.round(config.rounds));
  const workSec = Math.max(1, Math.round(config.workSeconds));
  const restSec = Math.max(0, Math.round(config.restSeconds));
  const nextElapsed = state.phase === 'prep' ? state.elapsedSeconds : state.elapsedSeconds + 1;

  if (state.secondsLeft > 1) {
    const remaining = state.secondsLeft - 1;
    return {
      nextState: {
        ...state,
        secondsLeft: remaining,
        elapsedSeconds: nextElapsed,
      },
      cue: remaining <= 3 ? 'countdown' : null,
    };
  }

  // Phase transition when secondsLeft hits 1 -> 0
  if (state.phase === 'prep') {
    return {
      nextState: {
        phase: 'work',
        round: 1,
        secondsLeft: workSec,
        elapsedSeconds: 0,
      },
      cue: 'work_start',
    };
  }

  if (state.phase === 'work') {
    if (state.round >= rounds) {
      return {
        nextState: {
          phase: 'done',
          round: rounds,
          secondsLeft: 0,
          elapsedSeconds: nextElapsed,
        },
        cue: 'finish',
      };
    }

    if (restSec > 0) {
      return {
        nextState: {
          phase: 'rest',
          round: state.round,
          secondsLeft: restSec,
          elapsedSeconds: nextElapsed,
        },
        cue: 'rest_start',
      };
    }

    return {
      nextState: {
        phase: 'work',
        round: state.round + 1,
        secondsLeft: workSec,
        elapsedSeconds: nextElapsed,
      },
      cue: 'work_start',
    };
  }

  // phase === 'rest'
  return {
    nextState: {
      phase: 'work',
      round: Math.min(rounds, state.round + 1),
      secondsLeft: workSec,
      elapsedSeconds: nextElapsed,
    },
    cue: 'work_start',
  };
}
