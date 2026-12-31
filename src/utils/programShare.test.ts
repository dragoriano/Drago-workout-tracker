import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkoutProgram } from '../types/index.ts';
import {
  decodeProgramSharePayload,
  duplicateProgram,
  encodeProgramShareCode,
  encodeProgramsShareCode,
  formatProgramPlainText,
  prepareImportedProgram,
  stripProgramForShare,
} from './programShare.ts';
import { generateSmartProgram } from './smartProgram.ts';

const SAMPLE_PROGRAM: WorkoutProgram = {
  id: 'prog-orig',
  name: 'Upper Lower Power',
  goal: 'Strength',
  theme: 'from-primary-500 to-primary-700',
  status: 'active',
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  days: [
    {
      id: 'day-1',
      name: 'Upper A',
      order: 0,
      isDeloadDay: false,
      exercises: [
        {
          id: 'ex-1',
          name: 'Pull-Up',
          primaryMuscle: 'Lats',
          secondaryMuscles: ['Biceps'],
          muscleGroup: ['Lats', 'Biceps'],
          trackingMode: 'bodyweight_reps',
          needsFixedBar: true,
          supersetId: 'sup-a',
          supersetOrder: 0,
          notes: 'Chest to bar',
          restTimerConfig: 90,
          lastUpdated: 1_700_000_000_000,
          history: [
            {
              sessionId: 'old-sess',
              date: 1_699_000_000_000,
              sets: [{ id: 'hs-1', weight: 10, reps: 8, completed: true }],
            },
          ],
          sets: [{
            id: 's-1', weight: 10, reps: 8, completed: true,
            coachTarget: { weight: 10, reps: 8, feedback: 'helpful' },
          }],
        },
        {
          id: 'ex-2',
          name: 'Forearm Plank',
          primaryMuscle: 'Abdominals',
          secondaryMuscles: [],
          trackingMode: 'timed',
          generatedTimedTarget: true,
          supersetId: 'sup-a',
          supersetOrder: 1,
          notes: '',
          restTimerConfig: 60,
          lastUpdated: 1_700_000_000_000,
          history: [],
          sets: [{ id: 's-2', weight: 0, reps: 1, duration: 45, completed: true }],
        },
      ],
    },
  ],
};

describe('programShare encode/decode roundtrip', () => {
  it('keeps original load units and custom equipment through a QR import', async () => {
    const original = structuredClone(SAMPLE_PROGRAM);
    original.weightUnit = 'lbs';
    original.days[0].exercises[0].equipment = 'Bodyweight';
    const { code } = await encodeProgramShareCode(original);
    const { programs } = await decodeProgramSharePayload(code);
    const imported = prepareImportedProgram(programs[0]);
    assert.equal(imported.weightUnit, 'lbs');
    assert.equal(imported.days[0].exercises[0].equipment, 'Bodyweight');
    assert.equal(imported.days[0].exercises[0].sets[0].weight, 10);
  });

  it('encodes single program with DRG2: and preserves trackingMode, duration, and supersetId while stripping history', async () => {
    const encoded = await encodeProgramShareCode(SAMPLE_PROGRAM);
    assert.ok(encoded.code.startsWith('DRG2:'));
    assert.equal(encoded.fitsQR, true);

    const decoded = await decodeProgramSharePayload(encoded.code);
    assert.equal(decoded.sourceType, 'single');
    assert.equal(decoded.programs.length, 1);

    const prog = decoded.programs[0];
    assert.equal(prog.name, 'Upper Lower Power');
    assert.equal(prog.days[0].exercises[0].history.length, 0);
    assert.equal(prog.days[0].exercises[0].trackingMode, 'bodyweight_reps');
    assert.equal(prog.days[0].exercises[0].needsFixedBar, true);
    assert.equal(prog.days[0].exercises[0].sets[0].completed, false);
    assert.equal(prog.days[0].exercises[0].sets[0].coachTarget, undefined);
    assert.equal(prog.days[0].exercises[1].trackingMode, 'timed');
    assert.equal(prog.days[0].exercises[1].generatedTimedTarget, true);
    assert.equal(prog.days[0].exercises[1].sets[0].duration, 45);
    assert.equal(prog.days[0].exercises[0].supersetId, prog.days[0].exercises[1].supersetId);
  });

  it('shares generated plan metadata and pins in both single and multi-program codes', async () => {
    const { program } = generateSmartProgram({
      goal: 'Muscle Building', equipmentProfile: 'dumbbells_only',
      experienceLevel: 'pro', daysPerWeek: 3, minutes: 30,
    });
    assert.ok(program);
    const encodings = await Promise.all([encodeProgramShareCode(program), encodeProgramsShareCode([program])]);
    for (const { code } of encodings) {
      const { programs } = await decodeProgramSharePayload(code);
      const imported = prepareImportedProgram(programs[0]);
      assert.equal(imported.experienceLevel, 'pro');
      assert.equal(imported.equipmentProfile, 'dumbbells_only');
      assert.deepEqual(imported.weekdaySchedule, { 1: imported.days[0].id, 3: imported.days[1].id, 5: imported.days[2].id });
      assert.ok(imported.days.every((day, index) => day.id !== program.days[index].id));
    }
  });

  it('decodes legacy multi-program DRG2 payloads and plain JSON payloads', async () => {
    const multi = await encodeProgramsShareCode([SAMPLE_PROGRAM]);
    const decodedMulti = await decodeProgramSharePayload(multi.code);
    assert.equal(decodedMulti.sourceType, 'multi');
    assert.equal(decodedMulti.programs.length, 1);

    const decodedRawJson = await decodeProgramSharePayload(JSON.stringify(SAMPLE_PROGRAM));
    assert.equal(decodedRawJson.sourceType, 'single');
    assert.equal(decodedRawJson.programs[0].name, 'Upper Lower Power');
  });

  it('rejects empty or malformed payloads with descriptive errors', async () => {
    await assert.rejects(() => decodeProgramSharePayload('   '), /Paste a Dragoriano/);
    await assert.rejects(() => decodeProgramSharePayload('DRG2:not-valid-base64!!!'), /decompress/);
    await assert.rejects(() => decodeProgramSharePayload('{"foo":"bar"}'), /Unrecognized/);
    await assert.rejects(() => decodeProgramSharePayload('{"name":"Plan","days":[null]}'), /invalid workout day/);
    await assert.rejects(() => decodeProgramSharePayload('{"name":"Plan","days":[{"exercises":[null]}]}'), /invalid exercise/);
    await assert.rejects(() => decodeProgramSharePayload('{"name":"Plan","days":[{"exercises":[{"name":"Plank","sets":[null]}]}]}'), /invalid set/);
  });

  it('shares tempo and reusable cycle settings and starts the cycle at import', async () => {
    const original = structuredClone(SAMPLE_PROGRAM);
    original.mesocycle = {
      name: 'Strength block', totalWeeks: 4, startDate: original.createdAt,
      includeDeloadWeek: false, goalFocus: 'strength', completedAt: original.createdAt + 1000,
    };
    original.days[0].exercises[0].tempo = '3-1-1-0';
    original.days[0].exercises[0].restTimerConfig = 0;
    const expected = { name: 'Strength block', totalWeeks: 4, includeDeloadWeek: false, goalFocus: 'strength' };
    const qr = await encodeProgramShareCode(original);
    const codes = [qr.code, JSON.stringify(stripProgramForShare(original)), JSON.stringify(original)];
    for (const code of codes) {
      const { programs: [template] } = await decodeProgramSharePayload(code);
      if (code !== codes[2]) assert.deepEqual(template.mesocycle, expected);
      const copy = prepareImportedProgram(template);
      const [exercise] = copy.days[0].exercises;
      assert.deepEqual(copy.mesocycle, { ...expected, startDate: copy.createdAt });
      assert.notEqual(copy.mesocycle?.startDate, original.mesocycle.startDate);
      assert.equal(exercise.tempo, '3-1-1-0');
      assert.equal(exercise.restTimerConfig, 0);
      assert.deepEqual(exercise.history, []);
      assert.equal(exercise.sets[0].completed, false);
      assert.equal(exercise.sets[0].coachTarget, undefined);
    }
  });
});

describe('prepareImportedProgram & formatProgramPlainText', () => {
  it('generates fresh UUIDs while keeping superset relationships intact', () => {
    let n = 0;
    const imported = prepareImportedProgram(SAMPLE_PROGRAM, {
      status: 'paused',
      createId: () => `new-${++n}`,
    });

    assert.notEqual(imported.id, SAMPLE_PROGRAM.id);
    assert.equal(imported.status, 'paused');
    const [ex1, ex2] = imported.days[0].exercises;
    assert.notEqual(ex1.id, 'ex-1');
    assert.ok(ex1.supersetId);
    assert.notEqual(ex1.supersetId, 'sup-a');
    assert.equal(ex1.supersetId, ex2.supersetId);
    assert.equal(ex2.supersetOrder, 1);
    assert.equal(ex1.sets[0].completed, false);
    assert.equal(ex1.sets[0].coachTarget, undefined);
    assert.equal(ex1.needsFixedBar, true);
    assert.equal(ex2.generatedTimedTarget, true);
  });

  it('ignores invalid imported metadata and keeps only pins that match a copied day', async () => {
    const raw = structuredClone({
      ...SAMPLE_PROGRAM, experienceLevel: 'unknown', equipmentProfile: 1,
      weekdaySchedule: { 1: 'day-1', 2: 'missing-day', 3: 1, 7: 'day-1' },
    });
    const { programs } = await decodeProgramSharePayload(JSON.stringify(raw));
    const imported = prepareImportedProgram(programs[0]);
    assert.equal(imported.experienceLevel, undefined);
    assert.equal(imported.equipmentProfile, undefined);
    assert.deepEqual(imported.weekdaySchedule, { 1: imported.days[0].id });
  });

  it('duplicates valid weekday pins onto fresh day IDs and resets the copied training record', () => {
    const original: WorkoutProgram = {
      ...SAMPLE_PROGRAM, experienceLevel: 'pro', equipmentProfile: 'full_gym',
      weekdaySchedule: { 1: 'day-1', 5: 'day-1', 6: 'missing-day' },
    };
    const copy = duplicateProgram(original);
    assert.equal(copy.name, `${original.name} (Copy)`);
    assert.equal(copy.status, 'paused');
    assert.notEqual(copy.days[0].id, original.days[0].id);
    assert.deepEqual(copy.weekdaySchedule, { 1: copy.days[0].id, 5: copy.days[0].id });
    assert.equal(copy.experienceLevel, original.experienceLevel);
    assert.equal(copy.equipmentProfile, original.equipmentProfile);
    const copiedExercise = copy.days[0].exercises[0];
    assert.deepEqual(copiedExercise.history, []);
    assert.equal(copiedExercise.sets[0].completed, false);
    assert.equal(copiedExercise.sets[0].coachTarget, undefined);
    assert.equal(original.days[0].exercises[0].sets[0].coachTarget?.feedback, 'helpful');
  });

  it('formats a readable plain-text program summary', () => {
    const text = formatProgramPlainText(SAMPLE_PROGRAM, 'kg');
    assert.ok(text.includes('Upper Lower Power (Strength)'));
    assert.ok(text.includes('Pull-Up'));
    assert.ok(text.includes('45s'));
  });
});
