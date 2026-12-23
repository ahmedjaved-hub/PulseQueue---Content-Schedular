import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  channelCredentials,
  channels,
  dailyChannelStats,
  metricSnapshots,
  postVariants,
} from "@/db/schema";
import type { SocialPlatform } from "@/lib/validation/platforms";
import { getPlatformAdapter } from "@/server/adapters/registry";
import type { JobExecutionContext } from "@/server/jobs/handlers";
import { enqueueJob } from "@/server/jobs/queue";
import { ensureFreshChannelAccessToken } from "./token-refresh";

export const METRIC_SNAPSHOT_WINDOWS = [
  { label: "1h", offsetMs: 1 * 3600_000 },
  { label: "24h", offsetMs: 24 * 3600_000 },
  { label: "7d", offsetMs: 7 * 24 * 3600_000 },
  { label: "30d", offsetMs: 30 * 24 * 3600_000 },
] as const;

export function computeMetricSnapshotSchedule(publishedAt: Date = new Date()) {
  return METRIC_SNAPSHOT_WINDOWS.map((w) => ({
    windowLabel: w.label,
    runAt: new Date(publishedAt.getTime() + w.offsetMs),
  }));
}

export async function schedulePostMetricSnapshots(params: {
  workspaceId: string;
  variantId: string;
  platform: SocialPlatform;
  publishedAt?: Date;
}): Promise<void> {
  const schedule = computeMetricSnapshotSchedule(params.publishedAt ?? new Date());
  await Promise.all(
    schedule.map((item) =>
      enqueueJob({
        workspaceId: params.workspaceId,
        type: "metrics.collect-post",
        platform: params.platform,
        payload: {
          variantId: params.variantId,
          windowLabel: item.windowLabel,
        },
        runAt: item.runAt,
        maxAttempts: 3,
        dedupeKey: `metrics:${params.variantId}:${item.windowLabel}`,
      })
    )
  );
}

export async function executeCollectPostMetricsJob(ctx: JobExecutionContext): Promise<void> {
  const variantId = String(ctx.payload.variantId ?? "");
  const windowLabel = String(ctx.payload.windowLabel ?? "24h");
  if (!variantId) return;

  const db = getDb();
  const [variant] = await db
    .select()
    .from(postVariants)
    .where(eq(postVariants.id, variantId))
    .limit(1);

  if (!variant || !variant.externalPostId) return;

  const [[channel], [creds]] = await Promise.all([
    db.select().from(channels).where(eq(channels.id, variant.channelId)).limit(1),
    db
      .select()
      .from(channelCredentials)
      .where(eq(channelCredentials.channelId, variant.channelId))
      .limit(1),
  ]);
  if (!channel || !creds) return;

  const adapter = getPlatformAdapter(channel.platform);
  if (!adapter.fetchPostMetrics) return;

  const accessToken = await ensureFreshChannelAccessToken(channel, creds);
  const metrics = await adapter.fetchPostMetrics({
    externalPostId: variant.externalPostId,
    channelExternalId: channel.externalId,
    accessToken,
  });

  const engagements = metrics.likes + metrics.comments + metrics.shares + metrics.saves;
  const todayDate = new Date().toISOString().slice(0, 10);

  await Promise.all([
    db
      .insert(metricSnapshots)
      .values({
        workspaceId: variant.workspaceId,
        variantId: variant.id,
        channelId: channel.id,
        windowLabel,
        impressions: metrics.impressions,
        likes: metrics.likes,
        comments: metrics.comments,
        shares: metrics.shares,
        saves: metrics.saves,
        clicks: metrics.clicks,
        capturedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [metricSnapshots.variantId, metricSnapshots.windowLabel],
        set: {
          impressions: metrics.impressions,
          likes: metrics.likes,
          comments: metrics.comments,
          shares: metrics.shares,
          saves: metrics.saves,
          clicks: metrics.clicks,
          capturedAt: new Date(),
        },
      }),
    db
      .insert(dailyChannelStats)
      .values({
        workspaceId: variant.workspaceId,
        channelId: channel.id,
        statDate: todayDate,
        impressions: metrics.impressions,
        engagements,
        postsPublished: windowLabel === "1h" ? 1 : 0,
      })
      .onConflictDoUpdate({
        target: [dailyChannelStats.channelId, dailyChannelStats.statDate],
        set: {
          impressions: sql`greatest(${dailyChannelStats.impressions}, ${metrics.impressions})`,
          engagements: sql`greatest(${dailyChannelStats.engagements}, ${engagements})`,
        },
      }),
  ]);
}

export interface CsvPostMetricRow {
  publishedAtIso: string;
  platform: string;
  channelName: string;
  caption: string;
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  engagementRatePct: string;
}

function escapeCsvCell(raw: string | number): string {
  const str = String(raw).replace(/\r?\n/g, " ");
  // Neutralize spreadsheet formula injection (=, +, -, @)
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (safe.includes(",") || safe.includes('"')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatInsightsCsv(rows: CsvPostMetricRow[]): string {
  const header = [
    "Published At (UTC)",
    "Platform",
    "Channel",
    "Caption",
    "Impressions",
    "Likes",
    "Comments",
    "Shares",
    "Saves",
    "Engagement Rate (%)",
  ].join(",");

  const lines = rows.map((r) =>
    [
      escapeCsvCell(r.publishedAtIso),
      escapeCsvCell(r.platform),
      escapeCsvCell(r.channelName),
      escapeCsvCell(r.caption.slice(0, 180)),
      escapeCsvCell(r.impressions),
      escapeCsvCell(r.likes),
      escapeCsvCell(r.comments),
      escapeCsvCell(r.shares),
      escapeCsvCell(r.saves),
      escapeCsvCell(r.engagementRatePct),
    ].join(",")
  );

  return [header, ...lines].join("\n");
}
