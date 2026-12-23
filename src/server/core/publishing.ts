import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  approvals,
  channelCredentials,
  channels,
  jobs,
  mediaAssets,
  postActivityLogs,
  postingSlots,
  postMedia,
  posts,
  postVariants,
  publishAttempts,
  rateLimits,
  workspaces,
} from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import {
  hasBlockingErrors,
  PLATFORM_CAPABILITIES,
  validateVariant,
  type SocialPlatform,
} from "@/lib/validation/platforms";
import type { z } from "zod";
import type { savePostInputSchema } from "@/lib/validation/posts";
import { getPlatformAdapter } from "@/server/adapters/registry";
import { AdapterError, type ResolvedMediaForPublish } from "@/server/adapters/types";
import {
  sendApprovalRequestedEmail,
  sendChannelReconnectEmail,
  sendPostPublishFailureEmail,
} from "@/server/integrations/email";
import { emitWorkspaceWebhookEvent } from "@/server/integrations/webhooks";
import { createPresignedReadUrl } from "@/server/integrations/r2";
import { PermanentJobError, type JobExecutionContext } from "@/server/jobs/handlers";
import { claimDueJobs, dispatchClaimedJobs, enqueueJob } from "@/server/jobs/queue";
import { canScheduleMorePosts } from "./plans";
import { schedulePostMetricSnapshots } from "./insights";
import { findNextAvailableSlots } from "./slot-calculator";
import { ensureFreshChannelAccessToken } from "./token-refresh";

export type SavePostInput = z.infer<typeof savePostInputSchema>;

const PREFLIGHT_LEAD_MS = 10 * 60_000;
const IG_DAILY_POST_LIMIT = 50;
export const YOUTUBE_UPLOAD_UNIT_COST = 1600;

/**
 * Checks and increments a fixed-window Postgres rate-limit counter.
 */
export async function consumeRateLimitQuota(params: {
  bucketKey: string;
  maxCount: number;
  windowSeconds: number;
  cost?: number;
}): Promise<boolean> {
  const db = getDb();
  const now = new Date();
  const cost = params.cost ?? 1;

  const [existing] = await db
    .select()
    .from(rateLimits)
    .where(eq(rateLimits.bucketKey, params.bucketKey))
    .limit(1);

  if (
    !existing ||
    now.getTime() - new Date(existing.windowStartsAt).getTime() >= params.windowSeconds * 1000
  ) {
    if (cost > params.maxCount) return false;
    await db
      .insert(rateLimits)
      .values({
        bucketKey: params.bucketKey,
        count: cost,
        windowStartsAt: now,
        windowSeconds: params.windowSeconds,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: rateLimits.bucketKey,
        set: {
          count: cost,
          windowStartsAt: now,
          windowSeconds: params.windowSeconds,
          updatedAt: now,
        },
      });
    return true;
  }

  if (existing.count + cost > params.maxCount) {
    return false;
  }

  await db
    .update(rateLimits)
    .set({
      count: sql`${rateLimits.count} + ${cost}`,
      updatedAt: now,
    })
    .where(eq(rateLimits.bucketKey, params.bucketKey));

  return true;
}

/**
 * Saves post + attachments + per-channel variants AND inserts preflight & publish jobs
 * inside a SINGLE atomic PostgreSQL transaction.
 */
export async function saveAndSchedulePost(params: {
  userId: string;
  userEmail?: string;
  input: SavePostInput;
}): Promise<{ postId: string; variantIds: string[] }> {
  const db = getDb();
  const { input, userId } = params;

  const attachedMedia =
    input.mediaIds.length > 0
      ? await db
          .select()
          .from(mediaAssets)
          .where(
            and(
              eq(mediaAssets.workspaceId, input.workspaceId),
              inArray(mediaAssets.id, input.mediaIds)
            )
          )
      : [];

  const mediaById = new Map(attachedMedia.map((m) => [m.id, m]));
  const orderedMedia = input.mediaIds
    .map((id) => mediaById.get(id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  // Run isomorphic validation and plan quota check before opening write transaction
  if (input.intent !== "draft") {
    const [[ws], activeRows] = await Promise.all([
      db.select().from(workspaces).where(eq(workspaces.id, input.workspaceId)).limit(1),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(postVariants)
        .where(
          and(
            eq(postVariants.workspaceId, input.workspaceId),
            inArray(postVariants.status, ["Scheduled", "Publishing", "Processing"])
          )
        ),
    ]);

    if (ws) {
      const check = canScheduleMorePosts(
        ws.plan,
        activeRows[0]?.count ?? 0,
        input.variants.length
      );
      if (!check.allowed) {
        throw new Error(
          `Your ${ws.plan.toUpperCase()} plan allows up to ${check.maxScheduledPosts} active scheduled posts. Upgrade in Settings → Billing.`
        );
      }
    }

    for (const v of input.variants) {
      const issues = validateVariant({
        platform: v.platform,
        body: v.body,
        title: v.title,
        media: orderedMedia.map((m) => ({
          kind: m.kind,
          mimeType: m.mimeType,
          sizeBytes: m.sizeBytes,
          width: m.width,
          height: m.height,
          durationSec: m.durationSec,
        })),
      });
      if (hasBlockingErrors(issues)) {
        const firstErr = issues.find((i) => i.severity === "error");
        throw new Error(firstErr?.message ?? "Validation failed");
      }
    }
  }

  return db.transaction(async (tx) => {
    const [createdPost] = await tx
      .insert(posts)
      .values({
        workspaceId: input.workspaceId,
        createdBy: userId,
        masterBody: input.masterBody,
      })
      .returning();

    if (!createdPost) {
      throw new Error("Failed to insert post");
    }

    if (orderedMedia.length > 0) {
      await tx.insert(postMedia).values(
        orderedMedia.map((m, idx) => ({
          postId: createdPost.id,
          mediaId: m.id,
          position: idx,
        }))
      );
    }

    const variantIds: string[] = [];

    for (const variantInput of input.variants) {
      const [channel] = await tx
        .select()
        .from(channels)
        .where(
          and(
            eq(channels.id, variantInput.channelId),
            eq(channels.workspaceId, input.workspaceId)
          )
        )
        .limit(1);

      if (!channel) {
        throw new Error("Target channel not found in workspace");
      }

      let scheduledAt: Date | null = null;
      let isQueuedSlot = false;
      let status: "Draft" | "InReview" | "Scheduled" = "Draft";

      if (input.intent === "review") {
        status = "InReview";
        isQueuedSlot = Boolean(input.queueOnApprove);
        scheduledAt = input.scheduledAtIso ? new Date(input.scheduledAtIso) : null;
      } else if (input.intent === "now") {
        scheduledAt = new Date();
        status = "Scheduled";
      } else if (input.intent === "schedule") {
        if (!input.scheduledAtIso) {
          throw new Error("Scheduled timestamp is required");
        }
        scheduledAt = new Date(input.scheduledAtIso);
        status = "Scheduled";
      } else if (input.intent === "queue") {
        isQueuedSlot = true;
        status = "Scheduled";
        const [channelSlots, upcomingVariants] = await Promise.all([
          tx
            .select()
            .from(postingSlots)
            .where(eq(postingSlots.channelId, channel.id)),
          tx
            .select({ scheduledAt: postVariants.scheduledAt })
            .from(postVariants)
            .where(
              and(
                eq(postVariants.channelId, channel.id),
                inArray(postVariants.status, ["Scheduled", "Publishing", "Processing"]),
                gte(postVariants.scheduledAt, new Date())
              )
            ),
        ]);

        const effectiveSlots =
          channelSlots.length > 0
            ? channelSlots
            : [
                { dayOfWeek: 1, slotTime: "09:00", enabled: true },
                { dayOfWeek: 2, slotTime: "09:00", enabled: true },
                { dayOfWeek: 3, slotTime: "09:00", enabled: true },
                { dayOfWeek: 4, slotTime: "09:00", enabled: true },
                { dayOfWeek: 5, slotTime: "09:00", enabled: true },
              ];

        const [nextSlot] = findNextAvailableSlots({
          slots: effectiveSlots,
          timeZone: channel.timezone || "UTC",
          occupiedUtcDates: upcomingVariants
            .map((u) => u.scheduledAt)
            .filter((d): d is Date => d instanceof Date),
          count: 1,
        });

        scheduledAt = nextSlot ?? new Date(Date.now() + 3600_000);
      }

      const [savedVariant] = await tx
        .insert(postVariants)
        .values({
          workspaceId: input.workspaceId,
          postId: createdPost.id,
          channelId: channel.id,
          body: variantInput.body,
          options: {
            ...(variantInput.title ? { title: variantInput.title } : {}),
            ...(variantInput.visibility ? { visibility: variantInput.visibility } : {}),
            ...(variantInput.firstComment ? { firstComment: variantInput.firstComment } : {}),
            ...(variantInput.simulateProcessing ? { simulateProcessing: true } : {}),
          },
          status,
          scheduledAt,
          isQueuedSlot,
          version: 1,
        })
        .returning();

      if (!savedVariant) {
        throw new Error("Failed to insert post variant");
      }

      variantIds.push(savedVariant.id);

      // Enqueue preflight (T-10m) and publish (T) inside the SAME database transaction!
      if (status === "Scheduled" && scheduledAt && !channel.queuePaused) {
        const preflightTime = new Date(scheduledAt.getTime() - PREFLIGHT_LEAD_MS);
        if (preflightTime.getTime() > Date.now() + 60_000) {
          await tx
            .insert(jobs)
            .values({
              workspaceId: input.workspaceId,
              type: "post.preflight",
              platform: channel.platform,
              payload: { variantId: savedVariant.id, version: savedVariant.version },
              runAt: preflightTime,
              maxAttempts: 2,
              dedupeKey: `preflight:${savedVariant.id}:v${savedVariant.version}`,
              status: "pending",
            })
            .onConflictDoNothing();
        }

        await tx
          .insert(jobs)
          .values({
            workspaceId: input.workspaceId,
            type: "post.publish",
            platform: channel.platform,
            payload: { variantId: savedVariant.id, version: savedVariant.version },
            runAt: scheduledAt,
            maxAttempts: 5,
            dedupeKey: `publish:${savedVariant.id}:v${savedVariant.version}`,
            status: "pending",
          })
          .onConflictDoNothing();
      }
    }

    await tx.insert(postActivityLogs).values({
      workspaceId: input.workspaceId,
      postId: createdPost.id,
      actorId: userId,
      action:
        input.intent === "review"
          ? "submitted_for_approval"
          : input.intent === "draft"
            ? "created_draft"
            : "scheduled_post",
      details: { intent: input.intent, variantCount: variantIds.length },
    });

    if (input.intent === "review") {
      await tx.insert(approvals).values({
        workspaceId: input.workspaceId,
        postId: createdPost.id,
        requestedBy: userId,
        decision: "pending",
        requestedScheduleAt: input.scheduledAtIso ? new Date(input.scheduledAtIso) : null,
        requestedIsQueuedSlot: Boolean(input.queueOnApprove),
      });

      if (params.userEmail) {
        sendApprovalRequestedEmail({
          workspaceId: input.workspaceId,
          postId: createdPost.id,
          requesterEmail: params.userEmail,
          excerpt: input.masterBody || input.variants[0]?.body || "(Media post)",
        }).catch(() => false);
      }
    }

    return { postId: createdPost.id, variantIds };
  });
}

/**
 * Optimistically reschedules a variant (bumping `version` so any older pending job safely no-ops)
 * and inserts the new `post.publish` job in the same transaction.
 */
export async function reschedulePostVariant(params: {
  workspaceId: string;
  variantId: string;
  expectedVersion: number;
  newScheduledAt: Date;
}): Promise<void> {
  const db = getDb();

  await db.transaction(async (tx) => {
    const nextVersion = params.expectedVersion + 1;
    const [updated] = await tx
      .update(postVariants)
      .set({
        scheduledAt: params.newScheduledAt,
        status: "Scheduled",
        lastError: null,
        version: nextVersion,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(postVariants.id, params.variantId),
          eq(postVariants.workspaceId, params.workspaceId),
          eq(postVariants.version, params.expectedVersion)
        )
      )
      .returning();

    if (!updated) {
      throw new Error("Post was modified by another teammate. Refresh and try again.");
    }

    const [channel] = await tx
      .select()
      .from(channels)
      .where(eq(channels.id, updated.channelId))
      .limit(1);

    if (channel && !channel.queuePaused) {
      await tx
        .insert(jobs)
        .values({
          workspaceId: params.workspaceId,
          type: "post.publish",
          platform: channel.platform,
          payload: { variantId: updated.id, version: nextVersion },
          runAt: params.newScheduledAt,
          maxAttempts: 5,
          dedupeKey: `publish:${updated.id}:v${nextVersion}`,
          status: "pending",
        })
        .onConflictDoNothing();
    }
  });
}

export async function retryFailedVariant(params: {
  workspaceId: string;
  variantId: string;
}): Promise<void> {
  const db = getDb();

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(postVariants)
      .where(
        and(
          eq(postVariants.id, params.variantId),
          eq(postVariants.workspaceId, params.workspaceId)
        )
      )
      .limit(1);

    if (!existing) {
      throw new Error("Post variant not found");
    }

    const nextVersion = existing.version + 1;
    const runAt = new Date();

    await tx
      .update(postVariants)
      .set({
        status: "Scheduled",
        scheduledAt: runAt,
        lastError: null,
        version: nextVersion,
        updatedAt: runAt,
      })
      .where(eq(postVariants.id, existing.id));

    const [channel] = await tx
      .select()
      .from(channels)
      .where(eq(channels.id, existing.channelId))
      .limit(1);

    if (channel) {
      await tx
        .insert(jobs)
        .values({
          workspaceId: params.workspaceId,
          type: "post.publish",
          platform: channel.platform,
          payload: { variantId: existing.id, version: nextVersion },
          runAt,
          maxAttempts: 5,
          dedupeKey: `publish:${existing.id}:v${nextVersion}`,
          status: "pending",
        })
        .onConflictDoNothing();
    }
  });
}

async function loadVariantExecutionBundle(variantId: string) {
  const db = getDb();
  const [variant] = await db
    .select()
    .from(postVariants)
    .where(eq(postVariants.id, variantId))
    .limit(1);
  if (!variant) return null;

  const [[channel], [creds], mediaRows] = await Promise.all([
    db.select().from(channels).where(eq(channels.id, variant.channelId)).limit(1),
    db
      .select()
      .from(channelCredentials)
      .where(eq(channelCredentials.channelId, variant.channelId))
      .limit(1),
    db
      .select({ asset: mediaAssets, position: postMedia.position })
      .from(postMedia)
      .innerJoin(mediaAssets, eq(mediaAssets.id, postMedia.mediaId))
      .where(eq(postMedia.postId, variant.postId))
      .orderBy(asc(postMedia.position)),
  ]);

  if (!channel || !creds) return null;

  return {
    variant,
    channel,
    creds,
    media: mediaRows.map((r) => r.asset),
  };
}

async function resolveSignedMediaUrls(
  assets: Array<typeof mediaAssets.$inferSelect>,
  platform: SocialPlatform
): Promise<ResolvedMediaForPublish[]> {
  const resolved: ResolvedMediaForPublish[] = [];
  for (const asset of assets) {
    let signedReadUrl = `https://sandbox.local/${asset.r2Key}`;
    if (platform !== "sandbox") {
      signedReadUrl = await createPresignedReadUrl({
        objectKey: asset.r2Key,
        responseContentType: asset.mimeType,
        expiresInSeconds: 3600,
      });
    }
    resolved.push({
      id: asset.id,
      kind: asset.kind,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      width: asset.width,
      height: asset.height,
      durationSec: asset.durationSec,
      r2Key: asset.r2Key,
      signedReadUrl,
    });
  }
  return resolved;
}

/**
 * Job Handler: `post.preflight` (runs 10 minutes before scheduled publish)
 * Verifies channel status, decrypts token, and validates attached media constraints early.
 */
export async function executePreflightJob(ctx: JobExecutionContext): Promise<void> {
  const variantId = String(ctx.payload.variantId ?? "");
  const expectedVersion = Number(ctx.payload.version ?? 0);
  if (!variantId) return;

  const bundle = await loadVariantExecutionBundle(variantId);
  if (!bundle || bundle.variant.version !== expectedVersion) return;
  if (bundle.variant.status !== "Scheduled") return;

  await ensureFreshChannelAccessToken(bundle.channel, bundle.creds);

  const issues = validateVariant({
    platform: bundle.channel.platform,
    body: bundle.variant.body,
    title:
      typeof bundle.variant.options.title === "string"
        ? bundle.variant.options.title
        : undefined,
    media: bundle.media.map((m) => ({
      kind: m.kind,
      mimeType: m.mimeType,
      sizeBytes: m.sizeBytes,
      width: m.width,
      height: m.height,
      durationSec: m.durationSec,
    })),
  });

  if (hasBlockingErrors(issues)) {
    const db = getDb();
    const errText = issues.map((i) => i.message).join("; ");
    await db
      .update(postVariants)
      .set({ status: "Failed", lastError: errText, updatedAt: new Date() })
      .where(eq(postVariants.id, variantId));
  }
}

/**
 * Job Handler: `post.publish`
 * Enforces idempotency (`external_post_id` check + conditional version lock) before calling adapter.
 */
export async function executePublishJob(ctx: JobExecutionContext): Promise<void> {
  const variantId = String(ctx.payload.variantId ?? "");
  const expectedVersion = Number(ctx.payload.version ?? 0);
  if (!variantId) return;

  const db = getDb();
  const bundle = await loadVariantExecutionBundle(variantId);
  if (!bundle) return;

  const { variant, channel, creds, media } = bundle;

  // Stale version or already published -> silently skip (prevents double-posting!)
  if (variant.version !== expectedVersion || variant.externalPostId) {
    return;
  }

  if (channel.queuePaused) {
    return;
  }

  // Conditional optimistic lock transition to `Publishing`
  const [locked] = await db
    .update(postVariants)
    .set({ status: "Publishing", updatedAt: new Date() })
    .where(
      and(
        eq(postVariants.id, variant.id),
        eq(postVariants.version, expectedVersion),
        inArray(postVariants.status, ["Scheduled", "Retrying"])
      )
    )
    .returning();

  if (!locked) {
    return;
  }

  if (channel.platform === "instagram") {
    const withinLimit = await consumeRateLimitQuota({
      bucketKey: `ig_publish_24h:${channel.externalId}`,
      maxCount: IG_DAILY_POST_LIMIT,
      windowSeconds: 24 * 3600,
    });
    if (!withinLimit) {
      await db
        .update(postVariants)
        .set({
          status: "Failed",
          lastError: "Instagram 50 posts / 24h API limit reached for this account.",
          updatedAt: new Date(),
        })
        .where(eq(postVariants.id, variant.id));
      throw new PermanentJobError("Instagram 50/24h quota reached");
    }
  }

  const env = getServerEnv();

  // Guard YouTube Data API v3 daily upload unit quota (1,600 units/upload; default 10,000/day)
  if (channel.platform === "youtube" && !variant.options.ytUploadUrl) {
    const dayKey = new Date().toISOString().slice(0, 10);
    const allowedYt = await consumeRateLimitQuota({
      bucketKey: `yt_units_daily:${dayKey}`,
      maxCount: env.YOUTUBE_DAILY_QUOTA_UNITS,
      windowSeconds: 24 * 3600,
      cost: YOUTUBE_UPLOAD_UNIT_COST,
    });
    if (!allowedYt) {
      await db
        .update(postVariants)
        .set({
          status: "Failed",
          lastError: `Daily YouTube API upload quota (${env.YOUTUBE_DAILY_QUOTA_UNITS} units) reached. Reschedule for tomorrow or request free quota increase.`,
          updatedAt: new Date(),
        })
        .where(eq(postVariants.id, variant.id));
      throw new PermanentJobError("YouTube daily API quota exhausted");
    }
  }

  const accessToken = await ensureFreshChannelAccessToken(channel, creds);
  const adapter = getPlatformAdapter(channel.platform);
  const resolvedMedia = await resolveSignedMediaUrls(media, channel.platform);

  try {
    const stepResult = await adapter.publishStep({
      variantId: variant.id,
      channelExternalId: channel.externalId,
      accessToken,
      body: variant.body,
      options: variant.options,
      media: resolvedMedia,
    });

    if (stepResult.outcome === "published") {
      const publishedNow = new Date();
      await Promise.all([
        db
          .update(postVariants)
          .set({
            status: "Published",
            externalPostId: stepResult.externalPostId,
            publishedAt: publishedNow,
            lastError: null,
            updatedAt: publishedNow,
          })
          .where(eq(postVariants.id, variant.id)),
        db
          .update(channels)
          .set({ nextPollAt: new Date(publishedNow.getTime() + 5 * 60_000) })
          .where(eq(channels.id, channel.id)),
        db.insert(publishAttempts).values({
          workspaceId: variant.workspaceId,
          variantId: variant.id,
          attemptNumber: ctx.attempts,
          step: "publish",
          outcome: "published",
        }),
        schedulePostMetricSnapshots({
          workspaceId: variant.workspaceId,
          variantId: variant.id,
          platform: channel.platform,
          publishedAt: publishedNow,
        }),
        emitWorkspaceWebhookEvent({
          workspaceId: variant.workspaceId,
          eventType: "post.published",
          data: {
            variantId: variant.id,
            postId: variant.postId,
            platform: channel.platform,
            channelName: channel.displayName,
            externalPostId: stepResult.externalPostId,
            publishedAt: publishedNow.toISOString(),
          },
        }).catch(() => 0),
      ]);
      return;
    }

    if (stepResult.outcome === "chunk_continue") {
      const nextOffset = Number(stepResult.updatedOptions.ytNextOffset ?? 0);
      await Promise.all([
        db
          .update(postVariants)
          .set({
            status: "Scheduled",
            options: stepResult.updatedOptions,
            updatedAt: new Date(),
          })
          .where(eq(postVariants.id, variant.id)),
        db.insert(publishAttempts).values({
          workspaceId: variant.workspaceId,
          variantId: variant.id,
          attemptNumber: ctx.attempts,
          step: `upload_chunk_${nextOffset}`,
          outcome: "chunk_continue",
        }),
        enqueueJob({
          workspaceId: variant.workspaceId,
          type: "post.publish",
          platform: channel.platform,
          payload: { variantId: variant.id, version: expectedVersion },
          runAt: new Date(),
          maxAttempts: 5,
          dedupeKey: `publish:${variant.id}:v${expectedVersion}:off${nextOffset}`,
        }),
      ]);

      const immediateClaim = await claimDueJobs(5);
      await dispatchClaimedJobs(immediateClaim);
      return;
    }

    if (stepResult.outcome === "processing") {
      await Promise.all([
        db
          .update(postVariants)
          .set({
            status: "Processing",
            externalContainerId: stepResult.externalContainerId,
            options: {
              ...variant.options,
              _cachedBody: variant.body,
            },
            updatedAt: new Date(),
          })
          .where(eq(postVariants.id, variant.id)),
        db.insert(publishAttempts).values({
          workspaceId: variant.workspaceId,
          variantId: variant.id,
          attemptNumber: ctx.attempts,
          step: "create_container",
          outcome: "processing",
        }),
        enqueueJob({
          workspaceId: variant.workspaceId,
          type: "post.check-status",
          platform: channel.platform,
          payload: {
            variantId: variant.id,
            version: expectedVersion,
            pollCount: 1,
          },
          runAt: new Date(Date.now() + stepResult.pollAfterSeconds * 1000),
          dedupeKey: `check-status:${variant.id}:p1`,
        }),
      ]);
    }
  } catch (err) {
    await handleAdapterPublishFailure({
      err,
      ctx,
      variantId: variant.id,
      workspaceId: variant.workspaceId,
      channelId: channel.id,
      channelName: channel.displayName,
      platform: channel.platform,
      step: "publish",
    });
  }
}

/**
 * Job Handler: `post.check-status`
 * Polls async media containers (Instagram Reels/Carousels, Sandbox processing) across short runs.
 */
export async function executeCheckStatusJob(ctx: JobExecutionContext): Promise<void> {
  const variantId = String(ctx.payload.variantId ?? "");
  const pollCount = Number(ctx.payload.pollCount ?? 1);
  if (!variantId) return;

  const db = getDb();
  const bundle = await loadVariantExecutionBundle(variantId);
  if (!bundle) return;
  const { variant, channel, creds } = bundle;

  if (variant.status !== "Processing" || !variant.externalContainerId || variant.externalPostId) {
    return;
  }

  const adapter = getPlatformAdapter(channel.platform);
  if (!adapter.checkStatus) return;

  const accessToken = await ensureFreshChannelAccessToken(channel, creds);

  try {
    const check = await adapter.checkStatus({
      externalContainerId: variant.externalContainerId,
      channelExternalId: channel.externalId,
      accessToken,
      options: variant.options,
    });

    if (check.outcome === "published") {
      const publishedNow = new Date();
      await Promise.all([
        db
          .update(postVariants)
          .set({
            status: "Published",
            externalPostId: check.externalPostId,
            publishedAt: publishedNow,
            lastError: null,
            updatedAt: publishedNow,
          })
          .where(eq(postVariants.id, variant.id)),
        db
          .update(channels)
          .set({ nextPollAt: new Date(publishedNow.getTime() + 5 * 60_000) })
          .where(eq(channels.id, channel.id)),
        db.insert(publishAttempts).values({
          workspaceId: variant.workspaceId,
          variantId: variant.id,
          attemptNumber: pollCount,
          step: "check_status",
          outcome: "published",
        }),
        schedulePostMetricSnapshots({
          workspaceId: variant.workspaceId,
          variantId: variant.id,
          platform: channel.platform,
          publishedAt: publishedNow,
        }),
        emitWorkspaceWebhookEvent({
          workspaceId: variant.workspaceId,
          eventType: "post.published",
          data: {
            variantId: variant.id,
            postId: variant.postId,
            platform: channel.platform,
            channelName: channel.displayName,
            externalPostId: check.externalPostId,
            publishedAt: publishedNow.toISOString(),
          },
        }).catch(() => 0),
      ]);
      return;
    }

    if (check.outcome === "failed") {
      await Promise.all([
        db
          .update(postVariants)
          .set({
            status: "Failed",
            lastError: check.errorMessage,
            updatedAt: new Date(),
          })
          .where(eq(postVariants.id, variant.id)),
        db.insert(publishAttempts).values({
          workspaceId: variant.workspaceId,
          variantId: variant.id,
          attemptNumber: pollCount,
          step: "check_status",
          outcome: "failed",
          errorMessage: check.errorMessage,
        }),
      ]);
      return;
    }

    if (pollCount >= 15) {
      await db
        .update(postVariants)
        .set({
          status: "Failed",
          lastError: "Platform media processing timed out after 15 status checks.",
          updatedAt: new Date(),
        })
        .where(eq(postVariants.id, variant.id));
      return;
    }

    const nextPoll = pollCount + 1;
    await enqueueJob({
      workspaceId: variant.workspaceId,
      type: "post.check-status",
      platform: channel.platform,
      payload: {
        variantId: variant.id,
        version: variant.version,
        pollCount: nextPoll,
      },
      runAt: new Date(Date.now() + check.pollAfterSeconds * 1000),
      dedupeKey: `check-status:${variant.id}:p${nextPoll}`,
    });
  } catch (err) {
    await handleAdapterPublishFailure({
      err,
      ctx,
      variantId: variant.id,
      workspaceId: variant.workspaceId,
      channelId: channel.id,
      channelName: channel.displayName,
      platform: channel.platform,
      step: "check_status",
    });
  }
}

async function handleAdapterPublishFailure(params: {
  err: unknown;
  ctx: JobExecutionContext;
  variantId: string;
  workspaceId: string;
  channelId: string;
  channelName: string;
  platform: SocialPlatform;
  step: string;
}): Promise<never> {
  const db = getDb();
  const { err, ctx, variantId, workspaceId, channelId, channelName, platform, step } = params;
  const message = err instanceof Error ? err.message : "Unknown platform error";
  const category = err instanceof AdapterError ? err.category : "RETRYABLE";
  const code = err instanceof AdapterError ? err.code : "UNKNOWN";
  const platformLabel = PLATFORM_CAPABILITIES[platform].label;

  await db.insert(publishAttempts).values({
    workspaceId,
    variantId,
    attemptNumber: ctx.attempts,
    step,
    outcome: "error",
    errorCode: code,
    errorMessage: message.slice(0, 1000),
  });

  if (category === "AUTH_EXPIRED") {
    await Promise.all([
      db
        .update(channels)
        .set({ status: "reconnect_required", updatedAt: new Date() })
        .where(eq(channels.id, channelId)),
      db
        .update(postVariants)
        .set({
          status: "Failed",
          lastError: `Reconnect required: ${message}`,
          updatedAt: new Date(),
        })
        .where(eq(postVariants.id, variantId)),
      sendChannelReconnectEmail({
        workspaceId,
        channelId,
        channelName,
        platformLabel,
        reason: message,
      }).catch(() => false),
    ]);
    throw new PermanentJobError(message);
  }

  if (category === "PERMANENT" || ctx.attempts >= ctx.maxAttempts) {
    await Promise.all([
      db
        .update(postVariants)
        .set({
          status: "Failed",
          lastError: message.slice(0, 1000),
          updatedAt: new Date(),
        })
        .where(eq(postVariants.id, variantId)),
      sendPostPublishFailureEmail({
        workspaceId,
        variantId,
        channelName,
        platformLabel,
        errorMessage: message.slice(0, 500),
      }).catch(() => false),
      emitWorkspaceWebhookEvent({
        workspaceId,
        eventType: "post.failed",
        data: {
          variantId,
          channelId,
          channelName,
          platform,
          error: message.slice(0, 500),
        },
      }).catch(() => 0),
    ]);

    if (category === "PERMANENT") {
      throw new PermanentJobError(message);
    }
    throw err instanceof Error ? err : new Error(message);
  }

  await db
    .update(postVariants)
    .set({
      status: "Retrying",
      lastError: message.slice(0, 1000),
      updatedAt: new Date(),
    })
    .where(eq(postVariants.id, variantId));

  throw err instanceof Error ? err : new Error(message);
}
