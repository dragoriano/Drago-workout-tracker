import { getExerciseMetadata } from '../data/exercises';
import type { Exercise, Set, SetType, WorkoutSession } from '../types';
import { FREESTYLE_PROGRAM_ID } from './customExercises';
import { calculateSetWorkingVolume, inferTrackingModeFromName } from './exerciseModes';
import { inferExerciseEquipment } from './exerciseTechnique';
import { calculateEstimated1RM, isWarmupSet } from './strength';
import { generateId } from './uuid';

export type ExternalCsvFormat = 'strong' | 'hevy' | 'dragoriano';

export interface CsvImportSummary {
  format: ExternalCsvFormat;
  sessions: WorkoutSession[];
  skippedDuplicates: number;
  totalSets: number;
}

/**
 * RFC-4180 compliant CSV parser handling quoted fields, embedded commas, and escaped quotes.
 */
export function parseCsvRows(csvText: string): string[][] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"' && cleaned[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && cleaned[i + 1] === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function parseDurationSeconds(raw: string | undefined): number {
  if (!raw) return 2700;
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) {
    const val = Number(trimmed);
    return val > 300 ? val : val * 60;
  }
  const hMatch = trimmed.match(/(\d+)\s*h/);
  const mMatch = trimmed.match(/(\d+)\s*m/);
  const sMatch = trimmed.match(/(\d+)\s*s/);
  const total =
    (hMatch ? Number(hMatch[1]) * 3600 : 0) +
    (mMatch ? Number(mMatch[1]) * 60 : 0) +
    (sMatch ? Number(sMatch[1]) : 0);
  return total > 0 ? total : 2700;
}

function normalizeSetType(raw: string | undefined): SetType {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'w' || s.startsWith('warm')) return 'warmup';
  if (s === 'd' || s.startsWith('drop')) return 'drop';
  if (s === 'f' || s.startsWith('fail')) return 'failure';
  return 'working';
}

function normalizeHeaderMap(headers: string[]): Map<string, number> {
  const map = new Map<string, number>();
  headers.forEach((h, idx) => {
    map.set(h.toLowerCase().trim(), idx);
  });
  return map;
}

function detectFormat(headerMap: Map<string, number>): ExternalCsvFormat | null {
  if (headerMap.has('workout name') && headerMap.has('exercise name')) return 'strong';
  if (headerMap.has('title') && headerMap.has('exercise_title')) return 'hevy';
  if (headerMap.has('workout') && headerMap.has('exercise') && headerMap.has('set #')) {
    return 'dragoriano';
  }
  return null;
}

function convertWeight(val: number, sourceUnit: string | undefined, targetUnit: 'kg' | 'lbs'): number {
  if (!Number.isFinite(val) || val <= 0) return 0;
  const src = (sourceUnit || '').trim().toLowerCase();
  if (src.startsWith('lb') && targetUnit === 'kg') {
    return Math.round((val / 2.20462) * 2) / 2;
  }
  if (src.startsWith('kg') && targetUnit === 'lbs') {
    return Math.round(val * 2.20462 * 2) / 2;
  }
  return Math.round(val * 10) / 10;
}

/**
 * Parses Strong, Hevy, or Dragoriano workout CSV exports into WorkoutSession entries,
 * skipping duplicate sessions already present in `existingSessions`.
 */
export function parseExternalWorkoutCsv(
  csvText: string,
  existingSessions: readonly WorkoutSession[] = [],
  targetUnit: 'kg' | 'lbs' = 'kg',
): CsvImportSummary {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new Error('CSV file must include a header row and at least one set row.');
  }

  const headerMap = normalizeHeaderMap(rows[0]);
  const format = detectFormat(headerMap);
  if (!format) {
    throw new Error(
      'Unrecognized CSV format. Expected Strong ("Workout Name, Exercise Name"), Hevy ("title, exercise_title"), or Dragoriano CSV headers.',
    );
  }

  const existingFingerprints = new Set(
    existingSessions.map((s) => `${Math.floor(s.date / 60000)}::${(s.workoutName || '').toLowerCase()}`),
  );

  interface ParsedRow {
    dateMs: number;
    workoutName: string;
    durationSec: number;
    exerciseName: string;
    setType: SetType;
    weight: number;
    reps: number;
    duration: number;
    rpe?: number;
  }

  const grouped = new Map<string, ParsedRow[]>();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = (col: string) => {
      const idx = headerMap.get(col);
      return idx !== undefined ? r[idx] ?? '' : '';
    };

    let rawDate = '';
    let workoutName = '';
    let durationSec = 2700;
    let exerciseName = '';
    let setType: SetType = 'working';
    let rawWeight = 0;
    let sourceUnit: 'kg' | 'lbs' = targetUnit;
    let reps = 0;
    let durSec = 0;
    let rpe: number | undefined;

    if (format === 'strong') {
      rawDate = get('date');
      workoutName = get('workout name') || 'Imported Workout';
      durationSec = parseDurationSeconds(get('duration'));
      exerciseName = get('exercise name');
      const setOrder = get('set order');
      setType = normalizeSetType(setOrder);
      rawWeight = Number(get('weight')) || 0;
      const rawStrongUnit = get('weight unit').toLowerCase();
      sourceUnit = rawStrongUnit.startsWith('lb') ? 'lbs' : rawStrongUnit.startsWith('kg') ? 'kg' : targetUnit;
      reps = Number(get('reps')) || 0;
      durSec = Number(get('seconds')) || 0;
      const parsedRpe = Number(get('rpe'));
      if (Number.isFinite(parsedRpe) && parsedRpe >= 1 && parsedRpe <= 10) rpe = parsedRpe;
    } else if (format === 'hevy') {
      rawDate = get('start_time');
      workoutName = get('title') || 'Imported Workout';
      const endMs = Date.parse(get('end_time'));
      const startMs = Date.parse(rawDate);
      durationSec =
        Number.isFinite(endMs) && Number.isFinite(startMs) && endMs > startMs
          ? Math.round((endMs - startMs) / 1000)
          : 2700;
      exerciseName = get('exercise_title');
      setType = normalizeSetType(get('set_type'));
      if (get('weight_lbs')) {
        rawWeight = Number(get('weight_lbs')) || 0;
        sourceUnit = 'lbs';
      } else {
        rawWeight = Number(get('weight_kg')) || 0;
        sourceUnit = 'kg';
      }
      reps = Number(get('reps')) || 0;
      durSec = Number(get('duration_seconds')) || 0;
      const parsedRpe = Number(get('rpe'));
      if (Number.isFinite(parsedRpe) && parsedRpe >= 1 && parsedRpe <= 10) rpe = parsedRpe;
    } else {
      rawDate = `${get('date')} ${get('time')}`.trim();
      workoutName = get('workout') || 'Imported Workout';
      durationSec = parseDurationSeconds(get('duration (min)'));
      exerciseName = get('exercise');
      setType = normalizeSetType(get('set type'));
      rawWeight = Number(get('weight')) || 0;
      const rawDragUnit = get('unit').toLowerCase();
      sourceUnit = rawDragUnit.startsWith('lb') ? 'lbs' : rawDragUnit.startsWith('kg') ? 'kg' : targetUnit;
      reps = Number(get('reps')) || 0;
      durSec = Number(get('duration (s)')) || 0;
      const parsedRpe = Number(get('rpe'));
      if (Number.isFinite(parsedRpe) && parsedRpe >= 1 && parsedRpe <= 10) rpe = parsedRpe;
    }

    if (!exerciseName) continue;
    const parsedTime = Date.parse(rawDate);
    const dateMs = Number.isFinite(parsedTime) ? parsedTime : Date.now();
    const key = `${dateMs}::${workoutName.toLowerCase()}`;

    const entry: ParsedRow = {
      dateMs,
      workoutName,
      durationSec,
      exerciseName: exerciseName.trim(),
      setType,
      weight: convertWeight(rawWeight, sourceUnit, targetUnit),
      reps: Math.max(0, Math.round(reps)),
      duration: Math.max(0, Math.round(durSec)),
      ...(rpe !== undefined ? { rpe } : {}),
    };

    const list = grouped.get(key) || [];
    list.push(entry);
    grouped.set(key, list);
  }

  const sessions: WorkoutSession[] = [];
  let skippedDuplicates = 0;
  let totalSets = 0;

  for (const [, setRows] of grouped.entries()) {
    const first = setRows[0];
    const fp = `${Math.floor(first.dateMs / 60000)}::${first.workoutName.toLowerCase()}`;
    if (existingFingerprints.has(fp)) {
      skippedDuplicates++;
      continue;
    }
    existingFingerprints.add(fp);

    const byExercise = new Map<string, ParsedRow[]>();
    for (const item of setRows) {
      const k = item.exerciseName.toLowerCase();
      const arr = byExercise.get(k) || [];
      arr.push(item);
      byExercise.set(k, arr);
    }

    const exercisesSnapshot: Exercise[] = [];
    let sessionVolume = 0;

    for (const [, exRows] of byExercise.entries()) {
      const exName = exRows[0].exerciseName;
      const meta = getExerciseMetadata(exName);
      const eq = inferExerciseEquipment(exName);
      const mode = inferTrackingModeFromName(exName, eq);

      const sets: Set[] = exRows.map((row) => {
        totalSets++;
        const s: Set = {
          id: generateId(),
          weight: row.weight,
          reps: mode === 'timed' ? 1 : row.reps || 1,
          ...(mode === 'timed' ? { duration: row.duration || 45 } : {}),
          completed: true,
          ...(row.setType !== 'working' ? { setType: row.setType } : {}),
          ...(row.rpe !== undefined ? { rpe: row.rpe } : {}),
        };
        sessionVolume += calculateSetWorkingVolume(s, mode);
        return s;
      });

      exercisesSnapshot.push({
        id: generateId(),
        name: exName,
        muscleGroup: meta?.muscleGroups ?? [],
        primaryMuscle: meta?.primaryMuscle ?? '',
        secondaryMuscles: meta?.secondaryMuscles ?? [],
        notes: '',
        sets,
        history: [],
        restTimerConfig: 90,
        lastUpdated: first.dateMs,
        trackingMode: mode,
      });
    }

    // Derive max e1RM PR marker per weighted exercise within imported batch
    const prs = exercisesSnapshot
      .map((ex) => {
        const best = ex.sets
          .filter((s) => !isWarmupSet(s) && s.weight > 0 && s.reps > 0)
          .reduce((top, s) => {
            const est = calculateEstimated1RM(s.weight, s.reps);
            return est > top.val ? { val: est, set: s } : top;
          }, { val: 0, set: null as Set | null });
        if (!best.set || best.val <= 0) return null;
        return {
          exerciseId: ex.id,
          exerciseName: ex.name,
          value: Math.round(best.val),
          previousValue: 0,
          type: '1rm' as const,
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    sessions.push({
      id: generateId(),
      weightUnit: targetUnit,
      programId: FREESTYLE_PROGRAM_ID,
      dayId: FREESTYLE_PROGRAM_ID,
      workoutName: first.workoutName,
      date: first.dateMs,
      duration: first.durationSec,
      totalVolume: Math.round(sessionVolume),
      PRs: prs.slice(0, 3),
      exercisesSnapshot,
    });
  }

  return {
    format,
    sessions: sessions.sort((a, b) => b.date - a.date),
    skippedDuplicates,
    totalSets,
  };
}
