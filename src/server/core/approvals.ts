import { and, eq, gte, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  approvals,
  channels,
  jobs,
  postActivityLogs,
  postingSlots,
  postNotes,
  postVariants,
  profiles,
} from "@/db/schema";
import { sendApprovalDecisionEmail } from "@/server/integrations/email";
import { emitWorkspaceWebhookEvent } from "@/server/integrations/webhooks";
import { findNextAvailableSlots } from "./slot-calculator";

const PREFLIGHT_LEAD_MS = 10 * 60_000;

/**
 * Atomically approves a pending review submission, transitions all `InReview` variants
 * to `Scheduled` (bumping `version`), enqueues `post.preflight` + `post.publish` jobs
 * in the same transaction, records audit trail, and emails the requester.
 */
export async function approvePostSubmission(params: {
  workspaceId: string;
  workspaceSlug: string;
  approvalId: string;
  reviewerId: string;
  feedbackNote?: string;
}): Promise<void> {
  const db = getDb();
  let requesterEmail: string | null = null;

  await db.transaction(async (tx) => {
    const [approval] = await tx
      .select()
      .from(approvals)
      .where(
        and(
          eq(approvals.id, params.approvalId),
          eq(approvals.workspaceId, params.workspaceId)
        )
      )
      .limit(1);

    if (!approval || approval.decision !== "pending") {
      throw new Error("Approval request not found or already decided");
    }

    const [requester] = await tx
      .select()
      .from(profiles)
      .where(eq(profiles.id, approval.requestedBy))
      .limit(1);
    requesterEmail = requester?.email ?? null;

    const now = new Date();
    await tx
      .update(approvals)
      .set({
        decision: "approved",
        reviewedBy: params.reviewerId,
        feedbackNote: params.feedbackNote?.trim() || null,
        reviewedAt: now,
      })
      .where(eq(approvals.id, approval.id));

    if (params.feedbackNote?.trim()) {
      await tx.insert(postNotes).values({
        workspaceId: params.workspaceId,
        postId: approval.postId,
        authorId: params.reviewerId,
        body: params.feedbackNote.trim(),
      });
    }

    const variants = await tx
      .select()
      .from(postVariants)
      .where(
        and(
          eq(postVariants.postId, approval.postId),
          eq(postVariants.workspaceId, params.workspaceId)
        )
      );

    for (const v of variants) {
      if (v.status !== "InReview" && v.status !== "Draft") continue;

      const [channel] = await tx
        .select()
        .from(channels)
        .where(eq(channels.id, v.channelId))
        .limit(1);
      if (!channel) continue;

      let targetScheduleAt =
        v.scheduledAt ?? approval.requestedScheduleAt ?? null;
      let isQueuedSlot = v.isQueuedSlot || approval.requestedIsQueuedSlot;

      if (!targetScheduleAt || targetScheduleAt.getTime() < now.getTime()) {
        isQueuedSlot = true;
        const [channelSlots, occupied] = await Promise.all([
          tx.select().from(postingSlots).where(eq(postingSlots.channelId, channel.id)),
          tx
            .select({ scheduledAt: postVariants.scheduledAt })
            .from(postVariants)
            .where(
              and(
                eq(postVariants.channelId, channel.id),
                inArray(postVariants.status, ["Scheduled", "Publishing", "Processing"]),
                gte(postVariants.scheduledAt, now)
              )
            ),
        ]);

        const fallbackSlots =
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
          slots: fallbackSlots,
          timeZone: channel.timezone || "UTC",
          occupiedUtcDates: occupied
            .map((o) => o.scheduledAt)
            .filter((d): d is Date => d instanceof Date),
          count: 1,
        });
        targetScheduleAt = nextSlot ?? new Date(now.getTime() + 15 * 60_000);
      }

      const nextVersion = v.version + 1;
      await tx
        .update(postVariants)
        .set({
          status: "Scheduled",
          scheduledAt: targetScheduleAt,
          isQueuedSlot,
          version: nextVersion,
          updatedAt: now,
        })
        .where(eq(postVariants.id, v.id));

      if (!channel.queuePaused) {
        const preflightTime = new Date(targetScheduleAt.getTime() - PREFLIGHT_LEAD_MS);
        if (preflightTime.getTime() > now.getTime() + 60_000) {
          await tx
            .insert(jobs)
            .values({
              workspaceId: params.workspaceId,
              type: "post.preflight",
              platform: channel.platform,
              payload: { variantId: v.id, version: nextVersion },
              runAt: preflightTime,
              maxAttempts: 2,
              dedupeKey: `preflight:${v.id}:v${nextVersion}`,
              status: "pending",
            })
            .onConflictDoNothing();
        }

        await tx
          .insert(jobs)
          .values({
            workspaceId: params.workspaceId,
            type: "post.publish",
            platform: channel.platform,
            payload: { variantId: v.id, version: nextVersion },
            runAt: targetScheduleAt,
            maxAttempts: 5,
            dedupeKey: `publish:${v.id}:v${nextVersion}`,
            status: "pending",
          })
          .onConflictDoNothing();
      }
    }

    await tx.insert(postActivityLogs).values({
      workspaceId: params.workspaceId,
      postId: approval.postId,
      actorId: params.reviewerId,
      action: "approved_and_scheduled",
      details: { approvalId: approval.id },
    });
  });

  await emitWorkspaceWebhookEvent({
    workspaceId: params.workspaceId,
    eventType: "post.approved",
    data: {
      approvalId: params.approvalId,
      reviewedBy: params.reviewerId,
    },
  }).catch(() => 0);

  if (requesterEmail) {
    await sendApprovalDecisionEmail({
      recipientEmail: requesterEmail,
      workspaceSlug: params.workspaceSlug,
      approvalId: params.approvalId,
      decision: "approved",
      feedbackNote: params.feedbackNote,
    }).catch(() => false);
  }
}

/**
 * Atomically marks an approval as `changes_requested`, returns `InReview` variants to `Draft`,
 * attaches the reviewer's feedback note, logs activity, and emails the contributor.
 */
export async function requestChangesOnSubmission(params: {
  workspaceId: string;
  workspaceSlug: string;
  approvalId: string;
  reviewerId: string;
  feedbackNote: string;
}): Promise<void> {
  const db = getDb();
  let requesterEmail: string | null = null;

  await db.transaction(async (tx) => {
    const [approval] = await tx
      .select()
      .from(approvals)
      .where(
        and(
          eq(approvals.id, params.approvalId),
          eq(approvals.workspaceId, params.workspaceId)
        )
      )
      .limit(1);

    if (!approval || approval.decision !== "pending") {
      throw new Error("Approval request not found or already decided");
    }

    const [requester] = await tx
      .select()
      .from(profiles)
      .where(eq(profiles.id, approval.requestedBy))
      .limit(1);
    requesterEmail = requester?.email ?? null;

    const now = new Date();
    await tx
      .update(approvals)
      .set({
        decision: "changes_requested",
        reviewedBy: params.reviewerId,
        feedbackNote: params.feedbackNote.trim(),
        reviewedAt: now,
      })
      .where(eq(approvals.id, approval.id));

    await tx.insert(postNotes).values({
      workspaceId: params.workspaceId,
      postId: approval.postId,
      authorId: params.reviewerId,
      body: params.feedbackNote.trim(),
    });

    const variants = await tx
      .select()
      .from(postVariants)
      .where(eq(postVariants.postId, approval.postId));

    for (const v of variants) {
      if (v.status === "InReview") {
        await tx
          .update(postVariants)
          .set({
            status: "Draft",
            version: v.version + 1,
            updatedAt: now,
          })
          .where(eq(postVariants.id, v.id));
      }
    }

    await tx.insert(postActivityLogs).values({
      workspaceId: params.workspaceId,
      postId: approval.postId,
      actorId: params.reviewerId,
      action: "changes_requested",
      details: { approvalId: approval.id, feedbackNote: params.feedbackNote.trim() },
    });
  });

  if (requesterEmail) {
    await sendApprovalDecisionEmail({
      recipientEmail: requesterEmail,
      workspaceSlug: params.workspaceSlug,
      approvalId: params.approvalId,
      decision: "changes_requested",
      feedbackNote: params.feedbackNote,
    }).catch(() => false);
  }
}
