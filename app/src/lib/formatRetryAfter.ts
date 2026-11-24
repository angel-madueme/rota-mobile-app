/**
 * Formats a retry-after wait duration (in seconds) into human-readable text.
 * Durations under 60 seconds return "N seconds" (or "1 second").
 * Durations 60 seconds or above are rounded up to whole minutes: "N minutes" (or "1 minute"),
 * ensuring users do not retry before the server cooldown expires.
 */
export function formatRetryAfter(seconds: number): string {
  if (seconds < 60) {
    const s = Math.max(0, Math.floor(seconds));
    return s === 1 ? '1 second' : `${s} seconds`;
  }
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}
