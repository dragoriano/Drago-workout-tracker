import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { PosePoint2D } from '../types';

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

let cachedLandmarker: PoseLandmarker | null = null;
let loadingPromise: Promise<PoseLandmarker> | null = null;

/**
 * Lazy-loads the on-device MediaPipe Pose Landmarker (GPU delegate with automatic CPU fallback).
 * Cached after first initialization and served offline via Workbox once downloaded.
 */
export async function loadPoseLandmarker(
  onStatus?: (msg: string) => void,
): Promise<PoseLandmarker> {
  if (cachedLandmarker) return cachedLandmarker;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    try {
      onStatus?.('Loading vision runtime…');
      const { FilesetResolver, PoseLandmarker: MPLandmarker } = await import(
        '@mediapipe/tasks-vision'
      );
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

      onStatus?.('Initializing pose model (~5 MB, cached offline)…');
      try {
        cachedLandmarker = await MPLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: POSE_MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      } catch {
        onStatus?.('Switching to CPU pose delegate…');
        cachedLandmarker = await MPLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: POSE_MODEL_URL,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      }

      return cachedLandmarker;
    } catch (err) {
      loadingPromise = null;
      throw err;
    }
  })();

  return loadingPromise;
}

/**
 * Runs single-frame pose landmark detection on an active `<video>` element.
 */
export function detectVideoFrame(
  landmarker: PoseLandmarker,
  video: HTMLVideoElement,
  timestampMs: number,
): PosePoint2D[] | null {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }
  const result = landmarker.detectForVideo(video, timestampMs);
  const firstPose = result.landmarks?.[0];
  if (!firstPose || firstPose.length === 0) return null;
  return firstPose.map((lm) => ({
    x: lm.x,
    y: lm.y,
    v: lm.visibility ?? 1,
  }));
}
