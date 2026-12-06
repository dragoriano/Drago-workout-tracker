export interface TempoPreset {
  code: string;
  label: string;
  hint: string;
}

export interface ParsedTempo {
  code: string;
  eccentricSec: number;
  bottomPauseSec: number;
  concentricSec: number;
  topPauseSec: number;
  totalRepSec: number;
  summary: string;
}

export const TEMPO_PRESETS: readonly TempoPreset[] = [
  { code: '3-1-1-0', label: 'Control', hint: '3s lower · 1s pause · 1s lift' },
  { code: '3-2-1-0', label: 'Paused', hint: '3s lower · 2s pause · 1s lift' },
  { code: '2-1-1-0', label: 'Hypertrophy', hint: '2s lower · 1s stretch · 1s lift' },
  { code: '2-0-X-0', label: 'Explosive', hint: '2s lower · explosive drive up' },
] as const;

/**
 * Parses a 4-phase lifting tempo code (eccentric-bottom-concentric-top, e.g. '3-1-1-0' or '2-0-X-0').
 */
export function parseTempoCode(raw?: string | null): ParsedTempo | null {
  if (!raw) return null;
  const trimmed = raw.trim().toUpperCase();
  const match = trimmed.match(/^(\d+)\s*[-/]\s*(\d+)\s*[-/]\s*(\d+|X)\s*[-/]\s*(\d+)$/);
  if (!match) return null;

  const eccentricSec = Math.max(0, Math.min(15, Number(match[1])));
  const bottomPauseSec = Math.max(0, Math.min(10, Number(match[2])));
  const concentricSec = match[3] === 'X' ? 1 : Math.max(1, Math.min(15, Number(match[3])));
  const topPauseSec = Math.max(0, Math.min(10, Number(match[4])));
  const normalizedCode = `${eccentricSec}-${bottomPauseSec}-${match[3]}-${topPauseSec}`;
  const totalRepSec = Math.max(1, eccentricSec + bottomPauseSec + concentricSec + topPauseSec);

  const concentricLabel = match[3] === 'X' ? 'Explosive lift' : `${concentricSec}s lift`;
  const parts = [`${eccentricSec}s down`];
  if (bottomPauseSec > 0) parts.push(`${bottomPauseSec}s pause`);
  parts.push(concentricLabel);
  if (topPauseSec > 0) parts.push(`${topPauseSec}s top`);

  return {
    code: normalizedCode,
    eccentricSec,
    bottomPauseSec,
    concentricSec,
    topPauseSec,
    totalRepSec,
    summary: parts.join(' · '),
  };
}
