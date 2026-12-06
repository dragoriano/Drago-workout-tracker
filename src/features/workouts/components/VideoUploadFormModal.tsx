import React, { useMemo, useState } from 'react';
import { CheckCircle2, Film, Sparkles, Upload, VideoOff, X } from 'lucide-react';
import { EXERCISE_DATABASE } from '../../../data/exercises';
import { useAppStore } from '../../../store/useAppStore';
import type { FormReview } from '../../../types';
import { mergeExerciseCatalog } from '../../../utils/customExercises';
import { analyzeUploadedVideoFile } from '../../../utils/videoFormAnalyzer';

interface VideoUploadFormModalProps {
  isOpen: boolean;
  defaultExerciseName?: string;
  defaultExerciseId?: string;
  sessionId?: string;
  onClose: () => void;
  onComplete: (review: FormReview) => void;
}

export const VideoUploadFormModal: React.FC<VideoUploadFormModalProps> = ({
  isOpen,
  defaultExerciseName = '',
  defaultExerciseId,
  sessionId = 'gallery_upload',
  onClose,
  onComplete,
}) => {
  const customExercises = useAppStore((s) => s.customExercises);
  const saveFormReview = useAppStore((s) => s.saveFormReview);

  const catalogNames = useMemo(
    () =>
      mergeExerciseCatalog(EXERCISE_DATABASE, customExercises).map((c) => c.name),
    [customExercises],
  );

  const [exerciseName, setExerciseName] = useState(
    defaultExerciseName || 'Weighted Dips',
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [statusMsg, setStatusMsg] = useState('Choose a gym clip (.mp4, .webm, .mov)');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleAnalyze = async () => {
    if (!selectedFile || !exerciseName.trim() || isAnalyzing) return;
    setIsAnalyzing(true);
    setErrorMsg(null);
    setProgressPct(5);
    try {
      const review = await analyzeUploadedVideoFile(
        selectedFile,
        exerciseName.trim(),
        {
          sessionId,
          exerciseId: defaultExerciseId,
          onProgress: (pct, status) => {
            setProgressPct(pct);
            setStatusMsg(status);
          },
        },
      );
      await saveFormReview(review);
      onComplete(review);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not process this video clip. Try a shorter MP4/WebM clip.',
      );
      setIsAnalyzing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Analyze Gallery Video"
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-[8px] p-0 sm:p-4"
    >
      <div className="liquid-glass-strong flex flex-col w-full max-w-[460px] rounded-t-3xl sm:rounded-3xl border border-content/15 p-5 pb-safe space-y-4 text-content">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-700 dark:text-sky-400">
              <Film size={16} />
            </div>
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-content">
                Analyze Gallery Video
              </h2>
              <p className="text-[11px] text-muted">
                100% on-device MediaPipe pose telemetry
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isAnalyzing}
            onClick={onClose}
            aria-label="Close Video Analyzer"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface border border-content/10 text-muted hover:text-content disabled:opacity-40 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="upload-exercise-name"
            className="block text-[10px] font-black uppercase tracking-wider text-muted"
          >
            Exercise Performed
          </label>
          <input
            id="upload-exercise-name"
            type="text"
            list="form-coach-exercise-list"
            disabled={isAnalyzing}
            value={exerciseName}
            onChange={(e) => setExerciseName(e.target.value)}
            placeholder="e.g. Barbell Back Squat, Weighted Dips"
            className="liquid-input w-full rounded-xl px-3 py-2.5 text-sm font-semibold text-content outline-none"
          />
          <datalist id="form-coach-exercise-list">
            {catalogNames.slice(0, 120).map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>

        <label className="block rounded-2xl border-2 border-dashed border-sky-500/35 bg-sky-500/8 p-5 text-center cursor-pointer hover:bg-sky-500/12 transition-colors">
          <input
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/*"
            disabled={isAnalyzing}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setSelectedFile(f);
              setErrorMsg(null);
              if (f) {
                setStatusMsg(`${f.name} (${(f.size / (1024 * 1024)).toFixed(1)} MB)`);
              }
            }}
          />
          <Upload size={22} className="mx-auto text-sky-600 dark:text-sky-400 mb-2" />
          <p className="text-xs font-bold text-content">
            {selectedFile ? selectedFile.name : 'Tap to pick gym video from gallery'}
          </p>
          <p className="text-[11px] text-muted mt-1">{statusMsg}</p>
        </label>

        {isAnalyzing && (
          <div className="space-y-1.5 rounded-xl bg-surface border border-content/10 p-3">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <Sparkles size={13} /> {statusMsg}
              </span>
              <span className="tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-content/10 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-red-500/12 border border-red-500/25 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
            <VideoOff size={14} className="shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          type="button"
          disabled={!selectedFile || !exerciseName.trim() || isAnalyzing}
          onClick={handleAnalyze}
          className="w-full flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3.5 text-sm font-black text-zinc-950 hover:bg-emerald-400 disabled:opacity-40 cursor-pointer transition-all"
        >
          <CheckCircle2 size={17} />
          <span>{isAnalyzing ? 'Analyzing Form…' : 'Analyze Video & Review'}</span>
        </button>
      </div>
    </div>
  );
};
