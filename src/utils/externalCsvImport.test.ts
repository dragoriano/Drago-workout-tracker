import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsvRows, parseExternalWorkoutCsv } from './externalCsvImport.ts';

describe('externalCsvImport', () => {
  it('parses RFC-4180 CSV rows with quoted commas and escaped quotes', () => {
    const rows = parseCsvRows(
      'Workout Name,Exercise Name,Notes\n"Push, Heavy","Bench Press (""Paused"")","Felt ""strong"", easy"',
    );
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[1], ['Push, Heavy', 'Bench Press ("Paused")', 'Felt "strong", easy']);
  });

  it('imports Strong CSV exports cleanly and skips duplicate sessions', () => {
    const strongCsv = [
      'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
      '2026-11-10 09:00:00,"Upper Body",1h 10m,"Barbell Bench Press",W,40,8,0,0,,,',
      '2026-11-10 09:00:00,"Upper Body",1h 10m,"Barbell Bench Press",1,80,8,0,0,,,8.5',
      '2026-11-10 09:00:00,"Upper Body",1h 10m,"Barbell Bench Press",2,80,8,0,0,,,9',
    ].join('\n');

    const firstPass = parseExternalWorkoutCsv(strongCsv, [], 'kg');
    assert.equal(firstPass.format, 'strong');
    assert.equal(firstPass.sessions.length, 1);
    assert.equal(firstPass.sessions[0].workoutName, 'Upper Body');
    assert.equal(firstPass.sessions[0].duration, 4200);
    assert.equal(firstPass.sessions[0].totalVolume, 1280); // warmups excluded
    assert.equal(firstPass.totalSets, 3);

    const secondPass = parseExternalWorkoutCsv(strongCsv, firstPass.sessions, 'kg');
    assert.equal(secondPass.sessions.length, 0);
    assert.equal(secondPass.skippedDuplicates, 1);
  });

  it('imports Hevy CSV exports converting lbs to kg when requested', () => {
    const hevyCsv = [
      'title,start_time,end_time,exercise_title,set_type,weight_lbs,reps,rpe',
      '"Leg Day",2026-11-12T10:00:00Z,2026-11-12T10:45:00Z,"Trap Bar Deadlift",normal,220,5,8',
    ].join('\n');

    const res = parseExternalWorkoutCsv(hevyCsv, [], 'kg');
    assert.equal(res.format, 'hevy');
    assert.equal(res.sessions.length, 1);
    assert.equal(res.sessions[0].duration, 2700);
    assert.equal(res.sessions[0].exercisesSnapshot[0].sets[0].weight, 100);
  });
});
