/**
 * Backoff schedule matching architecture spec:
 * Attempt 1 failure -> +1m
 * Attempt 2 failure -> +5m
 * Attempt 3 failure -> +15m
 * Attempt 4+ failure -> +60m
 */
const BACKOFF_MINUTES = [1, 5, 15, 60] as const;

export const JOB_LEASE_SECONDS = 120;

export function computeRetryBackoffMs(attemptsCompleted: number): number {
  const index = Math.min(Math.max(attemptsCompleted - 1, 0), BACKOFF_MINUTES.length - 1);
  const minutes = BACKOFF_MINUTES[index] ?? 60;
  return minutes * 60 * 1000;
}

export function computeNextRetryDate(attemptsCompleted: number, from: Date = new Date()): Date {
  return new Date(from.getTime() + computeRetryBackoffMs(attemptsCompleted));
}
