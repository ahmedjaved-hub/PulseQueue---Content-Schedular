"use server";

import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import {
  channelCredentials,
  channels,
  memberships,
  oauthPendingSessions,
  postingSlots,
  workspaces,
} from "@/db/schema";
import { getServerEnv, isSupabaseConfigured } from "@/lib/env";
import { postingSlotSchema } from "@/lib/validation/posts";
import type { DiscoveredAccount } from "@/server/adapters/types";
import { assertCan } from "@/server/core/permissions";
import { canAddChannels } from "@/server/core/plans";
import { getCurrentUser } from "@/server/core/session";
import { decryptToken, encryptToken } from "@/server/crypto/token-vault";

async function requireWorkspaceRole(workspaceId: string, userId: string) {
  const db = getDb();
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return m?.role ?? null;
}

export async function connectSandboxChannelAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) {
    redirect(`/${slug}/settings/channels?notice=Preview+mode+already+includes+a+Sandbox+channel`);
  }

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const workspaceId = String(formData.get("workspaceId") ?? "");
  const timezone = String(formData.get("timezone") ?? "UTC");
  const role = await requireWorkspaceRole(workspaceId, user.id);
  assertCan(role, "channel:manage");

  const env = getServerEnv();
  const db = getDb();
  const suffix = randomUUID().slice(0, 6);

  await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(channels)
      .values({
        workspaceId,
        platform: "sandbox",
        externalId: `sbx_${suffix}`,
        displayName: `Sandbox Channel (${suffix})`,
        handle: `@sandbox-${suffix}`,
        status: "active",
        timezone,
      })
      .returning();

    if (created) {
      await tx.insert(channelCredentials).values({
        channelId: created.id,
        accessTokenEnc: encryptToken(`sbx_token_${randomUUID()}`, env.TOKEN_ENCRYPTION_KEYS),
        scopes: ["publish", "comments", "metrics"],
      });

      await tx.insert(postingSlots).values([
        { workspaceId, channelId: created.id, dayOfWeek: 1, slotTime: "09:00", enabled: true },
        { workspaceId, channelId: created.id, dayOfWeek: 3, slotTime: "14:00", enabled: true },
        { workspaceId, channelId: created.id, dayOfWeek: 5, slotTime: "17:00", enabled: true },
      ]);
    }
  });

  revalidatePath(`/${slug}/settings/channels`);
  revalidatePath(`/${slug}/calendar`);
  redirect(`/${slug}/settings/channels?notice=Sandbox+channel+connected`);
}

export async function finalizeOAuthChannelSelectionAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  const sessionId = String(formData.get("sessionId") ?? "");
  const selectedKeys = formData.getAll("selectedAccount").map(String);

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  if (selectedKeys.length === 0) {
    redirect(`/${slug}/settings/channels?error=Select+at+least+one+account+to+connect`);
  }

  const db = getDb();
  const [session] = await db
    .select()
    .from(oauthPendingSessions)
    .where(and(eq(oauthPendingSessions.id, sessionId), eq(oauthPendingSessions.userId, user.id)))
    .limit(1);

  if (!session || new Date(session.expiresAt).getTime() < Date.now()) {
    redirect(`/${slug}/settings/channels?error=OAuth+selection+session+expired.+Please+reconnect.`);
  }

  const role = await requireWorkspaceRole(session.workspaceId, user.id);
  assertCan(role, "channel:manage");

  const env = getServerEnv();
  const discovered = JSON.parse(
    decryptToken(session.encryptedPayload, env.TOKEN_ENCRYPTION_KEYS)
  ) as DiscoveredAccount[];

  const selectedSet = new Set(selectedKeys);
  const chosen = discovered.filter((acc) => selectedSet.has(`${acc.platform}:${acc.externalId}`));

  const [[ws], existingChannels] = await Promise.all([
    db.select().from(workspaces).where(eq(workspaces.id, session.workspaceId)).limit(1),
    db.select({ id: channels.id }).from(channels).where(eq(channels.workspaceId, session.workspaceId)),
  ]);

  if (ws) {
    const check = canAddChannels(ws.plan, existingChannels.length, chosen.length);
    if (!check.allowed) {
      redirect(
        `/${slug}/settings/channels?error=${encodeURIComponent(
          `Your ${ws.plan.toUpperCase()} plan allows up to ${check.maxChannels} channels. Upgrade in Settings → Billing.`
        )}`
      );
    }
  }

  await db.transaction(async (tx) => {
    for (const acc of chosen) {
      const [upserted] = await tx
        .insert(channels)
        .values({
          workspaceId: session.workspaceId,
          platform: acc.platform,
          externalId: acc.externalId,
          displayName: acc.displayName,
          handle: acc.handle ?? null,
          avatarUrl: acc.avatarUrl ?? null,
          status: "active",
          tokenExpiresAt: acc.tokenExpiresAt ? new Date(acc.tokenExpiresAt) : null,
          metadata: acc.metadata ?? {},
        })
        .onConflictDoUpdate({
          target: [channels.workspaceId, channels.platform, channels.externalId],
          set: {
            displayName: acc.displayName,
            handle: acc.handle ?? null,
            avatarUrl: acc.avatarUrl ?? null,
            status: "active",
            tokenExpiresAt: acc.tokenExpiresAt ? new Date(acc.tokenExpiresAt) : null,
            updatedAt: new Date(),
          },
        })
        .returning();

      if (upserted) {
        const encAccess = encryptToken(acc.accessToken, env.TOKEN_ENCRYPTION_KEYS);
        const encRefresh = acc.refreshToken
          ? encryptToken(acc.refreshToken, env.TOKEN_ENCRYPTION_KEYS)
          : null;

        await tx
          .insert(channelCredentials)
          .values({
            channelId: upserted.id,
            accessTokenEnc: encAccess,
            refreshTokenEnc: encRefresh,
            scopes: acc.scopes ?? [],
          })
          .onConflictDoUpdate({
            target: channelCredentials.channelId,
            set: {
              accessTokenEnc: encAccess,
              refreshTokenEnc: encRefresh,
              scopes: acc.scopes ?? [],
              updatedAt: new Date(),
            },
          });
      }
    }

    await tx.delete(oauthPendingSessions).where(eq(oauthPendingSessions.id, session.id));
  });

  revalidatePath(`/${slug}/settings/channels`);
  redirect(`/${slug}/settings/channels?notice=Connected+${chosen.length}+channel(s)`);
}

export async function toggleChannelQueuePauseAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) {
    redirect(`/${slug}/queue`);
  }

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const workspaceId = String(formData.get("workspaceId") ?? "");
  const channelId = String(formData.get("channelId") ?? "");
  const nextPaused = formData.get("nextPaused") === "true";

  const role = await requireWorkspaceRole(workspaceId, user.id);
  assertCan(role, "post:schedule");

  const db = getDb();
  await db
    .update(channels)
    .set({ queuePaused: nextPaused, updatedAt: new Date() })
    .where(and(eq(channels.id, channelId), eq(channels.workspaceId, workspaceId)));

  revalidatePath(`/${slug}/queue`);
  revalidatePath(`/${slug}/settings/channels`);
}

export async function disconnectChannelAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) {
    redirect(`/${slug}/settings/channels`);
  }

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const workspaceId = String(formData.get("workspaceId") ?? "");
  const channelId = String(formData.get("channelId") ?? "");

  const role = await requireWorkspaceRole(workspaceId, user.id);
  assertCan(role, "channel:manage");

  const db = getDb();
  await db
    .delete(channels)
    .where(and(eq(channels.id, channelId), eq(channels.workspaceId, workspaceId)));

  revalidatePath(`/${slug}/settings/channels`);
  revalidatePath(`/${slug}/calendar`);
}

export async function addPostingSlotAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) {
    redirect(`/${slug}/settings/posting-times`);
  }

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const parsed = postingSlotSchema.safeParse({
    workspaceId: formData.get("workspaceId"),
    workspaceSlug: slug,
    channelId: formData.get("channelId"),
    dayOfWeek: formData.get("dayOfWeek"),
    slotTime: formData.get("slotTime"),
  });

  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Invalid slot";
    redirect(`/${slug}/settings/posting-times?error=${encodeURIComponent(msg)}`);
  }

  const role = await requireWorkspaceRole(parsed.data.workspaceId, user.id);
  assertCan(role, "post:schedule");

  const db = getDb();
  await db
    .insert(postingSlots)
    .values({
      workspaceId: parsed.data.workspaceId,
      channelId: parsed.data.channelId,
      dayOfWeek: parsed.data.dayOfWeek,
      slotTime: parsed.data.slotTime,
      enabled: true,
    })
    .onConflictDoNothing();

  revalidatePath(`/${slug}/settings/posting-times`);
  revalidatePath(`/${slug}/queue`);
}

export async function deletePostingSlotAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) {
    redirect(`/${slug}/settings/posting-times`);
  }

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const workspaceId = String(formData.get("workspaceId") ?? "");
  const slotId = String(formData.get("slotId") ?? "");

  const role = await requireWorkspaceRole(workspaceId, user.id);
  assertCan(role, "post:schedule");

  const db = getDb();
  await db
    .delete(postingSlots)
    .where(and(eq(postingSlots.id, slotId), eq(postingSlots.workspaceId, workspaceId)));

  revalidatePath(`/${slug}/settings/posting-times`);
  revalidatePath(`/${slug}/queue`);
}
