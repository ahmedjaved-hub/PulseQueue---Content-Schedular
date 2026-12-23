import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  channels,
  dailyChannelStats,
  inboxItems,
  memberships,
  metricSnapshots,
  postVariants,
  profiles,
  savedReplies,
  type InboxItemStatus,
  type InboxSentimentFlag,
} from "@/db/schema";
import { isSupabaseConfigured } from "@/lib/env";
import type { SocialPlatform } from "@/lib/validation/platforms";
import type { CsvPostMetricRow } from "./insights";

export interface InboxMessageDTO {
  id: string;
  authorName: string;
  authorHandle: string | null;
  isFromCreator: boolean;
  body: string;
  createdAtIso: string;
}

export interface InboxThreadDTO {
  threadId: string;
  rootItemId: string;
  channelId: string;
  platform: SocialPlatform;
  channelName: string;
  status: InboxItemStatus;
  sentiment: InboxSentimentFlag;
  assigneeId: string | null;
  assigneeName: string | null;
  postExcerpt: string | null;
  updatedAtIso: string;
  messages: InboxMessageDTO[];
}

export interface SavedReplyDTO {
  id: string;
  title: string;
  body: string;
}

export interface TeamAssigneeDTO {
  userId: string;
  name: string;
}

export interface InsightsDashboardDTO {
  totalImpressions: number;
  totalEngagements: number;
  engagementRatePct: string;
  postsPublished: number;
  monthlyTrends: Array<{
    monthLabel: string;
    impressions: number;
    engagements: number;
    posts: number;
  }>;
  topPosts: Array<{
    variantId: string;
    platform: SocialPlatform;
    channelName: string;
    body: string;
    publishedAtIso: string;
    impressions: number;
    likes: number;
    comments: number;
    shares: number;
    saves: number;
    totalEngagements: number;
  }>;
}

const DEMO_THREADS: InboxThreadDTO[] = [
  {
    threadId: "th_demo_1",
    rootItemId: "iiii9001-1111-4111-8111-111111111111",
    channelId: "11111111-1111-4111-8111-111111111111",
    platform: "instagram",
    channelName: "Acme Studio IG",
    status: "open",
    sentiment: "question",
    assigneeId: null,
    assigneeName: null,
    postExcerpt: "Behind the scenes of our winter product shoot — shot in 9:16 for Reels!",
    updatedAtIso: new Date(Date.now() - 12 * 60_000).toISOString(),
    messages: [
      {
        id: "iiii9001-1111-4111-8111-111111111111",
        authorName: "Zainab Tariq",
        authorHandle: "@zainab.design",
        isFromCreator: false,
        body: "Love the lighting here! What camera & lens combo did you shoot this Reel on?",
        createdAtIso: new Date(Date.now() - 12 * 60_000).toISOString(),
      },
    ],
  },
  {
    threadId: "th_demo_2",
    rootItemId: "iiii9002-2222-4222-8222-222222222222",
    channelId: "22222222-2222-4222-8222-222222222222",
    platform: "facebook",
    channelName: "Acme Studio Official",
    status: "open",
    sentiment: "negative",
    assigneeId: null,
    assigneeName: null,
    postExcerpt: "We just rolled out 3 customer-requested updates in December.",
    updatedAtIso: new Date(Date.now() - 38 * 60_000).toISOString(),
    messages: [
      {
        id: "iiii9002-2222-4222-8222-222222222222",
        authorName: "David Chen",
        authorHandle: null,
        isFromCreator: false,
        body: "The signup link in your bio appears broken on mobile Safari right now.",
        createdAtIso: new Date(Date.now() - 38 * 60_000).toISOString(),
      },
    ],
  },
  {
    threadId: "th_demo_3",
    rootItemId: "iiii9003-3333-4333-8333-333333333333",
    channelId: "33333333-3333-4333-8333-333333333333",
    platform: "sandbox",
    channelName: "Sandbox Dev Channel",
    status: "replied",
    sentiment: "neutral",
    assigneeId: null,
    assigneeName: "Workspace Owner",
    postExcerpt: "Shipped Milestone 1 Publish MVP end-to-end verification test.",
    updatedAtIso: new Date(Date.now() - 3 * 3600_000).toISOString(),
    messages: [
      {
        id: "iiii9003-3333-4333-8333-333333333333",
        authorName: "Omar Farooq",
        authorHandle: "@omar_builds",
        isFromCreator: false,
        body: "Super clean UI — congrats on shipping the beta!",
        createdAtIso: new Date(Date.now() - 4 * 3600_000).toISOString(),
      },
      {
        id: "iiii9004-4444-4444-8444-444444444444",
        authorName: "Acme Studio",
        authorHandle: "@sandbox-dev",
        isFromCreator: true,
        body: "Thank you Omar! Appreciate you testing it out.",
        createdAtIso: new Date(Date.now() - 3 * 3600_000).toISOString(),
      },
    ],
  },
];

const DEMO_SAVED_REPLIES: SavedReplyDTO[] = [
  {
    id: "sr_1",
    title: "Thank you + Link",
    body: "Thanks so much for watching! Full details and resources are linked at the top of our profile.",
  },
  {
    id: "sr_2",
    title: "Support Escalation",
    body: "Thanks for flagging this! We're looking into it right away and will follow up shortly.",
  },
];

export async function getWorkspaceInboxBundle(workspaceId: string): Promise<{
  threads: InboxThreadDTO[];
  savedReplies: SavedReplyDTO[];
  assignees: TeamAssigneeDTO[];
}> {
  if (!isSupabaseConfigured()) {
    return {
      threads: DEMO_THREADS,
      savedReplies: DEMO_SAVED_REPLIES,
      assignees: [{ userId: "00000000-0000-0000-0000-000000000000", name: "Workspace Owner" }],
    };
  }

  try {
    const db = getDb();
    const [items, replies, memberRows] = await Promise.all([
      db
        .select({
          item: inboxItems,
          channel: channels,
          variantBody: postVariants.body,
          assigneeName: profiles.fullName,
          assigneeEmail: profiles.email,
        })
        .from(inboxItems)
        .innerJoin(channels, eq(channels.id, inboxItems.channelId))
        .leftJoin(postVariants, eq(postVariants.id, inboxItems.variantId))
        .leftJoin(profiles, eq(profiles.id, inboxItems.assigneeId))
        .where(eq(inboxItems.workspaceId, workspaceId))
        .orderBy(asc(inboxItems.externalCreatedAt))
        .limit(400),
      db
        .select()
        .from(savedReplies)
        .where(eq(savedReplies.workspaceId, workspaceId))
        .orderBy(desc(savedReplies.createdAt)),
      db
        .select({ userId: profiles.id, fullName: profiles.fullName, email: profiles.email })
        .from(memberships)
        .innerJoin(profiles, eq(profiles.id, memberships.userId))
        .where(eq(memberships.workspaceId, workspaceId)),
    ]);

    const threadsMap = new Map<string, InboxThreadDTO>();
    for (const row of items) {
      const key = `${row.channel.id}:${row.item.threadId}`;
      const msg: InboxMessageDTO = {
        id: row.item.id,
        authorName: row.item.authorName,
        authorHandle: row.item.authorHandle,
        isFromCreator: row.item.isFromCreator,
        body: row.item.body,
        createdAtIso: row.item.externalCreatedAt.toISOString(),
      };

      const existing = threadsMap.get(key);
      if (!existing) {
        threadsMap.set(key, {
          threadId: row.item.threadId,
          rootItemId: row.item.id,
          channelId: row.channel.id,
          platform: row.channel.platform,
          channelName: row.channel.displayName,
          status: row.item.status,
          sentiment: row.item.sentiment,
          assigneeId: row.item.assigneeId,
          assigneeName: row.assigneeName || row.assigneeEmail || null,
          postExcerpt: row.variantBody ?? null,
          updatedAtIso: row.item.updatedAt.toISOString(),
          messages: [msg],
        });
      } else {
        existing.messages.push(msg);
        existing.updatedAtIso = row.item.updatedAt.toISOString();
      }
    }

    const sortedThreads = Array.from(threadsMap.values()).toSorted((a, b) =>
      b.updatedAtIso.localeCompare(a.updatedAtIso)
    );

    return {
      threads: sortedThreads,
      savedReplies: replies.map((r) => ({ id: r.id, title: r.title, body: r.body })),
      assignees: memberRows.map((m) => ({
        userId: m.userId,
        name: m.fullName || m.email,
      })),
    };
  } catch {
    return { threads: [], savedReplies: [], assignees: [] };
  }
}

export async function getWorkspaceInsightsDashboard(params: {
  workspaceId: string;
  platformFilter?: SocialPlatform | "all";
}): Promise<InsightsDashboardDTO> {
  if (!isSupabaseConfigured()) {
    const allDemoPosts: InsightsDashboardDTO["topPosts"] = [
      {
        variantId: "v_top_1",
        platform: "instagram",
        channelName: "Acme Studio IG",
        body: "Behind the scenes of our winter product shoot — shot in 9:16 for Reels!",
        publishedAtIso: new Date(Date.now() - 4 * 24 * 3600_000).toISOString(),
        impressions: 18420,
        likes: 1410,
        comments: 94,
        shares: 215,
        saves: 380,
        totalEngagements: 2099,
      },
      {
        variantId: "v_top_2",
        platform: "youtube",
        channelName: "Acme Shorts",
        body: "3 Lessons from Shipping Our Zero-Egress Video Pipeline #Shorts",
        publishedAtIso: new Date(Date.now() - 9 * 24 * 3600_000).toISOString(),
        impressions: 26900,
        likes: 1920,
        comments: 138,
        shares: 140,
        saves: 0,
        totalEngagements: 2198,
      },
      {
        variantId: "v_top_3",
        platform: "linkedin",
        channelName: "Acme Company Page",
        body: "How we cut weekly social content operations from 4 hours down to 20 minutes.",
        publishedAtIso: new Date(Date.now() - 14 * 24 * 3600_000).toISOString(),
        impressions: 9850,
        likes: 412,
        comments: 67,
        shares: 54,
        saves: 0,
        totalEngagements: 533,
      },
    ];
    const demoPosts = allDemoPosts.filter(
      (p) =>
        !params.platformFilter ||
        params.platformFilter === "all" ||
        p.platform === params.platformFilter
    );

    const totalImpressions = demoPosts.reduce((s, p) => s + p.impressions, 0);
    const totalEngagements = demoPosts.reduce((s, p) => s + p.totalEngagements, 0);

    return {
      totalImpressions,
      totalEngagements,
      engagementRatePct:
        totalImpressions > 0 ? ((totalEngagements / totalImpressions) * 100).toFixed(1) : "0.0",
      postsPublished: demoPosts.length,
      monthlyTrends: [
        { monthLabel: "Jul", impressions: 21400, engagements: 1620, posts: 12 },
        { monthLabel: "Aug", impressions: 28900, engagements: 2210, posts: 15 },
        { monthLabel: "Sep", impressions: 34200, engagements: 2890, posts: 18 },
        { monthLabel: "Oct", impressions: 41800, engagements: 3540, posts: 21 },
        { monthLabel: "Nov", impressions: 48600, engagements: 4290, posts: 24 },
        { monthLabel: "Dec", impressions: totalImpressions || 55170, engagements: totalEngagements || 4830, posts: 26 },
      ],
      topPosts: demoPosts,
    };
  }

  try {
    const db = getDb();
    const [snapshots, dailyRows] = await Promise.all([
      db
        .select({
          snap: metricSnapshots,
          variant: postVariants,
          channel: channels,
        })
        .from(metricSnapshots)
        .innerJoin(postVariants, eq(postVariants.id, metricSnapshots.variantId))
        .innerJoin(channels, eq(channels.id, metricSnapshots.channelId))
        .where(eq(metricSnapshots.workspaceId, params.workspaceId))
        .orderBy(desc(metricSnapshots.capturedAt))
        .limit(300),
      db
        .select({ stat: dailyChannelStats, channel: channels })
        .from(dailyChannelStats)
        .innerJoin(channels, eq(channels.id, dailyChannelStats.channelId))
        .where(eq(dailyChannelStats.workspaceId, params.workspaceId))
        .orderBy(asc(dailyChannelStats.statDate))
        .limit(365),
    ]);

    // Deduplicate latest snapshot per variant
    const latestByVariant = new Map<string, (typeof snapshots)[number]>();
    for (const row of snapshots) {
      if (
        params.platformFilter &&
        params.platformFilter !== "all" &&
        row.channel.platform !== params.platformFilter
      ) {
        continue;
      }
      if (!latestByVariant.has(row.variant.id)) {
        latestByVariant.set(row.variant.id, row);
      }
    }

    const topPosts = Array.from(latestByVariant.values())
      .map(({ snap, variant, channel }) => {
        const totalEngagements = snap.likes + snap.comments + snap.shares + snap.saves;
        return {
          variantId: variant.id,
          platform: channel.platform,
          channelName: channel.displayName,
          body: variant.body,
          publishedAtIso: (variant.publishedAt ?? snap.capturedAt).toISOString(),
          impressions: snap.impressions,
          likes: snap.likes,
          comments: snap.comments,
          shares: snap.shares,
          saves: snap.saves,
          totalEngagements,
        };
      })
      .toSorted((a, b) => b.totalEngagements - a.totalEngagements);

    const totalImpressions = topPosts.reduce((acc, p) => acc + p.impressions, 0);
    const totalEngagements = topPosts.reduce((acc, p) => acc + p.totalEngagements, 0);

    const monthlyMap = new Map<
      string,
      { monthLabel: string; impressions: number; engagements: number; posts: number }
    >();
    for (const { stat, channel } of dailyRows) {
      if (
        params.platformFilter &&
        params.platformFilter !== "all" &&
        channel.platform !== params.platformFilter
      ) {
        continue;
      }
      const d = new Date(`${stat.statDate}T00:00:00Z`);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      const label = d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
      const curr = monthlyMap.get(key) ?? {
        monthLabel: label,
        impressions: 0,
        engagements: 0,
        posts: 0,
      };
      curr.impressions += stat.impressions;
      curr.engagements += stat.engagements;
      curr.posts += stat.postsPublished;
      monthlyMap.set(key, curr);
    }

    return {
      totalImpressions,
      totalEngagements,
      engagementRatePct:
        totalImpressions > 0 ? ((totalEngagements / totalImpressions) * 100).toFixed(1) : "0.0",
      postsPublished: topPosts.length,
      monthlyTrends: Array.from(monthlyMap.values()).slice(-6),
      topPosts: topPosts.slice(0, 20),
    };
  } catch {
    return {
      totalImpressions: 0,
      totalEngagements: 0,
      engagementRatePct: "0.0",
      postsPublished: 0,
      monthlyTrends: [],
      topPosts: [],
    };
  }
}

export async function getInsightsCsvRows(workspaceId: string): Promise<CsvPostMetricRow[]> {
  const dash = await getWorkspaceInsightsDashboard({ workspaceId, platformFilter: "all" });
  return dash.topPosts.map((p) => ({
    publishedAtIso: p.publishedAtIso,
    platform: p.platform,
    channelName: p.channelName,
    caption: p.body,
    impressions: p.impressions,
    likes: p.likes,
    comments: p.comments,
    shares: p.shares,
    saves: p.saves,
    engagementRatePct:
      p.impressions > 0 ? ((p.totalEngagements / p.impressions) * 100).toFixed(2) : "0.00",
  }));
}
