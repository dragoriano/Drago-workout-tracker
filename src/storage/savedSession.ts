type ReadableStorage = { getItem(key: string): string | null };
export type SavedUser = { id: string; email?: string; user_metadata?: Record<string, any> };
type AuthSession = { user: SavedUser } | null | undefined;

/** Matches supabase-js's default key, so existing sign-ins keep working. */
export function authStorageKey(supabaseUrl: string): string {
  return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
}

/**
 * Reads the account Supabase saved on this device, even when its access token has expired.
 * Supabase removes this record on sign-out. Use it only to choose the local profile;
 * cloud requests still need a valid session.
 */
export function readSavedUser(storage: ReadableStorage, key: string): SavedUser | null {
  try {
    const user = JSON.parse(storage.getItem(key) ?? 'null')?.user;
    return typeof user?.id === 'string' && user.id ? user : null;
  } catch {
    return null;
  }
}

/** Supabase reports an empty session when a token refresh fails offline. That is not a sign-out. */
export function currentUser(session: AuthSession, savedUser: () => SavedUser | null): SavedUser | null {
  return session?.user ?? savedUser();
}

function isAuthCallback(url: string): boolean {
  return /[?#&](access_token|code|error|error_description)=/.test(url);
}

/** Opens a saved account without waiting for the network. Sign-in redirects must finish first. */
export async function resolveStartupUser(
  url: string,
  savedUser: () => SavedUser | null,
  getSession: () => Promise<AuthSession>,
): Promise<SavedUser | null> {
  const saved = savedUser();
  if (saved && !isAuthCallback(url)) return saved;
  return currentUser(await getSession(), savedUser);
}
