import { createClient } from '@supabase/supabase-js';
import { isNativeApp } from '../storage/nativeAuth';
import { authStorageKey, readSavedUser } from '../storage/savedSession';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
export const supabase =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          storageKey: authStorageKey(supabaseUrl),
          // The app's return link carries a one-time code that only this device can redeem.
          flowType: isNativeApp() ? 'pkce' : 'implicit',
        },
      })
    : null;

/** The account saved on this device, available offline and after its token expires. */
export function getSavedUser() {
  if (!supabaseUrl || !supabase) return null;
  try {
    return readSavedUser(window.localStorage, authStorageKey(supabaseUrl));
  } catch {
    return null; // Browsers can block access to localStorage itself.
  }
}

/** True after this device starts a native sign-in and before Supabase redeems its code. */
export function hasPendingSignIn(): boolean {
  if (!supabaseUrl) return false;
  try {
    return window.localStorage.getItem(`${authStorageKey(supabaseUrl)}-code-verifier`) !== null;
  } catch {
    return false;
  }
}
