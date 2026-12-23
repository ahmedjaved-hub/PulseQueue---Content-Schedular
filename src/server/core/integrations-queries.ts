import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { apiKeys, webhookDeliveries, webhookSubscriptions } from "@/db/schema";
import { isSupabaseConfigured } from "@/lib/env";

export interface ApiKeyDTO {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAtIso: string | null;
  revokedAtIso: string | null;
  createdAtIso: string;
}

export interface WebhookSubDTO {
  id: string;
  name: string;
  targetUrl: string;
  events: string[];
  enabled: boolean;
  consecutiveFailures: number;
  lastDeliveredAtIso: string | null;
  lastStatusCode: number | null;
}

export interface WebhookDeliveryDTO {
  id: number;
  subscriptionId: string;
  eventType: string;
  statusCode: number | null;
  success: boolean;
  errorMessage: string | null;
  createdAtIso: string;
}

export async function getWorkspaceIntegrationsBundle(workspaceId: string): Promise<{
  apiKeys: ApiKeyDTO[];
  webhooks: WebhookSubDTO[];
  deliveries: WebhookDeliveryDTO[];
}> {
  if (!isSupabaseConfigured()) {
    return {
      apiKeys: [
        {
          id: "k_demo_1",
          name: "n8n Production Automation",
          keyPrefix: "pq_live_9a4c2e",
          scopes: ["read", "write"],
          lastUsedAtIso: new Date(Date.now() - 18 * 60_000).toISOString(),
          revokedAtIso: null,
          createdAtIso: new Date(Date.now() - 5 * 24 * 3600_000).toISOString(),
        },
      ],
      webhooks: [
        {
          id: "wh_demo_1",
          name: "n8n Slack + Notion Logger",
          targetUrl: "https://n8n.yourdomain.com/webhook/pulsequeue-events",
          events: ["post.published", "post.failed", "comment.received"],
          enabled: true,
          consecutiveFailures: 0,
          lastDeliveredAtIso: new Date(Date.now() - 25 * 60_000).toISOString(),
          lastStatusCode: 200,
        },
      ],
      deliveries: [
        {
          id: 1,
          subscriptionId: "wh_demo_1",
          eventType: "post.published",
          statusCode: 200,
          success: true,
          errorMessage: null,
          createdAtIso: new Date(Date.now() - 25 * 60_000).toISOString(),
        },
      ],
    };
  }

  try {
    const db = getDb();
    const [keys, subs, logs] = await Promise.all([
      db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.workspaceId, workspaceId))
        .orderBy(desc(apiKeys.createdAt)),
      db
        .select()
        .from(webhookSubscriptions)
        .where(eq(webhookSubscriptions.workspaceId, workspaceId))
        .orderBy(desc(webhookSubscriptions.createdAt)),
      db
        .select()
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.workspaceId, workspaceId))
        .orderBy(desc(webhookDeliveries.createdAt))
        .limit(20),
    ]);

    return {
      apiKeys: keys.map((k) => ({
        id: k.id,
        name: k.name,
        keyPrefix: k.keyPrefix,
        scopes: k.scopes,
        lastUsedAtIso: k.lastUsedAt?.toISOString() ?? null,
        revokedAtIso: k.revokedAt?.toISOString() ?? null,
        createdAtIso: k.createdAt.toISOString(),
      })),
      webhooks: subs.map((s) => ({
        id: s.id,
        name: s.name,
        targetUrl: s.targetUrl,
        events: s.events,
        enabled: s.enabled,
        consecutiveFailures: s.consecutiveFailures,
        lastDeliveredAtIso: s.lastDeliveredAt?.toISOString() ?? null,
        lastStatusCode: s.lastStatusCode,
      })),
      deliveries: logs.map((d) => ({
        id: d.id,
        subscriptionId: d.subscriptionId,
        eventType: d.eventType,
        statusCode: d.statusCode,
        success: d.success,
        errorMessage: d.errorMessage,
        createdAtIso: d.createdAt.toISOString(),
      })),
    };
  } catch {
    return { apiKeys: [], webhooks: [], deliveries: [] };
  }
}
