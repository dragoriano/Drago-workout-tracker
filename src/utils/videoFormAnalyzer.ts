import type { FormReview, PosePoint2D } from '../types';
import { createFormAnalyzerSession } from './formAnalyzer';
import { detectVideoFrame, loadPoseLandmarker } from './poseEngine';
import { generateId } from './uuid';

function captureFrameThumbnail(video: HTMLVideoElement): string | undefined {
  try {
    if (video.videoWidth === 0 || video.videoHeight === 0) return undefined;
    const maxW = 320;
    const scale = Math.min(1, maxW / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return undefined;
  }
}

function waitForEvent(target: EventTarget, eventName: string, timeoutMs = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for video ${eventName}`));
    }, timeoutMs);
    const onSuccess = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Could not decode video file format in this browser.'));
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(eventName, onSuccess);
      target.removeEventListener('error', onError);
    };
    target.addEventListener(eventName, onSuccess, { once: true });
    target.addEventListener('error', onError, { once: true });
  });
}

/**
 * Analyzes a pre-recorded gym video (.mp4 / .webm / .mov) frame-by-frame completely on device
 * using MediaPipe Pose Landmarker and returns a full FormReview with the video attached.
 */
export async function analyzeUploadedVideoFile(
  file: File,
  exerciseName: string,
  options: {
    sessionId?: string;
    exerciseId?: string;
    onProgress?: (pct: number, status: string) => void;
  } = {},
): Promise<FormReview> {
  const { sessionId = 'gallery_upload', exerciseId = `upload_${generateId()}`, onProgress } = options;

  onProgress?.(5, 'Preparing local video…');
  const videoUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = videoUrl;

  try {
    await waitForEvent(video, 'loadedmetadata', 10_000);
    const rawDurationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
    const maxSec = Math.min(90, rawDurationSec);
    const stepSec = 1 / 10; // 10 fps accurate seek sampling across clip
    const totalSteps = Math.max(1, Math.floor(maxSec / stepSec));

    onProgress?.(12, 'Loading AI pose detector…');
    const landmarker = await loadPoseLandmarker((msg) => onProgress?.(15, msg));
    const analyzer = createFormAnalyzerSession(exerciseName);

    let snapshotDataUrl: string | undefined;
    let baseTs = performance.now();

    for (let i = 0; i <= totalSteps; i++) {
      const seekSec = Math.min(maxSec, i * stepSec);
      video.currentTime = seekSec;
      await waitForEvent(video, 'seeked', 4000);

      const relMs = Math.round(seekSec * 1000);
      baseTs += 100;
      let rawPose: PosePoint2D[] | null = null;
      try {
        rawPose = detectVideoFrame(landmarker, video, baseTs);
      } catch {
        // skip single frame errors safely
      }

      const frameState = analyzer.processFrame(rawPose, relMs);
      if (!snapshotDataUrl && (frameState.phase === 'bottom' || i === Math.floor(totalSteps / 2))) {
        snapshotDataUrl = captureFrameThumbnail(video);
      }

      const pct = Math.min(96, Math.round(18 + (i / totalSteps) * 78));
      onProgress?.(pct, `Analyzing rep mechanics (${pct}%)…`);
    }

    onProgress?.(98, 'Finalizing Form Review…');
    return analyzer.finalize({
      id: generateId(),
      sessionId,
      exerciseId,
      exerciseName,
      durationMs: Math.round(maxSec * 1000),
      snapshotDataUrl,
      videoBlob: file,
      videoMimeType: file.type || 'video/mp4',
      videoSizeBytes: file.size,
      cameraFacing: 'environment',
    });
  } finally {
    URL.revokeObjectURL(videoUrl);
    video.removeAttribute('src');
  }
}
