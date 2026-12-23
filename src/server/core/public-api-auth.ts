import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { apiKeys, workspaces, type WorkspacePlan } from "@/db/schema";
import { consumeRateLimitQuota } from "./publishing";

export const PUBLIC_API_RATE_LIMIT_PER_MIN = 60;

export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey, "utf8").digest("hex");
}

export function generateWorkspaceApiKey(): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const secretHex = randomBytes(24).toString("hex");
  const rawKey = `pq_live_${secretHex}`;
  return {
    rawKey,
    keyPrefix: rawKey.slice(0, 14),
    keyHash: hashApiKey(rawKey),
  };
}

export interface AuthenticatedApiContext {
  apiKeyId: string;
  workspaceId: string;
  workspaceSlug: string;
  workspacePlan: WorkspacePlan;
  workspaceCreatorId: string;
  scopes: string[];
}

export type PublicApiAuthOutcome =
  | { ok: true; context: AuthenticatedApiContext }
  | { ok: false; status: number; error: string };

export async function authenticatePublicApiRequest(
  request: NextRequest,
  requiredScope: "read" | "write" = "read"
): Promise<PublicApiAuthOutcome> {
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  const headerKey = request.headers.get("x-api-key")?.trim();
  const rawKey = bearer || headerKey || "";

  if (!rawKey.startsWith("pq_live_")) {
    return {
      ok: false,
      status: 401,
      error: "Missing or invalid API key. Pass Authorization: Bearer pq_live_...",
    };
  }

  const keyHash = hashApiKey(rawKey);
  const db = getDb();

  const rows = await db
    .select({
      key: apiKeys,
      ws: workspaces,
    })
    .from(apiKeys)
    .innerJoin(workspaces, eq(workspaces.id, apiKeys.workspaceId))
    .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)))
    .limit(1);

  const match = rows[0];
  if (!match) {
    return { ok: false, status: 401, error: "API key invalid or revoked" };
  }

  if (!match.key.scopes.includes(requiredScope)) {
    return {
      ok: false,
      status: 403,
      error: `API key lacks "${requiredScope}" scope`,
    };
  }

  const allowedRate = await consumeRateLimitQuota({
    bucketKey: `public_api_60s:${match.key.id}`,
    maxCount: PUBLIC_API_RATE_LIMIT_PER_MIN,
    windowSeconds: 60,
  });

  if (!allowedRate) {
    return {
      ok: false,
      status: 429,
      error: `Rate limit exceeded (${PUBLIC_API_RATE_LIMIT_PER_MIN} requests/minute)`,
    };
  }

  void db
    .update(apiKeys)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiKeys.id, match.key.id))
    .catch(() => null);

  return {
    ok: true,
    context: {
      apiKeyId: match.key.id,
      workspaceId: match.ws.id,
      workspaceSlug: match.ws.slug,
      workspacePlan: match.ws.plan,
      workspaceCreatorId: match.ws.createdBy,
      scopes: match.key.scopes,
    },
  };
}
