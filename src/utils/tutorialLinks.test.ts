import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getExerciseTutorialUrl, getWarmupTutorialUrl } from './tutorialLinks.ts';

describe('tutorialLinks', () => {
  it('formats exercise tutorial URL with trimmed encoding', () => {
    assert.equal(
      getExerciseTutorialUrl('  Barbell Bench Press  '),
      'https://www.youtube.com/results?search_query=how+to+do+Barbell%20Bench%20Press+exercise',
    );
  });

  it('formats warm-up drill tutorial URL handling slashes and apostrophes', () => {
    assert.equal(
      getWarmupTutorialUrl('90/90 Hip Switches'),
      'https://www.youtube.com/results?search_query=how+to+do+90%2F90%20Hip%20Switches+mobility+warmup',
    );
    assert.equal(
      getWarmupTutorialUrl("World's Greatest Stretch"),
      "https://www.youtube.com/results?search_query=how+to+do+World's%20Greatest%20Stretch+mobility+warmup",
    );
  });

  it('falls back cleanly when given an empty name', () => {
    assert.equal(
      getExerciseTutorialUrl('   '),
      'https://www.youtube.com/results?search_query=how+to+do+exercise+exercise',
    );
    assert.equal(
      getWarmupTutorialUrl(''),
      'https://www.youtube.com/results?search_query=how+to+do+mobility%20warm%20up+mobility+warmup',
    );
  });
});
