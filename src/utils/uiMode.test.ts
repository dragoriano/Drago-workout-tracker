import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getUiVisibility, resolveUiMode, UI_MODE_META } from './uiMode.ts';

describe('uiMode visibility helper', () => {
  it('defaults to pro mode when settings are null, undefined, or omit uiMode', () => {
    assert.equal(resolveUiMode(null), 'pro');
    assert.equal(resolveUiMode(undefined), 'pro');
    assert.equal(resolveUiMode({}), 'pro');
  });

  it('honors explicit beginner and pro settings', () => {
    assert.equal(resolveUiMode({ uiMode: 'beginner' }), 'beginner');
    assert.equal(resolveUiMode({ uiMode: 'pro' }), 'pro');
  });

  it('disables all advanced flags in beginner UI mode', () => {
    const vis = getUiVisibility({ uiMode: 'beginner' });
    assert.equal(vis.mode, 'beginner');
    assert.equal(vis.isBeginner, true);
    assert.equal(vis.isPro, false);

    const advancedKeys = Object.keys(vis).filter(
      (k) => k !== 'mode' && k !== 'isBeginner' && k !== 'isPro',
    ) as Array<keyof typeof vis>;

    assert.ok(advancedKeys.length > 0);
    for (const key of advancedKeys) {
      assert.equal(vis[key], false, `Expected ${String(key)} to be false in beginner UI`);
    }
  });

  it('enables all advanced flags in pro UI mode', () => {
    const vis = getUiVisibility({ uiMode: 'pro' });
    assert.equal(vis.mode, 'pro');
    assert.equal(vis.isBeginner, false);
    assert.equal(vis.isPro, true);

    const advancedKeys = Object.keys(vis).filter(
      (k) => k !== 'mode' && k !== 'isBeginner' && k !== 'isPro',
    ) as Array<keyof typeof vis>;

    assert.ok(advancedKeys.length > 0);
    for (const key of advancedKeys) {
      assert.equal(vis[key], true, `Expected ${String(key)} to be true in pro UI`);
    }
  });

  it('defines complete metadata for both beginner and pro UI modes', () => {
    const ids = UI_MODE_META.map((m) => m.id);
    assert.deepEqual(ids, ['beginner', 'pro']);
    for (const meta of UI_MODE_META) {
      assert.ok(meta.label.trim().length > 0);
      assert.ok(meta.tagline.trim().length > 0);
      assert.ok(meta.description.trim().length > 0);
    }
  });
});
