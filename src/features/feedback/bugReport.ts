const screens = new Map([
  ['', 'Home'], ['workouts', 'Workouts'], ['exercises', 'Exercise library'],
  ['history', 'History'], ['stats', 'Stats'], ['goals', 'Goals'],
  ['settings', 'Settings'], ['quick-workout', 'Quick workout'],
]);

/** Never include a raw route, session ID, search string or auth fragment in an issue. */
export function reportScreen(path: string, base: string) {
  const pathname = path.split(/[?#]/)[0];
  const route = pathname.slice(pathname.startsWith(base) ? base.length : 0).replace(/^\/+|\/+$/g, '');
  if (route.startsWith('workout/summary/')) return 'Workout summary';
  if (route.startsWith('workout/')) return route.split('/').length === 2 ? 'Workout program' : 'Active workout';
  return screens.get(route) ?? 'App';
}

export interface BugReport {
  id: string;
  title: string;
  description: string;
  screenshot: string | null;
  consent: boolean;
  version: string;
  screen: string;
  mode: string;
  theme: string;
  viewport: string;
}

export function readyToSend(report: BugReport) {
  const title = Array.from(report.title.trim()).length;
  const description = Array.from(report.description.trim()).length;
  return report.consent && title >= 3 && title <= 100 && description >= 10 && description <= 3000;
}

export const SIGN_IN = 'Sign in under Settings → Cloud Sync to send a report.';

async function postReport(body: object, token: string, apiKey: string, base: string, request: typeof fetch) {
  if (!token || !apiKey) throw new Error(SIGN_IN);
  return request(base + 'bug-reports.php', {
    method: 'POST', mode: 'same-origin', credentials: 'omit', redirect: 'error',
    referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout(25000),
    headers: { 'Content-Type': 'application/json', 'X-Report-Session': token, 'X-Report-Apikey': apiKey },
    body: JSON.stringify(body),
  });
}

export async function loadPrivateScreenshot(id: string, token: string, apiKey: string, base: string, request = fetch) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Invalid screenshot link.');
  const response = await postReport({ action: 'image', id }, token, apiKey, base, request);
  if ([401, 403].includes(response.status)) throw new Error('Only the app owner can view this screenshot.');
  if (!response.ok || response.headers.get('content-type') !== 'image/jpeg') {
    throw new Error('Screenshot unavailable or expired.');
  }
  return response.blob();
}

export async function sendBugReport(report: BugReport, token: string, apiKey: string, base: string, request = fetch) {
  if (!readyToSend(report)) throw new Error('Complete the report and confirm public sharing.');
  if (!token || !apiKey) throw new Error(SIGN_IN);
  const { id, title, description, screenshot, consent, version, screen, mode, theme, viewport } = report;
  const response = await postReport({ action: 'submit', id, title: title.trim(), description: description.trim(),
    screenshot, consent, version, screen, mode, theme, viewport }, token, apiKey, base, request)
    .catch(() => { throw new Error('Delivery unconfirmed. Check your connection and retry.'); });
  if ([401, 403].includes(response.status)) throw new Error(SIGN_IN);
  if (response.status === 429) throw new Error('Daily report limit reached. Try again tomorrow.');
  if (response.status === 413) throw new Error('Report too large. Choose a smaller screenshot or remove it.');
  if (response.status === 422) throw new Error('Check the report text and screenshot, then retry.');
  const result = response.ok && await response.json().catch(() => null);
  if (result?.ok !== true || !/^[a-f0-9]{32}$/.test(result.id)
      || !(result.issueNumber === null || (Number.isSafeInteger(result.issueNumber) && result.issueNumber > 0))) {
    throw new Error('Reporting is unavailable. Copy the report or try again later.');
  }
  return result.issueNumber as number | null;
}
