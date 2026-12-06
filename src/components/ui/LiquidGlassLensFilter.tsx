import { useEffect, useState } from 'react';
import {
  generateCapsuleDisplacementMapDataUrl,
  supportsChromiumSvgBackdropFilter,
} from '../../utils/liquidGlassLens';

const LENS_CLASS = 'liquid-lens-svg';

/**
 * Mounts an offscreen SVG filter (`#liquid-glass-lens`) using `objectBoundingBox`
 * coordinates so `<feImage>` + `<feDisplacementMap>` cover 100% of any dock or
 * pill dimensions on Chromium / Android WebView without bottom cutoff.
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
          filterUnits="objectBoundingBox"
          primitiveUnits="objectBoundingBox"
          x="0"
          y="0"
          width="1"
          height="1"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={mapUrl}
            x="0"
            y="0"
            width="1"
            height="1"
            preserveAspectRatio="none"
            result="dispMap"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="dispMap"
            scale="0.065"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}
