"use server";

import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { apiKeys, memberships, webhookSubscriptions } from "@/db/schema";
import { getServerEnv, isSupabaseConfigured } from "@/lib/env";
import { assertCan } from "@/server/core/permissions";
import { generateWorkspaceApiKey } from "@/server/core/public-api-auth";
import { getCurrentUser } from "@/server/core/session";
import { encryptToken } from "@/server/crypto/token-vault";
import {
  emitWorkspaceWebhookEvent,
  WEBHOOK_EVENT_TYPES,
} from "@/server/integrations/webhooks";
import { claimDueJobs, dispatchClaimedJobs } from "@/server/jobs/queue";

async function requireMemberRole(workspaceId: string, userId: string) {
  const db = getDb();
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return m?.role ?? null;
}

export async function createApiKeyAction(params: {
  workspaceId: string;
  workspaceSlug: string;
  name: string;
}): Promise<{ ok: boolean; rawKey?: string; error?: string }> {
  const name = params.name.trim();
  if (!name || name.length > 80) {
    return { ok: false, error: "Provide a key label (1-80 characters)" };
  }

  const generated = generateWorkspaceApiKey();
  if (!isSupabaseConfigured()) {
    return { ok: true, rawKey: generated.rawKey };
  }

  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in required" };

  const role = await requireMemberRole(params.workspaceId, user.id);
  try {
    assertCan(role, "api_key:manage");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  const db = getDb();
  await db.insert(apiKeys).values({
    workspaceId: params.workspaceId,
    name,
    keyPrefix: generated.keyPrefix,
    keyHash: generated.keyHash,
    scopes: ["read", "write"],
    createdBy: user.id,
  });

  revalidatePath(`/${params.workspaceSlug}/settings/integrations`);
  return { ok: true, rawKey: generated.rawKey };
}

export async function revokeApiKeyAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) return;

  const user = await getCurrentUser();
  if (!user) return;

  const workspaceId = String(formData.get("workspaceId") ?? "");
  const keyId = String(formData.get("keyId") ?? "");

  const role = await requireMemberRole(workspaceId, user.id);
  assertCan(role, "api_key:manage");

  const db = getDb();
  await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.workspaceId, workspaceId)));

  revalidatePath(`/${slug}/settings/integrations`);
}

const createWebhookSchema = z.object({
  workspaceId: z.string().uuid(),
  workspaceSlug: z.string().min(2).max(48),
  name: z.string().trim().min(1).max(80),
  targetUrl: z.string().url("Enter a valid https:// n8n Webhook URL"),
  events: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1, "Choose at least one event"),
});

export async function createWebhookSubscriptionAction(rawInput: unknown): Promise<{
  ok: boolean;
  signingSecret?: string;
  error?: string;
}> {
  const parsed = createWebhookSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid webhook config" };
  }

  const rawSigningSecret = `whsec_${randomBytes(24).toString("hex")}`;
  if (!isSupabaseConfigured()) {
    return { ok: true, signingSecret: rawSigningSecret };
  }

  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in required" };

  const role = await requireMemberRole(parsed.data.workspaceId, user.id);
  try {
    assertCan(role, "api_key:manage");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  const env = getServerEnv();
  const db = getDb();
  await db.insert(webhookSubscriptions).values({
    workspaceId: parsed.data.workspaceId,
    name: parsed.data.name,
    targetUrl: parsed.data.targetUrl,
    events: parsed.data.events,
    signingSecretEnc: encryptToken(rawSigningSecret, env.TOKEN_ENCRYPTION_KEYS),
    enabled: true,
    createdBy: user.id,
  });

  revalidatePath(`/${parsed.data.workspaceSlug}/settings/integrations`);
  return { ok: true, signingSecret: rawSigningSecret };
}

export async function deleteWebhookSubscriptionAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) return;

  const user = await getCurrentUser();
  if (!user) return;

  const workspaceId = String(formData.get("workspaceId") ?? "");
  const subscriptionId = String(formData.get("subscriptionId") ?? "");

  const role = await requireMemberRole(workspaceId, user.id);
  assertCan(role, "api_key:manage");

  const db = getDb();
  await db
    .delete(webhookSubscriptions)
    .where(
      and(
        eq(webhookSubscriptions.id, subscriptionId),
        eq(webhookSubscriptions.workspaceId, workspaceId)
      )
    );

  revalidatePath(`/${slug}/settings/integrations`);
}

export async function sendTestWebhookPingAction(params: {
  workspaceId: string;
  workspaceSlug: string;
}): Promise<{ ok: boolean; count: number }> {
  if (!isSupabaseConfigured()) {
    return { ok: true, count: 1 };
  }

  const user = await getCurrentUser();
  if (!user) return { ok: false, count: 0 };

  const role = await requireMemberRole(params.workspaceId, user.id);
  assertCan(role, "api_key:manage");

  const count = await emitWorkspaceWebhookEvent({
    workspaceId: params.workspaceId,
    eventType: "test.ping",
    data: { message: "PulseQueue test webhook ping", triggeredBy: user.email },
  });

  const claimed = await claimDueJobs(5);
  await dispatchClaimedJobs(claimed);
  revalidatePath(`/${params.workspaceSlug}/settings/integrations`);
  return { ok: true, count };
}
