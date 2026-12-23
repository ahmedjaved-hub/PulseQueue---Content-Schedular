import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { mediaAssets, postMedia, postVariants } from "@/db/schema";
import { getStorageBucketName, getStorageClient } from "@/server/integrations/r2";
import { enqueueJob } from "@/server/jobs/queue";
import { consumeRateLimitQuota } from "./publishing";

export const VIDEO_RETENTION_AFTER_PUBLISH_DAYS = 3;
export const IMAGE_RETENTION_AFTER_PUBLISH_DAYS = 30;

export function isMediaEligibleForR2Purge(params: {
  kind: "image" | "video";
  variants: Array<{ status: string; publishedAt: Date | null }>;
  now?: Date;
}): boolean {
  // Never purge media that has no attached variants yet (e.g. freshly uploaded in Composer)
  if (params.variants.length === 0) return false;

  // Every attached variant must have completed publishing
  if (params.variants.some((v) => v.status !== "Published" || !v.publishedAt)) {
    return false;
  }

  const latestPublishedMs = Math.max(
    ...params.variants.map((v) => v.publishedAt!.getTime())
  );
  const retentionDays =
    params.kind === "video"
      ? VIDEO_RETENTION_AFTER_PUBLISH_DAYS
      : IMAGE_RETENTION_AFTER_PUBLISH_DAYS;
  const retentionMs = retentionDays * 24 * 3600_000;
  const nowMs = (params.now ?? new Date()).getTime();

  return nowMs - latestPublishedMs >= retentionMs;
}

export async function scanAndScheduleDailyR2Cleanup(): Promise<boolean> {
  const shouldRun = await consumeRateLimitQuota({
    bucketKey: "daily_r2_cleanup_scan",
    maxCount: 1,
    windowSeconds: 12 * 3600,
  });
  if (!shouldRun) return false;

  await enqueueJob({
    type: "media.cleanup-r2",
    dedupeKey: `cleanup-r2:${new Date().toISOString().slice(0, 10)}`,
  });
  return true;
}

/**
 * Deletes heavy original media binaries from Cloudflare R2 once all attached post variants
 * have been published beyond the retention window (3 days for videos, 30 days for images),
 * while preserving lightweight WebP thumbnails (`thumbnail_r2_key`) for Calendar & Insights history.
 */
export async function executeCleanupR2MediaJob(): Promise<void> {
  const db = getDb();
  const bucketName = getStorageBucketName();

  const unpurged = await db
    .select()
    .from(mediaAssets)
    .where(isNull(mediaAssets.purgedAt))
    .limit(100);

  if (unpurged.length === 0) return;

  let storageClient: ReturnType<typeof getStorageClient> | null = null;
  try {
    storageClient = getStorageClient();
  } catch {
    return;
  }

  for (const asset of unpurged) {
    const linkedVariants = await db
      .select({
        status: postVariants.status,
        publishedAt: postVariants.publishedAt,
      })
      .from(postMedia)
      .innerJoin(postVariants, eq(postVariants.postId, postMedia.postId))
      .where(eq(postMedia.mediaId, asset.id));

    if (
      !isMediaEligibleForR2Purge({
        kind: asset.kind,
        variants: linkedVariants,
      })
    ) {
      continue;
    }

    await storageClient.send(
      new DeleteObjectCommand({
        Bucket: bucketName,
        Key: asset.r2Key,
      })
    );

    await db
      .update(mediaAssets)
      .set({ purgedAt: new Date() })
      .where(eq(mediaAssets.id, asset.id));
  }
}
