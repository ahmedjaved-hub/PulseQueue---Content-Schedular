import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import { getDb } from "@/db";
import {
  channelCredentials,
  channels,
  inboxItems,
  postVariants,
  type InboxSentimentFlag,
} from "@/db/schema";
import { getPlatformAdapter } from "@/server/adapters/registry";
import type { NormalizedInboundComment } from "@/server/adapters/types";
import type { JobExecutionContext } from "@/server/jobs/handlers";
import { enqueueJob } from "@/server/jobs/queue";
import { emitWorkspaceWebhookEvent } from "@/server/integrations/webhooks";
import { ensureFreshChannelAccessToken } from "./token-refresh";

const NEGATIVE_KEYWORDS = [
  "broken",
  "refund",
  "scam",
  "terrible",
  "worst",
  "horrible",
  "disappointed",
  "crash",
  "awful",
  "fraud",
];

const QUESTION_STARTERS = /^(how|what|when|where|why|who|which|can|could|does|do|is|are|will)\b/i;

/**
 * Zero-cost rule-based triage tagger flagging questions and negative feedback for priority response.
 */
export function classifyCommentSentiment(body: string): InboxSentimentFlag {
  const trimmed = body.trim();
  const lower = trimmed.toLowerCase();

  if (NEGATIVE_KEYWORDS.some((kw) => lower.includes(kw))) {
    return "negative";
  }
  if (trimmed.includes("?") || QUESTION_STARTERS.test(trimmed)) {
    return "question";
  }
  return "neutral";
}

/**
 * Tiered adaptive polling interval:
 * - Post published < 48 hours ago -> poll every 8 minutes
 * - Post published 2..30 days ago -> poll every 3 hours
 * - No posts < 30 days ago -> poll once every 24 hours
 */
export function computeNextChannelPollAt(
  newestPublishedPostDate: Date | null,
  now: Date = new Date()
): Date {
  if (!newestPublishedPostDate) {
    return new Date(now.getTime() + 24 * 3600_000);
  }
  const ageMs = Math.max(0, now.getTime() - newestPublishedPostDate.getTime());
  const HOURS_48 = 48 * 3600_000;
  const DAYS_30 = 30 * 24 * 3600_000;

  if (ageMs <= HOURS_48) {
    return new Date(now.getTime() + 8 * 60_000);
  }
  if (ageMs <= DAYS_30) {
    return new Date(now.getTime() + 3 * 3600_000);
  }
  return new Date(now.getTime() + 24 * 3600_000);
}

/**
 * Verifies Meta's `X-Hub-Signature-256: sha256=<hex>` webhook signature in constant time.
 */
export function verifyMetaWebhookHmac(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=") || !appSecret) {
    return false;
  }
  const providedHex = signatureHeader.slice("sha256=".length).trim();
  const expectedHex = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");

  if (!/^[0-9a-fA-F]+$/.test(providedHex) || providedHex.length !== expectedHex.length) {
    return false;
  }

  return timingSafeEqual(Buffer.from(providedHex, "hex"), Buffer.from(expectedHex, "hex"));
}

export async function ingestNormalizedComments(params: {
  workspaceId: string;
  channelId: string;
  comments: NormalizedInboundComment[];
}): Promise<number> {
  if (params.comments.length === 0) return 0;
  const db = getDb();
  let insertedCount = 0;

  for (const c of params.comments) {
    const [matchedVariant] = c.externalPostId
      ? await db
          .select({ id: postVariants.id })
          .from(postVariants)
          .where(
            and(
              eq(postVariants.channelId, params.channelId),
              eq(postVariants.externalPostId, c.externalPostId)
            )
          )
          .limit(1)
      : [];

    const [inserted] = await db
      .insert(inboxItems)
      .values({
        workspaceId: params.workspaceId,
        channelId: params.channelId,
        variantId: matchedVariant?.id ?? null,
        externalId: c.externalId,
        externalPostId: c.externalPostId,
        threadId: c.threadId,
        authorName: c.authorName,
        authorHandle: c.authorHandle ?? null,
        authorAvatarUrl: c.authorAvatarUrl ?? null,
        isFromCreator: false,
        body: c.body,
        status: "open",
        sentiment: classifyCommentSentiment(c.body),
        externalCreatedAt: c.createdAt,
      })
      .onConflictDoNothing()
      .returning({ id: inboxItems.id });

    if (inserted) {
      insertedCount += 1;
      await emitWorkspaceWebhookEvent({
        workspaceId: params.workspaceId,
        eventType: "comment.received",
        data: {
          inboxItemId: inserted.id,
          channelId: params.channelId,
          authorName: c.authorName,
          body: c.body,
          sentiment: classifyCommentSentiment(c.body),
        },
      }).catch(() => 0);
    }
  }

  return insertedCount;
}

/**
 * Called by `/api/cron/tick` to enqueue `inbox.poll-comments` for non-webhook channels
 * (Threads, LinkedIn, YouTube, Sandbox) whose `next_poll_at <= now`.
 */
export async function scanAndEnqueueDueCommentPolls(): Promise<number> {
  const db = getDb();
  const now = new Date();

  const dueChannels = await db
    .select()
    .from(channels)
    .where(
      and(
        eq(channels.status, "active"),
        inArray(channels.platform, ["threads", "linkedin", "youtube", "sandbox"]),
        or(isNull(channels.nextPollAt), lte(channels.nextPollAt, now))
      )
    )
    .limit(25);

  for (const ch of dueChannels) {
    await enqueueJob({
      workspaceId: ch.workspaceId,
      type: "inbox.poll-comments",
      platform: ch.platform,
      payload: { channelId: ch.id },
      dedupeKey: `poll-comments:${ch.id}`,
    });
  }

  return dueChannels.length;
}

export async function executePollCommentsJob(ctx: JobExecutionContext): Promise<void> {
  const channelId = String(ctx.payload.channelId ?? "");
  if (!channelId) return;

  const db = getDb();
  const [[channel], [creds]] = await Promise.all([
    db.select().from(channels).where(eq(channels.id, channelId)).limit(1),
    db
      .select()
      .from(channelCredentials)
      .where(eq(channelCredentials.channelId, channelId))
      .limit(1),
  ]);
  if (!channel || !creds) return;

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600_000);
  const recentPublished = await db
    .select()
    .from(postVariants)
    .where(
      and(
        eq(postVariants.channelId, channel.id),
        eq(postVariants.status, "Published"),
        isNotNull(postVariants.externalPostId),
        gte(postVariants.publishedAt, thirtyDaysAgo)
      )
    )
    .orderBy(desc(postVariants.publishedAt))
    .limit(15);

  const newestDate = recentPublished[0]?.publishedAt ?? null;
  const nextPollAt = computeNextChannelPollAt(newestDate);

  await db
    .update(channels)
    .set({ nextPollAt, updatedAt: new Date() })
    .where(eq(channels.id, channel.id));

  if (recentPublished.length === 0) return;

  const adapter = getPlatformAdapter(channel.platform);
  if (!adapter.fetchComments) return;

  const accessToken = await ensureFreshChannelAccessToken(channel, creds);

  for (const variant of recentPublished) {
    if (!variant.externalPostId) continue;
    const comments = await adapter.fetchComments({
      externalPostId: variant.externalPostId,
      channelExternalId: channel.externalId,
      accessToken,
    });
    await ingestNormalizedComments({
      workspaceId: channel.workspaceId,
      channelId: channel.id,
      comments,
    });
  }
}

export async function executeReplyCommentJob(ctx: JobExecutionContext): Promise<void> {
  const itemId = String(ctx.payload.inboxItemId ?? "");
  const replyText = String(ctx.payload.replyText ?? "").trim();
  const authorName = String(ctx.payload.authorName ?? "Team Reply");
  if (!itemId || !replyText) return;

  const db = getDb();
  const [parentItem] = await db
    .select()
    .from(inboxItems)
    .where(eq(inboxItems.id, itemId))
    .limit(1);
  if (!parentItem) return;

  const [[channel], [creds]] = await Promise.all([
    db.select().from(channels).where(eq(channels.id, parentItem.channelId)).limit(1),
    db
      .select()
      .from(channelCredentials)
      .where(eq(channelCredentials.channelId, parentItem.channelId))
      .limit(1),
  ]);
  if (!channel || !creds) return;

  const adapter = getPlatformAdapter(channel.platform);
  if (!adapter.replyToComment) return;

  const accessToken = await ensureFreshChannelAccessToken(channel, creds);
  const { externalReplyId } = await adapter.replyToComment({
    commentExternalId: parentItem.externalId,
    externalPostId: parentItem.externalPostId,
    channelExternalId: channel.externalId,
    accessToken,
    text: replyText,
  });

  await Promise.all([
    db
      .insert(inboxItems)
      .values({
        workspaceId: parentItem.workspaceId,
        channelId: channel.id,
        variantId: parentItem.variantId,
        externalId: externalReplyId,
        externalPostId: parentItem.externalPostId,
        threadId: parentItem.threadId,
        parentItemId: parentItem.id,
        authorName,
        isFromCreator: true,
        body: replyText,
        status: "replied",
        sentiment: "neutral",
      })
      .onConflictDoNothing(),
    db
      .update(inboxItems)
      .set({ status: "replied", updatedAt: new Date() })
      .where(eq(inboxItems.id, parentItem.id)),
  ]);
}
