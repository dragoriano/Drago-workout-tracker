import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AppSettings, Exercise, GymProfile } from '../types';
import {
  buildDumbbellWeights,
  buildStackWeights,
  classifyExerciseLoadSource,
  createDefaultGyms,
  findUnsnappedExercisesForGym,
  getGymLoadMax,
  snapWeightToGym,
  stepWeightInGym,
  syncSettingsWithGyms,
} from './gymInventory';

const BASE_GYM: GymProfile = {
  id: 'g-main',
  name: 'Main Gym',
  equipmentPreset: 'full_gym',
  barbellWeight: 20,
  availablePlates: [25, 20, 15, 10, 5, 2.5, 1.25],
  dumbbellRange: { min: 1, max: 50, step: 2, splitBelow: 10, lightStep: 1 },
  cableRange: { min: 2.5, max: 80, step: 2.5, addOnStep: 1.25 },
  machineRange: { min: 5, max: 120, step: 5, addOnStep: 0 },
};

const HOTEL_GYM: GymProfile = {
  id: 'g-hotel',
  name: 'Hotel',
  equipmentPreset: 'dumbbells_only',
  barbellWeight: 20,
  availablePlates: [20, 10, 5, 2.5],
  dumbbellRange: { min: 2, max: 24, step: 2 },
  cableRange: { min: 2.5, max: 50, step: 2.5, addOnStep: 0 },
  machineRange: { min: 5, max: 80, step: 5, addOnStep: 0 },
};

const BASE_SETTINGS: AppSettings = {
  theme: 'dark',
  themeColor: 'emerald',
  smartSuggestions: true,
  overloadWarnings: true,
  autoDeload: true,
  soundEnabled: true,
  voiceCountdownEnabled: false,
  syncEnabled: false,
  weightUnit: 'kg',
  barbellWeight: 20,
  availablePlates: [25, 20, 15, 10, 5, 2.5, 1.25],
  gymEquipmentProfile: 'full_gym',
};

describe('classifyExerciseLoadSource', () => {
  it('classifies plate-loaded machines separately from pin machines and barbells', () => {
    assert.equal(classifyExerciseLoadSource('Leg Press'), 'plate_loaded_machine');
    assert.equal(classifyExerciseLoadSource('Hack Squat Machine'), 'plate_loaded_machine');
    assert.equal(classifyExerciseLoadSource('Smith Machine Incline Press'), 'plate_loaded_machine');
    assert.equal(classifyExerciseLoadSource('Pendulum Squat'), 'plate_loaded_machine');
    assert.equal(classifyExerciseLoadSource('T-Bar Row'), 'plate_loaded_machine');

    assert.equal(classifyExerciseLoadSource('Cable Lateral Raise'), 'cable');
    assert.equal(classifyExerciseLoadSource('Lat Pulldown'), 'cable');
    assert.equal(classifyExerciseLoadSource('Leg Extension'), 'pin_machine');
    assert.equal(classifyExerciseLoadSource('Pec Deck Fly'), 'pin_machine');
    assert.equal(classifyExerciseLoadSource('Dumbbell Bench Press'), 'dumbbell');
    assert.equal(classifyExerciseLoadSource('Barbell Back Squat'), 'barbell');
  });

  it('honors explicit equipment over misleading exercise names', () => {
    assert.equal(classifyExerciseLoadSource('Bench Press', 'Bodyweight'), 'bodyweight');
    assert.equal(classifyExerciseLoadSource('Belt Squat', 'Cable'), 'cable');
    assert.equal(classifyExerciseLoadSource('Hack Squat', 'Machine'), 'plate_loaded_machine');
    assert.equal(classifyExerciseLoadSource('Dumbbell-Style Curl', 'Machine'), 'pin_machine');
  });
});

describe('buildDumbbellWeights & buildStackWeights', () => {
  it('builds commercial split dumbbell rack (1-10 by 1, then 12+ by 2)', () => {
    const weights = buildDumbbellWeights(BASE_GYM.dumbbellRange);
    assert.deepEqual(weights.slice(0, 13), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16]);
    assert.equal(weights[weights.length - 1], 50);
  });

  it('includes magnetic add-on weights on cable stack including top add-on', () => {
    const weights = buildStackWeights({ min: 5, max: 20, step: 5, addOnStep: 2.5 });
    assert.deepEqual(weights, [5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5]);
  });

  it('handles invalid zero/negative step and oversized addOnStep safely', () => {
    const db = buildDumbbellWeights({ min: 5, max: 20, step: 0 });
    assert.ok(db.length > 0);
    const stack = buildStackWeights({ min: 5, max: 15, step: 5, addOnStep: 10 });
    assert.deepEqual(stack, [5, 10, 15]);
  });
});

describe('snapWeightToGym', () => {
  it('snaps barbell, dumbbell, cable, pin machine, and plate-loaded machines accurately', () => {
    // Barbell 20 + 2*1.25 step
    assert.equal(snapWeightToGym(61.5, 'Barbell Bench Press', BASE_GYM, 'kg').weight, 62.5);

    // Plate-loaded machine NOT clamped to 120 kg pin-stack max and no 20 kg bar floor
    const legPress = snapWeightToGym(181, 'Leg Press', BASE_GYM, 'kg');
    assert.equal(legPress.source, 'plate_loaded_machine');
    assert.equal(legPress.weight, 180);
    assert.equal(legPress.hitCeiling, false);

    // Pin machine with 5 kg steps, no add-on
    assert.equal(snapWeightToGym(33, 'Leg Extension', BASE_GYM, 'kg').weight, 35);
    assert.equal(snapWeightToGym(33, 'Leg Extension', BASE_GYM, 'kg', { direction: 'down' }).weight, 30);

    // Cable with 1.25 kg add-on
    assert.equal(snapWeightToGym(11.1, 'Cable Tricep Pushdown', BASE_GYM, 'kg').weight, 11.25);

    // Hotel dumbbell ceiling detection
    const dbCeil = snapWeightToGym(26, 'Dumbbell Bench Press', HOTEL_GYM, 'kg', { direction: 'up' });
    assert.equal(dbCeil.weight, 24);
    assert.equal(dbCeil.hitCeiling, true);
    assert.equal(dbCeil.maxWeight, 24);
  });

  it('snaps to actual plate combinations with the correct base and direction', () => {
    const gym = { ...BASE_GYM, barbellWeight: 15, availablePlates: [15, 10] };
    assert.equal(snapWeightToGym(13, 'Bench Press', gym, 'kg').weight, 15);
    assert.equal(snapWeightToGym(13, 'Bench Press', gym, 'kg').hitFloor, true);
    assert.equal(snapWeightToGym(55, 'Bench Press', gym, 'kg').exact, true);
    assert.equal(snapWeightToGym(25, 'Bench Press', gym, 'kg').weight, 35);
    assert.equal(snapWeightToGym(25, 'Bench Press', gym, 'kg', { direction: 'down' }).weight, 15);
    assert.equal(snapWeightToGym(24, 'Leg Press', gym, 'kg').weight, 20);
    assert.equal(snapWeightToGym(24, 'Leg Press', gym, 'kg', { direction: 'up' }).weight, 30);
  });
});

describe('stepWeightInGym', () => {
  it('steps across commercial DB split threshold, cable add-ons, and barbell plates', () => {
    assert.equal(stepWeightInGym(10, 1, 'Dumbbell Curl', BASE_GYM, 'kg'), 12);
    assert.equal(stepWeightInGym(10, -1, 'Dumbbell Curl', BASE_GYM, 'kg'), 9);
    assert.equal(stepWeightInGym(0, 1, 'Dumbbell Curl', HOTEL_GYM, 'kg'), 2);
    assert.equal(stepWeightInGym(2, -1, 'Dumbbell Curl', HOTEL_GYM, 'kg'), 0);
    assert.equal(stepWeightInGym(24, 1, 'Dumbbell Curl', HOTEL_GYM, 'kg'), 24);

    assert.equal(stepWeightInGym(10, 1, 'Cable Fly', BASE_GYM, 'kg'), 11.25);
    assert.equal(stepWeightInGym(11.25, 1, 'Cable Fly', BASE_GYM, 'kg'), 12.5);

    assert.equal(stepWeightInGym(60, 1, 'Barbell Bench Press', BASE_GYM, 'kg'), 62.5);
    assert.equal(stepWeightInGym(60, -1, 'Barbell Bench Press', BASE_GYM, 'kg'), 57.5);
  });

  it('steps from zero to the empty bar, then moves by achievable plate pairs', () => {
    const gym = { ...BASE_GYM, barbellWeight: 15, availablePlates: [5] };
    const step = (weight: number, direction: 1 | -1) => stepWeightInGym(weight, direction, 'Back Squat', gym, 'kg');
    assert.deepEqual([step(0, 1), step(15, 1), step(25, 1)], [15, 25, 35]);
    assert.deepEqual([step(35, -1), step(25, -1), step(15, -1)], [25, 15, 0]);
    assert.deepEqual([step(23, -1), step(23, 1)], [15, 25]);
    const machine = { ...gym, availablePlates: [15, 10] };
    assert.equal(stepWeightInGym(0, 1, 'Leg Press', machine, 'kg'), 20);
    assert.equal(stepWeightInGym(20, 1, 'Leg Press', machine, 'kg'), 30);
    assert.equal(stepWeightInGym(20, -1, 'Leg Press', machine, 'kg'), 0);
  });

  it('can snap and step across fine racks and stacks beyond the preview limit', () => {
    const gym = {
      ...BASE_GYM,
      dumbbellRange: { min: 1, max: 70, step: 0.1 },
      cableRange: { min: 1, max: 70, step: 0.1, addOnStep: 0.025 },
    };
    assert.equal(getGymLoadMax('Dumbbell Curl', gym), 70);
    assert.equal(getGymLoadMax('Cable Fly', gym), 70.025);
    assert.equal(snapWeightToGym(60.27, 'Dumbbell Curl', gym, 'kg').weight, 60.3);
    assert.equal(stepWeightInGym(60.3, 1, 'Dumbbell Curl', gym, 'kg'), 60.4);
    assert.equal(snapWeightToGym(60.27, 'Cable Fly', gym, 'kg').weight, 60.3);
    assert.equal(stepWeightInGym(60.3, -1, 'Cable Fly', gym, 'kg'), 60.225);
    assert.equal(stepWeightInGym(60.3, 1, 'Cable Fly', gym, 'kg'), 60.325);
  });
});

describe('syncSettingsWithGyms & findUnsnappedExercisesForGym', () => {
  it('seeds gyms from legacy settings and keeps active gym mirrored to top-level fields', () => {
    const legacy: AppSettings = {
      ...BASE_SETTINGS,
      gymEquipmentProfile: 'home_gym',
      barbellWeight: 15,
      availablePlates: [20, 10, 5, 2.5],
    };
    const migrated = syncSettingsWithGyms(legacy, {});
    assert.ok(migrated.gyms && migrated.gyms.length >= 3);
    assert.equal(migrated.activeGymId, 'gym-home');
    assert.equal(migrated.barbellWeight, 15);
    assert.deepEqual(migrated.availablePlates, [20, 10, 5, 2.5]);

    // Switching to imperial resets gym hardware defaults cleanly while preserving gym IDs
    const lbs = syncSettingsWithGyms(migrated, { weightUnit: 'lbs' });
    assert.equal(lbs.weightUnit, 'lbs');
    assert.equal(lbs.barbellWeight, 45);
    assert.equal(lbs.gyms?.find((g) => g.id === 'gym-home')?.dumbbellRange.max, 50);

    // Direct barbellWeight update mirrors into active gym
    const updatedBar = syncSettingsWithGyms(lbs, { barbellWeight: 35 });
    assert.equal(updatedBar.gyms?.find((g) => g.id === updatedBar.activeGymId)?.barbellWeight, 35);
  });

  it('counts uncompleted working sets that differ from the active gym weights', () => {
    const exercises: Exercise[] = [
      {
        id: 'ex1',
        name: 'Dumbbell Bench Press',
        notes: '',
        restTimerConfig: 90,
        lastUpdated: 0,
        history: [],
        sets: [
          { id: 's1', weight: 30, reps: 8, completed: false },
          { id: 's2', weight: 20, reps: 8, completed: false },
          { id: 's3', weight: 30, reps: 8, completed: true },
        ],
      },
    ];
    const summary = findUnsnappedExercisesForGym(exercises, HOTEL_GYM, 'kg');
    assert.deepEqual(summary, { exerciseCount: 1, setCount: 1 });
  });

  it('restores each gym’s custom hardware across unit switches and profile edits', () => {
    const kgGym = { ...BASE_GYM, barbellWeight: 15, availablePlates: [15, 5] };
    const start = { ...BASE_SETTINGS, gyms: [kgGym, HOTEL_GYM], activeGymId: HOTEL_GYM.id };
    const lbs = syncSettingsWithGyms(start, { weightUnit: 'lbs' });
    assert.equal(lbs.activeGymId, HOTEL_GYM.id);
    assert.equal(lbs.barbellWeight, 45);

    const lbsGym: GymProfile = {
      id: kgGym.id,
      name: 'Garage',
      equipmentPreset: kgGym.equipmentPreset,
      barbellWeight: 35,
      availablePlates: [25, 5],
      dumbbellRange: { min: 5, max: 60, step: 5 },
      cableRange: { min: 10, max: 90, step: 10, addOnStep: 0 },
      machineRange: { min: 20, max: 180, step: 20, addOnStep: 5 },
    };
    const edited = syncSettingsWithGyms(lbs, { gyms: [lbsGym, lbs.gyms![1]], activeGymId: lbsGym.id });
    const kgRestored = syncSettingsWithGyms(edited, { weightUnit: 'kg' });
    assert.equal(kgRestored.activeGymId, kgGym.id);
    assert.equal(kgRestored.gyms![0].name, 'Garage');
    assert.equal(kgRestored.barbellWeight, kgGym.barbellWeight);
    assert.deepEqual(kgRestored.availablePlates, kgGym.availablePlates);
    assert.deepEqual(kgRestored.gyms![1].dumbbellRange, HOTEL_GYM.dumbbellRange);
    assert.deepEqual(kgRestored.gyms![0].hardwareByUnit?.kg, {
      barbellWeight: kgGym.barbellWeight,
      availablePlates: kgGym.availablePlates,
      dumbbellRange: kgGym.dumbbellRange,
      cableRange: kgGym.cableRange,
      machineRange: kgGym.machineRange,
    });

    const lbsRestored = syncSettingsWithGyms(kgRestored, { weightUnit: 'lbs' });
    const { hardwareByUnit, ...restoredHardware } = lbsRestored.gyms![0];
    assert.ok(hardwareByUnit?.kg);
    assert.deepEqual(restoredHardware, lbsGym);
  });

  it('creates default starter gyms for both kg and lbs', () => {
    const kg = createDefaultGyms('kg');
    const lbs = createDefaultGyms('lbs');
    assert.equal(kg.length, 3);
    assert.equal(lbs.length, 3);
    assert.equal(kg[0].dumbbellRange.splitBelow, 10);
    assert.equal(lbs[0].dumbbellRange.max, 100);
  });
});
