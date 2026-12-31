import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadEnv } from 'vite';
import { verifyDeviceSync } from './device-sync.mjs';

const PORT = Number(process.env.E2E_PORT || 4210);
const CDP_PORT = Number(process.env.E2E_CDP_PORT || 9240);
const { VITE_BASE_PATH } = loadEnv('production', process.cwd(), 'VITE_BASE_PATH');
const RAW_BASE = (VITE_BASE_PATH || '/').replace(/\/+$/, '');
const BASE_URL = `http://127.0.0.1:${PORT}${RAW_BASE}`;

const shotsArgIdx = process.argv.indexOf('--shots');
const SHOT_DIR = shotsArgIdx !== -1 && process.argv[shotsArgIdx + 1]
  ? path.resolve(process.argv[shotsArgIdx + 1])
  : null;

if (SHOT_DIR) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`No Chromium/Chrome binary found. Checked: ${candidates.join(', ')}`);
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
  }
  async connect() {
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (msg) => {
      const data = JSON.parse(msg.data);
      if (data.id && this.pending.has(data.id)) {
        const { resolve, reject } = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.error) reject(new Error(JSON.stringify(data.error)));
        else resolve(data.result);
      } else if (data.method) {
        this.events.push(data);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }
  async clickMouse(x, y) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
  }
  async capture(name) {
    if (!SHOT_DIR) return;
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOT_DIR, `${name}.png`), Buffer.from(data, 'base64'));
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

const previewProc = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'],
  { cwd: process.cwd(), stdio: 'pipe' },
);

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drago-e2e-'));
const chromeArgs = [
  '--headless=new',
  '--no-first-run',
  '--disable-gpu',
  ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
  `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${userDataDir}`,
  'about:blank',
];
const chromeProc = spawn(findChrome(), chromeArgs, { stdio: 'pipe' });

let client = null;
try {
  await waitForHttp(`${BASE_URL}/`);
  await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`);
  const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
  client = new CDPClient((targets.find((t) => t.type === 'page') || targets[0]).webSocketDebuggerUrl);
  await client.connect();
  await client.send('Page.enable');
  await client.send('Runtime.enable');
  // Exercise the app, not the GPU-dependent 3D launch animation, in headless CI.
  await client.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });

  const waitForUI = async (expression, label) => {
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      if (await client.eval(expression)) return;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`Timed out waiting for ${label}: ${await client.eval('document.body?.innerText?.slice(0, 650)')}`);
  };

  const navigateAndWait = async (subpath) => {
    await client.send('Page.navigate', { url: `${BASE_URL}${subpath}` });
    await waitForUI(`(() => {
      const splash = document.querySelector('[aria-label*="Tap anywhere to skip"]');
      if (splash) { splash.click(); return false; }
      const text = document.body?.innerText?.trim();
      return location.pathname === ${JSON.stringify(RAW_BASE + subpath)} &&
        document.readyState === 'complete' && Boolean(text) && !text.includes('Loading your data...');
    })()`, 'route ' + subpath);
    await new Promise((r) => setTimeout(r, 350));
  };

  const assertNoOverflow = async (label) => {
    const info = await client.eval(`(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth
    }))()`);
    if (info.scrollWidth > info.clientWidth + 1) {
      throw new Error(`Horizontal overflow at ${label}: ${info.scrollWidth} > ${info.clientWidth}`);
    }
  };

  const assertTrue = (cond, msg) => {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
  };

  // 1. Complete Onboarding
  await navigateAndWait('/');
  await waitForUI(`/Get Started|Ready to Train/.test(document.body.innerText)`, 'home hydration');
  const hasOnboarding = await client.eval(`(() => document.body.innerText.includes('Get Started'))()`);
  const clickWhenReady = async (query, label) => {
    await waitForUI(`(() => {
      const element = ${query};
      if (!element || element.disabled) return false;
      element.click();
      return true;
    })()`, label);
  };
  const button = (label, root = 'document') => `[...(${root}?.querySelectorAll('button') ?? [])].find(b => b.textContent?.trim() === ${JSON.stringify(label)})`;
  const card = (label) => `[...document.querySelectorAll('h3')].find(h => h.textContent?.trim() === ${JSON.stringify(label)})?.closest('.liquid-glass')`;
  if (hasOnboarding) {
    await clickWhenReady(button('Get Started'), 'onboarding start');
    await clickWhenReady(card('Build Muscle'), 'goal choice');
    await clickWhenReady(button('Continue'), 'goal continue');
    await clickWhenReady(card('Intermediate'), 'experience choice');
    await clickWhenReady(button('Continue'), 'experience continue');
    await clickWhenReady(button('Start this Program'), 'program choice');
  }
  await waitForUI(`[...document.querySelectorAll('button')].some(b => b.innerText.includes('Start Workout'))`, 'onboarding to complete');

  // Flag Shoulder Joint Guard on Home Readiness Card
  await client.eval(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Shoulder');
    if (btn) btn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 350));

  // 2. Exercise Library + 1RM & % Calculator Tab
  await navigateAndWait('/exercises');
  await assertNoOverflow('exercises');
  await waitForUI(`document.body.innerText.includes('Exercise Library') && document.body.innerText.includes('560')`, 'Exercise Library hydration');
  const libOk = await client.eval(`(() => {
    const t = document.body.innerText.toLowerCase();
    return t.includes('suggested for you') && t.includes('560');
  })()`);
  assertTrue(libOk, 'Exercise Library renders Suggested For You and 560+ exercises');

  await client.eval(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('1RM'));
    if (btn) btn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 350));
  await client.eval(`(() => {
    const tab = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('1RM & %'));
    if (tab) tab.click();
  })()`);
  await new Promise((r) => setTimeout(r, 350));
  await waitForUI(`document.body.innerText.includes('Epley')`, 'calculator tab');
  const rmTabOk = await client.eval(`(() => {
    const t = document.body.innerText;
    return t.includes('Epley') && t.includes('Brzycki') && t.includes('95%');
  })()`);
  assertTrue(rmTabOk, '1RM & Training % tab renders Epley/Brzycki/95% table');
  await client.capture('02_1rm_percentage_modal_dark');

  // 3. Active Session: Tempo Cue + Gym Gear Switcher / Adapt + Joint Guard -> leave mid-session
  await navigateAndWait('/');
  await client.eval(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Start Workout'));
    if (btn) btn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 900));
  await waitForUI(`[...document.querySelectorAll('button')].some(b => b.innerText.includes('Tempo Cue'))`, 'tempo control');
  await assertNoOverflow('session');
  const byLabel = label => `document.querySelector('[aria-label="${label}"]')`;
  await clickWhenReady(byLabel('Start Rest Timer'), 'start rest timer');
  await clickWhenReady(byLabel('Pause rest timer'), 'pause rest timer');
  await clickWhenReady(button('+15s'), 'extend paused rest timer');
  await clickWhenReady(button('-15s'), 'shorten paused rest timer');
  await clickWhenReady(byLabel('Resume rest timer'), 'resume rest timer');
  await clickWhenReady(byLabel('Skip rest timer'), 'skip rest timer');
  await waitForUI(`!${byLabel('Skip rest timer')}`, 'dismiss rest timer');

  // Toggle Tempo Cue + switch Gym to Hotel / Travel + Adapt All
  await client.eval(`(() => {
    const tempoBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Tempo Cue'));
    if (tempoBtn) tempoBtn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 250));
  await client.eval(`(() => {
    const preset = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('3-1-1-0'));
    if (preset) preset.click();
  })()`);
  await new Promise((r) => setTimeout(r, 250));
  await client.eval(`(() => {
    const gearBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Gear:'));
    if (gearBtn) gearBtn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 350));
  await client.eval(`(() => {
    const hotelBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Hotel / Travel'));
    if (hotelBtn) hotelBtn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 400));
  const sessionChecks = await client.eval(`(() => {
    const t = document.body.innerText;
    const tl = t.toLowerCase();
    return {
      hasTempoSet: t.includes('Tempo: 3-1-1-0'),
      hasShoulderGuard: tl.includes('shoulder guard'),
      hasGearAdaptBanner: tl.includes('adapt all')
    };
  })()`);
  assertTrue(sessionChecks.hasTempoSet, 'Tempo prescription selected cleanly');
  assertTrue(sessionChecks.hasShoulderGuard, 'Shoulder Joint Guard active on Push Bench');
  assertTrue(sessionChecks.hasGearAdaptBanner, 'Equipment Profile Adapt All banner rendered cleanly');
  await client.capture('03_session_tempo_adapt_jointguard_dark');

  // 4. Return Home and confirm Resume Active Workout Banner renders
  await navigateAndWait('/');
  await assertNoOverflow('home-resume-banner');
  const resumeOk = await client.eval(`(() => {
    const t = document.body.innerText.toLowerCase();
    return t.includes('session in progress') && t.includes('resume');
  })()`);
  assertTrue(resumeOk, 'Home displays Resume Active Workout banner for active draft');
  await client.capture('01_home_resume_banner_dark');

  // 5. Light Mode Settings -> Gym Equipment Profile & Last Synced UI
  await navigateAndWait('/settings');
  await client.eval(`(() => {
    const sw = Array.from(document.querySelectorAll('[role="switch"]'))[0];
    if (sw) sw.click();
  })()`);
  await new Promise((r) => setTimeout(r, 450));
  await client.eval(`(() => {
    const el = Array.from(document.querySelectorAll('h3')).find(h => h.innerText.includes('Gym Equipment Profile'));
    if (el) el.scrollIntoView({ block: 'center' });
  })()`);
  await new Promise((r) => setTimeout(r, 350));
  await assertNoOverflow('settings-light');
  const settingsOk = await client.eval(`(() => {
    const t = document.body.innerText;
    return (
      t.includes('Gym Equipment Profile') &&
      t.includes('Main Gym') &&
      t.includes('Home Gym') &&
      t.includes('Joint & Soreness Guard') &&
      t.includes('Import Strong / Hevy CSV') &&
      t.includes('Monthly Progress Report')
    );
  })()`);
  assertTrue(settingsOk, 'Settings renders Gym Profile, Joint Guard, CSV Import, and Report');
  await client.capture('04_settings_gear_joint_light');

  // 6. Open a saved freestyle draft directly while IndexedDB hydration is pending.
  await clickWhenReady(
    `[...document.querySelectorAll('button[aria-pressed]')].find(b => b.textContent.includes('Beginner UI'))`,
    'switch to Beginner UI',
  );
  const dbName = 'dragoriano-workout-tracker';
  const draftKey = 'dragoriano_session_freestyle';
  const draftTitle = 'Smoke Test Recovery Workout';
  const startTime = Date.now() - 60_000;
  const draftSets = [
    { id: 'recovery-set-1', weight: 30, reps: 8, completed: true, setType: 'working' },
    { id: 'recovery-set-2', weight: 32.5, reps: 6, completed: false, setType: 'working' },
  ];
  const draft = {
    workoutName: draftTitle,
    startTime,
    exercises: [{
      id: 'recovery-exercise-1',
      name: 'Dumbbell Bench Press',
      trackingMode: 'weight_reps',
      notes: '',
      sets: draftSets,
      history: [],
      restTimerConfig: 90,
      lastUpdated: startTime,
    }],
  };
  const readStore = (name, transform = '(rows) => rows') => client.eval(`new Promise((resolve, reject) => {
    const open = indexedDB.open(${JSON.stringify(dbName)});
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const store = ${JSON.stringify(name)};
      const get = db.transaction(store).objectStore(store).getAll();
      db.close();
      get.onsuccess = () => resolve((${transform})(get.result));
      get.onerror = () => reject(get.error);
    };
  })`);
  const initialSessions = await readStore('sessions');
  const initialPrograms = await readStore('programs');
  await client.eval(`localStorage.setItem(${JSON.stringify(draftKey)}, JSON.stringify(${JSON.stringify(draft)}))`);
  const { identifier: initScript } = await client.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      Object.defineProperty(navigator, 'onLine', { value: false });
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (name, ...args) {
        const request = open.call(this, name, ...args);
        if (name === ${JSON.stringify(dbName)}) {
          IDBFactory.prototype.open = open;
          // Hold the existing database's success notification until the loading state renders.
          request.addEventListener('success', (event) => {
            event.stopImmediatePropagation();
            window.releaseWorkoutDatabase = () => request.dispatchEvent(new Event('success'));
          }, { capture: true, once: true });
        }
        return request;
      };
    })()`,
  });
  const quickWorkoutPath = RAW_BASE + '/quick-workout';
  await client.send('Page.navigate', { url: `${BASE_URL}/quick-workout` });
  await waitForUI(
    `location.pathname === ${JSON.stringify(quickWorkoutPath)} &&
      typeof window.releaseWorkoutDatabase === 'function' && document.body?.innerText.includes('Loading...')`,
    'quick workout before hydration',
  );
  await client.eval('window.releaseWorkoutDatabase()');
  await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: initScript });

  const recoveredWorkoutVisible = `Boolean(${button(draftTitle)}) && document.body.innerText.includes('1/2 sets')`;
  await waitForUI(recoveredWorkoutVisible, 'restored freestyle title and set progress');
  await assertNoOverflow('recovered beginner workout');

  // 7. Abort after both writes succeed but before commit. Neither row should survive.
  await client.eval(`(() => {
    window.sessionWriteAttempts = 0;
    for (const method of ['put', 'add']) {
      const write = IDBObjectStore.prototype[method];
      IDBObjectStore.prototype[method] = function (...args) {
        const request = write.apply(this, args);
        if (this.name === 'sessions') window.sessionWriteAttempts++;
        if (this.name === 'programs' && window.sessionWriteAttempts === 1) {
          request.addEventListener('success', () => this.transaction.abort(), { once: true });
        }
        return request;
      };
    }
  })()`);
  await clickWhenReady(button('Finish Workout'), 'open finish workout confirmation');
  await clickWhenReady(
    `[...document.querySelectorAll('label')].find(l => l.textContent.includes('reusable program'))?.querySelector('input')`,
    'save workout as a program',
  );
  await clickWhenReady(button('Finish'), 'attempt to finish workout');
  await waitForUI(`document.body.innerText.includes('Could not save workout')`, 'save failure feedback');
  const failedDraft = await client.eval(`JSON.parse(localStorage.getItem(${JSON.stringify(draftKey)}))`);
  assertTrue(
    await client.eval(`location.pathname === ${JSON.stringify(quickWorkoutPath)} && ${recoveredWorkoutVisible}`),
    'Failed save leaves the recovered workout open',
  );
  assertTrue(
    failedDraft?.workoutName === draftTitle && JSON.stringify(failedDraft.exercises?.[0]?.sets) === JSON.stringify(draftSets),
    'Failed save preserves draft title and sets',
  );
  assertTrue((await readStore('sessions')).length === initialSessions.length, 'Aborted transaction leaves no saved session');
  assertTrue((await readStore('programs')).length === initialPrograms.length, 'Aborted transaction leaves no saved program');

  await clickWhenReady(button('Finish Workout'), 'reopen finish workout confirmation');
  await clickWhenReady(button('Finish'), 'retry finishing workout');
  await waitForUI(
    `[...document.querySelectorAll('h1')].some(h => h.textContent === 'Workout Complete') &&
      [...document.querySelectorAll('h2')].some(h => h.textContent === ${JSON.stringify(draftTitle)})`,
    'summary for recovered workout',
  );
  const savedSessions = await readStore('sessions');
  const savedPrograms = await readStore('programs');
  assertTrue(savedPrograms.length === initialPrograms.length + 1 && savedPrograms.some(p => p.name === draftTitle),
    'Retry persists exactly one reusable program');
  const savedWorkout = savedSessions.find((session) => session.workoutName === draftTitle);
  assertTrue(savedSessions.length === initialSessions.length + 1 && savedWorkout, 'Retry persists exactly one recovered workout');
  const savedSets = savedWorkout.exercisesSnapshot[0].sets;
  assertTrue(
    savedSets.length === draftSets.length && draftSets.every((set, index) =>
      Object.entries(set).every(([key, value]) => savedSets[index][key] === value)),
    'Saved workout preserves the recovered sets',
  );
  const summaryPath = `${RAW_BASE}/workout/summary/${savedWorkout.id}`;
  assertTrue(
    await client.eval(`location.pathname === ${JSON.stringify(summaryPath)} &&
      localStorage.getItem(${JSON.stringify(draftKey)}) === null && window.sessionWriteAttempts === 2`),
    'Successful retry clears the draft and opens the persisted session summary',
  );

  // 8. Repeating history must not silently replace another freestyle workout.
  await navigateAndWait('/history');
  await clickWhenReady(button('Edit'), 'open history editor');
  await clickWhenReady(byLabel('Close session editor'), 'close history editor');
  await waitForUI(`!${byLabel('Close session editor')}`, 'dismiss history editor');
  const otherDraft = JSON.stringify({ ...draft, gymId: 'gym-main', gymName: 'Main Gym', workoutName: 'Unfinished workout' });
  await client.eval(`localStorage.setItem(${JSON.stringify(draftKey)}, ${JSON.stringify(otherDraft)})`);
  await clickWhenReady(button('Repeat'), 'repeat from history');
  await waitForUI(`Boolean(${button('Replace')})`, 'draft replacement confirmation');
  assertTrue(await client.eval(`localStorage.getItem(${JSON.stringify(draftKey)})`) === otherDraft,
    'Waiting for a choice leaves the original draft unchanged');
  await assertNoOverflow('draft replacement confirmation');
  await clickWhenReady(button('Resume'), 'keep existing workout');
  await waitForUI(`Boolean(${button('Unfinished workout')}) &&
    !document.querySelector('[role="alertdialog"]') && document.body.innerText.includes('1/2 sets')`,
    'resume in-progress sets instead of repeating history');
  await waitForUI(`Boolean(${button('Gear: Main Gym')})`, 'resumed sets keep their original gym when the default differs');

  // 9. A unit switch keeps saved workouts and each gym's equipment inventory intact.
  const editMainGym = `document.querySelector('button[aria-label="Edit Main Gym"]')`;
  const gymDialog = `document.querySelector('[role="dialog"]')`;
  const mainGymRow = `${editMainGym}?.parentElement`;
  const proMode = `[...document.querySelectorAll('button[aria-pressed]')].find(b => b.textContent.includes('Pro UI'))`;
  const darkMode = `[...document.querySelectorAll('[role="switch"]')].find(b => b.parentElement.innerText.includes('Dark Mode'))`;
  const switchUnit = async (unit) => {
    const toggle = button(unit);
    await clickWhenReady(toggle, `switch to ${unit}`);
    await waitForUI(`${toggle}?.getAttribute('aria-pressed') === 'true' && !${toggle}?.disabled`, `${unit} preference saved`);
  };
  const setTheme = async (theme) => {
    const isDark = theme === 'dark';
    await waitForUI(`Boolean(${darkMode})`, 'dark mode control');
    if (await client.eval(`${darkMode}.getAttribute('aria-checked') !== '${isDark}'`)) {
      await clickWhenReady(darkMode, `switch to ${theme} theme`);
    }
    await waitForUI(`document.documentElement.classList.contains('dark') === ${isDark}`, `${theme} theme applied`);
  };
  const openMainGym = async (barLabel, layout) => {
    await clickWhenReady(editMainGym, 'edit Main Gym');
    await waitForUI(`${gymDialog}?.innerText.includes(${JSON.stringify(barLabel)})`, `Main Gym editor showing ${barLabel}`);
    await assertNoOverflow(`gym editor ${layout}`);
    assertTrue(await client.eval(`(() => {
      const dialog = ${gymDialog};
      return dialog.scrollWidth <= dialog.clientWidth + 1;
    })()`), `Gym editor has no internal horizontal overflow in ${layout}`);
  };
  const saveMainGym = async (bar, unit) => {
    await clickWhenReady(button(`${bar} ${unit}`, gymDialog), `select ${bar} ${unit} bar`);
    await clickWhenReady(button('Save Gym', gymDialog), 'save Main Gym inventory');
    await waitForUI(`!${gymDialog} && ${mainGymRow}?.innerText.includes('Bar ${bar}${unit}')`, `Main Gym saved at ${bar} ${unit}`);
  };
  const closeGymEditor = async () => {
    await clickWhenReady(`${gymDialog}?.querySelector('button[aria-label="Close"]')`, 'close Main Gym editor');
    await waitForUI(`!${gymDialog}`, 'gym editor closed');
  };
  const draftWeightsVisible = (completed, pending) => `(() => {
    const values = [...document.querySelectorAll('main input[type="number"]')].map(input => Number(input.value));
    return values.includes(${completed}) && values.includes(${pending}) && document.body.innerText.includes('1/2 sets');
  })()`;

  await navigateAndWait('/settings');
  await setTheme('light');
  await openMainGym('Bar 20 kg', 'Beginner light');
  await saveMainGym(15, 'kg');
  await clickWhenReady(`${mainGymRow}?.querySelector('button[aria-pressed]')`, 'activate Main Gym');
  await switchUnit('lbs');
  await setTheme('dark');
  await openMainGym('Bar 45 lbs', 'Beginner dark');
  await saveMainGym(35, 'lbs');

  await clickWhenReady(proMode, 'switch to Pro UI');
  await waitForUI(`${proMode}?.getAttribute('aria-pressed') === 'true'`, 'Pro UI selected');
  await openMainGym('Bar 35 lbs', 'Pro dark');
  await closeGymEditor();
  await navigateAndWait(`/workout/summary/${savedWorkout.id}`);
  await waitForUI(`document.body.innerText.includes('66.14lbs × 8')`, 'saved workout displayed in pounds');
  assertTrue(savedWorkout.weightUnit === 'kg' && JSON.stringify(await readStore('sessions')) === JSON.stringify(savedSessions),
    'Switching units preserves the original kilogram session records');
  assertTrue(JSON.stringify(await readStore('programs')) === JSON.stringify(savedPrograms),
    'Switching units preserves original saved programs');

  await navigateAndWait('/quick-workout');
  await waitForUI(draftWeightsVisible(66.14, 71.65), 'completed and pending draft loads displayed in pounds');
  const sourceDraft = await client.eval(`JSON.parse(localStorage.getItem(${JSON.stringify(draftKey)}))`);
  assertTrue(sourceDraft.weightUnit === 'kg' && sourceDraft.exercises[0].sets[0].weight === 30,
    'Viewing the draft in pounds keeps its original kilogram values until edited');
  await assertNoOverflow('Pro dark workout in pounds');

  await navigateAndWait('/settings');
  await switchUnit('kg');
  await setTheme('light');
  await openMainGym('Bar 15 kg', 'Pro light');
  await closeGymEditor();
  await navigateAndWait('/quick-workout');
  await waitForUI(draftWeightsVisible(30, 32.5), 'draft loads restored in kilograms');
  await waitForUI(`Boolean(${button('Gear: Main Gym')})`, 'active gym carried through the unit switch');
  await clickWhenReady(button('Snap Loads'), 'snap draft loads to Main Gym weights');
  await waitForUI(draftWeightsVisible(30, 32), 'pending dumbbell load snapped to the gym rack');
  const expectedSnappedSets = [draftSets[0], { ...draftSets[1], weight: 32 }];
  await waitForUI(`(() => {
    const draft = JSON.parse(localStorage.getItem(${JSON.stringify(draftKey)}));
    const sets = draft?.exercises?.[0]?.sets;
    const expected = ${JSON.stringify(expectedSnappedSets)};
    return draft?.weightUnit === 'kg' && sets?.length === expected.length &&
      expected.every((set, index) => Object.entries(set).every(([key, value]) => sets[index][key] === value));
  })()`, 'snapped draft preserves the completed set and changes only the pending load');
  await assertNoOverflow('Pro light workout in kilograms');

  // 10. Export and restore a local backup, including media, with guarded atomic import.
  const checkin = {
    id: 'smoke-backup-checkin', date: startTime, sleep: 4, energy: 3, soreness: 4,
    stress: 4, score: 75, note: 'Exported check-in',
  };
  const photo = {
    id: 'smoke-backup-photo', date: startTime, pose: 'front', note: 'Exported photo',
    dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  };
  const recordedBytes = [26, 69, 223, 163];
  const review = {
    id: 'smoke-backup-review', sessionId: savedWorkout.id, exerciseId: draft.exercises[0].id,
    exerciseName: draft.exercises[0].name, profileId: 'bench', date: startTime,
    durationMs: 2000, repCount: 1, overallScore: 80, avgRomPct: 92, avgEccentricSec: 1,
    avgConcentricSec: 1, velocityDropPct: 0, estimatedRpe: null, topCues: ['Control the descent'],
    reps: [], faults: [], frames: [], videoMimeType: 'video/webm', videoSizeBytes: recordedBytes.length,
  };
  const mediaStores = ['readinessCheckins', 'progressPhotos', 'formReviews'];
  const editBackupFixtures = (edits, stores = mediaStores) => client.eval(`new Promise((resolve, reject) => {
    const open = indexedDB.open(${JSON.stringify(dbName)});
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(${JSON.stringify(stores)}, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      ${edits}
      db.close();
    };
  })`);
  await editBackupFixtures(`
    tx.objectStore('readinessCheckins').put(${JSON.stringify(checkin)});
    tx.objectStore('progressPhotos').put(${JSON.stringify(photo)});
    tx.objectStore('formReviews').put({ ...${JSON.stringify(review)},
      videoBlob: new Blob([Uint8Array.from(${JSON.stringify(recordedBytes)})], { type: 'video/webm' }) });
  `);

  await navigateAndWait('/settings');
  const settingsAction = (label) => `[...document.querySelectorAll('main button h3')]
    .find(heading => heading.textContent?.trim() === ${JSON.stringify(label)})?.closest('button')`;
  await client.send('Browser.setDownloadBehavior', { behavior: 'deny' });
  await client.eval(`(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = function (blob) {
      if (blob.type === 'application/json') {
        window.exportedBackup = blob.text();
        URL.createObjectURL = create;
      }
      return create.call(this, blob);
    };
  })()`);
  await clickWhenReady(settingsAction('Export Data'), 'export backup');
  await waitForUI('Boolean(window.exportedBackup)', 'JSON backup download');
  const exportedText = await client.eval('window.exportedBackup');
  const exportedBackup = JSON.parse(exportedText);
  assertTrue(exportedBackup.formatVersion === 1, 'JSON backup identifies format version 1');
  const assertRecordFields = (actual, expected, label) => {
    for (const [key, value] of Object.entries(expected)) {
      assertTrue(JSON.stringify(actual?.[key]) === JSON.stringify(value), `${label} preserves ${key}`);
    }
  };
  for (const [store, fixture] of Object.entries({
    readinessCheckins: checkin, progressPhotos: photo, formReviews: review,
  })) {
    assertTrue(Array.isArray(exportedBackup[store]), `JSON backup includes the ${store} array`);
    assertRecordFields(exportedBackup[store].find(row => row.id === fixture.id), fixture, `Exported ${store}`);
  }

  // Give the import an existing row to overwrite and missing rows to restore.
  await editBackupFixtures(`
    tx.objectStore('readinessCheckins').put(${JSON.stringify({ ...checkin, note: 'Local edit after export' })});
    tx.objectStore('progressPhotos').delete(${JSON.stringify(photo.id)});
    tx.objectStore('formReviews').delete(${JSON.stringify(review.id)});
  `);
  const backupStores = [
    'programs', 'sessions', ...mediaStores, 'goals', 'measurements', 'customExercises',
    'dailyFuelLogs', 'cardioLogs', 'analytics', 'settings', 'syncMetadata',
  ];
  const readBackupStores = () => Promise.all(backupStores.map(name => readStore(name)));
  const beforeImport = JSON.stringify(await readBackupStores());
  const draftBeforeImport = await client.eval(`localStorage.getItem(${JSON.stringify(draftKey)})`);
  const assertBackupUnchanged = async label => {
    assertTrue(JSON.stringify(await readBackupStores()) === beforeImport, `${label} leaves IndexedDB unchanged`);
    assertTrue(await client.eval(`localStorage.getItem(${JSON.stringify(draftKey)})`) === draftBeforeImport,
      `${label} preserves the active draft`);
  };

  const backupDialog = title => `[...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')]
    .find(dialog => document.getElementById(dialog.getAttribute('aria-labelledby'))?.textContent?.trim() === ${JSON.stringify(title)})`;
  const selectBackupFile = async content => {
    const input = `${backupDialog('Data Transfer')}?.querySelector('input[type="file"][accept=".json"]')`;
    await clickWhenReady(settingsAction('Data Transfer'), 'open Data Transfer');
    await waitForUI(`Boolean(${input})`, 'JSON backup file input');
    await client.eval(`(() => {
      const input = ${input};
      const transfer = new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(content)}], 'smoke-backup.json', { type: 'application/json' }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitForUI(`!${backupDialog('Data Transfer')}`, 'close Data Transfer after file selection');
  };
  const dismissBackupAlert = async title => {
    const dialog = backupDialog(title);
    await waitForUI(`Boolean(${dialog})`, title);
    await clickWhenReady(button('OK', dialog), `dismiss ${title}`);
    await waitForUI(`!${dialog}`, `close ${title}`);
  };

  await selectBackupFile('{ invalid JSON');
  await dismissBackupAlert('Invalid backup');
  await assertBackupUnchanged('Invalid JSON');
  await selectBackupFile(JSON.stringify({ ...exportedBackup, sessions: [...exportedBackup.sessions, null] }));
  await dismissBackupAlert('Invalid backup');
  await assertBackupUnchanged('Malformed session in backup');

  const previewDialog = backupDialog('Import backup?');
  const confirmImport = button('Import backup', previewDialog);
  await selectBackupFile(exportedText);
  await waitForUI(`Boolean(${confirmImport})`, 'backup import preview');
  const previewText = await client.eval(`${previewDialog}?.textContent`);
  for (const [store, label] of Object.entries({
    programs: 'programs', sessions: 'workouts', readinessCheckins: 'check-ins',
    progressPhotos: 'photos', formReviews: 'form reviews',
  })) {
    assertTrue(previewText.includes(`${exportedBackup[store].length} ${label}`), `Preview counts ${label}`);
  }
  await assertBackupUnchanged('Previewing the backup');
  await assertNoOverflow('backup import preview');
  await clickWhenReady(button('Cancel', previewDialog), 'cancel backup import');
  await waitForUI(`!${previewDialog}`, 'close canceled preview');
  await assertBackupUnchanged('Canceling import');

  await selectBackupFile(exportedText);
  await client.eval(`(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === 'formReviews' && args[0].id === ${JSON.stringify(review.id)}) {
        IDBObjectStore.prototype.put = put;
        request.addEventListener('success', () => {
          window.backupReviewWriteAborted = true;
          this.transaction.abort();
        }, { once: true });
      }
      return request;
    };
  })()`);
  await clickWhenReady(confirmImport, 'attempt to import backup');
  await dismissBackupAlert('Import failed');
  assertTrue(await client.eval('window.backupReviewWriteAborted === true'), 'Import was aborted after writing the form review');
  await assertBackupUnchanged('Aborted backup transaction');

  // Simulate an older backup that carried redundant per-exercise history.
  const exportedSession = exportedBackup.sessions.find(row => row.id === savedWorkout.id);
  assertTrue(exportedSession?.exercisesSnapshot?.[0], 'JSON backup includes the saved workout snapshot');
  exportedSession.exercisesSnapshot[0].history = [{ sessionId: savedWorkout.id, date: savedWorkout.date, sets: savedSets }];
  await selectBackupFile(JSON.stringify(exportedBackup));
  await clickWhenReady(confirmImport, 'retry backup import');
  await dismissBackupAlert('Backup imported');
  const [afterPrograms, afterSessions, afterCheckins, afterPhotos] = await readBackupStores();
  assertTrue(afterPrograms.length === savedPrograms.length && afterSessions.length === savedSessions.length,
    'Import merges existing workout and program IDs');
  assertRecordFields(afterCheckins.find(row => row.id === checkin.id), checkin, 'Restored check-in');
  assertRecordFields(afterPhotos.find(row => row.id === photo.id), photo, 'Restored photo');
  const restoredReviews = await readStore('formReviews', `async rows => Promise.all(rows.map(async row => ({
    ...row, videoBlob: row.videoBlob instanceof Blob ? {
      bytes: Array.from(new Uint8Array(await row.videoBlob.arrayBuffer())), type: row.videoBlob.type,
    } : null,
  })))`);
  const restoredReview = restoredReviews.find(row => row.id === review.id);
  assertRecordFields(restoredReview, review, 'Restored form review');
  assertRecordFields(restoredReview?.videoBlob, { bytes: recordedBytes, type: 'video/webm' }, 'Restored review clip');
  const restoredSession = afterSessions.find(row => row.id === savedWorkout.id);
  assertRecordFields(restoredSession, { workoutName: draftTitle, weightUnit: 'kg' }, 'Restored session');
  assertRecordFields(restoredSession?.exercisesSnapshot?.[0], { sets: savedSets, history: [] }, 'Restored workout snapshot');
  assertTrue(await client.eval(`localStorage.getItem(${JSON.stringify(draftKey)})`) === draftBeforeImport,
    'Successful import preserves the active draft');

  // 11. Observe real IndexedDB reads on cold launches with restored media.
  const mediaProbe = await client.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.mediaReads = [];
      for (const proto of [IDBObjectStore.prototype, IDBIndex.prototype]) {
        for (const method of ['get', 'getAll', 'openCursor']) {
          const original = proto[method];
          proto[method] = function (...args) {
            const store = this.objectStore?.name ?? this.name;
            if (['progressPhotos', 'formReviews'].includes(store)) {
              window.mediaReads.push([store, this.name, method]);
            }
            return original.apply(this, args);
          };
        }
      }`,
  });
  for (const route of ['/', '/quick-workout']) {
    await navigateAndWait(route);
    assertTrue(await client.eval('window.mediaReads.length === 0'), `No startup media reads at ${route}`);
  }
  await navigateAndWait(`/workout/summary/${savedWorkout.id}`);
  await waitForUI("document.body.textContent.includes('Video + Skeleton')", 'restored session review');
  assertTrue(await client.eval(`window.mediaReads.some(([, name]) => name === 'by-session') &&
    window.mediaReads.every(([store, name, method]) => store === 'formReviews' && (name === 'by-session' || method === 'get'))`),
    'Summary reads only reviews linked to the session');
  await navigateAndWait('/settings');
  await waitForUI("document.body.textContent.includes('1 / 15 local clips')", 'restored clip count');
  assertTrue(await client.eval(`window.mediaReads.length > 0 &&
    window.mediaReads.every(([store, , method]) => store === 'formReviews' && method === 'openCursor')`),
    'Settings computes clip statistics without loading the media library');
  await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: mediaProbe.identifier });
  await clickWhenReady(button('Clear Clips'), 'clear the synthetic backup clip');
  await waitForUI("document.body.textContent.includes('0 / 15 local clips')", 'updated clip count');
  await navigateAndWait(`/workout/summary/${savedWorkout.id}`);
  await waitForUI(`Boolean(${byLabel('Form Check Reviews')})`, 'review retained after clearing clips');
  assertTrue(await client.eval("!document.body.textContent.includes('Video + Skeleton')"),
    'The review no longer offers the deleted clip');
  await navigateAndWait('/stats');
  await waitForUI("document.body.textContent.includes('Progress Photos (1)')", 'restored Analytics photo');
  await assertNoOverflow('Analytics with restored media');

  // 12. Exercise the floating timer on fresh mobile workouts in both themes and UI modes.
  const beginnerMode = `[...document.querySelectorAll('button[aria-pressed]')].find(b => b.textContent.includes('Beginner UI'))`;
  const timerExercise = {
    ...draft.exercises[0],
    name: 'Bench Press',
    sets: [draftSets[0], draftSets[1], { ...draftSets[1], id: 'timer-set-3' }],
  };
  const timerDraft = JSON.stringify({ ...draft, workoutName: 'Floating Timer Smoke Test', exercises: [timerExercise] });
  const floatControl = button('Float timer over other apps');
  const closeFloatControl = button('Close floating timer');
  const timerProbe = `(() => {
    const test = window.floatingTimerTest = { now: Date.now(), video: null };
    Date.now = () => test.now;
    const frames = new WeakMap();
    const canvases = new WeakMap();
    const fillRect = CanvasRenderingContext2D.prototype.fillRect;
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillRect = function (...args) {
      const [x, y, width, height] = args;
      if (x === 0 && y === 0 && width === this.canvas.width && height === this.canvas.height) {
        frames.set(this.canvas, []);
      }
      return fillRect.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fillText = function (value, ...args) {
      frames.get(this.canvas)?.push(value);
      return fillText.call(this, value, ...args);
    };
    const captureStream = HTMLCanvasElement.prototype.captureStream;
    HTMLCanvasElement.prototype.captureStream = function (...args) {
      const stream = captureStream.apply(this, args);
      canvases.set(stream, this);
      return stream;
    };
    Object.defineProperty(test, 'frame', { get: () => frames.get(canvases.get(test.video?.srcObject)) });
    // Headless Chrome may not expose the system PiP window. Keep native canvas capture and video playback.
    Object.defineProperties(document, {
      pictureInPictureEnabled: { value: true },
      pictureInPictureElement: { get: () => test.video },
    });
    HTMLVideoElement.prototype.requestPictureInPicture = async function () {
      if (!canvases.has(this.srcObject) || this.paused) throw new Error('PiP requires a playing canvas video');
      test.video = this;
      test.track = this.srcObject.getVideoTracks()[0];
      this.dispatchEvent(new Event('enterpictureinpicture'));
      return new EventTarget();
    };
    document.exitPictureInPicture = async () => {
      const video = test.video;
      test.video = null;
      video?.dispatchEvent(new Event('leavepictureinpicture'));
    };
  })()`;

  for (const [theme, mode, modeControl] of [
    ['light', 'Beginner', beginnerMode], ['dark', 'Beginner', beginnerMode],
    ['light', 'Pro', proMode], ['dark', 'Pro', proMode],
  ]) {
    const layout = `${mode} ${theme}`;
    await navigateAndWait('/settings');
    await setTheme(theme);
    if (await client.eval(`${modeControl}?.getAttribute('aria-pressed') !== 'true'`)) {
      await clickWhenReady(modeControl, `switch to ${mode} UI`);
      await waitForUI(`${modeControl}?.getAttribute('aria-pressed') === 'true'`, `${mode} UI selected`);
    }
    await client.eval(`localStorage.setItem(${JSON.stringify(draftKey)}, ${JSON.stringify(timerDraft)})`);
    await navigateAndWait('/quick-workout');
    await waitForUI(`Boolean(${button('Floating Timer Smoke Test')}) && document.body.innerText.includes('1/3 sets')`,
      `floating timer draft in ${layout}`);
    assertTrue(await client.eval(`document.documentElement.classList.contains('dark') === ${theme === 'dark'}`),
      `Workout preserves the ${theme} theme`);
    await client.eval(timerProbe);

    const test = 'window.floatingTimerTest';
    const frameMatches = (heading, time, set) => `(() => {
      const frame = ${test}.frame;
      return frame?.[0] === ${JSON.stringify(heading)} && frame[1] === ${JSON.stringify(time)} &&
        frame[2] === 'Next: Bench Press' && frame[3] === 'Set ${set} of 3';
    })()`;
    const waitForFrame = (heading, time, set) => waitForUI(frameMatches(heading, time, set),
      `floating timer ${heading} ${time} for set ${set} in ${layout}`);
    const advanceTimer = ms => client.eval(`${test}.now += ${ms}`);
    await clickWhenReady(byLabel('Start Rest Timer'), `start a rest in ${layout}`);
    await clickWhenReady(floatControl, `float the rest timer in ${layout}`);
    await waitForFrame('REST', '1:30', 2);
    await waitForUI(`Boolean(${closeFloatControl})`, `floating window close control in ${layout}`);
    await assertNoOverflow(`floating timer ${layout}`);
    await client.capture(`05_floating_timer_${mode.toLowerCase()}_${theme}`);
    await clickWhenReady(byLabel('Pause rest timer'), `pause floating timer in ${layout}`);
    await waitForFrame('PAUSED', '1:30', 2);
    await advanceTimer(2_000);
    assertTrue(await client.eval(`new Promise(resolve => setTimeout(() => resolve(${frameMatches('PAUSED', '1:30', 2)}), 400))`),
      `Advancing the clock leaves the floating countdown paused in ${layout}`);
    await clickWhenReady(button('+15s'), `extend paused floating timer in ${layout}`);
    await waitForFrame('PAUSED', '1:45', 2);
    await clickWhenReady(button('-15s'), `shorten paused floating timer in ${layout}`);
    await waitForFrame('PAUSED', '1:30', 2);
    await clickWhenReady(byLabel('Resume rest timer'), `resume floating timer in ${layout}`);
    await waitForFrame('REST', '1:30', 2);

    // A second Chrome tab gives the workout a real hidden visibility state. The controlled clock
    // crosses the deadline without relying on Chrome's background timer cadence for exact values.
    const { targetId: backgroundTab } = await client.send('Target.createTarget', { url: 'about:blank' });
    try {
      await client.send('Target.activateTarget', { targetId: backgroundTab });
      await waitForUI('document.hidden', `workout tab backgrounded in ${layout}`);
      await advanceTimer(88_000);
      await waitForFrame('REST', '0:02', 2);
      await advanceTimer(2_000);
      await waitForFrame('REST COMPLETE', 'GO', 2);
      assertTrue(await client.eval('document.hidden'), `Floating timer completed while hidden in ${layout}`);
    } finally {
      await client.send('Target.closeTarget', { targetId: backgroundTab });
      await client.send('Page.bringToFront');
    }
    await waitForUI(`!document.hidden && !${byLabel('Skip rest timer')}`, `return after background rest in ${layout}`);

    await clickWhenReady(byLabel('Complete set 2'), `complete set two in ${layout}`);
    await waitForFrame('REST', '1:30', 3);
    await clickWhenReady(closeFloatControl, `close floating window in ${layout}`);
    await waitForUI(`${test}.video === null && ${test}.track.readyState === 'ended' && Boolean(${floatControl})`,
      `floating timer released the stream in ${layout}`);
  }

  // 13. Learn a smaller squat increase, adjust it, reload the draft and return to the plan.
  const coachPath = '/workout/coach-program/coach-day';
  const coachKey = 'dragoriano_session_coach-program_coach-day';
  const coachExercise = {
    ...draft.exercises[0], id: 'coach-lift', name: 'Barbell Back Squat', equipment: 'Barbell',
    primaryMuscle: 'Quads', sets: [{ id: 'coach-set', weight: 65, reps: 8, completed: false }],
  };
  const coachProgram = {
    id: 'coach-program', status: 'paused', name: 'Progression test', weightUnit: 'kg', theme: 'indigo',
    createdAt: startTime, updatedAt: startTime,
    days: [{ id: 'coach-day', name: 'Squat day', order: 0, exercises: [coachExercise] }],
  };
  const coachSessions = [60, 62.5, 65].map((weight, i) => ({
    id: 'coach-history-' + i, date: startTime - (12 - i * 3) * 86400000, programId: 'coach-program',
    dayId: 'coach-day', weightUnit: 'kg', totalVolume: 8 * weight, PRs: [], duration: 120,
    exercisesSnapshot: [{ ...coachExercise, sets: [{ ...coachExercise.sets[0], weight, completed: true }] }],
  }));
  await editBackupFixtures(`
    tx.objectStore('programs').put(${JSON.stringify(coachProgram)});
    for (const row of ${JSON.stringify(coachSessions)}) tx.objectStore('sessions').put(row);
  `, ['programs', 'sessions']);
  const savedCoachSet = `JSON.parse(localStorage.getItem('${coachKey}'))?.exercises[0].sets[0]`;
  const coachWeight = `document.querySelector('main input[type="number"][placeholder="0"]')`;
  for (const [theme, modeControl] of [['light', beginnerMode], ['dark', proMode]]) {
    await navigateAndWait('/settings');
    await setTheme(theme);
    await clickWhenReady(modeControl, 'choose coach UI mode');
    await waitForUI(`${modeControl}?.getAttribute('aria-pressed') === 'true'`, 'coach UI mode');
    await navigateAndWait(coachPath);
    await waitForUI(`document.body.innerText.includes('Smart Coach v4') &&
      ${savedCoachSet}?.coachTarget?.weight === 67.5 && ${coachWeight}?.value === '67.5'`, 'personal squat step');
    await clickWhenReady(`[...document.querySelectorAll('summary')].find(el => el.textContent.includes('Why this target?'))`,
      'coach reasoning');
    await waitForUI("document.body.innerText.includes('3 logged')", 'coach evidence');
    await client.eval("document.querySelector('details[open]').scrollIntoView({ block: 'center' })");
    await assertNoOverflow('personalized coach ' + theme);
    await client.capture('06_smart_coach_' + theme);
    // The workout remains open while a signed-out user previews or replaces an attachment.
    await clickWhenReady(byLabel('Report a bug'), 'open bug report');
    const preview = "document.querySelector('img[alt=\"Screenshot preview\"]')";
    await waitForUI(`${preview}?.naturalWidth > 0`, 'automatic screenshot');
    assertTrue(await client.eval(`(() => {
      const image = ${preview};
      const canvas = document.createElement('canvas');
      canvas.width = 100; canvas.height = 200;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const red = pixels.filter((_, index) => index % 4 === 0);
      return image.src.startsWith('data:image/jpeg;') && image.naturalHeight <= 1600 &&
        Math.max(...red) - Math.min(...red) > 90 && ${button('Send report')}.disabled &&
        !document.querySelector('[role="dialog"] input[type="checkbox"]').checked;
    })()`), 'nonblank JPEG and explicit opt-in before sending');
    await assertNoOverflow('bug report ' + theme);
    await client.capture('07_report_' + theme);
    await client.eval(`(async () => {
      const file = new File([await (await fetch(${preview}.src)).blob()], 'example.jpg', {type:'image/jpeg'});
      const input = document.querySelector('[role="dialog"] input[type="file"]');
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitForUI(`${preview}?.naturalWidth > 0`, 'replacement image preview');
    await clickWhenReady(byLabel('Remove screenshot'), 'remove screenshot');
    await waitForUI(`!${preview} && Boolean(${button('Attach image')})`, 'no attachment');
    await clickWhenReady("document.querySelector('[role=\"dialog\"] [aria-label=\"Close\"]')", 'return to workout');
    await waitForUI(`!${button('Send report')} && ${coachWeight}?.value === '67.5'`, 'workout unchanged');
    await client.eval(`(() => {
      const input = ${coachWeight};
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '65');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await waitForUI(`${savedCoachSet}?.weight === 65 && ${savedCoachSet}?.coachTarget?.weight === 67.5`,
      'draft separates logged and recommended loads');
    await navigateAndWait(coachPath);
    await clickWhenReady(button('Use coach target'), 'restore original coach target after reload');
    await waitForUI(`${savedCoachSet}?.weight === 67.5 && ${coachWeight}?.value === '67.5'`, 'restored coach weight');
  }
  await clickWhenReady(byLabel('Complete set 1'), 'complete prescribed set');
  await clickWhenReady(button('Finish Workout'), 'finish coached workout');
  await clickWhenReady(button('Finish'), 'save coached workout');
  await waitForUI("location.pathname.includes('/workout/summary/')", 'coached workout saved');
  const coached = (await readStore('sessions')).find(row => row.programId === 'coach-program' &&
    !row.id.startsWith('coach-history-'));
  const performed = coached?.exercisesSnapshot[0].sets[0];
  assertTrue(performed?.completed && performed.weight === 67.5 && performed.coachTarget?.weight === 67.5,
    'Finished workout retains the suggested and performed load');
  const feedbackSection = 'document.querySelector(\'section[aria-label="Coach feedback"]\')';
  const rating = (label) => button(label, feedbackSection);
  const savedRating = async () => {
    const row = (await readStore('sessions')).find(session => session.id === coached.id);
    const { feedback, feedbackAt, ...target } = row.exercisesSnapshot[0].sets[0].coachTarget;
    assertTrue(feedbackAt === row.updatedAt && row.workoutUpdatedAt === coached.updatedAt,
      'Rating changes have a timestamp independent of the logged workout');
    const vote = row.coachRatings?.[row.exercisesSnapshot[0].id];
    assertTrue(vote?.updatedAt === row.updatedAt && vote.feedback === feedback,
      'The exercise keeps the latest vote even when it is cleared');
    delete row.coachRatings;
    delete row.workoutUpdatedAt;
    const expected = structuredClone(coached);
    expected.updatedAt = row.updatedAt;
    row.exercisesSnapshot[0].sets[0].coachTarget = target;
    assertTrue(row.updatedAt > coached.updatedAt && JSON.stringify(row) === JSON.stringify(expected),
      'Saving feedback changes only the rating and edit timestamp');
    return feedback;
  };
  const coachedSummary = `/workout/summary/${coached.id}`;
  await clickWhenReady(rating('Too hard'), 'rate the squat target');
  await waitForUI(`${rating('Too hard')}?.getAttribute('aria-pressed') === 'true'`, 'coach feedback selected');
  assertTrue(await savedRating() === 'too_hard', 'Coach feedback is saved in the workout history');
  await assertNoOverflow('coach feedback Pro dark');
  await client.eval(`${feedbackSection}?.scrollIntoView({ block: 'center' })`);
  await client.capture('13_coach_feedback_pro_dark');

  await navigateAndWait('/settings');
  await setTheme('light');
  await clickWhenReady(beginnerMode, 'switch feedback to Beginner UI');
  await waitForUI(`${beginnerMode}?.getAttribute('aria-pressed') === 'true'`, 'Beginner feedback UI saved');
  await navigateAndWait(coachedSummary);
  await waitForUI(`${rating('Too hard')}?.getAttribute('aria-pressed') === 'true'`, 'coach feedback survives reload');
  await assertNoOverflow('coach feedback Beginner light');
  await client.eval(`${feedbackSection}?.scrollIntoView({ block: 'center' })`);
  await client.capture('13_coach_feedback_beginner_light');
  await clickWhenReady(rating('Too hard'), 'clear coach feedback');
  await waitForUI(`${rating('Too hard')}?.getAttribute('aria-pressed') === 'false'`, 'coach feedback cleared');
  assertTrue(await savedRating() === undefined, 'Cleared feedback is removed from the saved workout');
  await clickWhenReady(rating('Helpful'), 'save a different coach rating');
  await waitForUI(`${rating('Helpful')}?.getAttribute('aria-pressed') === 'true'`, 'different coach rating saved');
  assertTrue(await savedRating() === 'helpful', 'Workout history keeps the replacement rating');

  // 14. Compare and preview adaptive days on Home.
  const adaptiveNow = Date.now();
  const chestExercise = {
    ...draft.exercises[0], id: 'adaptive-bench', primaryMuscle: 'Chest',
    sets: [{ ...draftSets[1], id: 'adaptive-bench-set' }],
  };
  const coreExercise = {
    ...draft.exercises[0], id: 'adaptive-crunch', name: 'Cable Crunch', primaryMuscle: 'Core',
    sets: [{ ...draftSets[1], id: 'adaptive-crunch-set' }],
  };
  const legExercise = {
    ...draft.exercises[0], id: 'adaptive-leg-extension', name: 'Leg Extension', primaryMuscle: 'Quads',
    sets: [1, 2].map(i => ({ ...draftSets[1], id: `adaptive-leg-set-${i}` })),
  };
  const plannedDay = { id: 'adaptive-planned', name: 'Chest training', order: 0, exercises: [chestExercise] };
  const alternateDay = { id: 'adaptive-alternate', name: 'Core training', order: 1, exercises: [coreExercise] };
  const legDay = { id: 'adaptive-legs', name: 'Leg training', order: 2, exercises: [legExercise] };
  const adaptiveProgram = {
    ...coachProgram, id: 'adaptive-program', status: 'active', name: 'Adaptive workout test',
    createdAt: adaptiveNow, updatedAt: adaptiveNow, weekdaySchedule: {}, days: [plannedDay, alternateDay, legDay],
  };
  const adaptiveHistory = {
    id: 'adaptive-history', date: adaptiveNow - 12 * 3_600_000, weightUnit: 'kg',
    totalVolume: 1200, PRs: [], duration: 300,
    exercisesSnapshot: [{
      ...chestExercise,
      sets: [1, 2, 3].map(i => ({
        id: `adaptive-history-set-${i}`, weight: 50, reps: 8, completed: true, setType: 'working', rpe: 9,
      })),
    }],
  };
  const historyBeforeAdaptive = await readStore('sessions');
  const draftsBeforeAdaptive = await client.eval(`(() => {
    const keys = Object.keys(localStorage).filter(key => key.startsWith('dragoriano_session_'));
    return keys.map(key => {
      const value = localStorage.getItem(key);
      localStorage.removeItem(key);
      return [key, value];
    });
  })()`);
  await editBackupFixtures(`
    tx.objectStore('programs').put(${JSON.stringify(adaptiveProgram)});
    tx.objectStore('sessions').clear();
    tx.objectStore('sessions').put(${JSON.stringify(adaptiveHistory)});
  `, ['programs', 'sessions']);

  const previewDay = byLabel(`Preview ${alternateDay.name}`);
  const restoreDay = byLabel(`Restore ${plannedDay.name}`);
  const compareWorkouts = byLabel('Compare workouts');
  const comparisonDays = [plannedDay.name, alternateDay.name, legDay.name];
  const comparisonDialog = `[...document.querySelectorAll('[role="dialog"], dialog[open]')].find(dialog =>
    (dialog.getAttribute('aria-label') ??
      document.getElementById(dialog.getAttribute('aria-labelledby'))?.textContent?.trim()) === 'Compare workouts')`;
  const comparisonPreview = (name) =>
    `${comparisonDialog}?.querySelector(${JSON.stringify('button[aria-label="Preview ' + name + '"]')})`;
  const captureAdaptive = async (name) => {
    await client.eval(`(async () => {
      await new Promise(requestAnimationFrame);
      await Promise.allSettled(document.getAnimations()
        .filter(animation => animation instanceof CSSTransition)
        .map(animation => animation.finished));
    })()`);
    await client.capture(name);
  };
  const workoutHeadingVisible = (name) => `[...document.querySelectorAll('main h2')].some(h => h.textContent === ${JSON.stringify(name)})`;
  const startWorkout = button('Start Workout', "document.querySelector('main')");
  for (const [theme, mode, modeControl] of [
    ['light', 'Beginner', beginnerMode], ['dark', 'Beginner', beginnerMode],
    ['light', 'Pro', proMode], ['dark', 'Pro', proMode],
  ]) {
    const layout = `${mode} ${theme}`;
    await navigateAndWait('/settings');
    await setTheme(theme);
    if (await client.eval(`${modeControl}?.getAttribute('aria-pressed') !== 'true'`)) {
      await clickWhenReady(modeControl, `switch to ${mode} UI for adaptive workout`);
      await waitForUI(`${modeControl}?.getAttribute('aria-pressed') === 'true'`, `${mode} UI selected`);
    }
    await navigateAndWait('/');
    await waitForUI(`${workoutHeadingVisible(plannedDay.name)} && Boolean(${previewDay}) && Boolean(${compareWorkouts}) && Boolean(${startWorkout})`,
      `planned Home workout in ${layout}`);
    await assertNoOverflow(`adaptive suggestion in ${layout}`);
    await captureAdaptive(`08_adaptive_${mode}_${theme}`);

    await clickWhenReady(previewDay, `preview ${alternateDay.name} in ${layout}`);
    await waitForUI(`${workoutHeadingVisible(alternateDay.name)} && !${workoutHeadingVisible(plannedDay.name)} && Boolean(${restoreDay}) && Boolean(${startWorkout})`,
      `alternate Home workout in ${layout}`);
    await assertNoOverflow(`adaptive preview in ${layout}`);
    assertTrue(await client.eval(`document.querySelector('main').innerText.includes(${JSON.stringify(coreExercise.name)})`),
      'Preview includes the exercises before starting');
    await captureAdaptive(`09_preview_${mode}_${theme}`);
    await clickWhenReady(restoreDay, `restore ${plannedDay.name} in ${layout}`);
    await waitForUI(`${workoutHeadingVisible(plannedDay.name)} && Boolean(${previewDay}) && !${restoreDay} && Boolean(${startWorkout})`,
      `restored Home workout in ${layout}`);

    await clickWhenReady(compareWorkouts, `compare adaptive workouts in ${layout}`);
    await waitForUI(`(() => {
      const dialog = ${comparisonDialog};
      return Boolean(dialog?.getClientRects().length) &&
        ${JSON.stringify([...comparisonDays, '3 high-effort sets'])}
          .every(text => dialog.innerText.includes(text)) &&
        Boolean(${comparisonPreview(alternateDay.name)}) && Boolean(${comparisonPreview(legDay.name)});
    })()`, `planned workout, two alternatives and recovery evidence in ${layout}`);
    await assertNoOverflow(`workout comparison in ${layout}`);
    assertTrue(await client.eval(`(() => {
      const dialog = ${comparisonDialog};
      const headings = [...dialog.querySelectorAll('h3')].map(heading => heading.textContent);
      const expected = ${JSON.stringify(comparisonDays)};
      return headings.length === expected.length && headings.every((heading, index) => heading === expected[index]) &&
        ${comparisonPreview(alternateDay.name)}.closest('section').innerText.includes('1 working set') &&
        ${comparisonPreview(legDay.name)}.closest('section').innerText.includes('2 working sets');
    })()`), `Workout comparison shows the ranked days and their working set counts in ${layout}`);
    assertTrue(await client.eval(`(() => {
      const dialog = ${comparisonDialog};
      const bounds = dialog.getBoundingClientRect();
      return dialog.scrollWidth <= dialog.clientWidth + 1 &&
        bounds.left >= -1 && bounds.right <= document.documentElement.clientWidth + 1 &&
        bounds.top >= -1 && bounds.bottom <= window.innerHeight + 1;
    })()`), `Workout comparison fits the viewport in ${layout}`);
    await captureAdaptive(`10_compare_${mode}_${theme}`);

    await clickWhenReady(comparisonPreview(legDay.name), `preview ${legDay.name} from the comparison in ${layout}`);
    await waitForUI(`!${comparisonDialog} && ${workoutHeadingVisible(legDay.name)} &&
      Boolean(${restoreDay}) && Boolean(${startWorkout}) &&
      document.querySelector('main').innerText.includes(${JSON.stringify(legExercise.name)})`,
      `Home previews the selected comparison workout in ${layout}`);
    await clickWhenReady(restoreDay, `restore ${plannedDay.name} after comparison in ${layout}`);
    await waitForUI(`${workoutHeadingVisible(plannedDay.name)} && Boolean(${previewDay}) && !${restoreDay} && Boolean(${startWorkout})`,
      `planned Home workout restored after comparison in ${layout}`);
  }
  const storedAdaptive = (await readStore('programs')).find(row => row.id === adaptiveProgram.id);
  assertTrue(JSON.stringify(storedAdaptive) === JSON.stringify(adaptiveProgram),
    'Previewing and restoring a workout leaves the stored program and weekday schedule unchanged');
  assertTrue((await readStore('sessions')).length === 1, 'Previewing and restoring a workout does not log a session');

  await clickWhenReady(previewDay, 'preview the alternate workout before starting');
  await waitForUI(`${workoutHeadingVisible(alternateDay.name)} && Boolean(${startWorkout})`, 'alternate workout ready to start');
  await clickWhenReady(startWorkout, 'start the selected alternate workout');
  const alternatePath = `${RAW_BASE}/workout/${adaptiveProgram.id}/${alternateDay.id}`;
  await waitForUI(`location.pathname === ${JSON.stringify(alternatePath)} && ${workoutHeadingVisible(coreExercise.name)}`,
    'the Start Workout button opens the selected alternate workout');
  const alternateDraftKey = `dragoriano_session_${adaptiveProgram.id}_${alternateDay.id}`;
  await waitForUI(`Boolean(localStorage.getItem(${JSON.stringify(alternateDraftKey)}))`, 'alternate workout draft saved');
  await navigateAndWait('/');
  await waitForUI(`${workoutHeadingVisible(plannedDay.name)} && Boolean(${button('Resume')})`,
    'Home offers to resume the active alternate workout');
  assertTrue(await client.eval(`!${previewDay} && !${restoreDay} && !${compareWorkouts}`),
    'An active draft suppresses adaptive workout previews and comparison');
  await client.eval(`localStorage.removeItem(${JSON.stringify(alternateDraftKey)})`);

  await editBackupFixtures(`
    tx.objectStore('programs').put({ ...${JSON.stringify(adaptiveProgram)},
      weekdaySchedule: { [new Date().getDay()]: ${JSON.stringify(plannedDay.id)} } });
  `, ['programs']);
  await navigateAndWait('/');
  await waitForUI(`${workoutHeadingVisible(plannedDay.name)} && document.body.innerText.includes('Scheduled Today') && Boolean(${startWorkout})`,
    'Home follows the pinned weekday workout');
  assertTrue(await client.eval(`!${previewDay} && !${restoreDay} && !${compareWorkouts}`),
    'Pinning today to the planned workout suppresses the adaptive suggestion');

  // 15. Review training trends and save an adaptive plan as a paused copy.
  const [settingsBeforeCoaching] = await readStore('settings');
  const trainingCoachSessions = [3, 9].map((daysAgo, index) => ({
    ...adaptiveHistory,
    id: `v3-coach-history-${index}`,
    programId: adaptiveProgram.id,
    dayId: legDay.id,
    date: adaptiveNow - daysAgo * 86_400_000,
    totalVolume: 16 * (40 - index * 5),
    exercisesSnapshot: [{
      ...legExercise,
      sets: legExercise.sets.map(set => ({
        ...set, weight: 40 - index * 5, reps: 8, completed: true, rpe: 9.5,
      })),
    }],
  }));
  const coachMeasurements = [3, 9].flatMap((daysAgo, index) =>
    [['weight', 80 + index, 'kg'], ['waist', 85 + index, 'cm']].map(([type, value, unit]) => ({
      id: `v3-smoke-${type}-${index}`, type, value, unit, date: adaptiveNow - daysAgo * 86_400_000,
    })));
  const settingsForCoaching = {
    ...settingsBeforeCoaching,
    weightUnit: 'kg',
    flaggedJoints: [],
    gymEquipmentProfile: 'full_gym',
    gyms: settingsBeforeCoaching.gyms?.map(gym => ({ ...gym, equipmentPreset: 'full_gym' })),
  };
  await editBackupFixtures(`
    tx.objectStore('settings').put(${JSON.stringify(settingsForCoaching)}, 'user');
    const pinnedProgram = tx.objectStore('programs').get(${JSON.stringify(adaptiveProgram.id)});
    pinnedProgram.onsuccess = () => {
      const { weekdaySchedule, ...program } = pinnedProgram.result;
      tx.objectStore('programs').put({ ...program,
        weekdaySchedule: { ...weekdaySchedule, [(new Date().getDay() + 1) % 7]: ${JSON.stringify(legDay.id)} } });
    };
    for (const session of ${JSON.stringify(trainingCoachSessions)}) tx.objectStore('sessions').put(session);
    for (const measurement of ${JSON.stringify(coachMeasurements)}) tx.objectStore('measurements').put(measurement);
  `, ['programs', 'sessions', 'measurements', 'settings']);
  const programsBeforeCoaching = await readStore('programs');
  const planBeforeCoaching = programsBeforeCoaching.find(row => row.id === adaptiveProgram.id);
  const sessionsBeforeCoaching = await readStore('sessions');
  const coachToggle = byLabel('Training coach');
  const hasCoachHeading = name => `[...document.querySelectorAll('main h2, main h3, main h4')].some(heading =>
    heading.getClientRects().length && heading.textContent.trim().toLowerCase() === ${JSON.stringify(name.toLowerCase())})`;
  const trendsPanel = `[...document.querySelectorAll('main h2')].find(h => h.textContent.trim() === 'Training trends')?.closest('section')`;
  const trendSelect = name =>
    `[...(${trendsPanel}?.querySelectorAll('label') ?? [])].find(label => label.firstElementChild?.textContent === ${JSON.stringify(name)})?.querySelector('select')`;
  const selectTrendOption = async (name, label) => {
    const select = trendSelect(name);
    await waitForUI(`[...(${select}?.options ?? [])].some(option => option.textContent === ${JSON.stringify(label)})`, label);
    await client.eval(`(() => {
      const select = ${select};
      const option = [...select.options].find(entry => entry.textContent === ${JSON.stringify(label)});
      select.value = option.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitForUI(`${select}?.selectedOptions[0]?.textContent === ${JSON.stringify(label)}`, `selected ${label}`);
  };

  let pausedCopyId;
  for (const [theme, mode, modeControl] of [
    ['light', 'Beginner', beginnerMode], ['dark', 'Pro', proMode],
  ]) {
    const layout = `${mode} ${theme}`;
    await navigateAndWait('/settings');
    await setTheme(theme);
    if (await client.eval(`${modeControl}?.getAttribute('aria-pressed') !== 'true'`)) {
      await clickWhenReady(modeControl, `switch to ${mode} UI for coaching`);
      await waitForUI(`${modeControl}?.getAttribute('aria-pressed') === 'true'`, `${mode} UI selected`);
    }

    await navigateAndWait('/');
    await clickWhenReady(coachToggle, `open Training coach in ${layout}`);
    await waitForUI(`${hasCoachHeading('Weekly Training Review')} && ${hasCoachHeading('Recovery forecast')} && ${hasCoachHeading('Next week')}`,
      `weekly review, recovery forecast and next week in ${layout}`);
    await assertNoOverflow(`Training coach in ${layout}`);
    await client.eval(`[...document.querySelectorAll('main h2, main h3')].find(h => h.textContent === 'Weekly Training Review')?.scrollIntoView()`);
    await captureAdaptive(`11_training_coach_${mode}_${theme}`);
    await clickWhenReady(coachToggle, `close Training coach in ${layout}`);
    await waitForUI(`!${hasCoachHeading('Weekly Training Review')}`, `Training coach closed in ${layout}`);

    await navigateAndWait('/stats');
    await selectTrendOption('Comparison period', 'Last 7 days');
    await waitForUI(`[...(${trendsPanel}?.querySelectorAll('dd') ?? [])].filter(dd =>
      dd.textContent.endsWith('kg × reps')).length === 2`, `weekly volume comparison in ${layout}`);
    await clickWhenReady(button('Muscles', trendsPanel), `open Muscle trends in ${layout}`);
    await selectTrendOption('Muscle group', 'Legs');
    await clickWhenReady(button('Strength', trendsPanel), `open Strength trends in ${layout}`);
    await selectTrendOption('Exercise', legExercise.name);
    await waitForUI(`${trendsPanel}?.innerText.includes('estimated one-rep max')`, `strength comparison in ${layout}`);
    await clickWhenReady(button('Measurements', trendsPanel), `open Measurement trends in ${layout}`);
    await selectTrendOption('Comparison period', 'Last 28 days');
    await selectTrendOption('Measurement type', 'Waist (cm)');
    await selectTrendOption('Comparison period', 'Last 7 days');
    await waitForUI(`['85 cm', '86 cm'].every(value => [...${trendsPanel}.querySelectorAll('dd')]
      .some(entry => entry.textContent === value))`, `comparable waist measurements in ${layout}`);
    await assertNoOverflow(`Training trends in ${layout}`);
    await client.eval(`${trendsPanel}?.scrollIntoView()`);
    await captureAdaptive(`12_training_trends_${mode}_${theme}`);

    await navigateAndWait(`/workout/${adaptiveProgram.id}`);
    await clickWhenReady(button('Preview adaptive plan'), `preview the training plan in ${layout}`);
    await waitForUI(`document.querySelector('main')?.innerText.includes('Remove one Leg Extension set')`,
      `adaptive preview explains the set reduction in ${layout}`);
    await assertNoOverflow(`adaptive plan in ${layout}`);
    const saveDialog = backupDialog('Save adaptive plan?');
    await clickWhenReady(button('Save paused copy'), `review paused copy in ${layout}`);
    if (mode === 'Beginner') {
      await clickWhenReady(button('Cancel', saveDialog), 'cancel saving the beginner preview');
      await waitForUI(`!${saveDialog} && Boolean(${button('Save paused copy')})`, 'adaptive preview remains after cancellation');
      assertTrue(JSON.stringify(await readStore('programs')) === JSON.stringify(programsBeforeCoaching),
        'Cancelling the preview does not add a program');
    } else {
      await clickWhenReady(button('Save copy', saveDialog), 'save a paused adaptive copy');
      await waitForUI(`document.body.innerText.includes('Paused copy saved.')`, 'paused adaptive copy saved');
      const existingIds = new Set(programsBeforeCoaching.map(row => row.id));
      const copies = (await readStore('programs')).filter(row => !existingIds.has(row.id));
      assertTrue(copies.length === 1 && copies[0].status === 'paused', 'Exactly one paused copy is saved');
      const copiedLegExercise = copies[0].days.find(day => day.name === legDay.name)?.exercises[0];
      assertTrue(copiedLegExercise?.sets.length === 1, 'The paused copy removes one Leg Extension set');
      pausedCopyId = copies[0].id;
    }
    const original = (await readStore('programs')).find(row => row.id === adaptiveProgram.id);
    assertTrue(JSON.stringify(original) === JSON.stringify(planBeforeCoaching), 'The original program and schedule are preserved');
    assertTrue(JSON.stringify(await readStore('sessions')) === JSON.stringify(sessionsBeforeCoaching), 'Coaching preserves the original sessions');
  }

  // 16. A fatigue trim and daily auto-tune must never stack, including after a reload.
  const previousChecks = await readStore('readinessCheckins');
  await editBackupFixtures(`
    const checks = tx.objectStore('readinessCheckins');
    checks.clear();
    checks.put({ id: 'low-today', date: Date.now(), score: 25, sleep: 2, energy: 2, soreness: 2, stress: 2 });
  `, ['readinessCheckins']);
  const trimRoute = `/workout/${adaptiveProgram.id}/${legDay.id}`;
  const trimKey = `dragoriano_session_${adaptiveProgram.id}_${legDay.id}`;
  const trimDraft = `JSON.parse(localStorage.getItem(${JSON.stringify(trimKey)}))`;
  await navigateAndWait(trimRoute);
  await clickWhenReady(button('Recovery Trim'), 'apply one fatigue trim');
  await waitForUI(`${trimDraft}?.adjustmentHandled === true`, 'recovery adjustment saved');
  const adjustedSets = await client.eval(`${trimDraft}.exercises[0].sets`);
  await navigateAndWait('/');
  await navigateAndWait(trimRoute);
  await waitForUI(workoutHeadingVisible(legExercise.name), 'resumed adjusted workout');
  assertTrue(await client.eval(`!${button('Recovery Trim')} && !${button('Auto-Tune Sets')}`),
    'A resumed session cannot apply another adjustment');
  assertTrue(JSON.stringify(await client.eval(`${trimDraft}.exercises[0].sets`)) === JSON.stringify(adjustedSets),
    'Reload preserves the adjusted prescription');
  await navigateAndWait('/');
  await client.eval(`localStorage.removeItem(${JSON.stringify(trimKey)})`);
  await editBackupFixtures(`
    const checks = tx.objectStore('readinessCheckins');
    checks.clear();
    for (const row of ${JSON.stringify(previousChecks)}) checks.put(row);
  `, ['readinessCheckins']);

  await editBackupFixtures(`
    tx.objectStore('programs').delete(${JSON.stringify(adaptiveProgram.id)});
    tx.objectStore('sessions').delete(${JSON.stringify(adaptiveHistory.id)});
    tx.objectStore('programs').delete(${JSON.stringify(pausedCopyId)});
    for (const session of ${JSON.stringify(trainingCoachSessions)}) tx.objectStore('sessions').delete(session.id);
    for (const measurement of ${JSON.stringify(coachMeasurements)}) tx.objectStore('measurements').delete(measurement.id);
    tx.objectStore('settings').put(${JSON.stringify(settingsBeforeCoaching)}, 'user');
    for (const row of ${JSON.stringify(historyBeforeAdaptive)}) tx.objectStore('sessions').put(row);
  `, ['programs', 'sessions', 'measurements', 'settings']);
  await client.eval(`for (const [key, value] of ${JSON.stringify(draftsBeforeAdaptive)}) localStorage.setItem(key, value)`);

  // 17. Preview a new plan in both mobile layouts and save one paused program.
  const programsBeforeGenerator = await readStore('programs');
  const sessionsBeforeGenerator = await readStore('sessions');
  const generatorPreview = 'document.querySelector(\'[data-testid="smart-program-preview"]\')';
  const generatedName = 'Strength · 3-day plan';
  const generatorSettings = [
    ['Goal', 'Strength'],
    ['Equipment', 'dumbbells_only'],
    ['Training days per week', '3'],
    ['Minutes per workout', '45'],
  ];
  const selectGeneratorOption = async (name, value) => {
    const select = `[...document.querySelectorAll('#smart-builder label')].find(label =>
      [...label.childNodes].some(node => node.nodeType === Node.TEXT_NODE &&
        node.textContent.trim() === ${JSON.stringify(name)}))?.querySelector('select')`;
    await waitForUI(`[...(${select}?.options ?? [])].some(option => option.value === ${JSON.stringify(value)})`,
      `generator option ${name}`);
    await client.eval(`(() => {
      const select = ${select};
      select.value = ${JSON.stringify(value)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitForUI(`${select}?.value === ${JSON.stringify(value)}`, `generator selected ${name}`);
  };

  for (const [theme, mode, modeControl, experience] of [
    ['light', 'Beginner', beginnerMode, 'beginner'],
    ['dark', 'Pro', proMode, 'intermediate'],
  ]) {
    const layout = `${mode} ${theme}`;
    await navigateAndWait('/settings');
    await setTheme(theme);
    if (await client.eval(`${modeControl}?.getAttribute('aria-pressed') !== 'true'`)) {
      await clickWhenReady(modeControl, `switch generator to ${mode} UI`);
      await waitForUI(`${modeControl}?.getAttribute('aria-pressed') === 'true'`, `${mode} generator UI saved`);
    }
    await navigateAndWait('/workouts');
    await clickWhenReady(button('Build a program'), `open generator in ${layout}`);
    await waitForUI(hasCoachHeading('Smart Program Generator'), `generator form in ${layout}`);
    for (const [name, value] of [...generatorSettings, ['Experience', experience]]) {
      await selectGeneratorOption(name, value);
    }
    await clickWhenReady(button('Preview smart program'), `preview program in ${layout}`);
    await waitForUI(`${generatorPreview}?.querySelector('h3')?.textContent === ${JSON.stringify(generatedName)} &&
      ${generatorPreview}?.querySelectorAll('h4').length === 3`, `three-day program preview in ${layout}`);
    assertTrue(JSON.stringify(await readStore('programs')) === JSON.stringify(programsBeforeGenerator),
      'Previewing a generated program leaves existing programs untouched');
    await assertNoOverflow(`smart program generator ${layout}`);
    await client.eval(`${generatorPreview}.scrollIntoView()`);
    await client.capture(`14_program_generator_${mode.toLowerCase()}_${theme}`);
    if (mode === 'Beginner') {
      await clickWhenReady(button('Close program builder'), 'close the generator preview');
      await waitForUI(`!${generatorPreview}`, 'generator preview closed');
    }
  }

  await clickWhenReady(button('Save paused program'), 'save the generated program');
  await waitForUI(`document.querySelector('#smart-builder [role="status"]')?.textContent.includes('Program saved as paused.')`,
    'paused generated program successfully saved');
  const existingProgramIds = new Set(programsBeforeGenerator.map(row => row.id));
  const programsAfterGenerator = await readStore('programs');
  const createdPrograms = programsAfterGenerator.filter(row => !existingProgramIds.has(row.id));
  const generated = createdPrograms[0];
  assertTrue(createdPrograms.length === 1 && generated.status === 'paused' && generated.name === generatedName &&
    generated.equipmentProfile === 'dumbbells_only' && generated.experienceLevel === 'intermediate',
    'The generator saves exactly one paused program with the selected constraints');
  assertTrue(generated.days.length === 3 && Object.keys(generated.weekdaySchedule).length === 3 &&
    generated.days.every(day => Object.values(generated.weekdaySchedule).includes(day.id) &&
      day.exercises.length > 0 && day.exercises.every(exercise => ['Dumbbell', 'Bodyweight'].includes(exercise.equipment))),
    'The saved plan schedules three days of dumbbell and bodyweight exercises');
  assertTrue(JSON.stringify(programsAfterGenerator.filter(row => existingProgramIds.has(row.id))) ===
    JSON.stringify(programsBeforeGenerator), 'Saving a generated program preserves existing programs and their schedules');
  assertTrue(JSON.stringify(await readStore('sessions')) === JSON.stringify(sessionsBeforeGenerator),
    'Saving a generated program preserves workout history');
  const openGenerated = `[...document.querySelectorAll('#smart-builder a')].find(a => a.textContent.trim() === 'Open program')`;
  await clickWhenReady(openGenerated, 'open the generated program');
  await waitForUI(`location.pathname === ${JSON.stringify(RAW_BASE + '/workout/' + generated.id)}`, 'generated program route');
  await waitForUI("document.body.innerText.includes('0/3 scheduled workouts')", 'new plan excludes other programs from adherence');
  await assertNoOverflow('generated program schedule');
  // A deleted program's draft must be recoverable without overwriting a separate freestyle session.
  const missingProgramKey = 'dragoriano_session_removed-program_removed-day';
  const orphan = JSON.stringify({ startTime: Date.now(), weightUnit: 'kg', workoutName: 'Recovered legs',
    exercises: [{ ...legExercise, sets: legExercise.sets.map((s, i) => ({ ...s, completed: i === 0 })) }] });
  const freeKey = 'dragoriano_session_freestyle';
  const existingFree = JSON.stringify({ startTime: Date.now() - 360000, weightUnit: 'kg', exercises: [chestExercise] });
  await client.eval(`localStorage.setItem('${freeKey}', ${JSON.stringify(existingFree)});
    localStorage.setItem('${missingProgramKey}', ${JSON.stringify(orphan)})`);
  await navigateAndWait('/');
  await clickWhenReady(button('Resume'), 'open missing program draft');
  await clickWhenReady(button('Keep draft'), 'cancel draft recovery');
  assertTrue(await client.eval(`localStorage.getItem('${missingProgramKey}')`) === orphan, 'Cancel preserves original draft');
  await clickWhenReady(button('Resume'), 'retry draft recovery');
  await clickWhenReady(button('Resume standalone'), 'recover standalone workout');
  await waitForUI("location.search.includes('recovered=') && document.body.innerText.includes('Leg Extension')", 'recovered sets');
  await clickWhenReady(button('Finish Workout'), 'finish recovered workout');
  await clickWhenReady(button('Finish'), 'save recovered workout');
  await waitForUI("location.pathname.includes('/workout/summary/')", 'recovered workout saved');
  const recovered = (await readStore('sessions')).find(row => row.workoutName === 'Recovered legs');
  assertTrue(recovered?.exercisesSnapshot[0].sets[0].completed &&
    await client.eval(`localStorage.getItem('${freeKey}')`) === existingFree, 'Recovered logged set and separate freestyle draft survive');

  // Use a separate program so the prior workflow checks retain their fixtures.
  {
    const tabsProgram = { ...adaptiveProgram, id: 'tabs-program', status: 'paused' };
    await editBackupFixtures("tx.objectStore('programs').put(" + JSON.stringify(tabsProgram) + ");", ['programs']);
    const key = 'dragoriano_session_tabs-program_adaptive-legs';
    const path = '/workout/tabs-program/adaptive-legs';
    const draftValue = `JSON.parse(localStorage.getItem('${key}'))`;
    const savedWorkouts = async () => (await readStore('sessions')).filter(s => s.programId === tabsProgram.id);
    await navigateAndWait(path);
    await waitForUI(`(${button('Finish Workout')})?.disabled`, 'Finish disabled before logging a set');
    await clickWhenReady(byLabel('Complete set 1'), 'log the first set');
    await waitForUI(`${draftValue}?.exercises[0].sets[0].completed`, 'first set saved');
    const expectedId = await client.eval(`${draftValue}.sessionId`);
    assertTrue(Boolean(expectedId), 'An in-progress workout has a stable ID');

    const original = client;
    const { targetInfo } = await original.send('Target.getTargetInfo');
    const { targetId } = await original.send('Target.createTarget', { url: 'about:blank' });
    const pages = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
    const second = new CDPClient(pages.find(page => page.id === targetId).webSocketDebuggerUrl);
    try {
      await second.connect();
      client = second;
      await second.send('Page.enable');
      await second.send('Runtime.enable');
      await second.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      await navigateAndWait(path);
      await clickWhenReady(byLabel('Complete set 2'), 'log the second set in another tab');
      const bothLogged = `${draftValue}?.exercises[0].sets.filter(s => s.completed).length === 2`;
      await waitForUI(bothLogged, 'both sets saved in the second tab');

      client = original;
      await original.send('Target.activateTarget', { targetId: targetInfo.targetId });
      await waitForUI("document.body.innerText.includes('changed in another tab')", 'stale tab warning');
      assertTrue(await client.eval(bothLogged) && !(await savedWorkouts()).length,
        'The stale tab preserves the newer draft');

      client = second;
      await second.send('Target.activateTarget', { targetId });
      await clickWhenReady(button('Finish Workout'), 'open finish in the current tab');
      await clickWhenReady(button('Finish'), 'finish the current draft');
      await waitForUI("location.pathname.includes('/workout/summary/')", 'workout saved in the current tab');
      const saved = await savedWorkouts();
      assertTrue(saved.length === 1 && saved[0].id === expectedId &&
        saved[0].exercisesSnapshot[0].sets.filter(set => set.completed).length === 2 &&
        await client.eval(`localStorage.getItem('${key}') === null`),
        'The current tab saves both sets exactly once under the original ID');
      assertTrue(!second.events.some(e => e.method === 'Runtime.exceptionThrown'), 'No errors in the second tab');
    } finally {
      client = original;
      second.close();
      await original.send('Target.closeTarget', { targetId });
    }
  }

  const consoleErrors = client.events.filter(
    (e) => e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error',
  );
  const pageErrors = client.events.filter((e) => e.method === 'Runtime.exceptionThrown');
  assertTrue(consoleErrors.length === 0, `Console errors detected: ${JSON.stringify(consoleErrors.map((e) => e.params?.args?.map((a) => a.value ?? a.description)))}`);
  assertTrue(pageErrors.length === 0, `Uncaught page errors detected: ${pageErrors.length}`);
  await verifyDeviceSync(client);

  console.log(
    JSON.stringify(
      {
        ok: true,
        libOk,
        rmTabOk,
        sessionChecks,
        resumeOk,
        concurrentDraftOk: true,
        settingsOk,
        recoveryAndRetryOk: true,
        gymInventoryAndUnitsOk: true,
        backupIntegrityOk: true,
        restTimerAndHistoryEditorOk: true,
        floatingTimerOk: true,
        deviceSyncOk: true,
        personalizedCoachOk: true,
        coachFeedbackOk: true,
        adaptiveWorkoutDayOk: true,
        trainingIntelligenceOk: true,
        smartProgramGeneratorOk: true,
        scopedMediaReadsOk: true,
        consoleErrorCount: consoleErrors.length,
        pageErrorCount: pageErrors.length,
        shotDir: SHOT_DIR,
      },
      null,
      2,
    ),
  );
} finally {
  client?.close();
  try {
    chromeProc.kill();
  } catch {}
  try {
    previewProc.kill();
  } catch {}
  if (process.platform === 'win32' && chromeProc.pid) {
    try {
      execSync(`taskkill /PID ${chromeProc.pid} /T /F`, { stdio: 'ignore' });
    } catch {}
  }
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {}
}
