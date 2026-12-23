export const SUPPORTED_PLATFORMS = [
  "facebook",
  "instagram",
  "threads",
  "linkedin",
  "youtube",
  "sandbox",
] as const;

export type SocialPlatform = (typeof SUPPORTED_PLATFORMS)[number];

export interface PlatformCapabilities {
  platform: SocialPlatform;
  label: string;
  accentColor: string;
  badgeClass: string;
  maxChars: number;
  maxHashtags?: number;
  requiresMedia: boolean;
  requiresVideo?: boolean;
  maxMediaItems: number;
  supportsMixedMediaCarousel: boolean;
  minImageAspectRatio?: number; // width / height
  maxImageAspectRatio?: number;
  maxVideoDurationSec: number;
  requiresTitle?: boolean;
  maxTitleChars?: number;
  mvpLivePublishing: boolean;
}

export const PLATFORM_CAPABILITIES: Record<SocialPlatform, PlatformCapabilities> = {
  facebook: {
    platform: "facebook",
    label: "Facebook Page",
    accentColor: "#1877F2",
    badgeClass: "bg-blue-500/15 text-blue-700 dark:text-blue-400",
    maxChars: 63206,
    requiresMedia: false,
    maxMediaItems: 10,
    supportsMixedMediaCarousel: false,
    maxVideoDurationSec: 240 * 60,
    mvpLivePublishing: true,
  },
  instagram: {
    platform: "instagram",
    label: "Instagram",
    accentColor: "#E1306C",
    badgeClass: "bg-pink-500/15 text-pink-700 dark:text-pink-400",
    maxChars: 2200,
    maxHashtags: 30,
    requiresMedia: true,
    maxMediaItems: 10,
    supportsMixedMediaCarousel: true,
    minImageAspectRatio: 0.79, // 4:5 portrait (0.8 with 1px rounding tolerance)
    maxImageAspectRatio: 1.92, // 1.91:1 landscape
    maxVideoDurationSec: 900, // 15 min Reels
    mvpLivePublishing: true,
  },
  threads: {
    platform: "threads",
    label: "Threads",
    accentColor: "#18181B",
    badgeClass: "bg-zinc-500/15 text-zinc-800 dark:text-zinc-200",
    maxChars: 500,
    requiresMedia: false,
    maxMediaItems: 20,
    supportsMixedMediaCarousel: true,
    maxVideoDurationSec: 300,
    mvpLivePublishing: true,
  },
  linkedin: {
    platform: "linkedin",
    label: "LinkedIn",
    accentColor: "#0A66C2",
    badgeClass: "bg-sky-600/15 text-sky-700 dark:text-sky-400",
    maxChars: 3000,
    requiresMedia: false,
    maxMediaItems: 9,
    supportsMixedMediaCarousel: false,
    maxVideoDurationSec: 600,
    mvpLivePublishing: true,
  },
  youtube: {
    platform: "youtube",
    label: "YouTube Shorts",
    accentColor: "#FF0000",
    badgeClass: "bg-red-500/15 text-red-700 dark:text-red-400",
    maxChars: 5000,
    requiresMedia: true,
    requiresVideo: true,
    maxMediaItems: 1,
    supportsMixedMediaCarousel: false,
    maxVideoDurationSec: 180,
    requiresTitle: true,
    maxTitleChars: 100,
    mvpLivePublishing: true,
  },
  sandbox: {
    platform: "sandbox",
    label: "Sandbox (Dev)",
    accentColor: "#10B981",
    badgeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
    maxChars: 1000,
    requiresMedia: false,
    maxMediaItems: 10,
    supportsMixedMediaCarousel: true,
    maxVideoDurationSec: 600,
    mvpLivePublishing: true,
  },
};

export interface ValidatableMediaItem {
  kind: "image" | "video";
  mimeType: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
}

export interface ValidatableVariantInput {
  platform: SocialPlatform;
  body: string;
  title?: string;
  media: ValidatableMediaItem[];
}

export interface ValidationIssue {
  code: string;
  severity: "error" | "warning";
  message: string;
}

const HASHTAG_REGEX = /(?:^|\s)#[\p{L}\p{N}_]+/gu;

export function countHashtags(text: string): number {
  return text.match(HASHTAG_REGEX)?.length ?? 0;
}

/**
 * Pure isomorphic validation executed identically in the React Composer UI and Server preflight.
 */
export function validateVariant(input: ValidatableVariantInput): ValidationIssue[] {
  const cap = PLATFORM_CAPABILITIES[input.platform];
  const issues: ValidationIssue[] = [];
  const trimmedBody = input.body.trim();
  const charCount = [...input.body].length;

  if (!trimmedBody && input.media.length === 0) {
    issues.push({
      code: "EMPTY_POST",
      severity: "error",
      message: `${cap.label}: Add caption text or attach media.`,
    });
  }

  if (charCount > cap.maxChars) {
    issues.push({
      code: "CAPTION_TOO_LONG",
      severity: "error",
      message: `${cap.label}: Caption is ${charCount.toLocaleString()} chars (max ${cap.maxChars.toLocaleString()}).`,
    });
  }

  if (cap.maxHashtags) {
    const hashtags = countHashtags(input.body);
    if (hashtags > cap.maxHashtags) {
      issues.push({
        code: "TOO_MANY_HASHTAGS",
        severity: "error",
        message: `${cap.label}: Uses ${hashtags} hashtags (max ${cap.maxHashtags}).`,
      });
    }
  }

  if (cap.requiresTitle) {
    const titleLen = [...(input.title?.trim() ?? "")].length;
    if (titleLen === 0) {
      issues.push({
        code: "TITLE_REQUIRED",
        severity: "error",
        message: `${cap.label}: Video title is required.`,
      });
    } else if (cap.maxTitleChars && titleLen > cap.maxTitleChars) {
      issues.push({
        code: "TITLE_TOO_LONG",
        severity: "error",
        message: `${cap.label}: Title exceeds ${cap.maxTitleChars} characters.`,
      });
    }
  }

  if (cap.requiresMedia && input.media.length === 0) {
    issues.push({
      code: "MEDIA_REQUIRED",
      severity: "error",
      message: `${cap.label}: Requires at least one ${cap.requiresVideo ? "video" : "image or video"}.`,
    });
  }

  if (input.media.length > cap.maxMediaItems) {
    issues.push({
      code: "TOO_MANY_MEDIA_ITEMS",
      severity: "error",
      message: `${cap.label}: Supports up to ${cap.maxMediaItems} media item(s) (${input.media.length} attached).`,
    });
  }

  if (cap.requiresVideo && input.media.some((m) => m.kind !== "video")) {
    issues.push({
      code: "VIDEO_ONLY",
      severity: "error",
      message: `${cap.label}: Only video files are supported.`,
    });
  }

  if (!cap.supportsMixedMediaCarousel && input.media.length > 1) {
    const hasImage = input.media.some((m) => m.kind === "image");
    const hasVideo = input.media.some((m) => m.kind === "video");
    if (hasImage && hasVideo) {
      issues.push({
        code: "MIXED_MEDIA_UNSUPPORTED",
        severity: "error",
        message: `${cap.label}: Cannot mix images and videos in the same post.`,
      });
    }
    if (hasVideo && (input.platform === "facebook" || input.platform === "linkedin")) {
      issues.push({
        code: "MULTI_VIDEO_UNSUPPORTED",
        severity: "error",
        message: `${cap.label}: Attach only 1 video per post.`,
      });
    }
  }

  for (const item of input.media) {
    if (
      item.kind === "image" &&
      item.width &&
      item.height &&
      cap.minImageAspectRatio &&
      cap.maxImageAspectRatio
    ) {
      const ratio = item.width / item.height;
      if (ratio < cap.minImageAspectRatio || ratio > cap.maxImageAspectRatio) {
        issues.push({
          code: "IMAGE_ASPECT_RATIO",
          severity: "error",
          message: `${cap.label}: Image aspect ratio (${ratio.toFixed(2)}:1) must be between 4:5 (0.80) and 1.91:1.`,
        });
      }
    }

    if (item.kind === "video") {
      if (item.durationSec && item.durationSec > cap.maxVideoDurationSec) {
        issues.push({
          code: "VIDEO_TOO_LONG",
          severity: "error",
          message: `${cap.label}: Video is ${Math.round(item.durationSec)}s (max ${cap.maxVideoDurationSec}s).`,
        });
      }

      if (input.platform === "youtube" && item.width && item.height && item.width > item.height) {
        issues.push({
          code: "SHORTS_ASPECT_RATIO",
          severity: "error",
          message: "YouTube Shorts: Video must be vertical or square (9:16 recommended, width <= height).",
        });
      }

      if (input.platform === "instagram" && item.width && item.height && item.width > item.height) {
        issues.push({
          code: "REELS_VERTICAL_RECOMMENDED",
          severity: "warning",
          message: "Instagram Reels perform best in 9:16 vertical aspect ratio.",
        });
      }
    }
  }

  return issues;
}

export function hasBlockingErrors(issues: ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === "error");
}
