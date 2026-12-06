import { useEffect, useState } from 'react';
import {
  generateCapsuleDisplacementMapDataUrl,
  supportsChromiumSvgBackdropFilter,
} from '../../utils/liquidGlassLens';

const LENS_CLASS = 'liquid-lens-svg';

/**
 * Mounts an offscreen SVG filter (`#liquid-glass-lens`) combining smooth bokeh blur,
 * high color saturation, and capsule bezel `<feDisplacementMap>` optical refraction
 * on Chromium / Android WebView browsers. Non-Chromium browsers stay on CSS blur fallback.
 */
export function LiquidGlassLensFilter() {
  const [mapUrl, setMapUrl] = useState<string | null>(null);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!supportsChromiumSvgBackdropFilter(undefined, reduced)) {
      return;
    }

    const url = generateCapsuleDisplacementMapDataUrl(128, 44);
    if (!url) return;

    setMapUrl(url);
    document.documentElement.classList.add(LENS_CLASS);

    return () => {
      document.documentElement.classList.remove(LENS_CLASS);
    };
  }, []);

  if (!mapUrl) return null;

  return (
    <svg
      aria-hidden="true"
      style={{
        position: 'fixed',
        width: 0,
        height: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      <defs>
        <filter
          id="liquid-glass-lens"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur
            in="SourceGraphic"
            stdDeviation="16"
            edgeMode="duplicate"
            result="blurred"
          />
          <feColorMatrix
            in="blurred"
            type="saturate"
            values="2.4"
            result="saturated"
          />
          <feComponentTransfer in="saturated" result="lifted">
            <feFuncR type="linear" slope="1.06" />
            <feFuncG type="linear" slope="1.06" />
            <feFuncB type="linear" slope="1.06" />
          </feComponentTransfer>
          <feImage
            href={mapUrl}
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="dispMap"
          />
          <feDisplacementMap
            in="lifted"
            in2="dispMap"
            scale="28"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}
