import { z } from "zod";
import { SUPPORTED_PLATFORMS } from "./platforms";

const ALLOWED_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
const ALLOWED_VIDEO_MIMES = ["video/mp4", "video/quicktime"] as const;
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_VIDEO_BYTES = 250 * 1024 * 1024; // 250 MB

export const requestUploadUrlSchema = z
  .object({
    workspaceId: z.string().uuid(),
    fileName: z.string().trim().min(1).max(200),
    mimeType: z.string().trim().min(3),
    sizeBytes: z.number().int().positive(),
    includeThumbnail: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    const isImage = (ALLOWED_IMAGE_MIMES as readonly string[]).includes(val.mimeType);
    const isVideo = (ALLOWED_VIDEO_MIMES as readonly string[]).includes(val.mimeType);
    if (!isImage && !isVideo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Unsupported file type. Upload JPEG, PNG, WebP, MP4, or MOV.",
      });
      return;
    }
    if (isImage && val.sizeBytes > MAX_IMAGE_BYTES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Image exceeds 15 MB limit.",
      });
    }
    if (isVideo && val.sizeBytes > MAX_VIDEO_BYTES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Video exceeds 250 MB limit.",
      });
    }
  });

export const registerMediaAssetSchema = z.object({
  workspaceId: z.string().uuid(),
  r2Key: z.string().min(5).max(512),
  thumbnailR2Key: z.string().min(5).max(512).nullable().optional(),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(3),
  sizeBytes: z.number().int().positive(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  durationSec: z.number().positive().nullable().optional(),
});

export const variantDraftInputSchema = z.object({
  channelId: z.string().uuid(),
  platform: z.enum(SUPPORTED_PLATFORMS),
  body: z.string().max(65000),
  title: z.string().max(150).optional(),
  visibility: z.enum(["public", "unlisted", "private"]).optional(),
  firstComment: z.string().max(2200).optional(),
  simulateProcessing: z.boolean().optional(),
});

export const savePostInputSchema = z.object({
  workspaceId: z.string().uuid(),
  workspaceSlug: z.string().min(2).max(48),
  postId: z.string().uuid().optional(),
  masterBody: z.string().max(65000),
  mediaIds: z.array(z.string().uuid()).max(20).default([]),
  intent: z.enum(["draft", "review", "queue", "schedule", "now"]),
  queueOnApprove: z.boolean().optional(),
  scheduledAtIso: z.string().datetime().optional(),
  variants: z.array(variantDraftInputSchema).min(1, "Select at least one channel"),
});

export const rescheduleVariantSchema = z.object({
  workspaceId: z.string().uuid(),
  workspaceSlug: z.string().min(2).max(48),
  variantId: z.string().uuid(),
  expectedVersion: z.number().int().positive(),
  scheduledAtIso: z.string().datetime(),
});

export const postingSlotSchema = z.object({
  workspaceId: z.string().uuid(),
  workspaceSlug: z.string().min(2).max(48),
  channelId: z.string().uuid(),
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  slotTime: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, "Use 24h HH:MM format"),
});
