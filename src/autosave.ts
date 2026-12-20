// Wait for a pause, but checkpoint continuous typing too.
export function saveDelay(firstEdit: number, lastEdit: number, now: number) {
  return Math.max(0, Math.min(lastEdit + 5000, firstEdit + 30000) - now)
}
