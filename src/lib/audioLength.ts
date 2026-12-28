/** An audio length in words for a message: "45 seconds", "1 minute", "10 minutes". */
export function audioLengthText(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} ${s === 1 ? "second" : "seconds"}`;
  const m = Math.round(s / 60);
  return `${m} ${m === 1 ? "minute" : "minutes"}`;
}
