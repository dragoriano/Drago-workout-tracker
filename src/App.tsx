import { useState, useEffect, lazy, Suspense } from 'react';
import { Toaster } from 'sonner';
import { AppRouter } from './app/router';
import { applyThemeColor, applyThemeMode } from './utils/theme';
import { useAppStore } from './store/useAppStore';
import { getAccountId, profileStorage } from './storage/accountScope';
import { pushToSupabase } from './storage/supabaseSync';

const ThreeSplashScreen = lazy(() =>
  import('./components/ui/ThreeSplashScreen').then((m) => ({ default: m.ThreeSplashScreen })),
);

const THEME_CACHE_KEY = 'dragoriano_theme_cache';

function readCachedTheme(): { themeColor: string; theme: 'dark' | 'light' | 'system' } {
  try {
    const raw = profileStorage().getItem(THEME_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        themeColor: typeof parsed.themeColor === 'string' ? parsed.themeColor : 'emerald',
        theme:
          parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
            ? parsed.theme
            : 'dark',
      };
    }
  } catch {
    // ignore storage failures
  }
  return { themeColor: 'emerald', theme: 'dark' };
}

export default function App() {
  const [cachedTheme] = useState(readCachedTheme);
  const [splashFinished, setSplashFinished] = useState(false);
  const [forceDismissSplash, setForceDismissSplash] = useState(false);
  const hydrate = useAppStore((s) => s.hydrate);
  const settings = useAppStore((s) => s.settings);

  const showSplash = !forceDismissSplash && !splashFinished;
  const effectiveThemeColor = settings?.themeColor ?? cachedTheme.themeColor;
  const effectiveMode = settings?.theme ?? cachedTheme.theme;

  useEffect(() => {
    let mounted = true;
    const refresh = () => { void hydrate(); };
    const sync = () => {
      const uid = getAccountId();
      if (!mounted || !uid || !navigator.onLine) return;
      void pushToSupabase(uid).catch(error => console.warn('Auto-sync failed', error));
    };
    window.addEventListener('workout-profile-merged', refresh);
    window.addEventListener('online', sync);
    void hydrate().then(sync);
    return () => {
      mounted = false;
      window.removeEventListener('workout-profile-merged', refresh);
      window.removeEventListener('online', sync);
    };
  }, [hydrate]);

  // Reactively apply theme settings and cache for instant splash sync on next launch
  useEffect(() => {
    applyThemeColor(effectiveThemeColor);
    applyThemeMode(effectiveMode);

    if (settings) {
      try {
        profileStorage().setItem(
          THEME_CACHE_KEY,
          JSON.stringify({ themeColor: settings.themeColor, theme: settings.theme }),
        );
      } catch {
        // ignore storage quota errors
      }
    }

    const isDark =
      effectiveMode === 'dark' ||
      (effectiveMode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#070a10' : '#e8eef6');
    }

    const isNative = (window as any).Capacitor?.isNativePlatform?.();
    if (isNative) {
      import('@capacitor/status-bar')
        .then(async ({ StatusBar, Style }) => {
          await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
          await StatusBar.setBackgroundColor({ color: isDark ? '#070a10' : '#e8eef6' });
        })
        .catch(() => {});
    }
  }, [effectiveThemeColor, effectiveMode, settings]);

  // Capacitor Native Back Button Integration
  useEffect(() => {
    const isNative = (window as any).Capacitor?.isNativePlatform?.();
    if (!isNative) return;

    let backListener: any;
    const setupBackBtn = async () => {
      try {
        const { App: CapApp } = await import('@capacitor/app');
        backListener = await CapApp.addListener('backButton', () => {
          const path = window.location.pathname;
          if (path === '/' || path.endsWith('/index.html') || path === '') {
            CapApp.exitApp();
          } else {
            window.history.back();
          }
        });
      } catch (e) {
        console.debug('Native Back Button error:', e);
      }
    };
    setupBackBtn();

    return () => {
      if (backListener) backListener.remove();
    };
  }, []);

  useEffect(() => {
    const maxTimer = setTimeout(() => {
      console.log('[App] Safety fallback timer triggered - forcing splash end');
      setForceDismissSplash(true);
    }, 12000);
    return () => {
      clearTimeout(maxTimer);
    };
  }, []);

  const isLightMode =
    effectiveMode === 'light' ||
    (effectiveMode === 'system' && !window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className="fixed inset-0 overflow-hidden bg-page">
      {/* Blurred Atmospheric Liquid Mesh Backdrop */}
      <div
        aria-hidden="true"
        className="liquid-mesh pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div className="liquid-blob-1" />
        <div className="liquid-blob-2" />
        <div className="liquid-blob-3" />
      </div>

      <Toaster
        position="top-center"
        theme={isLightMode ? 'light' : 'dark'}
        toastOptions={{
          style: {
            background: isLightMode ? 'rgba(255, 255, 255, 0.78)' : 'rgba(18, 25, 38, 0.72)',
            backdropFilter: 'blur(8px) saturate(190%)',
            WebkitBackdropFilter: 'blur(8px) saturate(190%)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-default)',
            borderRadius: '1rem',
          },
        }}
      />

      {/* Main Content Area (mounted behind splash so dismissal is instantaneous) */}
      <div className="relative z-10 h-full w-full">
        <div className="h-full w-full">
          <AppRouter />
        </div>

        {showSplash && (
          <Suspense
            fallback={
              <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-page/80 px-6 text-center backdrop-blur-[8px]">
                <h1 className="text-3xl font-black uppercase tracking-[0.26em] text-primary-400">
                  DRAGORIANO
                </h1>
                <p className="mt-2 text-xs font-bold uppercase tracking-[0.38em] text-muted">
                  Workout Tracker
                </p>
              </div>
            }
          >
            <ThreeSplashScreen
              themeColor={effectiveThemeColor}
              isLightMode={isLightMode}
              durationMs={5000}
              onComplete={() => setSplashFinished(true)}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}

