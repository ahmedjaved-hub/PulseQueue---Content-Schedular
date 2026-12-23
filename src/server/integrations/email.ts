import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { profiles, workspaces } from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import { consumeRateLimitQuota } from "@/server/core/publishing";

const RESEND_DAILY_SAFE_CAP = 90; // Keeps 10/day headroom inside Resend's 100/day free plan

async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
  dedupeBucketKey: string;
  dedupeWindowSeconds?: number;
}): Promise<boolean> {
  const env = getServerEnv();
  if (!env.RESEND_API_KEY) {
    return false;
  }

  // Per-event dedupe guard (e.g., max 1 reconnect email per channel per 24h)
  const allowedDedupe = await consumeRateLimitQuota({
    bucketKey: params.dedupeBucketKey,
    maxCount: 1,
    windowSeconds: params.dedupeWindowSeconds ?? 24 * 3600,
  });
  if (!allowedDedupe) return false;

  // Global daily cap guard (90/day across app)
  const dayStamp = new Date().toISOString().slice(0, 10);
  const withinDailyBudget = await consumeRateLimitQuota({
    bucketKey: `resend_daily:${dayStamp}`,
    maxCount: RESEND_DAILY_SAFE_CAP,
    windowSeconds: 24 * 3600,
  });
  if (!withinDailyBudget) return false;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [params.to],
      subject: params.subject,
      html: params.html,
    }),
  });

  return res.ok;
}

async function resolveWorkspaceOwnerEmail(workspaceId: string): Promise<{
  email: string;
  workspaceName: string;
  workspaceSlug: string;
} | null> {
  const db = getDb();
  const [ws] = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  if (!ws) return null;

  const [ownerProfile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.id, ws.createdBy))
    .limit(1);

  if (!ownerProfile?.email) return null;
  return {
    email: ownerProfile.email,
    workspaceName: ws.name,
    workspaceSlug: ws.slug,
  };
}

export async function sendChannelReconnectEmail(params: {
  workspaceId: string;
  channelId: string;
  channelName: string;
  platformLabel: string;
  reason: string;
}): Promise<boolean> {
  const owner = await resolveWorkspaceOwnerEmail(params.workspaceId);
  if (!owner) return false;

  const env = getServerEnv();
  const channelsUrl = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/${owner.workspaceSlug}/settings/channels`;

  return sendResendEmail({
    to: owner.email,
    subject: `[Action Required] Reconnect ${params.channelName} (${params.platformLabel})`,
    dedupeBucketKey: `email_reconnect:${params.channelId}`,
    dedupeWindowSeconds: 24 * 3600,
    html: `
      <div style="font-family:sans-serif;max-width:540px;line-height:1.6;color:#18181b">
        <h2 style="margin-bottom:8px">Reconnect ${params.channelName}</h2>
        <p>Your <strong>${params.platformLabel}</strong> connection in workspace <strong>${owner.workspaceName}</strong> needs to be re-authorized before scheduled posts can continue.</p>
        <p style="background:#fef2f2;border:1px solid #fecaca;padding:10px 12px;border-radius:8px;color:#991b1b;font-size:13px">${params.reason}</p>
        <p><a href="${channelsUrl}" style="display:inline-block;background:#0284c7;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">Reconnect Channel</a></p>
      </div>
    `,
  });
}

export async function sendPostPublishFailureEmail(params: {
  workspaceId: string;
  variantId: string;
  channelName: string;
  platformLabel: string;
  errorMessage: string;
}): Promise<boolean> {
  const owner = await resolveWorkspaceOwnerEmail(params.workspaceId);
  if (!owner) return false;

  const env = getServerEnv();
  const calendarUrl = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/${owner.workspaceSlug}/calendar`;

  return sendResendEmail({
    to: owner.email,
    subject: `Scheduled post failed on ${params.channelName} (${params.platformLabel})`,
    dedupeBucketKey: `email_post_fail:${params.variantId}`,
    dedupeWindowSeconds: 12 * 3600,
    html: `
      <div style="font-family:sans-serif;max-width:540px;line-height:1.6;color:#18181b">
        <h2 style="margin-bottom:8px">Scheduled Post Failed</h2>
        <p>A scheduled post for <strong>${params.channelName}</strong> (${params.platformLabel}) in <strong>${owner.workspaceName}</strong> could not be published after retries.</p>
        <p style="background:#fef2f2;border:1px solid #fecaca;padding:10px 12px;border-radius:8px;color:#991b1b;font-size:13px">${params.errorMessage}</p>
        <p><a href="${calendarUrl}" style="display:inline-block;background:#0284c7;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">View &amp; Retry in Calendar</a></p>
      </div>
    `,
  });
}

export async function sendApprovalRequestedEmail(params: {
  workspaceId: string;
  postId: string;
  requesterEmail: string;
  excerpt: string;
}): Promise<boolean> {
  const owner = await resolveWorkspaceOwnerEmail(params.workspaceId);
  if (!owner) return false;

  const env = getServerEnv();
  const approvalsUrl = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/${owner.workspaceSlug}/approvals`;

  return sendResendEmail({
    to: owner.email,
    subject: `[Review Needed] ${params.requesterEmail} submitted a post for approval`,
    dedupeBucketKey: `email_approval_req:${params.postId}`,
    dedupeWindowSeconds: 3600,
    html: `
      <div style="font-family:sans-serif;max-width:540px;line-height:1.6;color:#18181b">
        <h2 style="margin-bottom:8px">Post Waiting for Review</h2>
        <p><strong>${params.requesterEmail}</strong> submitted a draft for approval in <strong>${owner.workspaceName}</strong>.</p>
        <blockquote style="margin:12px 0;padding:10px 12px;background:#f4f4f5;border-left:3px solid #0284c7;border-radius:4px;font-size:13px">${params.excerpt.slice(0, 220)}</blockquote>
        <p><a href="${approvalsUrl}" style="display:inline-block;background:#0284c7;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">Review &amp; Approve</a></p>
      </div>
    `,
  });
}

export async function sendApprovalDecisionEmail(params: {
  recipientEmail: string;
  workspaceSlug: string;
  approvalId: string;
  decision: "approved" | "changes_requested";
  feedbackNote?: string | null;
}): Promise<boolean> {
  const env = getServerEnv();
  const targetUrl = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/${params.workspaceSlug}/approvals`;
  const approved = params.decision === "approved";

  return sendResendEmail({
    to: params.recipientEmail,
    subject: approved
      ? "Your post was approved and scheduled!"
      : "Changes requested on your submitted post",
    dedupeBucketKey: `email_approval_dec:${params.approvalId}:${params.decision}`,
    dedupeWindowSeconds: 3600,
    html: `
      <div style="font-family:sans-serif;max-width:540px;line-height:1.6;color:#18181b">
        <h2 style="margin-bottom:8px">${approved ? "Post Approved &amp; Scheduled" : "Changes Requested"}</h2>
        ${
          params.feedbackNote
            ? `<p style="background:#f4f4f5;padding:10px 12px;border-radius:8px;font-size:13px">${params.feedbackNote}</p>`
            : ""
        }
        <p><a href="${targetUrl}" style="display:inline-block;background:#0284c7;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">Open Workspace</a></p>
      </div>
    `,
  });
}

export async function sendWorkspaceInvitationEmail(params: {
  recipientEmail: string;
  workspaceName: string;
  role: string;
  inviteToken: string;
  invitationId: string;
}): Promise<boolean> {
  const env = getServerEnv();
  const acceptUrl = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/invite/${encodeURIComponent(
    params.inviteToken
  )}`;

  return sendResendEmail({
    to: params.recipientEmail,
    subject: `You're invited to join ${params.workspaceName} on PulseQueue`,
    dedupeBucketKey: `email_invite:${params.invitationId}`,
    dedupeWindowSeconds: 24 * 3600,
    html: `
      <div style="font-family:sans-serif;max-width:540px;line-height:1.6;color:#18181b">
        <h2 style="margin-bottom:8px">Join ${params.workspaceName}</h2>
        <p>You have been invited as a <strong style="text-transform:capitalize">${params.role}</strong> to collaborate on content scheduling and approvals.</p>
        <p><a href="${acceptUrl}" style="display:inline-block;background:#0284c7;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">Accept Invitation</a></p>
      </div>
    `,
  });
}
