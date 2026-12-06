import { useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { toast } from 'sonner';
import {
  isWebSpeechRecognitionSupported,
  parseVoiceSetCommand,
  type ParsedVoiceCommand,
} from '../../../utils/voiceSetParser';
import type { WeightUnit } from '../../../utils/strength';

interface SpeechRecognitionResultAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionResultAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceLogButtonProps {
  defaultUnit: WeightUnit;
  allowEffort: boolean;
  onCommand: (cmd: ParsedVoiceCommand) => void;
}

/**
 * Hands-free Web Speech set logger button with graceful unsupported-browser fallback.
 */
export function VoiceLogButton({
  defaultUnit,
  allowEffort,
  onCommand,
}: VoiceLogButtonProps) {
  const [isListening, setIsListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const handleToggle = () => {
    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop failure
      }
      setIsListening(false);
      return;
    }

    if (!isWebSpeechRecognitionSupported()) {
      toast.info('Voice logging is not supported on this browser — use manual set inputs.');
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      toast.info('Voice logging is unavailable — use manual set inputs.');
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;

      rec.onresult = (event) => {
        const len = event.results.length;
        if (len === 0) return;
        const result = event.results[len - 1];
        const text = result[0]?.transcript || '';
        setLiveTranscript(text);

        if (result.isFinal) {
          const parsed = parseVoiceSetCommand(text, { defaultUnit, allowEffort });
          if (parsed) {
            onCommand(parsed);
          } else {
            toast.info(`Heard "${text.trim()}" — try "80 kg for 8 reps" or "rest 90"`);
          }
          setIsListening(false);
          setLiveTranscript('');
        }
      };

      rec.onerror = (ev) => {
        setIsListening(false);
        setLiveTranscript('');
        if (ev.error === 'not-allowed') {
          toast.error('Microphone permission denied for voice logging.');
        } else if (ev.error && ev.error !== 'no-speech' && ev.error !== 'aborted') {
          toast.error(`Voice error: ${ev.error}`);
        }
      };

      rec.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = rec;
      setLiveTranscript('Listening...');
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      setLiveTranscript('');
      toast.info('Could not start voice recognition.');
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleToggle}
        aria-label={isListening ? 'Stop voice set logger' : 'Voice log set'}
        title="Hands-free voice logging (e.g. '80 kg for 8 reps' or 'rest 90')"
        className={`liquid-btn-glass flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
          isListening
            ? 'border-emerald-500/60 bg-emerald-500/25 text-emerald-500 dark:text-emerald-300 animate-pulse'
            : 'text-muted hover:text-primary-400'
        }`}
      >
        {isListening ? <MicOff size={15} /> : <Mic size={16} />}
      </button>

      {isListening && liveTranscript && (
        <div
          role="status"
          className="liquid-glass-dock fixed top-20 left-1/2 z-[65] -translate-x-1/2 rounded-full px-4 py-2 text-xs font-bold text-content"
        >
          🎙️ {liveTranscript}
        </div>
      )}
    </>
  );
}
