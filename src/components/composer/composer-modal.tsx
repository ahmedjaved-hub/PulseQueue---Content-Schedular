"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { CalendarClock, CheckCircle2, Layers, Send, Sparkles, UploadCloud, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import type { WorkspaceRole } from "@/db/schema";
import {
  prepareMediaInBrowser,
  uploadBlobWithProgress,
} from "@/lib/media/browser-media";
import {
  hasBlockingErrors,
  PLATFORM_CAPABILITIES,
  validateVariant,
} from "@/lib/validation/platforms";
import { aiRewriteCaptionAction } from "@/server/actions/ideas";
import {
  registerUploadedMediaAction,
  requestMediaUploadUrlsAction,
} from "@/server/actions/media";
import { savePostAction } from "@/server/actions/posts";
import type { ChannelDTO } from "@/server/core/publishing-queries";
import { useComposer } from "./composer-context";
import { GoogleDrivePickerButton } from "./google-drive-picker-button";
import { PlatformPreviewCard, type PreviewMediaItem } from "./platform-previews";

interface ComposerModalProps {
  workspaceId: string;
  workspaceSlug: string;
  userRole?: WorkspaceRole;
  channels: ChannelDTO[];
  youtubeUploadsRemainingToday?: number;
}

function toLocalDatetimeInputValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 2 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

export function ComposerModal({
  workspaceId,
  workspaceSlug,
  userRole = "owner",
  channels,
  youtubeUploadsRemainingToday,
}: ComposerModalProps) {
  const router = useRouter();
  const { isOpen, options, closeComposer } = useComposer();
  const [isPending, startTransition] = useTransition();

  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>(() =>
    channels[0] ? [channels[0].id] : []
  );
  const [activeTab, setActiveTab] = useState<string>("master");
  const [masterBody, setMasterBody] = useState("");
  const [channelOverrides, setChannelOverrides] = useState<Record<string, string>>({});
  const [youtubeTitle, setYoutubeTitle] = useState("");
  const [youtubeVisibility, setYoutubeVisibility] = useState<"public" | "unlisted" | "private">(
    "public"
  );
  const [scheduledLocal, setScheduledLocal] = useState(() =>
    toLocalDatetimeInputValue()
  );
  const [media, setMedia] = useState<PreviewMediaItem[]>([]);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [aiQuotaHidden, setAiQuotaHidden] = useState(false);

  const canDirectSchedule = userRole === "owner" || userRole === "admin" || userRole === "editor";
  const draftStorageKey = `pq_draft_v1:${workspaceId}`;

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    if (options.defaultScheduledAtIso) {
      setScheduledLocal(toLocalDatetimeInputValue(options.defaultScheduledAtIso));
    }
    if (options.defaultChannelIds && options.defaultChannelIds.length > 0) {
      setSelectedChannelIds(options.defaultChannelIds);
    } else if (options.defaultChannelId) {
      setSelectedChannelIds([options.defaultChannelId]);
    } else if (selectedChannelIds.length === 0 && channels[0]) {
      setSelectedChannelIds([channels[0].id]);
    }
    if (options.initialMasterBody !== undefined) {
      setMasterBody(options.initialMasterBody);
    }
    if (options.initialChannelOverrides !== undefined) {
      setChannelOverrides(options.initialChannelOverrides);
    }
    if (options.initialYoutubeTitle !== undefined) {
      setYoutubeTitle(options.initialYoutubeTitle);
    }

    try {
      const saved = localStorage.getItem(draftStorageKey);
      if (saved && !masterBody) {
        const parsed = JSON.parse(saved) as { masterBody?: string };
        if (parsed.masterBody) setMasterBody(parsed.masterBody);
      }
    } catch {
      // Ignore storage access errors
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, options.defaultScheduledAtIso, options.defaultChannelId]);

  useEffect(() => {
    if (!isOpen) return;
    try {
      localStorage.setItem(draftStorageKey, JSON.stringify({ masterBody }));
    } catch {
      // Ignore quota errors
    }
  }, [masterBody, draftStorageKey, isOpen]);

  if (!isOpen) return null;

  const selectedChannels = channels.filter((c) => selectedChannelIds.includes(c.id));
  const previewChannel =
    selectedChannels.find((c) => c.id === activeTab) ?? selectedChannels[0] ?? channels[0];

  const getBodyForChannel = (channelId: string) =>
    channelOverrides[channelId] !== undefined ? channelOverrides[channelId]! : masterBody;

  const anyValidationErrors = selectedChannels.some((ch) =>
    hasBlockingErrors(
      validateVariant({
        platform: ch.platform,
        body: getBodyForChannel(ch.id),
        title: youtubeTitle,
        media,
      })
    )
  );

  async function handleFileSelect(files: FileList | File[] | null) {
    if (!files || files.length === 0) return;
    setErrorMsg(null);

    for (const file of Array.from(files)) {
      try {
        setUploadProgress(5);
        const prepared = await prepareMediaInBrowser(file);

        const signed = await requestMediaUploadUrlsAction({
          workspaceId,
          fileName: prepared.fileName,
          mimeType: prepared.mimeType,
          sizeBytes: prepared.sizeBytes,
          includeThumbnail: Boolean(prepared.thumbnailBlob),
        });

        if (!signed.ok || !signed.r2Key) {
          throw new Error(signed.error ?? "Failed to request upload URL");
        }

        if (!signed.demoMode && signed.uploadUrl) {
          await uploadBlobWithProgress({
            uploadUrl: signed.uploadUrl,
            blob: prepared.uploadBlob,
            contentType: prepared.mimeType,
            onProgress: (pct) => setUploadProgress(pct),
          });

          if (signed.thumbnailUploadUrl && prepared.thumbnailBlob) {
            await uploadBlobWithProgress({
              uploadUrl: signed.thumbnailUploadUrl,
              blob: prepared.thumbnailBlob,
              contentType: "image/webp",
            }).catch(() => null);
          }
        }

        const registered = await registerUploadedMediaAction({
          workspaceId,
          r2Key: signed.r2Key,
          thumbnailR2Key: signed.thumbnailR2Key ?? null,
          fileName: prepared.fileName,
          mimeType: prepared.mimeType,
          sizeBytes: prepared.sizeBytes,
          width: prepared.width,
          height: prepared.height,
          durationSec: prepared.durationSec,
        });

        if (!registered.ok || !registered.mediaId) {
          throw new Error(registered.error ?? "Could not register media");
        }

        setMedia((prev) => [
          ...prev,
          {
            id: registered.mediaId!,
            kind: prepared.kind,
            mimeType: prepared.mimeType,
            sizeBytes: prepared.sizeBytes,
            width: prepared.width,
            height: prepared.height,
            durationSec: prepared.durationSec,
            previewUrl: prepared.previewObjectUrl,
            fileName: prepared.fileName,
          },
        ]);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Media upload failed");
      } finally {
        setUploadProgress(null);
      }
    }
  }

  function handleAiAssist() {
    setErrorMsg(null);
    const targetPlatform = previewChannel?.platform ?? "instagram";
    const currentText =
      activeTab === "master" ? masterBody : getBodyForChannel(activeTab);

    startTransition(async () => {
      const res = await aiRewriteCaptionAction({
        workspaceId,
        text: currentText,
        platform: targetPlatform,
      });

      if (!res.ok || !res.rewritten) {
        setErrorMsg(res.error ?? "AI Assist unavailable");
        return;
      }

      if (res.quotaExhausted) {
        setAiQuotaHidden(true);
      }

      if (activeTab === "master") {
        setMasterBody(res.rewritten);
      } else {
        setChannelOverrides((prev) => ({
          ...prev,
          [activeTab]: res.rewritten!,
        }));
      }
    });
  }

  function submitWithIntent(intent: "draft" | "review" | "queue" | "schedule" | "now") {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (selectedChannels.length === 0) {
      setErrorMsg("Select at least one social channel.");
      return;
    }

    startTransition(async () => {
      const scheduledAtIso =
        intent === "schedule" || intent === "review"
          ? new Date(scheduledLocal).toISOString()
          : undefined;

      const res = await savePostAction({
        workspaceId,
        workspaceSlug,
        masterBody,
        mediaIds: media.map((m) => m.id),
        intent,
        scheduledAtIso,
        variants: selectedChannels.map((ch) => ({
          channelId: ch.id,
          platform: ch.platform,
          body: getBodyForChannel(ch.id),
          title: ch.platform === "youtube" ? youtubeTitle : undefined,
          visibility: ch.platform === "youtube" ? youtubeVisibility : undefined,
        })),
      });

      if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to save post");
        return;
      }

      try {
        localStorage.removeItem(draftStorageKey);
      } catch {
        // ignore
      }

      if (res.demoMode) {
        setSuccessMsg(
          `Preview Mode: Validated & simulated "${intent}" across ${selectedChannels.length} channel(s)! Connect Supabase + R2 in .env.local to persist.`
        );
        setTimeout(() => {
          closeComposer();
        }, 1200);
        return;
      }

      setMasterBody("");
      setChannelOverrides({});
      setMedia([]);
      closeComposer();
      router.refresh();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-6">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5 dark:border-zinc-800">
          <div>
            <h2 className="text-base font-semibold">Create & Schedule Post</h2>
            <p className="text-xs text-zinc-500">
              Customize per channel with live aspect-ratio & character validation
            </p>
          </div>
          <button
            type="button"
            onClick={closeComposer}
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900"
            aria-label="Close composer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body Split: Editor Left / Live Preview Right */}
        <div className="grid flex-1 overflow-y-auto md:grid-cols-12">
          {/* Left Editor Column */}
          <div className="space-y-4 border-b border-zinc-200 p-5 md:col-span-7 md:border-r md:border-b-0 dark:border-zinc-800">
            {errorMsg ? (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            ) : null}

            {successMsg ? (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                {successMsg}
              </div>
            ) : null}

            {/* Channel Selector Pills */}
            <div className="space-y-1.5">
              <Label>Target Channels</Label>
              {channels.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No channels connected yet. Go to Settings → Channels to connect Facebook, Instagram, or a Sandbox channel.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {channels.map((ch) => {
                    const checked = selectedChannelIds.includes(ch.id);
                    const cap = PLATFORM_CAPABILITIES[ch.platform];
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          setSelectedChannelIds((prev) =>
                            prev.includes(ch.id)
                              ? prev.filter((id) => id !== ch.id)
                              : [...prev, ch.id]
                          );
                        }}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                          checked
                            ? "border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                            : "border-zinc-200 text-zinc-500 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: cap.accentColor }}
                        />
                        {ch.displayName}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Master vs Per-Channel Override Tabs */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1 border-b border-zinc-200 pb-1.5 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setActiveTab("master")}
                  className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium ${
                    activeTab === "master"
                      ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                      : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                  }`}
                >
                  Shared Caption
                </button>
                {selectedChannels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setActiveTab(ch.id)}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium ${
                      activeTab === ch.id
                        ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                        : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                    }`}
                  >
                    {ch.displayName}
                    {channelOverrides[ch.id] !== undefined ? " *" : ""}
                  </button>
                ))}
              </div>

              {selectedChannels.some((c) => c.platform === "youtube") ? (
                <div className="grid gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 sm:grid-cols-3 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <div className="space-y-1 sm:col-span-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="yt-title">YouTube Shorts Title</Label>
                      {typeof youtubeUploadsRemainingToday === "number" ? (
                        <span className="text-[11px] text-zinc-500">
                          Quota left today: <strong>{youtubeUploadsRemainingToday}</strong> Short(s)
                        </span>
                      ) : null}
                    </div>
                    <Input
                      id="yt-title"
                      value={youtubeTitle}
                      onChange={(e) => setYoutubeTitle(e.target.value)}
                      placeholder="Hook viewers in under 100 characters..."
                      maxLength={100}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="yt-visibility">Visibility</Label>
                    <select
                      id="yt-visibility"
                      value={youtubeVisibility}
                      onChange={(e) =>
                        setYoutubeVisibility(
                          e.target.value as "public" | "unlisted" | "private"
                        )
                      }
                      className="flex h-10 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-sm dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      <option value="public">Public</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="private">Private</option>
                    </select>
                  </div>
                </div>
              ) : null}

              {!aiQuotaHidden ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={handleAiAssist}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    AI Assist · Tailor for {previewChannel?.displayName ?? "Channel"}
                  </button>
                </div>
              ) : null}

              {activeTab === "master" ? (
                <textarea
                  rows={6}
                  value={masterBody}
                  onChange={(e) => setMasterBody(e.target.value)}
                  placeholder="Write your master caption once, then customize hashtags or mentions per channel tab..."
                  className="w-full rounded-xl border border-zinc-200 bg-white p-3 text-sm leading-6 focus:ring-2 focus:ring-sky-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900"
                />
              ) : (
                <div className="space-y-1.5">
                  <textarea
                    rows={6}
                    value={getBodyForChannel(activeTab)}
                    onChange={(e) =>
                      setChannelOverrides((prev) => ({
                        ...prev,
                        [activeTab]: e.target.value,
                      }))
                    }
                    placeholder="Customize caption specifically for this channel..."
                    className="w-full rounded-xl border border-zinc-200 bg-white p-3 text-sm leading-6 focus:ring-2 focus:ring-sky-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900"
                  />
                  {channelOverrides[activeTab] !== undefined ? (
                    <button
                      type="button"
                      onClick={() =>
                        setChannelOverrides((prev) => {
                          const copy = { ...prev };
                          delete copy[activeTab];
                          return copy;
                        })
                      }
                      className="text-xs text-sky-600 hover:underline dark:text-sky-400"
                    >
                      Reset to shared caption
                    </button>
                  ) : null}
                </div>
              )}
            </div>

            {/* Direct-to-B2 Media Uploader + Google Drive Picker */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Media (Direct to Backblaze B2 · EXIF GPS stripped)</Label>
                <div className="flex items-center gap-2">
                  {uploadProgress !== null ? (
                    <span className="text-xs font-medium text-sky-600">
                      Uploading {uploadProgress}%...
                    </span>
                  ) : null}
                  <GoogleDrivePickerButton
                    onFilesPicked={(picked) => void handleFileSelect(picked)}
                    onError={(msg) => setErrorMsg(msg)}
                  />
                </div>
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 py-5 text-xs text-zinc-500 transition-colors hover:border-sky-500 hover:bg-sky-500/5 dark:border-zinc-800 dark:bg-zinc-900/50">
                <UploadCloud className="h-5 w-5 text-sky-500" />
                <span>
                  Drop images or MP4 Reels/Shorts here, or{" "}
                  <strong className="text-sky-600 dark:text-sky-400">browse files</strong>
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleFileSelect(e.target.files)}
                />
              </label>

              {media.length > 0 ? (
                <div className="flex flex-wrap gap-2.5 pt-1">
                  {media.map((item) => (
                    <div
                      key={item.id}
                      className="relative h-20 w-20 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-900 dark:border-zinc-800"
                    >
                      {item.kind === "video" ? (
                        <video
                          src={item.previewUrl}
                          className="h-full w-full object-cover"
                          muted
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.previewUrl}
                          alt={item.fileName}
                          className="h-full w-full object-cover"
                        />
                      )}
                      <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1 text-[10px] text-white">
                        {item.kind === "video" && item.durationSec
                          ? `${Math.round(item.durationSec)}s`
                          : item.width && item.height
                            ? `${item.width}×${item.height}`
                            : item.kind}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setMedia((prev) => prev.filter((m) => m.id !== item.id))
                        }
                        className="absolute top-1 right-1 rounded-full bg-black/75 p-0.5 text-white hover:bg-red-600"
                        aria-label="Remove media"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Schedule Picker */}
            <div className="space-y-1.5">
              <Label htmlFor="schedule-time">Exact Schedule Date & Time (for &ldquo;Schedule&rdquo;)</Label>
              <Input
                id="schedule-time"
                type="datetime-local"
                value={scheduledLocal}
                onChange={(e) => setScheduledLocal(e.target.value)}
              />
            </div>
          </div>

          {/* Right Live Preview Column */}
          <div className="space-y-3 bg-zinc-50/70 p-5 md:col-span-5 dark:bg-zinc-900/40">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                Live Platform Preview
              </span>
              {selectedChannels.length > 1 ? (
                <select
                  value={previewChannel?.id ?? ""}
                  onChange={(e) => setActiveTab(e.target.value)}
                  className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                >
                  {selectedChannels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.displayName}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            {previewChannel ? (
              <PlatformPreviewCard
                platform={previewChannel.platform}
                channelName={previewChannel.displayName}
                channelHandle={previewChannel.handle}
                body={getBodyForChannel(previewChannel.id)}
                title={youtubeTitle}
                media={media}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-zinc-200 p-8 text-center text-xs text-zinc-500 dark:border-zinc-800">
                Select a channel on the left to inspect its live preview.
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 bg-zinc-50 px-5 py-3.5 dark:border-zinc-800 dark:bg-zinc-950">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isPending}
            onClick={() => submitWithIntent("draft")}
          >
            Save Draft
          </Button>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={canDirectSchedule ? "outline" : "primary"}
              size="sm"
              disabled={isPending || anyValidationErrors}
              onClick={() => submitWithIntent("review")}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Submit for Approval
            </Button>

            {canDirectSchedule ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPending || anyValidationErrors}
                  onClick={() => submitWithIntent("queue")}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Add to Queue
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPending || anyValidationErrors}
                  onClick={() => submitWithIntent("now")}
                >
                  <Send className="h-3.5 w-3.5" />
                  Post Now
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isPending || anyValidationErrors}
                  onClick={() => submitWithIntent("schedule")}
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  Schedule
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
