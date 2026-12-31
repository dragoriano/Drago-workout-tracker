/** What the floating window shows. A rest has an end time, or the seconds left while it is paused. */
export interface FloatingTimerState {
  endTimeMs: number | null;
  pausedSeconds: number | null;
  nextUp?: string;
}

export interface FloatingTimerView {
  heading: string;
  time: string;
  detail: string;
  setDetail?: string;
  color: string;
}

export type FloatingTimerStatus = 'closed' | 'opening' | 'open';

export function remainingRestSeconds(remainingMs: number): number {
  return Math.max(0, Math.ceil(remainingMs / 1000));
}

export function describeFloatingTimer({ endTimeMs, pausedSeconds, nextUp }: FloatingTimerState, now: number): FloatingTimerView {
  const nextSet = nextUp?.match(/^(Next: .+), (set \d+ of \d+|warm-up set)$/is);
  const detail = nextSet?.[1] ?? nextUp ?? 'Time for your next set.';
  const setDetail = nextSet ? nextSet[2].charAt(0).toUpperCase() + nextSet[2].slice(1) : undefined;
  const remaining = pausedSeconds ?? (endTimeMs === null ? 0 : remainingRestSeconds(endTimeMs - now));
  if (remaining <= 0) return { heading: 'REST COMPLETE', time: 'GO', detail, setDetail, color: '#86efac' };
  return {
    heading: pausedSeconds === null ? 'REST' : 'PAUSED',
    time: `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`,
    detail,
    setDetail,
    color: pausedSeconds !== null ? '#7dd3fc' : remaining <= 10 ? '#fcd34d' : '#e2e8f0',
  };
}

const WIDTH = 480;
const HEIGHT = 270;
const REDRAW_MS = 250;

let state: FloatingTimerState = { endTimeMs: null, pausedSeconds: null };
let openWindow: { draw: () => void; close: () => void } | null = null;

export function canFloatTimer(): boolean {
  return typeof document !== 'undefined'
    && Boolean(document.pictureInPictureEnabled)
    && typeof HTMLVideoElement !== 'undefined'
    && typeof HTMLCanvasElement !== 'undefined'
    && typeof HTMLVideoElement.prototype.requestPictureInPicture === 'function'
    && typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

/** Keeps the window in step with the rest timer. Safe to call when no window is open. */
export function updateFloatingTimer(next: FloatingTimerState) {
  state = next;
  openWindow?.draw();
}

function fitText(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  if (context.measureText(text).width <= maxWidth) return text;
  const characters = Array.from(text);
  while (characters.length && context.measureText(`${characters.join('')}…`).width > maxWidth) {
    characters.pop();
  }
  return `${characters.join('').trimEnd()}…`;
}

function drawView(context: CanvasRenderingContext2D, view: FloatingTimerView) {
  context.fillStyle = '#0f172a';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = view.color;
  context.fillRect(0, 0, WIDTH, 6);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = '800 28px system-ui, sans-serif';
  context.fillText(view.heading, WIDTH / 2, 34);
  context.fillStyle = '#ffffff';
  context.font = '800 132px monospace';
  context.fillText(view.time, WIDTH / 2, 117, WIDTH - 32);

  context.font = '700 32px system-ui, sans-serif';
  const textWidth = WIDTH - 32;
  context.fillText(fitText(context, view.detail, textWidth), WIDTH / 2, view.setDetail ? 199 : 220);
  if (view.setDetail) {
    context.fillStyle = view.color;
    context.font = '700 28px system-ui, sans-serif';
    context.fillText(view.setDetail, WIDTH / 2, 237, textWidth);
  }
}

/** Opens the countdown in a picture-in-picture window. Must be called from a tap. */
export async function openFloatingTimer(onStatusChange: (status: FloatingTimerStatus) => void): Promise<void> {
  if (openWindow) return;
  if (!canFloatTimer()) throw new Error('Picture-in-picture is unavailable in this browser.');
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot draw the timer.');

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  // Some browsers only float a video that is part of the page.
  video.style.cssText = 'position:fixed;bottom:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
  video.setAttribute('aria-hidden', 'true');
  const stream = canvas.captureStream();
  let previousView: FloatingTimerView | undefined;
  const draw = () => {
    const view = describeFloatingTimer(state, Date.now());
    if (view.time === previousView?.time && view.heading === previousView.heading
      && view.detail === previousView.detail && view.setDetail === previousView.setDetail) return;
    previousView = view;
    drawView(context, view);
  };
  let closed = false;
  const exitPictureInPicture = () => {
    if (document.pictureInPictureElement === video) void document.exitPictureInPicture().catch(() => {});
  };
  const close = () => {
    if (closed) return;
    closed = true;
    openWindow = null;
    clearInterval(redraw);
    document.removeEventListener('visibilitychange', draw);
    window.removeEventListener('focus', draw);
    window.removeEventListener('pagehide', close);
    video.removeEventListener('leavepictureinpicture', close);
    exitPictureInPicture();
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    video.remove();
    onStatusChange('closed');
  };
  const redraw = setInterval(draw, REDRAW_MS);
  openWindow = { draw, close };

  try {
    document.addEventListener('visibilitychange', draw);
    window.addEventListener('focus', draw);
    window.addEventListener('pagehide', close);
    video.addEventListener('leavepictureinpicture', close);
    document.body.append(video);
    video.srcObject = stream;
    draw();
    onStatusChange('opening');
    await video.play();
    if (closed) return;
    await video.requestPictureInPicture();
    if (closed) {
      exitPictureInPicture();
      return;
    }
    onStatusChange('open');
  } catch (error) {
    if (closed) return;
    close();
    throw error;
  }
}

export function closeFloatingTimer() {
  openWindow?.close();
}
