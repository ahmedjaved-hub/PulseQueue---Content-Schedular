import { and, eq, isNotNull, lte } from "drizzle-orm";
import { getDb } from "@/db";
import { channelCredentials, channels } from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import { PLATFORM_CAPABILITIES } from "@/lib/validation/platforms";
import { getPlatformAdapter } from "@/server/adapters/registry";
import { decryptToken, encryptToken } from "@/server/crypto/token-vault";
import { sendChannelReconnectEmail } from "@/server/integrations/email";
import { PermanentJobError, type JobExecutionContext } from "@/server/jobs/handlers";
import { enqueueJob } from "@/server/jobs/queue";
import { consumeRateLimitQuota } from "./publishing";

const PROACTIVE_REFRESH_WINDOW_MS = 7 * 24 * 3600 * 1000; // 7 days
const INLINE_REFRESH_THRESHOLD_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Ensures the channel's access token is valid right before publishing or status polling.
 * Crucial for YouTube (Google OAuth access tokens expire every 60 minutes).
 */
export async function ensureFreshChannelAccessToken(
  channel: typeof channels.$inferSelect,
  creds: typeof channelCredentials.$inferSelect
): Promise<string> {
  const env = getServerEnv();
  const currentAccess = decryptToken(creds.accessTokenEnc, env.TOKEN_ENCRYPTION_KEYS);

  if (
    !channel.tokenExpiresAt ||
    new Date(channel.tokenExpiresAt).getTime() > Date.now() + INLINE_REFRESH_THRESHOLD_MS
  ) {
    return currentAccess;
  }

  const adapter = getPlatformAdapter(channel.platform);
  if (!adapter.refreshToken) {
    return currentAccess;
  }

  const currentRefresh = creds.refreshTokenEnc
    ? decryptToken(creds.refreshTokenEnc, env.TOKEN_ENCRYPTION_KEYS)
    : null;

  const refreshed = await adapter.refreshToken({
    accessToken: currentAccess,
    refreshToken: currentRefresh,
  });

  const db = getDb();
  const nextAccessEnc = encryptToken(refreshed.accessToken, env.TOKEN_ENCRYPTION_KEYS);
  const nextRefreshEnc = refreshed.refreshToken
    ? encryptToken(refreshed.refreshToken, env.TOKEN_ENCRYPTION_KEYS)
    : creds.refreshTokenEnc;

  await Promise.all([
    db
      .update(channelCredentials)
      .set({
        accessTokenEnc: nextAccessEnc,
        refreshTokenEnc: nextRefreshEnc,
        updatedAt: new Date(),
      })
      .where(eq(channelCredentials.channelId, channel.id)),
    db
      .update(channels)
      .set({
        tokenExpiresAt: refreshed.expiresAt ?? null,
        status: "active",
        updatedAt: new Date(),
      })
      .where(eq(channels.id, channel.id)),
  ]);

  return refreshed.accessToken;
}

/**
 * Called during `/api/cron/tick` (throttled to run once per hour) to queue proactive
 * `channel.refresh-token` jobs for any active channel expiring within 7 days.
 */
export async function scanAndScheduleExpiringTokens(): Promise<number> {
  const shouldScan = await consumeRateLimitQuota({
    bucketKey: "hourly_token_refresh_scan",
    maxCount: 1,
    windowSeconds: 3600,
  });
  if (!shouldScan) return 0;

  const db = getDb();
  const threshold = new Date(Date.now() + PROACTIVE_REFRESH_WINDOW_MS);
  const expiring = await db
    .select({ id: channels.id, workspaceId: channels.workspaceId, platform: channels.platform })
    .from(channels)
    .where(
      and(
        eq(channels.status, "active"),
        isNotNull(channels.tokenExpiresAt),
        lte(channels.tokenExpiresAt, threshold)
      )
    )
    .limit(100);

  const dayKey = new Date().toISOString().slice(0, 10);
  for (const ch of expiring) {
    await enqueueJob({
      workspaceId: ch.workspaceId,
      type: "channel.refresh-token",
      platform: ch.platform,
      payload: { channelId: ch.id },
      dedupeKey: `refresh-token:${ch.id}:${dayKey}`,
    });
  }

  return expiring.length;
}

export async function executeRefreshTokenJob(ctx: JobExecutionContext): Promise<void> {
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

  const adapter = getPlatformAdapter(channel.platform);
  if (!adapter.refreshToken) return;

  const env = getServerEnv();
  const accessToken = decryptToken(creds.accessTokenEnc, env.TOKEN_ENCRYPTION_KEYS);
  const refreshToken = creds.refreshTokenEnc
    ? decryptToken(creds.refreshTokenEnc, env.TOKEN_ENCRYPTION_KEYS)
    : null;

  try {
    const refreshed = await adapter.refreshToken({
      accessToken,
      refreshToken,
    });

    await Promise.all([
      db
        .update(channelCredentials)
        .set({
          accessTokenEnc: encryptToken(refreshed.accessToken, env.TOKEN_ENCRYPTION_KEYS),
          refreshTokenEnc: refreshed.refreshToken
            ? encryptToken(refreshed.refreshToken, env.TOKEN_ENCRYPTION_KEYS)
            : creds.refreshTokenEnc,
          updatedAt: new Date(),
        })
        .where(eq(channelCredentials.channelId, channel.id)),
      db
        .update(channels)
        .set({
          tokenExpiresAt: refreshed.expiresAt ?? null,
          status: "active",
          updatedAt: new Date(),
        })
        .where(eq(channels.id, channel.id)),
    ]);
  } catch (err) {
    const reason = err instanceof Error ? err.message : "OAuth token refresh failed";
    await db
      .update(channels)
      .set({ status: "reconnect_required", updatedAt: new Date() })
      .where(eq(channels.id, channel.id));

    await sendChannelReconnectEmail({
      workspaceId: channel.workspaceId,
      channelId: channel.id,
      channelName: channel.displayName,
      platformLabel: PLATFORM_CAPABILITIES[channel.platform].label,
      reason,
    }).catch(() => false);

    throw new PermanentJobError(reason);
  }
}
