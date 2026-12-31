import { StrictMode } from 'react';
import { ConfirmModal } from './components/ui/ConfirmModal';
import { initializeAccount } from './storage/accountScope';
import { currentUser, resolveStartupUser } from './storage/savedSession';
import { createNativeAuthHandler, isNativeApp } from './storage/nativeAuth';
import { getSavedUser, hasPendingSignIn, supabase } from './supabase/supabaseClient';
import { createRoot } from 'react-dom/client';
import { toast } from 'sonner';
import App from './App.tsx';
import './index.css';

// Global error handlers for debugging mobile initialization
window.onerror = function(msg, url, lineNo, columnNo, error) {
  const errorMsg = `Error: ${msg}\nScript: ${url}\nLine: ${lineNo}\nColumn: ${columnNo}\nStackTrace: ${error?.stack}`;
  console.error(errorMsg);
  // Optional: show a small alert or append to body if we're stuck
  const root = document.getElementById('root');
  if (root && root.innerHTML === '') {
    root.innerHTML = `<div style="padding: 20px; color: white; background: red; font-family: sans-serif;">
      <h1>Startup Error</h1>
      <pre style="white-space: pre-wrap; font-size: 12px;">${errorMsg}</pre>
    </div>`;
  }
  return false;
};

window.onunhandledrejection = function(event) {
  console.error('Unhandled Promise Rejection:', event.reason);
};

/** Finishes Google sign-in when Android returns to the app. A new account then reloads the page. */
async function listenForNativeSignIn(client: NonNullable<typeof supabase>) {
  const { App: CapApp } = await import('@capacitor/app');
  const finishSignIn = createNativeAuthHandler({
    isPending: hasPendingSignIn,
    exchange: (code) => client.auth.exchangeCodeForSession(code),
    onError: (message) => toast.error(message),
  });
  await CapApp.addListener('appUrlOpen', ({ url }) => { void finishSignIn(url); });
}

const root = createRoot(document.getElementById('root')!);

async function start() {
  const user = await resolveStartupUser(
    window.location.href,
    getSavedUser,
    async () => (await supabase?.auth.getSession())?.data.session,
  );
  const uid = user?.id ?? null;
  // Discard in-memory data and any workout carried in router state on an account change.
  supabase?.auth.onAuthStateChange((_event, session) => {
    if ((currentUser(session, getSavedUser)?.id ?? null) !== uid) {
      root.unmount();
      window.location.replace(import.meta.env.BASE_URL === './' ? '/' : import.meta.env.BASE_URL);
    }
  });
  await initializeAccount(uid, () => new Promise<boolean>((resolve) => {
    root.render(
      <ConfirmModal
        isOpen
        title="Link this device’s workouts?"
        message={`Link the offline profile, including drafts and photos, to ${user?.email || 'this account'}? Workouts will sync to this account. Choose Keep separate to leave the profile available when signed out. This is a one-time choice.`}
        confirmText="Link profile"
        cancelText="Keep separate"
        onConfirm={() => resolve(true)}
        onCancel={() => resolve(false)}
      />,
    );
  }));
  root.render(<StrictMode><App /></StrictMode>);
  if (supabase && isNativeApp()) {
    listenForNativeSignIn(supabase).catch((error) => console.error('Could not listen for sign-in', error));
  }
}

start().catch((error) => {
  console.error('Could not open workout profile', error);
  root.render(<div className="p-6 text-content">
    <p>Could not open your local workout profile. Your data has been left in place.</p>
    <button className="mt-4 underline" onClick={() => window.location.reload()}>Try again</button>
  </div>);
});
