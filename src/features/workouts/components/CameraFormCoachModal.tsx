import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Mic,
  MicOff,
  RefreshCw,
  Square,
  Timer,
  Upload,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { generateId } from '../../../utils/uuid';
import { useAppStore } from '../../../store/useAppStore';
import type { Exercise, FormReview, PosePoint2D } from '../../../types';
import {
  classifyMovementProfile,
  createFormAnalyzerSession,
  getMovementProfileMeta,
  type LiveFormFrameState,
} from '../../../utils/formAnalyzer';
import { drawPoseOverlay } from '../../../utils/poseOverlayRenderer';
import { triggerHaptic } from '../../../utils/workoutAudio';
import { acquireWorkoutWakeLock, releaseWorkoutWakeLock } from '../../../utils/nativeHardware';

interface CameraFormCoachModalProps {
  isOpen: boolean;
  exercise: Exercise | null;
  sessionId: string;
  onClose: () => void;
  onReviewReady: (review: FormReview) => void;
  onOpenUpload?: () => void;
}

const COUNTDOWN_OPTIONS = [0, 3, 5] as const;

function pickSupportedVideoMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m));
}

function captureCompactThumbnail(video: HTMLVideoElement): string | undefined {
  try {
    if (video.videoWidth === 0 || video.videoHeight === 0) return undefined;
    const maxW = 320;
    const scale = Math.min(1, maxW / video.videoWidth);
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    const offscreen = document.createElement('canvas');
    offscreen.width = w;
    offscreen.height = h;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, w, h);
    return offscreen.toDataURL('image/jpeg', 0.72);
  } catch {
    return undefined;
  }
}

function speakFormCue(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    u.pitch = 1.0;
    window.speechSynthesis.speak(u);
  } catch {
    // ignore speech synthesis restrictions
  }
}

export const CameraFormCoachModal: React.FC<CameraFormCoachModalProps> = ({
  isOpen,
  exercise,
  sessionId,
  onClose,
  onReviewReady,
  onOpenUpload,
}) => {
  const settings = useAppStore((s) => s.settings);
  const saveFormReview = useAppStore((s) => s.saveFormReview);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [countdownSec, setCountdownSec] = useState<0 | 3 | 5>(3);
  const [countdownRemaining, setCountdownRemaining] = useState<number | null>(null);
  const [stage, setStage] = useState<'loading' | 'ready' | 'countdown' | 'recording' | 'saving' | 'error'>('loading');
  const [statusMessage, setStatusMessage] = useState<string>('Initializing camera & AI pose model…');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [recordVideo, setRecordVideo] = useState<boolean>(settings?.formCoachRecordVideo !== false);
  const [voiceCues, setVoiceCues] = useState<boolean>(settings?.formCoachVoiceCues !== false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveState, setLiveState] = useState<LiveFormFrameState | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<Awaited<ReturnType<typeof import('../../../utils/poseEngine').loadPoseLandmarker>> | null>(null);
  const analyzerRef = useRef<ReturnType<typeof createFormAnalyzerSession> | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const barPathRef = useRef<{ x: number; y: number }[]>([]);
  const rafRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartMsRef = useRef<number>(0);
  const lastSpokenAtRef = useRef<number>(0);
  const lastRepSpokenRef = useRef<number>(0);
  const snapshotDataUrlRef = useRef<string | undefined>(undefined);
  const stageRef = useRef(stage);
  stageRef.current = stage;

  const profileMeta = exercise
    ? getMovementProfileMeta(classifyMovementProfile(exercise.name))
    : getMovementProfileMeta('generic');

  const stopMediaAndTimers = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore stop errors
      }
    }
    mediaRecorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    releaseWorkoutWakeLock();
  };

  useEffect(() => {
    if (!isOpen || !exercise) return;
    let cancelled = false;
    setErrorMessage(null);
    setLiveState(null);
    setElapsedSec(0);
    setCountdownRemaining(null);
    setStage('loading');
    setStatusMessage('Requesting camera & warming pose detector…');
    barPathRef.current = [];
    snapshotDataUrlRef.current = undefined;
    lastRepSpokenRef.current = 0;

    const analyzer = createFormAnalyzerSession(exercise.name);
    analyzerRef.current = analyzer;

    const setup = async () => {
      try {
        acquireWorkoutWakeLock();
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera access is not supported in this browser or context.');
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 854 },
            height: { ideal: 480 },
            frameRate: { ideal: 30, max: 30 },
          },
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const { loadPoseLandmarker, detectVideoFrame } = await import('../../../utils/poseEngine');
        const landmarker = await loadPoseLandmarker((msg) => {
          if (!cancelled) setStatusMessage(msg);
        });
        if (cancelled) return;
        landmarkerRef.current = landmarker;
        setStage('ready');

        let lastVideoTime = -1;
        let lastTs = -1;
        const tick = () => {
          if (cancelled) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState >= 2) {
            if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
              canvas.width = video.videoWidth || 640;
              canvas.height = video.videoHeight || 480;
            }
            const ctx = canvas.getContext('2d');
            if (ctx && video.currentTime !== lastVideoTime) {
              lastVideoTime = video.currentTime;
              const nowPerf = performance.now();
              const safeTs = nowPerf > lastTs ? nowPerf : lastTs + 16;
              lastTs = safeTs;

              let rawPose: PosePoint2D[] | null = null;
              try {
                rawPose = detectVideoFrame(landmarker, video, safeTs);
              } catch {
                // ignore single-frame decode hiccups
              }

              ctx.clearRect(0, 0, canvas.width, canvas.height);

              if (stageRef.current === 'recording' && analyzerRef.current) {
                const relMs = Date.now() - recordStartMsRef.current;
                const frameState = analyzerRef.current.processFrame(rawPose, relMs);
                setLiveState(frameState);

                if (frameState.barPoint) {
                  barPathRef.current = [...barPathRef.current.slice(-44), frameState.barPoint];
                }

                if (!snapshotDataUrlRef.current && frameState.phase === 'bottom') {
                  snapshotDataUrlRef.current = captureCompactThumbnail(video);
                }

                // Voice cue feedback (clean rep or fault, throttled)
                if (voiceCues) {
                  const nowWall = Date.now();
                  if (frameState.repCount > lastRepSpokenRef.current) {
                    lastRepSpokenRef.current = frameState.repCount;
                    lastSpokenAtRef.current = nowWall;
                    speakFormCue(
                      frameState.status === 'good'
                        ? `Rep ${frameState.repCount}`
                        : `${frameState.liveCue}`,
                    );
                  } else if (
                    frameState.activeFaultCode &&
                    frameState.activeFaultCode !== 'framing' &&
                    nowWall - lastSpokenAtRef.current > 3500
                  ) {
                    lastSpokenAtRef.current = nowWall;
                    speakFormCue(frameState.liveCue);
                  }
                }

                drawPoseOverlay(ctx, canvas.width, canvas.height, {
                  points: frameState.smoothedPoints,
                  status: frameState.status,
                  primaryAngleDeg: frameState.primaryAngleDeg,
                  barPath: barPathRef.current,
                  showSkeleton: true,
                  showBarPath: true,
                  mirrorX: facing === 'user',
                });
              } else if (rawPose) {
                // Live preview skeleton while framing before recording
                const previewPts: Record<number, { x: number; y: number; v?: number }> = {};
                rawPose.forEach((p, idx) => {
                  previewPts[idx] = p;
                });
                drawPoseOverlay(ctx, canvas.width, canvas.height, {
                  points: previewPts,
                  status: 'good',
                  showSkeleton: true,
                  showBarPath: false,
                  mirrorX: facing === 'user',
                });
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };

        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Unable to access camera. Check camera permissions and try again.';
          setErrorMessage(msg);
          setStage('error');
        }
      }
    };

    setup();

    return () => {
      cancelled = true;
      stopMediaAndTimers();
    };
  }, [isOpen, exercise?.id, facing]);

  if (!isOpen || !exercise) return null;

  const beginRecordingNow = () => {
    analyzerRef.current = createFormAnalyzerSession(exercise.name);
    barPathRef.current = [];
    snapshotDataUrlRef.current = undefined;
    lastRepSpokenRef.current = 0;
    recordStartMsRef.current = Date.now();
    setElapsedSec(0);
    setLiveState(null);
    setStage('recording');
    triggerHaptic('set', Boolean(settings?.vibrateOnComplete));

    if (videoRef.current && !snapshotDataUrlRef.current) {
      snapshotDataUrlRef.current = captureCompactThumbnail(videoRef.current);
    }

    if (recordVideo && streamRef.current && typeof MediaRecorder !== 'undefined') {
      try {
        recordedChunksRef.current = [];
        const mimeType = pickSupportedVideoMimeType();
        const recorder = new MediaRecorder(streamRef.current, {
          ...(mimeType ? { mimeType } : {}),
          videoBitsPerSecond: 1_100_000,
        });
        recorder.ondataavailable = (evt) => {
          if (evt.data && evt.data.size > 0) {
            recordedChunksRef.current.push(evt.data);
          }
        };
        recorder.start(250);
        mediaRecorderRef.current = recorder;
      } catch {
        mediaRecorderRef.current = null;
      }
    }

    if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
    elapsedTimerRef.current = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - recordStartMsRef.current) / 1000));
    }, 500);
  };

  const handleStart = () => {
    if (stage !== 'ready') return;
    if (countdownSec === 0) {
      beginRecordingNow();
      return;
    }
    setStage('countdown');
    setCountdownRemaining(countdownSec);
    let rem: number = countdownSec;
    if (voiceCues) speakFormCue(`Starting in ${rem}`);
    countdownTimerRef.current = setInterval(() => {
      rem -= 1;
      if (rem <= 0) {
        if (countdownTimerRef.current) {
          clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdownRemaining(null);
        beginRecordingNow();
      } else {
        setCountdownRemaining(rem);
      }
    }, 1000);
  };

  const handleStopAndReview = async () => {
    if (stage !== 'recording') return;
    setStage('saving');
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }

    const durationMs = Math.max(500, Date.now() - recordStartMsRef.current);

    let videoBlob: Blob | undefined;
    let videoMimeType: string | undefined;

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      videoBlob = await new Promise<Blob | undefined>((resolve) => {
        const mime = recorder.mimeType || 'video/webm';
        recorder.onstop = () => {
          const chunks = recordedChunksRef.current;
          if (chunks.length > 0) {
            resolve(new Blob(chunks, { type: mime }));
          } else {
            resolve(undefined);
          }
        };
        try {
          recorder.stop();
        } catch {
          resolve(undefined);
        }
      });
      videoMimeType = videoBlob?.type;
    }

    if (!snapshotDataUrlRef.current && videoRef.current) {
      snapshotDataUrlRef.current = captureCompactThumbnail(videoRef.current);
    }

    const review = analyzerRef.current!.finalize({
      id: generateId(),
      sessionId,
      exerciseId: exercise.id,
      exerciseName: exercise.name,
      durationMs,
      snapshotDataUrl: snapshotDataUrlRef.current,
      videoBlob,
      videoMimeType,
      videoSizeBytes: videoBlob?.size,
      cameraFacing: facing,
    });

    await saveFormReview(review);
    stopMediaAndTimers();
    onReviewReady(review);
  };

  const handleToggleRecordVideo = () => {
    const next = !recordVideo;
    setRecordVideo(next);
    updateSettings({ formCoachRecordVideo: next });
  };

  const handleToggleVoice = () => {
    const next = !voiceCues;
    setVoiceCues(next);
    updateSettings({ formCoachVoiceCues: next });
  };

  const statusToneClass =
    liveState?.status === 'fault'
      ? 'bg-red-500/20 border-red-500/40 text-red-200'
      : liveState?.status === 'caution'
        ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
        : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Camera Form Coach"
      className="fixed inset-0 z-[90] flex flex-col bg-zinc-950 text-white mx-auto max-w-[460px] h-[100dvh] overflow-hidden"
    >
      {/* Top Bar */}
      <header className="relative z-20 flex items-center justify-between gap-2 bg-zinc-950/85 backdrop-blur-md px-3.5 py-3 border-b border-white/10 pt-safe">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-300 shrink-0">
              <Camera size={11} /> {profileMeta.label}
            </span>
            <span className="text-[10px] font-bold text-zinc-400 truncate">
              {profileMeta.recommendedAngle}
            </span>
          </div>
          <h2 className="text-sm font-extrabold text-white truncate mt-0.5">
            {exercise.name}
          </h2>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleVoice}
            aria-label={voiceCues ? 'Mute voice form cues' : 'Enable voice form cues'}
            title={voiceCues ? 'Voice cues ON' : 'Voice cues OFF'}
            className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
              voiceCues
                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                : 'bg-white/5 border-white/10 text-zinc-400'
            }`}
          >
            {voiceCues ? <Mic size={16} /> : <MicOff size={16} />}
          </button>

          <button
            type="button"
            disabled={stage === 'recording' || stage === 'countdown'}
            onClick={handleToggleRecordVideo}
            aria-label={recordVideo ? 'Disable video recording' : 'Enable video recording'}
            title={recordVideo ? 'Record Video + Skeleton' : 'Skeleton-Only Replay'}
            className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer disabled:opacity-40 ${
              recordVideo
                ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                : 'bg-white/5 border-white/10 text-zinc-400'
            }`}
          >
            {recordVideo ? <Video size={16} /> : <VideoOff size={16} />}
          </button>

          <button
            type="button"
            disabled={stage === 'recording' || stage === 'countdown'}
            onClick={() => setFacing((prev) => (prev === 'environment' ? 'user' : 'environment'))}
            aria-label="Switch camera"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 border border-white/10 text-zinc-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw size={16} />
          </button>

          <button
            type="button"
            onClick={() => {
              stopMediaAndTimers();
              onClose();
            }}
            aria-label="Close Camera Form Coach"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-zinc-200 hover:bg-white/20 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {/* Camera Viewfinder + Live Pose Canvas */}
      <div className="relative flex-1 bg-black overflow-hidden">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`h-full w-full object-cover ${facing === 'user' ? '-scale-x-100' : ''}`}
        />
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />

        {/* Loading Overlay */}
        {stage === 'loading' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-zinc-950/85 p-6 text-center gap-3">
            <div className="h-12 w-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 animate-pulse">
              <Camera size={24} />
            </div>
            <p className="text-sm font-bold text-white">{statusMessage}</p>
            <p className="text-xs text-zinc-400 max-w-xs">{profileMeta.setupTip}</p>
          </div>
        )}

        {/* Camera Error State */}
        {stage === 'error' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-zinc-950/92 p-6 text-center gap-4">
            <div className="h-12 w-12 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
              <VideoOff size={24} />
            </div>
            <div className="space-y-1.5 max-w-xs">
              <h3 className="text-base font-extrabold text-white">Camera Unavailable</h3>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {errorMessage || 'Allow camera permission in browser/app settings to analyze your set.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onOpenUpload && (
                <button
                  type="button"
                  onClick={() => {
                    stopMediaAndTimers();
                    onOpenUpload();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-sky-500/20 border border-sky-500/35 px-4 py-2.5 text-xs font-bold text-sky-300 hover:bg-sky-500/30 cursor-pointer"
                >
                  <Upload size={14} /> Analyze Clip
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  stopMediaAndTimers();
                  onClose();
                }}
                className="rounded-2xl bg-white/10 border border-white/15 px-5 py-2.5 text-xs font-bold text-white hover:bg-white/15 cursor-pointer"
              >
                Return to Workout
              </button>
            </div>
          </div>
        )}

        {/* Walk-Back Countdown Overlay */}
        {stage === 'countdown' && countdownRemaining !== null && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/50 backdrop-blur-[2px]">
            <p className="text-xs font-black uppercase tracking-widest text-emerald-300 mb-2">
              Get in position
            </p>
            <div className="text-7xl font-black tabular-nums text-white drop-shadow-xl">
              {countdownRemaining}
            </div>
          </div>
        )}

        {/* Live Recording HUD */}
        {stage === 'recording' && (
          <>
            <div className="absolute top-3 left-3 right-3 z-10 flex items-start justify-between gap-2 pointer-events-none">
              <div className="rounded-2xl bg-zinc-950/80 border border-white/15 backdrop-blur-md px-3.5 py-2">
                <p className="text-[10px] font-black uppercase tracking-wider text-zinc-400">
                  Reps
                </p>
                <p className="text-3xl font-black tabular-nums text-emerald-400 leading-none mt-0.5">
                  {liveState?.repCount ?? 0}
                </p>
              </div>

              <div className="flex flex-col items-end gap-1.5">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-red-500/20 border border-red-500/40 px-2.5 py-1 text-[11px] font-black tabular-nums text-red-200">
                  <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                  <span>
                    {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, '0')}
                  </span>
                </div>
                {liveState?.primaryAngleDeg !== null && liveState?.primaryAngleDeg !== undefined && (
                  <div className="rounded-xl bg-zinc-950/80 border border-white/15 px-2.5 py-1 text-[11px] font-bold tabular-nums text-sky-300">
                    {profileMeta.jointLabel}: {liveState.primaryAngleDeg}°
                  </div>
                )}
              </div>
            </div>

            {liveState?.liveCue && (
              <div className="absolute bottom-3 left-3 right-3 z-10 pointer-events-none">
                <div className={`rounded-2xl border backdrop-blur-md px-3.5 py-2.5 text-center ${statusToneClass}`}>
                  <p className="text-xs font-extrabold leading-snug">{liveState.liveCue}</p>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Action Bar */}
      <footer className="relative z-20 bg-zinc-950/95 border-t border-white/10 p-4 pb-safe space-y-3">
        {stage === 'ready' && (
          <>
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 text-zinc-400">
                <Timer size={14} className="text-emerald-400" />
                <span>Walk-back delay:</span>
              </div>
              <div className="flex items-center gap-1.5">
                {COUNTDOWN_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setCountdownSec(sec)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums border cursor-pointer ${
                      countdownSec === sec
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-zinc-400'
                    }`}
                  >
                    {sec === 0 ? 'Now' : `${sec}s`}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[11px] text-zinc-400 leading-snug">{profileMeta.setupTip}</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleStart}
                className="flex-1 flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3.5 text-sm font-black text-zinc-950 hover:bg-emerald-400 active:scale-[0.99] transition-all cursor-pointer"
              >
                <CheckCircle2 size={18} />
                Start Set Analysis
              </button>
              {onOpenUpload && (
                <button
                  type="button"
                  onClick={() => {
                    stopMediaAndTimers();
                    onOpenUpload();
                  }}
                  title="Analyze Gallery Video"
                  aria-label="Analyze Gallery Video"
                  className="flex h-12 px-3.5 items-center justify-center gap-1.5 rounded-2xl bg-sky-500/20 border border-sky-500/35 text-xs font-bold text-sky-300 hover:bg-sky-500/30 cursor-pointer shrink-0"
                >
                  <Upload size={15} /> Clip
                </button>
              )}
            </div>
          </>
        )}

        {(stage === 'countdown' || stage === 'recording') && (
          <button
            type="button"
            onClick={stage === 'recording' ? handleStopAndReview : () => {
              if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
              setCountdownRemaining(null);
              setStage('ready');
            }}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-red-500 py-3.5 text-sm font-black text-white hover:bg-red-400 active:scale-[0.99] transition-all cursor-pointer"
          >
            <Square size={16} />
            {stage === 'recording' ? 'Stop & Review Form' : 'Cancel Countdown'}
          </button>
        )}

        {stage === 'saving' && (
          <div className="w-full rounded-2xl bg-white/10 py-3.5 text-center text-sm font-bold text-zinc-200">
            Saving form telemetry & video clip…
          </div>
        )}
      </footer>
    </div>
  );
};
