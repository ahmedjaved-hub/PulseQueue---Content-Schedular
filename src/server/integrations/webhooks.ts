import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { webhookDeliveries, webhookSubscriptions } from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import { decryptToken } from "@/server/crypto/token-vault";
import type { JobExecutionContext } from "@/server/jobs/handlers";
import { enqueueJob } from "@/server/jobs/queue";

export const WEBHOOK_EVENT_TYPES = [
  "post.published",
  "post.failed",
  "post.approved",
  "idea.created",
  "comment.received",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number] | "test.ping";

const MAX_CONSECUTIVE_FAILURES = 10;

export function signOutgoingWebhookPayload(
  rawBody: string,
  secret: string,
  timestampSec: number = Math.floor(Date.now() / 1000)
): string {
  const hmac = createHmac("sha256", secret)
    .update(`${timestampSec}.${rawBody}`, "utf8")
    .digest("hex");
  return `t=${timestampSec},v1=${hmac}`;
}

export function verifyOutgoingWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | null;
  secret: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): boolean {
  if (!params.signatureHeader || !params.secret) return false;
  const parts = params.signatureHeader.split(",").map((p) => p.trim());
  const tPart = parts.find((p) => p.startsWith("t="))?.slice(2);
  const v1Part = parts.find((p) => p.startsWith("v1="))?.slice(3);

  if (!tPart || !v1Part) return false;
  const ts = Number(tPart);
  if (!Number.isFinite(ts)) return false;

  const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > (params.toleranceSeconds ?? 300)) {
    return false;
  }

  const expected = createHmac("sha256", params.secret)
    .update(`${tPart}.${params.rawBody}`, "utf8")
    .digest("hex");

  if (!/^[0-9a-fA-F]+$/.test(v1Part) || v1Part.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(Buffer.from(v1Part, "hex"), Buffer.from(expected, "hex"));
}

export async function emitWorkspaceWebhookEvent(params: {
  workspaceId: string;
  eventType: WebhookEventType;
  data: Record<string, unknown>;
}): Promise<number> {
  const db = getDb();
  const subs = await db
    .select()
    .from(webhookSubscriptions)
    .where(
      and(
        eq(webhookSubscriptions.workspaceId, params.workspaceId),
        eq(webhookSubscriptions.enabled, true)
      )
    );

  const matching = subs.filter(
    (s) => params.eventType === "test.ping" || s.events.includes(params.eventType)
  );

  await Promise.all(
    matching.map((sub) =>
      enqueueJob({
        workspaceId: params.workspaceId,
        type: "webhook.deliver",
        payload: {
          subscriptionId: sub.id,
          eventType: params.eventType,
          eventData: params.data,
          emittedAt: new Date().toISOString(),
        },
        maxAttempts: 4,
      })
    )
  );

  return matching.length;
}

export async function executeDeliverWebhookJob(ctx: JobExecutionContext): Promise<void> {
  const subscriptionId = String(ctx.payload.subscriptionId ?? "");
  const eventType = String(ctx.payload.eventType ?? "post.published");
  const eventData = (ctx.payload.eventData as Record<string, unknown> | undefined) ?? {};
  if (!subscriptionId) return;

  const db = getDb();
  const [sub] = await db
    .select()
    .from(webhookSubscriptions)
    .where(eq(webhookSubscriptions.id, subscriptionId))
    .limit(1);

  if (!sub || !sub.enabled) return;

  const env = getServerEnv();
  const secret = decryptToken(sub.signingSecretEnc, env.TOKEN_ENCRYPTION_KEYS);
  const bodyJson = JSON.stringify({
    id: `evt_${ctx.jobId}_${Date.now()}`,
    event: eventType,
    workspaceId: sub.workspaceId,
    timestamp: new Date().toISOString(),
    data: eventData,
  });
  const signature = signOutgoingWebhookPayload(bodyJson, secret);

  let statusCode: number | null = null;
  let errorMessage: string | null = null;

  try {
    const res = await fetch(sub.targetUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "PulseQueue-Webhooks/1.0",
        "x-pulsequeue-event": eventType,
        "x-pulsequeue-signature": signature,
      },
      body: bodyJson,
      signal: AbortSignal.timeout(10_000),
    });

    statusCode = res.status;
    if (res.ok) {
      await Promise.all([
        db
          .update(webhookSubscriptions)
          .set({
            consecutiveFailures: 0,
            lastDeliveredAt: new Date(),
            lastStatusCode: statusCode,
            updatedAt: new Date(),
          })
          .where(eq(webhookSubscriptions.id, sub.id)),
        db.insert(webhookDeliveries).values({
          workspaceId: sub.workspaceId,
          subscriptionId: sub.id,
          eventType,
          statusCode,
          success: true,
        }),
      ]);
      return;
    }

    errorMessage = `Webhook target returned HTTP ${res.status}`;
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : "Webhook delivery network error";
  }

  const nextFailures = sub.consecutiveFailures + 1;
  const shouldDisable = nextFailures >= MAX_CONSECUTIVE_FAILURES;

  await Promise.all([
    db
      .update(webhookSubscriptions)
      .set({
        consecutiveFailures: sql`${webhookSubscriptions.consecutiveFailures} + 1`,
        enabled: shouldDisable ? false : sub.enabled,
        lastStatusCode: statusCode,
        updatedAt: new Date(),
      })
      .where(eq(webhookSubscriptions.id, sub.id)),
    db.insert(webhookDeliveries).values({
      workspaceId: sub.workspaceId,
      subscriptionId: sub.id,
      eventType,
      statusCode,
      success: false,
      errorMessage: errorMessage?.slice(0, 500) ?? null,
    }),
  ]);

  throw new Error(errorMessage ?? "Webhook delivery failed");
}
