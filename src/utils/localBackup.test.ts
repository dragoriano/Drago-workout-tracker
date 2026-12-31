import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Exercise, FormReview, Set as WorkoutSet, WorkoutProgram, WorkoutSession } from '../types';
import { countMergedBackupClips, decodeLocalBackup, describeLocalBackup, encodeLocalBackup, type LocalBackupData } from './localBackup';

const date = Date.UTC(2026, 1, 10);
const photo = 'data:image/png;base64,AQID';
const set = { id: 'set', weight: 20, reps: 5, completed: true };
const coachedSet: WorkoutSet = { ...set, coachTarget: { weight: 22.5, reps: 6, feedback: 'too_easy', feedbackAt: date + 2000 } };
const exercise: Exercise = {
  id: 'exercise',
  name: 'Squat',
  muscleGroup: ['Quads'],
  notes: '',
  sets: [set],
  history: [{ sessionId: 'session', date, sets: [set] }],
  restTimerConfig: 90,
  lastUpdated: date,
};
const program: WorkoutProgram = {
  id: 'program',
  name: 'Training plan',
  theme: 'emerald',
  status: 'active',
  createdAt: date,
  updatedAt: date,
  days: [{ id: 'day', name: 'Tuesday', order: 0, exercises: [exercise] }],
};
const session: WorkoutSession = {
  id: 'session',
  programId: program.id,
  dayId: program.days[0].id,
  date,
  totalVolume: 100,
  PRs: [],
  duration: 600,
  exercisesSnapshot: [exercise],
  gymId: 'main-gym',
  gymName: 'Main gym',
};
const review: FormReview = {
  id: 'review',
  sessionId: 'session',
  exerciseId: 'exercise',
  exerciseName: 'Squat',
  profileId: 'squat',
  date,
  durationMs: 500,
  repCount: 1,
  overallScore: 90,
  avgRomPct: 90,
  avgEccentricSec: 0.2,
  avgConcentricSec: 0.2,
  velocityDropPct: 0,
  estimatedRpe: null,
  topCues: [],
  reps: [],
  faults: [],
  frames: [{ tMs: 50, points: { 0: { x: 0.25, y: 0.75 } }, primaryAngleDeg: null, status: 'good' }],
  snapshotDataUrl: photo,
};

test('round trips every backup collection and a multi-chunk form video', async () => {
  const bytes = Uint8Array.from({ length: 25 * 1024 }, (_, index) => index % 256);
  const videoBlob = new Blob([bytes], { type: 'video/webm;codecs=vp8' });
  const coachedExercise = { ...exercise, sets: [coachedSet] };
  const data: LocalBackupData = {
    programs: [{ ...program, weightUnit: 'kg' }],
    sessions: [{
      ...session, weightUnit: 'lbs', exercisesSnapshot: [coachedExercise],
      coachRatings: {
        [exercise.id]: { feedback: 'too_easy', feedbackAt: date + 2000, updatedAt: date + 3000 },
        'removed-exercise': { updatedAt: date + 4000 },
      },
    }],
    goals: [{
      id: 'goal', title: 'Squat 60 kg', targetValue: 60, currentValue: 20,
      unit: 'kg', deadline: null, completed: false, createdAt: date,
    }],
    measurements: [{ id: 'measurement', type: 'weight', value: 75, unit: 'kg', date }],
    customExercises: [{
      id: 'custom', name: 'Low bar squat', primaryMuscle: 'Quads', secondaryMuscles: ['Glutes'],
      muscleGroups: ['Quads', 'Glutes'], equipment: 'Barbell', createdAt: date,
    }],
    readinessCheckins: [{ id: 'checkin', date, sleep: 4, energy: 4, soreness: 3, stress: 5, score: 79 }],
    progressPhotos: [{ id: 'photo', date, pose: 'front', dataUrl: photo }],
    formReviews: [{ ...review, videoBlob, videoMimeType: videoBlob.type, videoSizeBytes: bytes.length }],
    dailyFuelLogs: [{
      dateKey: '2026-02-10', date, waterMl: 300, proteinGrams: 45,
      calories: 450, creatineTaken: false, updatedAt: date,
    }],
    cardioLogs: [{ id: 'cardio', date, activity: 'run', durationMinutes: 30, intensity: 'zone2' }],
    analytics: {
      volumePerExercise: { Squat: 100 },
      volumePerWorkout: { Tuesday: 100 },
      weeklyVolume: {},
      streaks: { current: 1, longest: 2, lastWorkoutDate: date },
      PRHistory: [],
    },
    settings: {
      theme: 'dark', themeColor: 'emerald', smartSuggestions: true, overloadWarnings: true,
      autoDeload: true, soundEnabled: true, voiceCountdownEnabled: false, syncEnabled: true, weightUnit: 'kg',
      gyms: [{
        id: 'main-gym', name: 'Main gym', equipmentPreset: 'full_gym', barbellWeight: 20,
        availablePlates: [2.5, 5, 20], dumbbellRange: { min: 1, max: 20, step: 1 },
        cableRange: { min: 1, max: 20, step: 1 }, machineRange: { min: 1, max: 20, step: 1 },
      }],
      activeGymId: 'main-gym',
    },
  };
  const blob = await encodeLocalBackup({
    ...data,
    ...{ accountId: 'private-account', accessToken: 'private-token' },
    settings: { ...data.settings!, ...{ userId: 'private-user' } },
  });
  const text = await blob.text();
  const json = JSON.parse(text);
  assert.equal(blob.type, 'application/json');
  assert.equal(json.formatVersion, 1);
  assert.equal(new Date(json.exportDate).toISOString(), json.exportDate);
  assert.equal(json.accountId, undefined);
  assert.equal(json.accessToken, undefined);
  assert.equal(json.settings.userId, undefined);
  assert.equal(json.formReviews[0].videoBlob, undefined);

  const restored = await decodeLocalBackup(text, 'lbs');
  const restoredVideo = restored.formReviews[0].videoBlob;
  assert.ok(restoredVideo instanceof Blob);
  assert.equal(restoredVideo.type, videoBlob.type);
  assert.deepEqual(new Uint8Array(await restoredVideo.arrayBuffer()), bytes);
  assert.deepEqual(restored, data);

  const preview = describeLocalBackup(restored);
  for (const category of [
    '1 programs', '1 workouts', '1 goals', '1 measurements', '1 custom exercises',
    '1 check-ins', '1 fuel logs', '1 cardio logs', '1 photos', '1 form reviews',
    '1 video clips', 'saved statistics', 'app settings',
  ]) {
    assert.ok(preview.includes(category), `Preview includes ${category}`);
  }
});

test('counts projected clips without charging a replacement twice or losing unrelated clips', () => {
  const videoBlob = new Blob(['test'], { type: 'video/webm' });
  const existing = ['kept', 'replaced', 'removed'];
  assert.equal(countMergedBackupClips(existing, [
    { id: 'replaced', videoBlob }, { id: 'removed' }, { id: 'added', videoBlob }, { id: 'meta-only' },
  ]), 3);
  assert.deepEqual(existing, ['kept', 'replaced', 'removed']);
  assert.equal(countMergedBackupClips(existing, [{ id: 'another', videoBlob }]), 4);
});

test('fills omitted legacy data and normalizes old muscle groups and weight units', async () => {
  const { history: _, ...withoutHistory } = exercise;
  const legacySession = {
    ...session,
    weightUnit: ' lb ',
    exercisesSnapshot: [{ ...withoutHistory, muscleGroup: 'Quads' }],
  };
  const restored = await decodeLocalBackup(JSON.stringify({
    exportDate: new Date(date).toISOString(),
    programs: [program],
    sessions: [legacySession],
    settings: { theme: 'light', weightUnit: 'kg' },
  }), 'lbs');
  assert.equal(restored.programs[0].weightUnit, 'kg');
  assert.equal(restored.sessions[0].weightUnit, 'lbs');
  assert.deepEqual(restored.sessions[0].exercisesSnapshot[0].muscleGroup, ['Quads']);
  assert.deepEqual(restored.sessions[0].exercisesSnapshot[0].history, []);
  assert.deepEqual(restored.sessions[0].exercisesSnapshot[0].sets, [set]);
  assert.deepEqual(restored.formReviews, []);
  assert.deepEqual(restored.readinessCheckins, []);
  assert.equal(restored.settings?.theme, 'light');

  const withoutSettings = await decodeLocalBackup(JSON.stringify({ sessions: [session] }), 'lbs');
  assert.equal(withoutSettings.sessions[0].weightUnit, 'lbs');
});

test('rejects unknown formats, invalid collection shapes and malformed workout data', async () => {
  await assert.rejects(decodeLocalBackup('{', 'kg'), /valid JSON/);
  await assert.rejects(decodeLocalBackup('[]', 'kg'), /Expected an object/);
  await assert.rejects(decodeLocalBackup('{"accountId":"example"}', 'kg'), /Unrecognized/);
  await assert.rejects(decodeLocalBackup('{"formatVersion":2}', 'kg'), /Unsupported.*version/);
  await assert.rejects(decodeLocalBackup('{"sessions":null}', 'kg'), /backup\.sessions/);
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    formatVersion: 1, exportDate: new Date(date).toISOString(), sessions: [],
  }), 'kg'), /backup\.programs/);
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    programs: [program, program],
  }), 'kg'), /programs\[1\]\.id.*unique/);
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    sessions: [{ ...session, date: 'yesterday' }],
  }), 'kg'), /sessions\[0\]\.date/);
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    sessions: [{ ...session, weightUnit: 'unknown-unit' }],
  }), 'kg'), /sessions\[0\]\.weightUnit/);
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    sessions: [{ ...session, exercisesSnapshot: [{ ...exercise, sets: [{ ...set, weight: '20' }] }] }],
  }), 'kg'), /exercisesSnapshot\[0\]\.sets\[0\]\.weight/);
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    sessions: [{ ...session, exercisesSnapshot: [{ ...exercise, sets: [set, set] }] }],
  }), 'kg'), /sets\[1\]\.id.*unique/);
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    settings: { theme: 'light', availablePlates: ['20'] },
  }), 'kg'), /settings\.availablePlates/);
});

test('validates coach targets and optional feedback when restoring sets', async () => {
  for (const [coachTarget, field] of [
    [{ weight: 0, reps: 6 }, 'weight'],
    [{ weight: 22.5, reps: -1 }, 'reps'],
    [{ weight: null, reps: 6 }, 'weight'],
    [{ weight: 22.5, reps: '6' }, 'reps'],
    [{ weight: 22.5 }, 'reps'],
    [{ weight: 22.5, reps: 6, feedback: 'unsupported' }, 'feedback'],
    [{ weight: 22.5, reps: 6, feedback: null }, 'feedback'],
    [{ weight: 22.5, reps: 6, feedbackAt: 'bad' }, 'feedbackAt'],
  ] as const) {
    const snapshot = { ...exercise, sets: [{ ...set, coachTarget }] };
    const backup = JSON.stringify({ sessions: [{ ...session, exercisesSnapshot: [snapshot] }] });
    await assert.rejects(decodeLocalBackup(backup, 'kg'), new RegExp(`sets\\[0\\]\\.coachTarget\\.${field}`));
  }

  const snapshot = { ...exercise, sets: [coachedSet] };
  const backup = JSON.stringify({ sessions: [{ ...session, exercisesSnapshot: [snapshot] }] });
  await assert.rejects(decodeLocalBackup(backup.replace('"weight":22.5', '"weight":1e400'), 'kg'), /coachTarget\.weight/);

  const legacySet = { ...set, coachTarget: { weight: 22.5, reps: 6 } };
  const restored = await decodeLocalBackup(JSON.stringify({
    sessions: [{ ...session, exercisesSnapshot: [{ ...exercise, sets: [legacySet] }] }],
  }), 'kg');
  assert.deepEqual(restored.sessions[0].exercisesSnapshot[0].sets, [legacySet]);
});

test('rejects malformed workout rating records', async () => {
  for (const [rating, field] of [
    [{ feedback: 'helpful' }, 'updatedAt'],
    [{ updatedAt: 'invalid' }, 'updatedAt'],
    [{ updatedAt: date, feedback: 'invalid' }, 'feedback'],
    [{ updatedAt: date, feedbackAt: 'invalid' }, 'feedbackAt'],
  ] as const) {
    const backup = JSON.stringify({ sessions: [{ ...session, coachRatings: { [exercise.id]: rating } }] });
    await assert.rejects(decodeLocalBackup(backup, 'kg'), new RegExp(`coachRatings\\.${exercise.id}\\.${field}`));
  }
});

test('rejects corrupt photo and form-review media before returning decoded backup data', async () => {
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    progressPhotos: [{ id: 'photo', date, pose: 'front', dataUrl: 'data:image/jpeg;base64,A===' }],
  }), 'kg'), /progressPhotos\[0\]\.dataUrl/);
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    formReviews: [{ ...review, videoBlob: {} }],
  }), 'kg'), /formReviews\[0\]\.videoBlob/);
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    formReviews: [{ ...review, video: { base64: 'AA**', mimeType: 'video/webm' } }],
  }), 'kg'), /formReviews\[0\]\.video\.base64/);
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    formReviews: [{ ...review, video: { base64: 'AQID', mimeType: 'image/png' } }],
  }), 'kg'), /formReviews\[0\]\.video\.mimeType/);
  await assert.rejects(decodeLocalBackup(JSON.stringify({
    formReviews: [{ ...review, videoSizeBytes: 4, video: { base64: 'AQID', mimeType: 'video/webm' } }],
  }), 'kg'), /formReviews\[0\]\.videoSizeBytes/);
});
