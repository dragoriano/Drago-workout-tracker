import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ExerciseHistory, Set } from '../types';
import { isCoachFeedbackEligible, liftResponse, progressionProfile } from './progressionProfile.ts';

function set(weight: number, reps: number, overrides: Partial<Set> = {}): Set {
  return { id: 'set', weight, reps, completed: true, ...overrides };
}

function session(date: number, ...sets: Set[]): ExerciseHistory {
  return { sessionId: `session-${date}`, date, sets };
}

describe('progressionProfile', () => {
  it('requires three comparable sessions and ignores blank, invalid and special sets', () => {
    const history = [
      session(1, set(20, 8)),
      session(2, set(25, 8, { setType: 'warmup' }), set(30, 8, { setType: 'drop' }), set(35, 8, { setType: 'failure' })),
      session(3, set(25, 8, { completed: false }), set(0, 8), set(20, 0), set(NaN, 5)),
      session(4, set(20, 8, { setType: 'working' })),
    ];
    assert.equal(progressionProfile(history), null);
    assert.deepEqual(progressionProfile([...history, session(5, set(20, 8))]), {
      sessions: 3, successfulIncreases: 0, missedIncreases: 0, typicalStep: null,
      matched: 0, lowered: 0, raised: 0, recentLowered: 0, cleanAtLoad: 3,
    });
  });

  it('uses the most recent eight comparable sessions without mutating the input', () => {
    const history = [session(1, set(18, 8)), ...Array.from({ length: 8 }, (_, i) =>
      session(i + 2, set(20, 8), set(20, 8), set(35, 5)),
    )].reverse();
    const original = structuredClone(history);
    assert.deepEqual(progressionProfile(history), {
      sessions: 8, successfulIncreases: 0, missedIncreases: 0, typicalStep: null,
      matched: 0, lowered: 0, raised: 0, recentLowered: 0, cleanAtLoad: 8,
    });
    assert.deepEqual(history, original);
  });

  it('learns the median step only after two successful increases', () => {
    const history = [20, 22.5, 22.5, 25, 40].map((weight, i) => session(i, set(weight, 8)));
    assert.equal(progressionProfile(history.slice(0, 3))?.typicalStep, null);
    assert.equal(progressionProfile(history.slice(0, 4))?.typicalStep, 2.5);
    assert.equal(progressionProfile(history)?.typicalStep, 2.5);
    assert.equal(progressionProfile(history)?.successfulIncreases, 3);
  });

  it('treats a return to an established load after a lighter session as a hold', () => {
    const history = [20, 22, 15, 22, 22, 15, 22].map((weight, i) => session(i, set(weight, 8)));
    const profile = progressionProfile(history);
    assert.equal(profile?.successfulIncreases, 1);
    assert.equal(profile?.typicalStep, null);
    assert.equal(profile?.cleanAtLoad, 1);
  });

  it('establishes a new baseline after three clean lighter sessions', () => {
    const history = [24, 18, 18, 18, 20, 22].map((weight, i) => session(i, set(weight, 8)));
    const profile = progressionProfile(history);
    assert.equal(profile?.successfulIncreases, 2);
    assert.equal(profile?.typicalStep, 2);
  });

  it('keeps missed jumps unresolved through back-off sessions and clears them on a successful retry', () => {
    const history = [
      session(1, set(20, 8)),
      session(2, set(22, 7)),
      session(3, set(22, 8), set(22, 8, { completed: false })),
      session(4, set(18, 8)),
      session(5, set(20, 8)),
    ];
    const failed = progressionProfile(history);
    assert.equal(failed?.missedIncreases, 2);
    assert.equal(failed?.successfulIncreases, 0);
    assert.equal(failed?.cleanAtLoad, 1);
    const recovered = progressionProfile([...history, session(6, set(22, 8)), session(7, set(22, 8))]);
    assert.equal(recovered?.missedIncreases, 0);
    assert.equal(recovered?.successfulIncreases, 1);
    assert.equal(recovered?.cleanAtLoad, 2);
  });

  it('honors the original prescription and accepts a successful prescribed rep reset', () => {
    const target = { coachTarget: { weight: 22, reps: 6 } };
    const history = [session(1, set(20, 10)), session(2, set(20, 10)), session(3, set(22, 5, target))];
    assert.equal(progressionProfile(history)?.missedIncreases, 1);
    const reset = progressionProfile([...history, session(4, set(22, 6, target))]);
    assert.equal(reset?.successfulIncreases, 1);
    assert.equal(reset?.missedIncreases, 0);
    assert.equal(reset?.cleanAtLoad, 1);

    const missedPrescription = progressionProfile([
      session(1, set(20, 6)), session(2, set(20, 6)),
      session(3, set(22, 7, { coachTarget: { weight: 22, reps: 8 } })),
    ]);
    assert.equal(missedPrescription?.missedIncreases, 1);
  });

  it('counts directional load edits by session using completed sets and tolerates conversion noise', () => {
    const target = { coachTarget: { weight: 20, reps: 8 } };
    const history = [
      session(1, set(20.02, 8, target)),
      session(2, set(18, 8, target), set(18, 8, target)),
      session(3, set(22, 8, target)),
      session(4, set(20, 8, target), set(18, 8, { ...target, completed: false })),
      session(5, set(20, 8, target), set(18, 8, target)),
      session(6, set(18, 8, target), set(22, 8, target)),
    ];
    const result = progressionProfile(history);
    assert.equal(result?.matched, 2);
    assert.equal(result?.lowered, 2);
    assert.equal(result?.raised, 1);
    assert.equal(result?.recentLowered, 1);

    const unchangedLoad = progressionProfile([session(1, set(20, 8)), session(2, set(20.02, 8)), session(3, set(20, 8))]);
    assert.equal(unchangedLoad?.cleanAtLoad, 3);
    assert.equal(unchangedLoad?.successfulIncreases, 0);
  });

  it('detects stable working performance across four comparable exposures', () => {
    const start = 1_767_225_600_000;
    const day = 86_400_000;
    const history = Array.from({ length: 4 }, (_, i) =>
      session(start + 4 * day * i, set(60, 8, { rpe: 8 }), set(60, 8, { rpe: 8 })),
    );
    assert.deepEqual(progressionProfile(history)?.plateau, { sessions: 4, weight: 60 });
    assert.equal(progressionProfile(history.slice(1))?.plateau, undefined);

    for (const changed of [
      [set(60, 9), set(60, 8)],
      [set(60, 8, { rpe: 7.5 }), set(60, 8, { rpe: 7.5 })],
      [set(60, 8), set(60, 8), set(60, 8)],
      [set(65, 8), set(60, 8)],
      [set(60, 8), set(60, 8, { completed: false })],
      [set(60, 8, { coachTarget: { weight: 65, reps: 8 } }), set(60, 8)],
    ]) {
      assert.equal(progressionProfile([...history.slice(0, 3), session(start + 12 * day, ...changed)])?.plateau, undefined);
    }
    assert.equal(progressionProfile([...history.slice(0, 3), session(start + 30 * day, ...history[3].sets)])?.plateau, undefined);
    assert.equal(progressionProfile(history.map((entry, i) => session(start + day * i, ...entry.sets)))?.plateau, undefined);
  });
});

describe('liftResponse', () => {
  it('uses one valid rating per exposure and resolves it against the next recorded target', () => {
    const tooHard = { weight: 25, reps: 8, feedback: 'too_hard' } as const;
    const tooEasy = { weight: 25, reps: 8, feedback: 'too_easy' } as const;
    const voted = set(25, 8, { coachTarget: tooHard });
    const ignored = [
      set(25, 8, { coachTarget: tooEasy, completed: false }),
      set(25, 8, { coachTarget: tooEasy, setType: 'warmup' }),
      set(25, 8, { coachTarget: tooEasy, setType: 'failure' }),
      set(25, 8, { coachTarget: tooEasy, setType: 'drop' }),
      set(25, 7.5, { coachTarget: tooEasy }),
      set(25, 8, { coachTarget: { ...tooEasy, weight: NaN } }),
    ];
    assert.equal(isCoachFeedbackEligible(voted), true);
    assert.ok(ignored.every((value) => !isCoachFeedbackEligible(value)));
    const rated = session(1, voted, voted, voted, ...ignored);
    assert.equal(liftResponse([rated]).latestFeedback, 'too_hard');
    assert.equal(liftResponse([session(1, voted, voted, set(25, 8, { coachTarget: tooEasy }))]).latestFeedback, undefined);
    const nextTarget = { weight: 25, reps: 7 };
    const next = session(2, set(25.02, 7, { coachTarget: nextTarget }));
    assert.deepEqual(liftResponse([rated, next]), {
      latestFeedback: undefined,
      latestOutcome: 'met',
      priorOutcome: { feedback: 'too_hard', outcome: 'met' },
    });
    assert.equal(liftResponse([rated, session(2, set(25, 6, { coachTarget: nextTarget }))]).priorOutcome?.outcome, 'short');
    assert.equal(liftResponse([rated, session(2, set(25, 8, { coachTarget: nextTarget }))]).priorOutcome?.outcome, 'exceeded');
    assert.equal(liftResponse([rated, next, session(3, ...next.sets)]).priorOutcome, undefined);
  });

  it('requires feedback to predate the next workout, including when its start time is known', () => {
    const rated = (feedbackAt: number) => session(100, set(60, 8, {
      coachTarget: { weight: 60, reps: 8, feedback: 'too_hard', feedbackAt },
    }));
    const next = session(200, set(60, 8, { coachTarget: { weight: 60, reps: 8 } }));
    const startedEarlier = { ...next, startedAt: 150 };
    assert.equal(liftResponse([rated(250), next]).priorOutcome, undefined);
    assert.equal(liftResponse([rated(175), startedEarlier]).priorOutcome, undefined);
    assert.equal(liftResponse([rated(125), startedEarlier]).priorOutcome?.outcome, 'met');
  });

  it('skips untouched lifts and carries the vote to the next logged working exposure', () => {
    const target = { weight: 60, reps: 8 };
    const rated = session(100, set(60, 8, { coachTarget: { ...target, feedback: 'too_easy' } }));
    const skipped = session(150, set(60, 8, { completed: false, coachTarget: target }));
    const next = session(200, set(60, 8, { coachTarget: target }));
    assert.deepEqual(liftResponse([rated, skipped]), {
      latestFeedback: 'too_easy', latestOutcome: 'met', priorOutcome: undefined,
    });
    assert.equal(liftResponse([rated, skipped, next]).priorOutcome?.outcome, 'met');
    assert.equal(liftResponse([rated, session(150, ...skipped.sets, ...next.sets)]).priorOutcome?.outcome, 'short');
  });

  it('uses the same physical load tolerance in kilograms and pounds', () => {
    const kg = { ...session(1, set(100.02, 8, { coachTarget: { weight: 100, reps: 8 } })), weightUnit: 'kg' } as const;
    const lbs = { ...session(1, set(220.51, 8, { coachTarget: { weight: 220.46, reps: 8 } })), weightUnit: 'lbs' } as const;
    assert.equal(liftResponse([kg]).latestOutcome, 'met');
    assert.equal(liftResponse([lbs]).latestOutcome, 'met');
  });
});
