import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getExerciseMetadata } from '../data/exercises';
import type { GymEquipmentProfile } from '../types';
import { findEquipmentMismatches, isExerciseCompatibleWithProfile } from './equipmentAdapter';
import { inferMovementPattern } from './exerciseTechnique';
import { evaluateExerciseJointRisk } from './jointGuard';
import { generateSmartProgram, type SmartProgramOptions } from './smartProgram';
import { estimateWorkoutDurationMinutes } from './workoutCoach';

const BASE: SmartProgramOptions = {
  goal: 'General Fitness', equipmentProfile: 'full_gym', experienceLevel: 'beginner',
  daysPerWeek: 3, minutes: 30, weightUnit: 'lbs',
};
const PROFILES: GymEquipmentProfile[] = ['full_gym', 'home_gym', 'dumbbells_only', 'calisthenics'];
const DAY_COUNTS = [1, 2, 3, 4, 5, 6] as const;

describe('generateSmartProgram', () => {
  it('marks fixed-bar lifts so the logger can flag them after a gym switch', () => {
    const { program } = generateSmartProgram({ ...BASE, equipmentProfile: 'calisthenics', daysPerWeek: 6 });
    assert.ok(program);
    const exercises = program.days.flatMap(day => day.exercises);
    const fixedBarLifts = exercises.filter(exercise => exercise.needsFixedBar);
    assert.deepEqual(new Set(fixedBarLifts.map(exercise => exercise.name)), new Set(['Inverted Row', 'Scapular Pull-Up']));
    assert.deepEqual(findEquipmentMismatches(exercises, 'dumbbells_only', []).map(item => item.exercise), fixedBarLifts);
    assert.deepEqual(findEquipmentMismatches(exercises, 'calisthenics', []), []);
  });

  it('marks timed prescriptions that contributed to the generated duration estimate', () => {
    const { program } = generateSmartProgram({ ...BASE, goal: 'Strength', daysPerWeek: 4, minutes: 15 });
    assert.ok(program);
    const exercises = program.days.flatMap(day => day.exercises);
    const plank = exercises.find(exercise => exercise.name === 'Plank');
    assert.equal(plank?.generatedTimedTarget, true);
    assert.equal(plank?.sets[0].duration, 20);
    assert.ok(exercises.filter(exercise => exercise.trackingMode !== 'timed').every(exercise => !exercise.generatedTimedTarget));
  });

  it('never assumes a pull-up bar for dumbbell or home rack setups and rotates the first lift', () => {
    for (const equipmentProfile of ['home_gym', 'dumbbells_only'] as const) {
      for (const experienceLevel of ['beginner', 'intermediate', 'pro'] as const) {
        const { program } = generateSmartProgram({ ...BASE, equipmentProfile, experienceLevel, minutes: 60 });
        assert.ok(program);
        const firstLifts = new Set(program.days.map(day => day.exercises[0].name));
        assert.equal(firstLifts.size, 3);
        for (const day of program.days) {
          for (const exercise of day.exercises) assert.doesNotMatch(exercise.name, /pull-up|inverted row/i);
        }
      }
    }
  });
  it('builds compatible, budgeted plans for every available frequency and equipment profile', () => {
    for (const equipmentProfile of PROFILES) {
      for (const daysPerWeek of DAY_COUNTS) {
        for (const minutes of [15, 45, 90] as const) {
          const result = generateSmartProgram({ ...BASE, equipmentProfile, daysPerWeek, minutes }, 123);
          assert.ok(result.program, `${equipmentProfile} · ${daysPerWeek} days · ${minutes} minutes`);
          const { program, estimatedMinutes } = result;
          assert.equal(program.status, 'paused');
          assert.equal(program.weightUnit, 'lbs');
          assert.equal(program.createdAt, 123);
          assert.equal(program.days.length, daysPerWeek);
          assert.deepEqual(new Set(Object.values(program.weekdaySchedule!)), new Set(program.days.map(({ id }) => id)));
          assert.equal(Object.keys(program.weekdaySchedule!).length, daysPerWeek);
          const names = new Set<string>();
          program.days.forEach((day, index) => {
            assert.equal(day.order, index);
            assert.deepEqual(estimatedMinutes[index], estimateWorkoutDurationMinutes(day));
            assert.ok(estimatedMinutes[index].max <= minutes);
            assert.ok(day.exercises.length > 0);
            for (const exercise of day.exercises) {
              names.add(exercise.name);
              assert.ok(getExerciseMetadata(exercise.name));
              assert.ok(isExerciseCompatibleWithProfile(exercise.name, equipmentProfile, exercise.equipment));
              if (equipmentProfile === 'dumbbells_only') {
                assert.ok(exercise.equipment === 'Dumbbell' || exercise.equipment === 'Bodyweight');
              }
              assert.ok(exercise.sets.length <= 2);
              assert.deepEqual(exercise.history, []);
              for (const set of exercise.sets) {
                assert.equal(set.completed, false);
                assert.equal(set.weight, 0);
                assert.equal(set.setType, 'working');
                if (exercise.trackingMode === 'timed') assert.ok((set.duration ?? 0) > 0);
                else assert.ok(set.reps > 0);
              }
            }
          });
          const patterns = [...names].map(inferMovementPattern);
          for (const expected of ['horizontal_press', 'horizontal_pull', 'squat', 'hinge'] as const) {
            assert.ok(patterns.includes(expected), `${equipmentProfile} · ${daysPerWeek} days · ${minutes} min lacks ${expected}`);
          }
        }
      }
    }
  });

  it('uses goals and experience to adjust the prescription and uses the longer budget for more work', () => {
    const plan = (changes: Partial<SmartProgramOptions>) => {
      const { program } = generateSmartProgram({ ...BASE, minutes: 60, ...changes });
      assert.ok(program);
      return program.days[0].exercises;
    };
    const strength = plan({ experienceLevel: 'pro', goal: 'Strength' });
    const muscle = plan({ experienceLevel: 'pro', goal: 'Muscle Building' });
    const endurance = plan({ experienceLevel: 'pro', goal: 'Fat Loss' });
    assert.equal(strength[0].equipment, 'Barbell');
    assert.ok(strength[0].sets[0].reps < muscle[0].sets[0].reps);
    assert.ok(strength[0].restTimerConfig > muscle[0].restTimerConfig);
    assert.ok(muscle[0].restTimerConfig > endurance[0].restTimerConfig);
    assert.ok(endurance[0].sets[0].reps > muscle[0].sets[0].reps);
    const countSets = (exercises: typeof strength) => exercises.reduce((count, exercise) => count + exercise.sets.length, 0);
    assert.ok(countSets(muscle) > countSets(plan({ goal: 'Muscle Building' })));
    assert.ok(countSets(muscle) > countSets(plan({ experienceLevel: 'pro', goal: 'Muscle Building', minutes: 15 })));
  });

  it('filters flagged exercises and reports gaps or unavailable split workouts', () => {
    const flaggedJoints = ['shoulder', 'lower_back', 'knee', 'elbow', 'wrist'] as const;
    const result = generateSmartProgram({ ...BASE, goal: 'Strength', experienceLevel: 'pro', flaggedJoints: [...flaggedJoints] });
    assert.ok(result.program);
    for (const day of result.program.days) {
      for (const exercise of day.exercises) {
        assert.equal(evaluateExerciseJointRisk(exercise.name, [...flaggedJoints], exercise.equipment), null);
        assert.doesNotMatch(exercise.name, /barbell.*bench|pike push-up/i);
      }
    }
    const limited = generateSmartProgram({ ...BASE, equipmentProfile: 'calisthenics', daysPerWeek: 3, flaggedJoints: ['knee'] });
    assert.ok(limited.program);
    assert.ok(limited.notes.some((note) => note.includes('knee-dominant')));

    const blocked = generateSmartProgram({ ...BASE, equipmentProfile: 'calisthenics', daysPerWeek: 6, flaggedJoints: ['wrist'] });
    assert.equal(blocked.program, null);
    assert.ok(blocked.notes.some((note) => note.includes('No push exercises')));
  });

  it('assigns fresh IDs to each program, day, exercise and set', () => {
    const collectIds = (options: SmartProgramOptions) => {
      const { program } = generateSmartProgram(options, 123);
      assert.ok(program);
      return [program.id, ...program.days.flatMap((day) => [day.id, ...day.exercises.flatMap(
        (exercise) => [exercise.id, ...exercise.sets.map(({ id }) => id)],
      )])];
    };
    const ids = [...collectIds(BASE), ...collectIds(BASE)];
    assert.equal(new Set(ids).size, ids.length);
  });
});
