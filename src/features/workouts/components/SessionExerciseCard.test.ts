import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AppSettings, Exercise } from '../../../types';
import { createDefaultGyms } from '../../../utils/gymInventory';
import { computeSmartSets, refreshGymCoachSets } from '../../../utils/workoutCoach';
import { DraggableExerciseItem } from './SessionExerciseCard';

const noop = () => {};
const proSettings: AppSettings = {
  theme: 'dark',
  themeColor: 'default',
  smartSuggestions: true,
  overloadWarnings: true,
  autoDeload: true,
  soundEnabled: false,
  voiceCountdownEnabled: false,
  syncEnabled: false,
  uiMode: 'pro',
  effortScale: 'rir',
};

const exercise: Exercise = {
  id: 'squat',
  name: 'Barbell Squat',
  equipment: 'Barbell',
  sets: [
    { id: 'warmup', weight: 20, reps: 5, completed: true, setType: 'warmup' },
    { id: 'working', weight: 40, reps: 8, completed: false, rpe: 8 },
  ],
  history: [{
    sessionId: 'previous-squat',
    date: Date.now() - 86_400_000,
    sets: [{ id: 'logged', weight: 35, reps: 8, completed: true, rpe: 7 }],
  }],
  notes: '',
  restTimerConfig: 90,
  lastUpdated: 0,
};

const cardProps: ComponentProps<typeof DraggableExerciseItem> = {
  exercise,
  index: 0,
  isExpanded: true,
  onToggle: noop,
  onSetToggle: noop,
  onSetUpdate: noop,
  onSetDelete: noop,
  onSetAdd: noop,
  onUpdateRestTimer: noop,
  onUpdateTrackingMode: noop,
  onGenerateWarmup: noop,
  onOpenNotes: noop,
  onOpenSwap: noop,
  onOpenChart: noop,
  onOpenPlateCalc: noop,
  onToggleSuperset: noop,
  isSupersettedWithNext: false,
  isSupersettedWithPrev: false,
  settings: null,
};

test('the expanded Pro card renders history, warmup and working rows, and effort controls', () => {
  const markup = renderToStaticMarkup(createElement(DraggableExerciseItem, { ...cardProps, settings: proSettings }));

  assert.match(markup, /aria-label="Set type warmup, tap to change"/);
  assert.match(markup, /aria-label="Set type working, tap to change"[^>]*>1<\/button>/);
  assert.match(markup, /aria-label="RIR"/);
  assert.match(markup, /Last session/);
  assert.match(markup, /Peek \(1\)/);
  assert.match(markup, /35kg × 8/);
});

test('the expanded Beginner card renders legacy sets without Pro editing controls', () => {
  const settings: AppSettings = { ...proSettings, uiMode: 'beginner', theme: 'light' };
  const markup = renderToStaticMarkup(createElement(DraggableExerciseItem, { ...cardProps, settings }));

  assert.match(markup, /Last session/);
  assert.match(markup, /type="number"[^>]*value="40"/);
  assert.doesNotMatch(markup, /aria-label="Set type|aria-label="(?:RPE|RIR)"|Peek \(/);
});

test('the collapsed card still shows exercise progress and keeps the body closed', () => {
  const markup = renderToStaticMarkup(createElement(DraggableExerciseItem, { ...cardProps, isExpanded: false }));

  assert.match(markup, /Barbell Squat/);
  assert.match(markup, /0\/1/);
  assert.doesNotMatch(markup, /Last session|Add Set/);
});

test('a timed exercise renders the duration field and the first-session coach cue', () => {
  const timedExercise: Exercise = {
    ...exercise,
    name: 'Plank',
    equipment: 'Bodyweight',
    trackingMode: 'timed',
    history: [],
    sets: [{ id: 'hold', weight: 0, reps: 0, duration: 60, completed: false }],
  };
  const markup = renderToStaticMarkup(createElement(DraggableExerciseItem, { ...cardProps, exercise: timedExercise }));

  assert.match(markup, /type="number"[^>]*placeholder="45"[^>]*value="60"/);
  assert.match(markup, /First session! Aim for 1:00/);
});

function exerciseWithCoachTarget(settings: AppSettings): Exercise {
  const recorded = { id: 'logged', weight: 40, reps: 8, completed: true, rpe: 7.5 };
  const trained: Exercise = {
    ...exercise,
    sets: [exercise.sets[1]],
    history: [3, 2, 1].map((daysAgo) => ({
      sessionId: `squat-${daysAgo}`,
      date: Date.now() - daysAgo * 86_400_000,
      sets: [{ ...recorded, coachTarget: { weight: 40, reps: 8 } }],
    })),
  };
  return { ...trained, sets: computeSmartSets(trained, false, settings) };
}

test('a personalized target and its history are visible in both UI modes', () => {
  const trained = exerciseWithCoachTarget(proSettings);
  const target = trained.sets[0].coachTarget;
  assert.ok(target);

  const uiModes = ['beginner', 'pro'] as const;
  const themes = ['light', 'dark'] as const;
  for (const uiMode of uiModes) {
    for (const theme of themes) {
      const settings = { ...proSettings, uiMode, theme };
      const markup = renderToStaticMarkup(createElement(DraggableExerciseItem, { ...cardProps, exercise: trained, settings }));

      assert.match(markup, /Smart Coach v4/);
      assert.ok(markup.includes(`${target.weight} kg × ${target.reps} reps`));
      assert.match(markup, /<details[^>]*>.*<summary[^>]*>.*Why this target\?<\/summary>/);
      assert.match(markup, /3 logged/);
      assert.match(markup, /3 matched · 0 lowered · 0 raised/);
      assert.doesNotMatch(markup, /Use coach target/);
    }
  }
});

test('a resumed workout can restore an edited working target with suggestions enabled', () => {
  const trained = exerciseWithCoachTarget(proSettings);
  const edited = { ...trained.sets[0], weight: 35, reps: 6 };
  const resumed = { ...trained, sets: [edited] };
  const props = { ...cardProps, exercise: resumed, settings: proSettings };
  const markup = renderToStaticMarkup(createElement(DraggableExerciseItem, props));

  assert.match(markup, /Use coach target<\/button>/);
  assert.match(markup, /type="number"[^>]*value="35"/);
  assert.match(markup, /type="number"[^>]*value="6"/);

  const disabled = renderToStaticMarkup(createElement(DraggableExerciseItem, {
    ...props,
    settings: { ...proSettings, smartSuggestions: false },
  }));
  assert.doesNotMatch(disabled, /Smart Coach v4|Use coach target/);
});

test('a retry can restore its target from the legacy coach banner', () => {
  const missed: Exercise = {
    ...exercise,
    history: [{
      ...exercise.history[0],
      sets: [{ ...exercise.history[0].sets[0], reps: 6, coachTarget: { weight: 35, reps: 8 } }],
    }],
  };
  const [warmup, working] = computeSmartSets(missed, false, proSettings);
  assert.ok(working.coachTarget);
  const markup = renderToStaticMarkup(createElement(DraggableExerciseItem, {
    ...cardProps,
    exercise: { ...missed, sets: [warmup, { ...working, reps: 6 }] },
    settings: proSettings,
  }));

  assert.match(markup, /Try again/);
  assert.match(markup, /Use coach target/);
  assert.doesNotMatch(markup, /Smart Coach v4/);
});

test('the restore action skips completed and special sets and unavailable gym loads', () => {
  const trained = exerciseWithCoachTarget(proSettings);
  const edited = { ...trained.sets[0], weight: 35, reps: 6 };
  const excluded = [
    { ...edited, id: 'logged', completed: true },
    { ...edited, id: 'warm', setType: 'warmup' as const },
    { ...edited, id: 'drop', setType: 'drop' as const },
    { ...edited, id: 'failure', setType: 'failure' as const },
  ];
  const skippedMarkup = renderToStaticMarkup(createElement(DraggableExerciseItem, {
    ...cardProps,
    exercise: { ...trained, sets: [...trained.sets, ...excluded] },
    settings: proSettings,
  }));
  assert.doesNotMatch(skippedMarkup, /Use coach target/);

  const [gym] = createDefaultGyms('kg', { barbellWeight: 20, availablePlates: [25] });
  const settings = { ...proSettings, gyms: [gym], activeGymId: gym.id };
  const gymWorkout = exerciseWithCoachTarget(settings);
  const unavailableMarkup = renderToStaticMarkup(createElement(DraggableExerciseItem, {
    ...cardProps,
    exercise: { ...gymWorkout, sets: [...gymWorkout.sets, { ...edited, id: 'old-backoff' }] },
    settings,
  }));
  assert.match(unavailableMarkup, /Smart Coach v4/);
  assert.doesNotMatch(unavailableMarkup, /Use coach target/);
});

test('a changed gym recommendation suppresses an outdated but still loadable target', () => {
  const trained = exerciseWithCoachTarget(proSettings);
  const [gym] = createDefaultGyms('kg', { barbellWeight: 25, availablePlates: [10] });
  const markup = renderToStaticMarkup(createElement(DraggableExerciseItem, {
    ...cardProps,
    exercise: {
      ...trained,
      sets: [{ ...trained.sets[0], weight: 35, coachTarget: { weight: 45, reps: 8 } }],
    },
    settings: { ...proSettings, gyms: [gym], activeGymId: gym.id },
  }));

  assert.match(markup, /25 kg × 8 reps/);
  assert.doesNotMatch(markup, /Use coach target/);
});

test('switching gyms refreshes the machine coach target and editable weight in both UI modes', () => {
  const [main] = createDefaultGyms('kg');
  const home = { ...main, id: 'home' };
  const trained: Exercise = {
    ...exercise,
    name: 'Machine Chest Press',
    equipment: 'Machine',
    sets: [exercise.sets[1]],
    history: [home, main].map((gym, i) => ({
      sessionId: gym.id,
      gymId: gym.id,
      date: Date.now() - (2 - i) * 86_400_000,
      sets: [{ id: gym.id, weight: i ? 80 : 35, reps: 8, completed: true }],
    })),
  };
  const atMain = { ...proSettings, gyms: [main, home], activeGymId: main.id };
  const atHome = { ...atMain, activeGymId: home.id };
  const draft = { ...trained, sets: computeSmartSets(trained, false, atMain) };
  assert.equal(draft.sets[0].weight, 80);
  const switched = refreshGymCoachSets(draft, false, atHome);
  for (const uiMode of ['beginner', 'pro'] as const) {
    for (const theme of ['light', 'dark'] as const) {
      const markup = renderToStaticMarkup(createElement(DraggableExerciseItem, {
        ...cardProps,
        exercise: switched,
        settings: { ...atHome, uiMode, theme },
      }));
      assert.match(markup, /type="number"[^>]*value="35"/);
      assert.doesNotMatch(markup, /type="number"[^>]*value="80"|80kg × 8|Use coach target/);
      assert.match(markup, /35kg × 8/);
    }
  }
  assert.deepEqual(switched.sets[0].coachTarget, { weight: 35, reps: 8 });
});
