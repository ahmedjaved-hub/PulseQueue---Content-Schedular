"use client";

import { AlertTriangle, CheckCircle2, Film, Heart, MessageCircle, Repeat2, Send, Share2, ThumbsUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  countHashtags,
  PLATFORM_CAPABILITIES,
  validateVariant,
  type SocialPlatform,
  type ValidatableMediaItem,
} from "@/lib/validation/platforms";

export interface PreviewMediaItem extends ValidatableMediaItem {
  id: string;
  previewUrl: string;
  fileName: string;
}

export function PlatformPreviewCard({
  platform,
  channelName,
  channelHandle,
  body,
  title,
  media,
}: {
  platform: SocialPlatform;
  channelName: string;
  channelHandle: string | null;
  body: string;
  title?: string;
  media: PreviewMediaItem[];
}) {
  const cap = PLATFORM_CAPABILITIES[platform];
  const issues = validateVariant({
    platform,
    body,
    title,
    media,
  });

  const charCount = [...body].length;
  const hashtags = countHashtags(body);
  const firstMedia = media[0];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className={`rounded-full px-2.5 py-0.5 font-medium ${cap.badgeClass}`}>
            {cap.label}
          </span>
          {!cap.mvpLivePublishing ? (
            <Badge variant="default">M2 Adapter</Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-3 text-zinc-500">
          <span className={charCount > cap.maxChars ? "font-semibold text-red-500" : ""}>
            {charCount.toLocaleString()} / {cap.maxChars.toLocaleString()} chars
          </span>
          {cap.maxHashtags ? (
            <span className={hashtags > cap.maxHashtags ? "font-semibold text-red-500" : ""}>
              #{hashtags}/{cap.maxHashtags}
            </span>
          ) : null}
        </div>
      </div>

      {/* Platform-Specific Visual Frame */}
      {platform === "youtube" ? (
        <div className="relative mx-auto aspect-[9/16] max-h-80 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 text-white shadow-md">
          {firstMedia ? (
            firstMedia.kind === "video" ? (
              <video
                src={firstMedia.previewUrl}
                className="h-full w-full object-cover"
                muted
                playsInline
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={firstMedia.previewUrl} alt="" className="h-full w-full object-cover" />
            )
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-zinc-500">
              <Film className="h-7 w-7" />
              <span>Attach 9:16 vertical Short</span>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-3.5">
            <div className="text-xs font-medium text-zinc-300">
              {channelHandle || `@${channelName.toLowerCase().replace(/\s+/g, "")}`}
            </div>
            <div className="line-clamp-2 text-sm font-semibold">
              {title?.trim() || "Add a YouTube Shorts title..."}
            </div>
            <div className="line-clamp-1 text-xs text-zinc-300">{body}</div>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          {/* Header */}
          <div className="flex items-center gap-2.5 p-3">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
              style={{ backgroundColor: cap.accentColor }}
            >
              {channelName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold">{channelName}</div>
              <div className="truncate text-[11px] text-zinc-500">
                {channelHandle ?? cap.label} · Just now
              </div>
            </div>
          </div>

          {/* Caption above media on FB / LinkedIn / Threads / Sandbox */}
          {platform !== "instagram" ? (
            <div className="whitespace-pre-wrap px-3 pb-3 text-xs leading-5 text-zinc-800 dark:text-zinc-200">
              {body.trim() || (
                <span className="italic text-zinc-400">Your post caption will appear here...</span>
              )}
            </div>
          ) : null}

          {/* Media Display */}
          {firstMedia ? (
            <div className="relative bg-zinc-100 dark:bg-zinc-950">
              {firstMedia.kind === "video" ? (
                <video
                  src={firstMedia.previewUrl}
                  className="max-h-64 w-full object-contain"
                  controls
                  muted
                  playsInline
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={firstMedia.previewUrl}
                  alt={firstMedia.fileName}
                  className="max-h-64 w-full object-cover"
                />
              )}
              {media.length > 1 ? (
                <span className="absolute top-2.5 right-2.5 rounded-full bg-black/75 px-2 py-0.5 text-[11px] font-medium text-white">
                  1 / {media.length}
                </span>
              ) : null}
            </div>
          ) : platform === "instagram" ? (
            <div className="flex h-44 items-center justify-center bg-zinc-100 text-xs text-zinc-400 dark:bg-zinc-950">
              Attach an image, carousel, or Reel video
            </div>
          ) : null}

          {/* Action Row + Caption below media on Instagram */}
          {platform === "instagram" ? (
            <div className="space-y-2 p-3">
              <div className="flex items-center gap-3.5 text-zinc-700 dark:text-zinc-300">
                <Heart className="h-4 w-4" />
                <MessageCircle className="h-4 w-4" />
                <Send className="h-4 w-4" />
              </div>
              <p className="whitespace-pre-wrap text-xs leading-5">
                <span className="mr-1.5 font-semibold">
                  {(channelHandle ?? channelName).replace(/^@/, "")}
                </span>
                {body.trim() || (
                  <span className="italic text-zinc-400">Write an Instagram caption...</span>
                )}
              </p>
            </div>
          ) : (
            <div className="flex items-center justify-between border-t border-zinc-100 px-3 py-2 text-[11px] text-zinc-500 dark:border-zinc-800">
              <span className="inline-flex items-center gap-1">
                <ThumbsUp className="h-3.5 w-3.5" /> Like
              </span>
              <span className="inline-flex items-center gap-1">
                <MessageCircle className="h-3.5 w-3.5" /> Comment
              </span>
              <span className="inline-flex items-center gap-1">
                {platform === "threads" ? (
                  <>
                    <Repeat2 className="h-3.5 w-3.5" /> Repost
                  </>
                ) : (
                  <>
                    <Share2 className="h-3.5 w-3.5" /> Share
                  </>
                )}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Live Isomorphic Validation Status */}
      {issues.length === 0 ? (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          Ready to publish on {cap.label}
        </div>
      ) : (
        <div className="space-y-1.5">
          {issues.map((issue) => (
            <div
              key={issue.code}
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                issue.severity === "error"
                  ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              }`}
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{issue.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
