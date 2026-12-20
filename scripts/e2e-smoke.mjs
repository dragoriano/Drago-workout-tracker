import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.E2E_PORT || 4210);
const CDP_PORT = Number(process.env.E2E_CDP_PORT || 9240);
const RAW_BASE = (process.env.VITE_BASE_PATH || '/').replace(/\/+$/, '');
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
  const button = (label) => `[...document.querySelectorAll('button')].find(b => b.textContent?.trim() === ${JSON.stringify(label)})`;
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

  // Toggle Tempo Cue + switch Gear to Dumbbells + Adapt All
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
      t.includes('Joint & Soreness Guard') &&
      t.includes('Import Strong / Hevy CSV') &&
      t.includes('Monthly Progress Report')
    );
  })()`);
  assertTrue(settingsOk, 'Settings renders Gym Profile, Joint Guard, CSV Import, and Report');
  await client.capture('04_settings_gear_joint_light');

  const consoleErrors = client.events.filter(
    (e) => e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error',
  );
  const pageErrors = client.events.filter((e) => e.method === 'Runtime.exceptionThrown');
  assertTrue(consoleErrors.length === 0, `Console errors detected: ${JSON.stringify(consoleErrors.map((e) => e.params?.args?.map((a) => a.value ?? a.description)))}`);
  assertTrue(pageErrors.length === 0, `Uncaught page errors detected: ${pageErrors.length}`);

  console.log(
    JSON.stringify(
      {
        ok: true,
        libOk,
        rmTabOk,
        sessionChecks,
        resumeOk,
        settingsOk,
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
