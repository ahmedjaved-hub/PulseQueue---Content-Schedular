export interface WeeklySlotDefinition {
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  slotTime: string; // "HH:MM" in 24h format
  enabled?: boolean;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hour: number;
  minute: number;
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const lookup = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "0";

  const rawHour = Number(lookup("hour"));
  return {
    year: Number(lookup("year")),
    month: Number(lookup("month")),
    day: Number(lookup("day")),
    weekday: WEEKDAY_MAP[lookup("weekday")] ?? 0,
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(lookup("minute")),
  };
}

/**
 * Converts a wall-clock date/time in `timeZone` (`year-month-day HH:MM`) into an exact UTC `Date`,
 * accurately accounting for Daylight Saving Time offsets via two-pass offset convergence.
 */
export function zonedWallClockToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): Date {
  const targetUtcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  let candidate = new Date(targetUtcGuess);
  for (let pass = 0; pass < 2; pass++) {
    const actual = getZonedParts(candidate, timeZone);
    const actualAsUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      0,
      0
    );
    const diffMs = targetUtcGuess - actualAsUtc;
    candidate = new Date(candidate.getTime() + diffMs);
  }

  return candidate;
}

/**
 * Computes the next `count` upcoming available UTC slot timestamps for a channel,
 * skipping any slot already occupied within a 2-minute tolerance window.
 */
export function findNextAvailableSlots(params: {
  slots: WeeklySlotDefinition[];
  timeZone: string;
  occupiedUtcDates: Date[];
  after?: Date;
  count?: number;
  horizonDays?: number;
}): Date[] {
  const activeSlots = params.slots
    .filter((s) => s.enabled !== false)
    .toSorted((a, b) => a.dayOfWeek - b.dayOfWeek || a.slotTime.localeCompare(b.slotTime));

  if (activeSlots.length === 0) {
    return [];
  }

  const afterMs = (params.after ?? new Date()).getTime() + 60_000; // at least 1 min in the future
  const count = params.count ?? 1;
  const horizonDays = params.horizonDays ?? 35;
  const occupiedMinutes = new Set(
    params.occupiedUtcDates.map((d) => Math.floor(d.getTime() / 60_000))
  );

  const startLocal = getZonedParts(new Date(afterMs), params.timeZone);
  const results: Date[] = [];

  for (let dayOffset = 0; dayOffset < horizonDays && results.length < count; dayOffset++) {
    const probeDay = new Date(
      Date.UTC(startLocal.year, startLocal.month - 1, startLocal.day + dayOffset, 12, 0, 0)
    );
    const localDay = getZonedParts(probeDay, params.timeZone);

    for (const slot of activeSlots) {
      if (slot.dayOfWeek !== localDay.weekday) continue;
      const [hStr, mStr] = slot.slotTime.split(":");
      const hour = Number(hStr ?? 0);
      const minute = Number(mStr ?? 0);

      const utcCandidate = zonedWallClockToUtc(
        localDay.year,
        localDay.month,
        localDay.day,
        hour,
        minute,
        params.timeZone
      );

      if (utcCandidate.getTime() < afterMs) continue;

      const candidateMinuteKey = Math.floor(utcCandidate.getTime() / 60_000);
      if (
        occupiedMinutes.has(candidateMinuteKey) ||
        occupiedMinutes.has(candidateMinuteKey - 1) ||
        occupiedMinutes.has(candidateMinuteKey + 1)
      ) {
        continue;
      }

      results.push(utcCandidate);
      occupiedMinutes.add(candidateMinuteKey);
      if (results.length >= count) break;
    }
  }

  return results;
}
