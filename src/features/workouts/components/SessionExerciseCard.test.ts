import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AppSettings, Exercise } from '../../../types';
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
