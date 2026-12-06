export interface CapsuleRefractionSample {
  r: number;
  g: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Computes a neutral-128 RG displacement sample for a rounded capsule lens.
 * Uses inward-pointing normals in the bezel band so `<feDisplacementMap>`
 * refracts interior bokeh toward the rim without sampling outside boundaries.
 */
export function computeCapsuleRefractionSample(
  u: number,
  v: number,
  aspect = 3.2,
  bezelThickness = 0.24,
): CapsuleRefractionSample {
  const safeAspect = Math.max(1, aspect);
  const radius = 0.5;
  const halfSpine = Math.max(0, safeAspect / 2 - radius);

  const x = (clamp(u, 0, 1) - 0.5) * safeAspect;
  const y = clamp(v, 0, 1) - 0.5;

  const cx = clamp(x, -halfSpine, halfSpine);
  const dx = x - cx;
  const dy = y;
  const distFromSpine = Math.hypot(dx, dy);

  if (distFromSpine < 1e-6) {
    return { r: 128, g: 128 };
  }

  const distFromEdge = radius - distFromSpine;
  if (distFromEdge >= bezelThickness) {
    return { r: 128, g: 128 };
  }

  // Smooth fade from neutral inside flat center -> strongest bend near outer rim,
  // tapering slightly at distFromEdge <= 0 outside corner arcs.
  const clampedEdge = Math.max(0, distFromEdge);
  const t = 1 - clampedEdge / Math.max(bezelThickness, 1e-4);
  const cubic = t * t * (3 - 2 * t);
  const outsideFactor = distFromEdge < 0 ? Math.max(0, 1 + distFromEdge / 0.12) : 1;
  const strength = cubic * outsideFactor;

  // Inward surface normal (-nx, -ny) pulls interior blurred light along the curved bezel.
  const inX = -dx / distFromSpine;
  const inY = -dy / distFromSpine;

  return {
    r: clamp(Math.round(128 + inX * strength * 127), 0, 255),
    g: clamp(Math.round(128 + inY * strength * 127), 0, 255),
  };
}

/**
 * Generates an offscreen PNG displacement map for the SVG liquid-lens filter.
 * Returns null in non-DOM test environments.
 */
export function generateCapsuleDisplacementMapDataUrl(
  width = 128,
  height = 44,
): string | null {
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(width, height);
  const aspect = width / Math.max(1, height);

  for (let py = 0; py < height; py++) {
    const v = (py + 0.5) / height;
    for (let px = 0; px < width; px++) {
      const u = (px + 0.5) / width;
      const { r, g } = computeCapsuleRefractionSample(u, v, aspect, 0.26);
      const idx = (py * width + px) * 4;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = 128;
      img.data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * SVG `backdrop-filter: url(#...)` is reliably hardware-accelerated on Chromium/Android WebView,
 * whereas Safari/Firefox fall back to standard `backdrop-filter: blur(...) saturate(...)`.
 */
export function supportsChromiumSvgBackdropFilter(
  userAgent?: string,
  reducedMotion?: boolean,
): boolean {
  if (reducedMotion) return false;
  const ua =
    userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (!ua) return false;

  const isFirefox = /Firefox|FxiOS/i.test(ua);
  if (isFirefox) return false;

  const isChromium =
    /Chrome|Chromium|Edg|CriOS|Android.*AppleWebKit|wv\)/i.test(ua);
  return isChromium;
}
