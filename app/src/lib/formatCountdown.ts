/**
 * Formats a remaining countdown duration (in seconds) for compact button labels.
 * Durations under 60 seconds return "Ns" (e.g. "45s", "0s").
 * Durations 60 seconds or above return "m:ss" (e.g. 569 -> "9:29", 60 -> "1:00").
 */
export function formatCountdown(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  if (total < 60) {
    return `${total}s`;
  }
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}
