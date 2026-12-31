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
  color: string;
}

export function describeFloatingTimer({ endTimeMs, pausedSeconds, nextUp }: FloatingTimerState, now: number): FloatingTimerView {
  const detail = nextUp ?? 'Time for your next set.';
  const remaining = pausedSeconds ?? (endTimeMs === null ? 0 : Math.max(0, Math.ceil((endTimeMs - now) / 1000)));
  if (remaining <= 0) return { heading: 'REST COMPLETE', time: 'GO', detail, color: '#15803d' };
  return {
    heading: pausedSeconds === null ? 'REST' : 'PAUSED',
    time: `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`,
    detail,
    color: pausedSeconds !== null ? '#0369a1' : remaining <= 10 ? '#b45309' : '#0f172a',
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
    && typeof HTMLVideoElement.prototype.requestPictureInPicture === 'function'
    && typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

/** Keeps the window in step with the rest timer. Safe to call when no window is open. */
export function updateFloatingTimer(next: FloatingTimerState) {
  state = next;
  openWindow?.draw();
}

function drawView(context: CanvasRenderingContext2D, view: FloatingTimerView) {
  context.fillStyle = view.color;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = '#ffffff';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = '700 24px sans-serif';
  context.fillText(view.heading, WIDTH / 2, 34);
  context.font = '800 120px sans-serif';
  context.fillText(view.time, WIDTH / 2, 122);

  // Up to two lines, because exercise names can be long.
  context.font = '600 26px sans-serif';
  const lines = [''];
  for (const word of view.detail.split(' ')) {
    const joined = `${lines[lines.length - 1]} ${word}`.trim();
    if (context.measureText(joined).width <= WIDTH - 32) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  const shown = lines.slice(0, 2);
  shown.forEach((line, i) => context.fillText(line, WIDTH / 2, shown.length === 1 ? 222 : 206 + i * 34, WIDTH - 32));
}

/** Opens the countdown in a picture-in-picture window. Must be called from a tap. */
export async function openFloatingTimer(): Promise<void> {
  if (openWindow) return;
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
  document.body.append(video);

  const draw = () => drawView(context, describeFloatingTimer(state, Date.now()));
  draw();
  const stream = canvas.captureStream();
  const redraw = setInterval(draw, REDRAW_MS);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(redraw);
    stream.getTracks().forEach((track) => track.stop());
    if (document.pictureInPictureElement === video) void document.exitPictureInPicture().catch(() => {});
    video.remove();
    openWindow = null;
  };
  openWindow = { draw, close };
  video.addEventListener('leavepictureinpicture', close);

  try {
    video.srcObject = stream;
    await video.play();
    await video.requestPictureInPicture();
    if (closed) void document.exitPictureInPicture().catch(() => {});
  } catch (error) {
    close();
    throw error;
  }
}

export function closeFloatingTimer() {
  openWindow?.close();
}
