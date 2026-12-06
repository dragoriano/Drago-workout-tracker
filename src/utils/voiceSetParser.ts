import { rirToRpe, type WeightUnit } from './strength.ts';

export type ParsedVoiceCommand =
  | {
      kind: 'log_set';
      weight?: number;
      unit?: WeightUnit;
      reps?: number;
      rpe?: number;
      isBodyweight?: boolean;
      summary: string;
    }
  | {
      kind: 'start_rest';
      seconds: number;
      summary: string;
    }
  | {
      kind: 'complete_set';
      summary: string;
    };

export interface VoiceParseOptions {
  defaultUnit: WeightUnit;
  allowEffort: boolean;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

function normalizeSpokenNumbers(raw: string): string {
  let out = raw.toLowerCase().trim();
  out = out.replace(/(\d+)\s+and\s+a\s+half/g, '$1.5');
  out = out.replace(/(\d+)\s+point\s+five/g, '$1.5');

  // Replace simple tens + unit pairs first ("eighty five" -> "85")
  const tens = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const ones = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  for (const t of tens) {
    for (const o of ones) {
      const re = new RegExp(`\\b${t}[\\s-]+${o}\\b`, 'g');
      out = out.replace(re, String(NUMBER_WORDS[t] + NUMBER_WORDS[o]));
    }
  }

  for (const [word, val] of Object.entries(NUMBER_WORDS)) {
    out = out.replace(new RegExp(`\\b${word}\\b`, 'g'), String(val));
  }
  return out;
}

export function isWebSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/**
 * Parses natural spoken gym commands into structured set, rest, or completion actions.
 * Strips RPE/RIR effort tags cleanly when `allowEffort` is `false` (Beginner UI).
 */
export function parseVoiceSetCommand(
  transcript: string,
  options: VoiceParseOptions,
): ParsedVoiceCommand | null {
  const clean = normalizeSpokenNumbers(transcript);
  if (!clean) return null;

  // 1. Rest commands ("rest 90", "rest 2 minutes", "timer 60 seconds")
  const restMatch = clean.match(
    /\b(?:rest|timer)\s+(?:for\s+)?(\d+(?:\.\d+)?)\s*(min(?:ute)?s?|m|sec(?:ond)?s?|s)?\b/,
  );
  if (restMatch) {
    const rawVal = Number(restMatch[1]);
    if (Number.isFinite(rawVal) && rawVal > 0) {
      const unitToken = restMatch[2] || 's';
      const seconds = unitToken.startsWith('m')
        ? Math.round(rawVal * 60)
        : Math.round(rawVal);
      if (seconds >= 5 && seconds <= 600) {
        return {
          kind: 'start_rest',
          seconds,
          summary: `Start ${seconds}s rest timer`,
        };
      }
    }
  }

  // 2. Standalone set completion ("done", "complete set", "mark done")
  if (/^(?:done|complete(?: set)?|finished set|check set|next set)$/.test(clean)) {
    return {
      kind: 'complete_set',
      summary: 'Completed active set',
    };
  }

  // 3. Extract RPE / RIR (only kept if Pro UI allowEffort = true)
  let parsedRpe: number | undefined;
  let scrubbed = clean;
  const rpeMatch = scrubbed.match(/\brpe\s*(?:at|of)?\s*(\d+(?:\.\d+)?)\b/);
  if (rpeMatch) {
    const v = Number(rpeMatch[1]);
    if (v >= 5 && v <= 10) parsedRpe = v;
    scrubbed = scrubbed.replace(rpeMatch[0], ' ');
  } else {
    const rirMatch = scrubbed.match(/\brir\s*(?:at|of)?\s*(\d+(?:\.\d+)?)\b/);
    if (rirMatch) {
      const rir = Number(rirMatch[1]);
      if (rir >= 0 && rir <= 5) parsedRpe = rirToRpe(rir);
      scrubbed = scrubbed.replace(rirMatch[0], ' ');
    }
  }

  const isBodyweight = /\b(?:bodyweight|bw)\b/.test(scrubbed);
  let weight: number | undefined;
  let unit: WeightUnit = options.defaultUnit;
  let reps: number | undefined;

  // Explicit weight + unit: "80 kg", "185 pounds"
  const weightUnitMatch = scrubbed.match(
    /\b(\d+(?:\.\d+)?)\s*(kilograms?|kilos?|kgs?|pounds?|lbs?|lb)\b/,
  );
  if (weightUnitMatch) {
    weight = Number(weightUnitMatch[1]);
    const u = weightUnitMatch[2];
    unit = u.startsWith('p') || u.startsWith('l') ? 'lbs' : 'kg';
    scrubbed = scrubbed.replace(weightUnitMatch[0], ' ');
  }

  // Explicit reps: "for 8 reps", "8 reps", "by 10"
  const explicitRepsMatch = scrubbed.match(/\b(\d+)\s*reps?\b/);
  if (explicitRepsMatch) {
    reps = Math.round(Number(explicitRepsMatch[1]));
    scrubbed = scrubbed.replace(explicitRepsMatch[0], ' ');
  }

  // Shorthand "80 for 10" or "80 by 10" or two bare numbers "80 10"
  if (weight === undefined && reps === undefined && !isBodyweight) {
    const pairMatch = scrubbed.match(/\b(\d+(?:\.\d+)?)\s*(?:for|by|x|×|at)?\s*(\d+)\b/);
    if (pairMatch) {
      weight = Number(pairMatch[1]);
      reps = Math.round(Number(pairMatch[2]));
    }
  } else if (weight !== undefined && reps === undefined) {
    const remNum = scrubbed.match(/\b(?:for|by|x|×)?\s*(\d+)\b/);
    if (remNum) reps = Math.round(Number(remNum[1]));
  } else if (isBodyweight && reps === undefined) {
    const bwReps = scrubbed.match(/\b(?:for)?\s*(\d+)\b/);
    if (bwReps) reps = Math.round(Number(bwReps[1]));
  } else if (weight === undefined && reps !== undefined && !isBodyweight) {
    const remWeight = scrubbed.match(/\b(\d+(?:\.\d+)?)\b/);
    if (remWeight) weight = Number(remWeight[1]);
  }

  if (weight === undefined && reps === undefined) {
    return null;
  }

  const effectiveRpe = options.allowEffort ? parsedRpe : undefined;
  const parts: string[] = [];
  if (isBodyweight) parts.push('BW');
  else if (weight !== undefined) parts.push(`${weight} ${unit}`);
  if (reps !== undefined) parts.push(`× ${reps} reps`);
  if (effectiveRpe !== undefined) parts.push(`@ RPE ${effectiveRpe}`);

  return {
    kind: 'log_set',
    ...(isBodyweight ? { weight: 0, isBodyweight: true } : weight !== undefined ? { weight } : {}),
    unit,
    ...(reps !== undefined ? { reps } : {}),
    ...(effectiveRpe !== undefined ? { rpe: effectiveRpe } : {}),
    summary: parts.join(' '),
  };
}
