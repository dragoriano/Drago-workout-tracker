/** Must match the intent filter in AndroidManifest.xml and the redirect URL allowed in Supabase. */
export const NATIVE_AUTH_REDIRECT = 'com.dragoriano.workouttracker://auth-callback';

export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const { Capacitor } = window as { Capacitor?: { isNativePlatform?: () => boolean } };
  return Boolean(Capacitor?.isNativePlatform?.());
}

export type NativeAuthResult = { code: string } | { error: string };

/** Reads the link that returns from Google sign-in. Older WebViews cannot parse custom schemes with URL. */
export function parseNativeAuthUrl(url: string): NativeAuthResult | null {
  const rest = url.startsWith(NATIVE_AUTH_REDIRECT) ? url.slice(NATIVE_AUTH_REDIRECT.length) : null;
  if (rest === null || !/^\/?([?#]|$)/.test(rest)) return null;
  const [query, fragment = ''] = rest.replace(/^\/?\??/, '').split('#');
  const params = new URLSearchParams(`${query}&${fragment}`);
  if (params.get('error') || params.get('error_description')) {
    return {
      error: params.get('error') === 'access_denied'
        ? 'Sign-in was cancelled.'
        : params.get('error_description') || 'Google sign-in failed.',
    };
  }
  const code = params.get('code');
  return code ? { code } : { error: 'Google sign-in did not return a code.' };
}

interface NativeAuthOptions {
  /** True while this device has a sign-in waiting for its link. */
  isPending: () => boolean;
  exchange: (code: string) => Promise<{ error: { message: string } | null }>;
  onError: (message: string) => void;
}

/**
 * Finishes sign-ins started on this device. Android can redeliver an old link when the app is
 * reopened, and other apps can open the link too, so links without a pending sign-in are ignored.
 */
export function createNativeAuthHandler({ isPending, exchange, onError }: NativeAuthOptions) {
  let busy = false;
  return async (url: string): Promise<void> => {
    const result = parseNativeAuthUrl(url);
    if (!result || busy || !isPending()) return;
    if ('error' in result) {
      onError(result.error);
      return;
    }
    busy = true;
    try {
      const { error } = await exchange(result.code);
      if (error) onError(error.message);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Google sign-in failed.');
    } finally {
      busy = false;
    }
  };
}
