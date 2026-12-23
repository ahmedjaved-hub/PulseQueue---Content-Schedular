import { describe, expect, it } from "vitest";
import {
  computeMetricSnapshotSchedule,
  formatInsightsCsv,
} from "@/server/core/insights";

describe("Insights Metric Snapshot Schedule & CSV Export Security", () => {
  it("schedules +1h, +24h, +7d, and +30d metric collection windows", () => {
    const base = new Date("2026-12-23T00:00:00.000Z");
    const windows = computeMetricSnapshotSchedule(base);

    expect(windows.map((w) => w.windowLabel)).toEqual(["1h", "24h", "7d", "30d"]);
    expect(windows[0]?.runAt.toISOString()).toBe("2026-12-23T01:00:00.000Z");
    expect(windows[1]?.runAt.toISOString()).toBe("2026-12-24T00:00:00.000Z");
    expect(windows[2]?.runAt.toISOString()).toBe("2026-12-30T00:00:00.000Z");
    expect(windows[3]?.runAt.toISOString()).toBe("2027-01-22T00:00:00.000Z");
  });

  it("formats RFC-4180 CSV and neutralizes spreadsheet formula injection", () => {
    const csv = formatInsightsCsv([
      {
        publishedAtIso: "2026-12-23T09:00:00.000Z",
        platform: "instagram",
        channelName: "Acme, Inc.",
        caption: '=CMD|" /C calc"!A0',
        impressions: 12000,
        likes: 850,
        comments: 42,
        shares: 19,
        saves: 110,
        engagementRatePct: "8.51",
      },
    ]);

    const lines = csv.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("Published At (UTC),Platform,Channel");
    // Channel with comma is quoted, and leading `=` in caption is prefixed with `'`
    expect(lines[1]).toContain('"Acme, Inc."');
    expect(lines[1]).toContain('"\'=CMD|"" /C calc""!A0"');
  });
});
