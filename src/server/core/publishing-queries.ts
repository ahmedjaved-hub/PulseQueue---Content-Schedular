import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  channels,
  mediaAssets,
  memberships,
  postingSlots,
  postMedia,
  postVariants,
  rateLimits,
  workspaces,
  type PostVariantStatus,
  type WorkspacePlan,
} from "@/db/schema";
import { getServerEnv, isSupabaseConfigured } from "@/lib/env";
import type { SocialPlatform } from "@/lib/validation/platforms";
import { PLAN_ENTITLEMENTS } from "./plans";
import { YOUTUBE_UPLOAD_UNIT_COST } from "./publishing";

export interface ChannelDTO {
  id: string;
  platform: SocialPlatform;
  displayName: string;
  handle: string | null;
  avatarUrl: string | null;
  status: "active" | "reconnect_required" | "paused";
  timezone: string;
  queuePaused: boolean;
}

export interface PostingSlotDTO {
  id: string;
  channelId: string;
  dayOfWeek: number;
  slotTime: string;
  enabled: boolean;
}

export interface VariantCardDTO {
  id: string;
  postId: string;
  channelId: string;
  platform: SocialPlatform;
  channelName: string;
  channelHandle: string | null;
  body: string;
  status: PostVariantStatus;
  scheduledAtIso: string | null;
  publishedAtIso: string | null;
  isQueuedSlot: boolean;
  lastError: string | null;
  version: number;
  mediaCount: number;
  firstMediaKind: "image" | "video" | null;
}

const DEMO_CHANNELS: ChannelDTO[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    platform: "instagram",
    displayName: "Acme Studio IG",
    handle: "@acmestudio",
    avatarUrl: null,
    status: "active",
    timezone: "Asia/Karachi",
    queuePaused: false,
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    platform: "facebook",
    displayName: "Acme Studio Official",
    handle: "fb.com/acmestudio",
    avatarUrl: null,
    status: "active",
    timezone: "Asia/Karachi",
    queuePaused: false,
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    platform: "sandbox",
    displayName: "Sandbox Dev Channel",
    handle: "@sandbox-dev",
    avatarUrl: null,
    status: "active",
    timezone: "Asia/Karachi",
    queuePaused: false,
  },
];

function getDemoVariants(): VariantCardDTO[] {
  const now = new Date();
  const tomorrow9am = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0);
  const inTwoDays = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2, 14, 30, 0);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 11, 0, 0);
  const todayFailed = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 0, 0);

  return [
    {
      id: "aaaa1111-1111-4111-8111-111111111111",
      postId: "pppp1111-1111-4111-8111-111111111111",
      channelId: DEMO_CHANNELS[0]!.id,
      platform: "instagram",
      channelName: "Acme Studio IG",
      channelHandle: "@acmestudio",
      body: "Behind the scenes of our winter product shoot — shot in 9:16 for Reels! #design #reels #behindthescenes",
      status: "Scheduled",
      scheduledAtIso: tomorrow9am.toISOString(),
      publishedAtIso: null,
      isQueuedSlot: true,
      lastError: null,
      version: 1,
      mediaCount: 1,
      firstMediaKind: "video",
    },
    {
      id: "aaaa2222-2222-4222-8222-222222222222",
      postId: "pppp2222-2222-4222-8222-222222222222",
      channelId: DEMO_CHANNELS[1]!.id,
      platform: "facebook",
      channelName: "Acme Studio Official",
      channelHandle: "fb.com/acmestudio",
      body: "We just rolled out 3 customer-requested updates in December. Read the full breakdown and tell us what you want next!",
      status: "Scheduled",
      scheduledAtIso: inTwoDays.toISOString(),
      publishedAtIso: null,
      isQueuedSlot: true,
      lastError: null,
      version: 1,
      mediaCount: 2,
      firstMediaKind: "image",
    },
    {
      id: "aaaa3333-3333-4333-8333-333333333333",
      postId: "pppp3333-3333-4333-8333-333333333333",
      channelId: DEMO_CHANNELS[2]!.id,
      platform: "sandbox",
      channelName: "Sandbox Dev Channel",
      channelHandle: "@sandbox-dev",
      body: "Shipped Milestone 1 Publish MVP end-to-end verification test.",
      status: "Published",
      scheduledAtIso: yesterday.toISOString(),
      publishedAtIso: yesterday.toISOString(),
      isQueuedSlot: false,
      lastError: null,
      version: 1,
      mediaCount: 0,
      firstMediaKind: null,
    },
    {
      id: "aaaa4444-4444-4444-8444-444444444444",
      postId: "pppp4444-4444-4444-8444-444444444444",
      channelId: DEMO_CHANNELS[0]!.id,
      platform: "instagram",
      channelName: "Acme Studio IG",
      channelHandle: "@acmestudio",
      body: "Carousel preview drop — click Retry to re-enqueue this failed post.",
      status: "Failed",
      scheduledAtIso: todayFailed.toISOString(),
      publishedAtIso: null,
      isQueuedSlot: false,
      lastError: "Meta Graph API temporary timeout (HTTP 503)",
      version: 2,
      mediaCount: 3,
      firstMediaKind: "image",
    },
  ];
}

export async function getWorkspaceChannels(workspaceId: string): Promise<ChannelDTO[]> {
  if (!isSupabaseConfigured()) {
    return DEMO_CHANNELS;
  }

  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(channels)
      .where(eq(channels.workspaceId, workspaceId))
      .orderBy(asc(channels.createdAt));

    return rows.map((r) => ({
      id: r.id,
      platform: r.platform,
      displayName: r.displayName,
      handle: r.handle,
      avatarUrl: r.avatarUrl,
      status: r.status,
      timezone: r.timezone,
      queuePaused: r.queuePaused,
    }));
  } catch {
    return [];
  }
}

export async function getWorkspacePostingSlots(workspaceId: string): Promise<PostingSlotDTO[]> {
  if (!isSupabaseConfigured()) {
    return [
      { id: "s1", channelId: DEMO_CHANNELS[0]!.id, dayOfWeek: 1, slotTime: "09:00", enabled: true },
      { id: "s2", channelId: DEMO_CHANNELS[0]!.id, dayOfWeek: 3, slotTime: "14:00", enabled: true },
      { id: "s3", channelId: DEMO_CHANNELS[0]!.id, dayOfWeek: 5, slotTime: "18:30", enabled: true },
      { id: "s4", channelId: DEMO_CHANNELS[1]!.id, dayOfWeek: 2, slotTime: "10:00", enabled: true },
      { id: "s5", channelId: DEMO_CHANNELS[1]!.id, dayOfWeek: 4, slotTime: "16:00", enabled: true },
    ];
  }

  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(postingSlots)
      .where(eq(postingSlots.workspaceId, workspaceId))
      .orderBy(asc(postingSlots.dayOfWeek), asc(postingSlots.slotTime));

    return rows.map((r) => ({
      id: r.id,
      channelId: r.channelId,
      dayOfWeek: r.dayOfWeek,
      slotTime: r.slotTime,
      enabled: r.enabled,
    }));
  } catch {
    return [];
  }
}

export async function getWorkspaceVariants(workspaceId: string): Promise<VariantCardDTO[]> {
  if (!isSupabaseConfigured()) {
    return getDemoVariants();
  }

  try {
    const db = getDb();
    const rows = await db
      .select({
        variant: postVariants,
        channel: channels,
      })
      .from(postVariants)
      .innerJoin(channels, eq(channels.id, postVariants.channelId))
      .where(eq(postVariants.workspaceId, workspaceId))
      .orderBy(asc(postVariants.scheduledAt), desc(postVariants.createdAt))
      .limit(250);

    if (rows.length === 0) return [];

    const mediaLinks = await db
      .select({
        postId: postMedia.postId,
        kind: mediaAssets.kind,
        position: postMedia.position,
      })
      .from(postMedia)
      .innerJoin(mediaAssets, eq(mediaAssets.id, postMedia.mediaId))
      .orderBy(asc(postMedia.position));

    const mediaStatsByPost = new Map<
      string,
      { count: number; firstKind: "image" | "video" | null }
    >();
    for (const link of mediaLinks) {
      const curr = mediaStatsByPost.get(link.postId);
      if (!curr) {
        mediaStatsByPost.set(link.postId, { count: 1, firstKind: link.kind });
      } else {
        curr.count += 1;
      }
    }

    return rows.map(({ variant, channel }) => {
      const mediaInfo = mediaStatsByPost.get(variant.postId);
      return {
        id: variant.id,
        postId: variant.postId,
        channelId: channel.id,
        platform: channel.platform,
        channelName: channel.displayName,
        channelHandle: channel.handle,
        body: variant.body,
        status: variant.status,
        scheduledAtIso: variant.scheduledAt?.toISOString() ?? null,
        publishedAtIso: variant.publishedAt?.toISOString() ?? null,
        isQueuedSlot: variant.isQueuedSlot,
        lastError: variant.lastError,
        version: variant.version,
        mediaCount: mediaInfo?.count ?? 0,
        firstMediaKind: mediaInfo?.firstKind ?? null,
      };
    });
  } catch {
    return [];
  }
}

export interface WorkspaceBillingUsageDTO {
  plan: WorkspacePlan;
  subscriptionStatus: string;
  hasStripeCustomer: boolean;
  currentPeriodEndIso: string | null;
  channelsUsed: number;
  channelsLimit: number;
  scheduledPostsUsed: number;
  scheduledPostsLimit: number | null;
  membersUsed: number;
  membersLimit: number;
  youtubeUnitsUsedToday: number;
  youtubeUnitsDailyLimit: number;
  youtubeUploadsRemainingToday: number;
}

export async function getWorkspaceBillingAndUsageSummary(
  workspaceId: string
): Promise<WorkspaceBillingUsageDTO> {
  const env = getServerEnv();
  const dailyLimit = env.YOUTUBE_DAILY_QUOTA_UNITS;

  if (!isSupabaseConfigured()) {
    const ent = PLAN_ENTITLEMENTS.free;
    return {
      plan: "free",
      subscriptionStatus: "inactive",
      hasStripeCustomer: false,
      currentPeriodEndIso: null,
      channelsUsed: 3,
      channelsLimit: ent.maxChannels,
      scheduledPostsUsed: 2,
      scheduledPostsLimit: ent.maxScheduledPosts,
      membersUsed: 1,
      membersLimit: ent.maxMembers,
      youtubeUnitsUsedToday: 1600,
      youtubeUnitsDailyLimit: dailyLimit,
      youtubeUploadsRemainingToday: Math.max(
        0,
        Math.floor((dailyLimit - 1600) / YOUTUBE_UPLOAD_UNIT_COST)
      ),
    };
  }

  try {
    const db = getDb();
    const dayKey = new Date().toISOString().slice(0, 10);

    const [[ws], [chCount], [schedCount], [memCount], [ytQuota]] = await Promise.all([
      db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(channels)
        .where(eq(channels.workspaceId, workspaceId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(postVariants)
        .where(
          and(
            eq(postVariants.workspaceId, workspaceId),
            inArray(postVariants.status, ["Scheduled", "Publishing", "Processing"])
          )
        ),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(memberships)
        .where(eq(memberships.workspaceId, workspaceId)),
      db
        .select()
        .from(rateLimits)
        .where(eq(rateLimits.bucketKey, `yt_units_daily:${dayKey}`))
        .limit(1),
    ]);

    const plan = ws?.plan ?? "free";
    const ent = PLAN_ENTITLEMENTS[plan];
    const usedUnits = ytQuota?.count ?? 0;

    return {
      plan,
      subscriptionStatus: ws?.subscriptionStatus ?? "inactive",
      hasStripeCustomer: Boolean(ws?.stripeCustomerId),
      currentPeriodEndIso: ws?.currentPeriodEnd?.toISOString() ?? null,
      channelsUsed: chCount?.count ?? 0,
      channelsLimit: ent.maxChannels,
      scheduledPostsUsed: schedCount?.count ?? 0,
      scheduledPostsLimit: ent.maxScheduledPosts,
      membersUsed: memCount?.count ?? 1,
      membersLimit: ent.maxMembers,
      youtubeUnitsUsedToday: usedUnits,
      youtubeUnitsDailyLimit: dailyLimit,
      youtubeUploadsRemainingToday: Math.max(
        0,
        Math.floor((dailyLimit - usedUnits) / YOUTUBE_UPLOAD_UNIT_COST)
      ),
    };
  } catch {
    const ent = PLAN_ENTITLEMENTS.free;
    return {
      plan: "free",
      subscriptionStatus: "inactive",
      hasStripeCustomer: false,
      currentPeriodEndIso: null,
      channelsUsed: 0,
      channelsLimit: ent.maxChannels,
      scheduledPostsUsed: 0,
      scheduledPostsLimit: ent.maxScheduledPosts,
      membersUsed: 1,
      membersLimit: ent.maxMembers,
      youtubeUnitsUsedToday: 0,
      youtubeUnitsDailyLimit: dailyLimit,
      youtubeUploadsRemainingToday: Math.floor(dailyLimit / YOUTUBE_UPLOAD_UNIT_COST),
    };
  }
}
