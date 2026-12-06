import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCapsuleRefractionSample,
  supportsChromiumSvgBackdropFilter,
} from './liquidGlassLens.ts';

describe('liquidGlassLens refraction utilities', () => {
  it('returns neutral displacement in the flat capsule center', () => {
    const center = computeCapsuleRefractionSample(0.5, 0.5, 3.2, 0.24);
    assert.deepEqual(center, { r: 128, g: 128 });
  });

  it('produces symmetric vertical inward refraction at top and bottom rims', () => {
    const top = computeCapsuleRefractionSample(0.5, 0.03, 3.2, 0.24);
    const bottom = computeCapsuleRefractionSample(0.5, 0.97, 3.2, 0.24);

    assert.equal(top.r, 128);
    assert.equal(bottom.r, 128);
    assert.ok(top.g > 180, `Expected strong inward top refraction, got ${top.g}`);
    assert.ok(bottom.g < 76, `Expected strong inward bottom refraction, got ${bottom.g}`);
    assert.equal(Math.abs(top.g - 128), Math.abs(bottom.g - 128));
  });

  it('produces symmetric horizontal inward refraction at left and right curved caps', () => {
    const left = computeCapsuleRefractionSample(0.02, 0.5, 3.2, 0.24);
    const right = computeCapsuleRefractionSample(0.98, 0.5, 3.2, 0.24);

    assert.equal(left.g, 128);
    assert.equal(right.g, 128);
    assert.ok(left.r > 180, `Expected strong inward left refraction, got ${left.r}`);
    assert.ok(right.r < 76, `Expected strong inward right refraction, got ${right.r}`);
    assert.equal(Math.abs(left.r - 128), Math.abs(right.r - 128));
  });

  it('always keeps RG channel outputs clamped within [0, 255]', () => {
    for (let u = 0; u <= 1; u += 0.1) {
      for (let v = 0; v <= 1; v += 0.1) {
        const s = computeCapsuleRefractionSample(u, v, 3.2, 0.25);
        assert.ok(s.r >= 0 && s.r <= 255 && Number.isInteger(s.r));
        assert.ok(s.g >= 0 && s.g <= 255 && Number.isInteger(s.g));
      }
    }
  });

  it('enables SVG backdrop-filter only for Chromium/Android WebView without reduced motion', () => {
    assert.equal(
      supportsChromiumSvgBackdropFilter(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        false,
      ),
      true,
    );
    assert.equal(
      supportsChromiumSvgBackdropFilter(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        false,
      ),
      false,
    );
    assert.equal(
      supportsChromiumSvgBackdropFilter(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0',
        false,
      ),
      false,
    );
    assert.equal(
      supportsChromiumSvgBackdropFilter(
        'Mozilla/5.0 Chrome/126.0.0.0 Safari/537.36',
        true,
      ),
      false,
    );
  });
});
