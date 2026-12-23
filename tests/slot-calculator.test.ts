import { describe, expect, it } from "vitest";
import {
  findNextAvailableSlots,
  zonedWallClockToUtc,
} from "@/server/core/slot-calculator";

describe("DST-Aware Weekly Posting Slot Calculator", () => {
  it("converts Asia/Karachi (+05:00) wall-clock slot accurately to UTC", () => {
    const utc = zonedWallClockToUtc(2026, 12, 24, 9, 0, "Asia/Karachi");
    expect(utc.toISOString()).toBe("2026-12-24T04:00:00.000Z");
  });

  it("handles America/New_York EDT (-04:00) vs EST (-05:00) DST offsets accurately", () => {
    const summerUtc = zonedWallClockToUtc(2026, 7, 15, 9, 0, "America/New_York");
    const winterUtc = zonedWallClockToUtc(2026, 12, 15, 9, 0, "America/New_York");

    expect(summerUtc.toISOString()).toBe("2026-07-15T13:00:00.000Z");
    expect(winterUtc.toISOString()).toBe("2026-12-15T14:00:00.000Z");
  });

  it("skips already-occupied slots and returns the next free slot", () => {
    // Wed Dec 23 2026 03:00 UTC (08:00 Asia/Karachi)
    const after = new Date("2026-12-23T03:00:00.000Z");
    const wed9amKarachi = new Date("2026-12-23T04:00:00.000Z"); // Wed 09:00 PKT
    const fri14pmKarachi = new Date("2026-12-25T09:00:00.000Z"); // Fri 14:00 PKT

    const slots = [
      { dayOfWeek: 3, slotTime: "09:00", enabled: true }, // Wednesday
      { dayOfWeek: 5, slotTime: "14:00", enabled: true }, // Friday
    ];

    const available = findNextAvailableSlots({
      slots,
      timeZone: "Asia/Karachi",
      occupiedUtcDates: [wed9amKarachi],
      after,
      count: 1,
    });

    expect(available).toHaveLength(1);
    expect(available[0]?.toISOString()).toBe(fri14pmKarachi.toISOString());
  });
});
