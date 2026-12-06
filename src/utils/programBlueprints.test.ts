import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  adaptExerciseNameForEquipment,
  buildProgramFromBlueprint,
  CURATED_BLUEPRINTS,
  scaleSetsForExperience,
} from './programBlueprints.ts';
import { generateWorkoutDays } from './workoutGenerator.ts';

describe('programBlueprints & experience/equipment calibration', () => {
  it('scales sets distinctly for beginner, intermediate, and pro', () => {
    assert.equal(scaleSetsForExperience(4, 'beginner'), 3);
    assert.equal(scaleSetsForExperience(3, 'beginner'), 2);
    assert.equal(scaleSetsForExperience(4, 'intermediate'), 4);
    assert.equal(scaleSetsForExperience(4, 'pro'), 5);
  });

  it('adapts barbell/cable/machine lifts cleanly for dumbbells_only and calisthenics', () => {
    assert.equal(
      adaptExerciseNameForEquipment('Barbell Flat Standard Bench Press', 'dumbbells_only'),
      'Dumbbell Flat Standard Bench Press',
    );
    assert.equal(
      adaptExerciseNameForEquipment('Cable Tricep Pushdown', 'dumbbells_only'),
      'Dumbbell Overhead Tricep Extension',
    );
    assert.equal(
      adaptExerciseNameForEquipment('Barbell Flat Standard Bench Press', 'calisthenics'),
      'Push-Up',
    );
    assert.equal(
      adaptExerciseNameForEquipment('Weighted Chest Dips', 'calisthenics'),
      'Weighted Dips',
    );
  });

  it('builds valid curated blueprints including Weighted Calisthenics & 5/3/1 with mesocycle config', () => {
    assert.equal(CURATED_BLUEPRINTS.length, 8);
    const prog = buildProgramFromBlueprint('bp-531', {
      experienceLevel: 'pro',
      equipmentProfile: 'dumbbells_only',
    });
    assert.equal(prog.experienceLevel, 'pro');
    assert.equal(prog.equipmentProfile, 'dumbbells_only');
    assert.equal(prog.days.length, 4);
    assert.ok(prog.mesocycle);
    assert.equal(prog.days[0].exercises[0].sets.length, 5); // 4 base * 1.25 -> 5
    // Barbell OHP should adapt to Dumbbell Overhead Press under dumbbells_only
    assert.equal(prog.days[0].exercises[0].name, 'Dumbbell Overhead Press');
  });

  it('keeps generateWorkoutDays backwards compatible while supporting experience & equipment options', () => {
    const legacy = generateWorkoutDays('Strength', 'Upper/Lower', 4);
    assert.equal(legacy.length, 4);

    const begDumbbell = generateWorkoutDays('Muscle Building', 'Push/Pull/Legs (PPL)', 3, {
      experienceLevel: 'beginner',
      equipmentProfile: 'dumbbells_only',
    });
    assert.equal(begDumbbell.length, 3);
    for (const d of begDumbbell) {
      for (const ex of d.exercises) {
        assert.ok(ex.sets.length <= 3, `Expected beginner set count <= 3, got ${ex.sets.length}`);
        assert.ok(
          !/barbell|cable|machine/i.test(ex.name),
          `Expected non-barbell/cable/machine exercise for dumbbells_only, got ${ex.name}`,
        );
      }
    }
  });
});
