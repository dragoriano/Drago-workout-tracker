import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthlyReportData, renderMonthlyReportHtml } from './monthlyReport.ts';
import type { WorkoutSession } from '../types/index.ts';

describe('monthlyReport', () => {
  it('aggregates 30-day workouts, volume, cardio, hydration & bodyweight while ignoring older logs', () => {
    const now = Date.UTC(2026, 11, 6, 12, 0, 0);
    const sessions: WorkoutSession[] = [
      {
        id: 'recent',
        programId: 'p1',
        dayId: 'd1',
        workoutName: 'Squat <Heavy>',
        date: now - 3 * 86_400_000,
        duration: 3600,
        totalVolume: 5000,
        PRs: [{ exerciseId: 'e1', exerciseName: 'Back Squat <Test>', previousValue: 130, value: 140, type: '1rm' }],
        exercisesSnapshot: [
          {
            id: 'e1',
            name: 'Back Squat <Test>',
            muscleGroup: ['Quads'],
            primaryMuscle: 'Quads',
            secondaryMuscles: [],
            notes: '',
            restTimerConfig: 120,
            lastUpdated: now,
            history: [],
            sets: [{ id: 's1', weight: 120, reps: 5, completed: true }],
          },
        ],
      },
      {
        id: 'stale',
        programId: 'p1',
        dayId: 'd1',
        date: now - 45 * 86_400_000,
        duration: 2000,
        totalVolume: 9000,
        PRs: [],
        exercisesSnapshot: [],
      },
    ];

    const report = buildMonthlyReportData({
      sessions,
      cardioLogs: [
        { id: 'c1', date: now - 86_400_000, activity: 'hiit', durationMinutes: 25, caloriesBurned: 240, intensity: 'hiit' },
      ],
      dailyFuelLogs: [
        { dateKey: '2026-12-05', date: now - 86_400_000, waterMl: 3200, proteinGrams: 160, calories: 2400, creatineTaken: true, updatedAt: now },
      ],
      measurements: [{ id: 'm1', date: now, type: 'weight', value: 78, unit: 'kg' }],
      now,
      days: 30,
    });

    assert.equal(report.workoutsCount, 1);
    assert.equal(report.totalVolume, 5000);
    assert.equal(report.prsCount, 1);
    assert.equal(report.cardioMinutes, 25);
    assert.equal(report.hydrationDaysHit, 1);
    assert.equal(report.creatineDaysTaken, 1);

    const html = renderMonthlyReportHtml(report, 'kg');
    assert.ok(html.includes('Back Squat &lt;Test&gt;'));
    assert.ok(!html.includes('<Test>'));
  });
});
