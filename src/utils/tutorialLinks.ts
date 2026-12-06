/**
 * Builds a safe YouTube tutorial search URL for a resistance exercise.
 */
export function getExerciseTutorialUrl(name: string): string {
  const cleaned = name.trim() || 'exercise';
  return `https://www.youtube.com/results?search_query=how+to+do+${encodeURIComponent(cleaned)}+exercise`;
}

/**
 * Builds a safe YouTube tutorial search URL for a dynamic mobility / warm-up drill.
 */
export function getWarmupTutorialUrl(drillName: string): string {
  const cleaned = drillName.trim() || 'mobility warm up';
  return `https://www.youtube.com/results?search_query=how+to+do+${encodeURIComponent(cleaned)}+mobility+warmup`;
}
