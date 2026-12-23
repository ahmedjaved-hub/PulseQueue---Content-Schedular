"use server";

import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets, memberships } from "@/db/schema";
import { isSupabaseConfigured } from "@/lib/env";
import {
  registerMediaAssetSchema,
  requestUploadUrlSchema,
} from "@/lib/validation/posts";
import { assertCan } from "@/server/core/permissions";
import { getCurrentUser } from "@/server/core/session";
import { createPresignedUploadUrl } from "@/server/integrations/r2";

export async function requestMediaUploadUrlsAction(rawInput: unknown): Promise<{
  ok: boolean;
  error?: string;
  demoMode?: boolean;
  r2Key?: string;
  uploadUrl?: string;
  thumbnailR2Key?: string | null;
  thumbnailUploadUrl?: string | null;
}> {
  const parsed = requestUploadUrlSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid upload metadata",
    };
  }

  if (!isSupabaseConfigured()) {
    const id = randomUUID();
    return {
      ok: true,
      demoMode: true,
      r2Key: `demo/${id}-${parsed.data.fileName}`,
      thumbnailR2Key: `demo/${id}-thumb.webp`,
    };
  }

  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  const db = getDb();
  const [m] = await db
    .select()
    .from(memberships)
    .where(
      and(
        eq(memberships.workspaceId, parsed.data.workspaceId),
        eq(memberships.userId, user.id)
      )
    )
    .limit(1);

  try {
    assertCan(m?.role, "post:create_draft");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  const safeExt = parsed.data.fileName.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "bin";
  const assetKeyId = randomUUID();
  const r2Key = `workspaces/${parsed.data.workspaceId}/media/${assetKeyId}.${safeExt}`;
  const thumbnailR2Key = parsed.data.includeThumbnail
    ? `workspaces/${parsed.data.workspaceId}/thumbs/${assetKeyId}.webp`
    : null;

  try {
    const uploadUrl = await createPresignedUploadUrl({
      objectKey: r2Key,
      contentType: parsed.data.mimeType,
      contentLengthBytes: parsed.data.sizeBytes,
    });

    const thumbnailUploadUrl = thumbnailR2Key
      ? await createPresignedUploadUrl({
          objectKey: thumbnailR2Key,
          contentType: "image/webp",
          contentLengthBytes: 0,
        }).catch(() => null)
      : null;

    return {
      ok: true,
      r2Key,
      uploadUrl,
      thumbnailR2Key: thumbnailUploadUrl ? thumbnailR2Key : null,
      thumbnailUploadUrl,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Configure Backblaze B2 credentials in .env.local to upload files",
    };
  }
}

export async function registerUploadedMediaAction(rawInput: unknown): Promise<{
  ok: boolean;
  error?: string;
  mediaId?: string;
}> {
  const parsed = registerMediaAssetSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid media registration payload",
    };
  }

  if (!isSupabaseConfigured()) {
    return { ok: true, mediaId: randomUUID() };
  }

  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not authenticated" };

  const db = getDb();
  const [m] = await db
    .select()
    .from(memberships)
    .where(
      and(
        eq(memberships.workspaceId, parsed.data.workspaceId),
        eq(memberships.userId, user.id)
      )
    )
    .limit(1);

  try {
    assertCan(m?.role, "post:create_draft");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  const kind = parsed.data.mimeType.startsWith("video/") ? "video" : "image";
  const [inserted] = await db
    .insert(mediaAssets)
    .values({
      workspaceId: parsed.data.workspaceId,
      uploadedBy: user.id,
      kind,
      r2Key: parsed.data.r2Key,
      thumbnailR2Key: parsed.data.thumbnailR2Key ?? null,
      fileName: parsed.data.fileName,
      mimeType: parsed.data.mimeType,
      sizeBytes: parsed.data.sizeBytes,
      width: parsed.data.width ?? null,
      height: parsed.data.height ?? null,
      durationSec: parsed.data.durationSec ?? null,
    })
    .returning();

  return { ok: true, mediaId: inserted?.id };
}
