"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ArrowDown, ArrowUp, Clock, Pause, Play, Plus } from "lucide-react";
import { useComposer } from "@/components/composer/composer-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PLATFORM_CAPABILITIES } from "@/lib/validation/platforms";
import { toggleChannelQueuePauseAction } from "@/server/actions/channels";
import { rescheduleVariantAction } from "@/server/actions/posts";
import type {
  ChannelDTO,
  PostingSlotDTO,
  VariantCardDTO,
} from "@/server/core/publishing-queries";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function QueueManager({
  workspaceId,
  workspaceSlug,
  channels,
  slots,
  variants,
}: {
  workspaceId: string;
  workspaceSlug: string;
  channels: ChannelDTO[];
  slots: PostingSlotDTO[];
  variants: VariantCardDTO[];
}) {
  const router = useRouter();
  const { openComposer } = useComposer();
  const [isPending, startTransition] = useTransition();

  function swapSlots(a: VariantCardDTO, b: VariantCardDTO) {
    if (!a.scheduledAtIso || !b.scheduledAtIso) return;
    startTransition(async () => {
      await Promise.all([
        rescheduleVariantAction({
          workspaceId,
          workspaceSlug,
          variantId: a.id,
          expectedVersion: a.version,
          scheduledAtIso: b.scheduledAtIso!,
        }),
        rescheduleVariantAction({
          workspaceId,
          workspaceSlug,
          variantId: b.id,
          expectedVersion: b.version,
          scheduledAtIso: a.scheduledAtIso!,
        }),
      ]);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Channel Queues</h1>
          <p className="text-sm text-zinc-500">
            Upcoming posts assigned to DST-aware weekly time slots. Reorder or pause any channel queue.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/${workspaceSlug}/settings/posting-times`}>
            <Button variant="outline" size="sm">
              <Clock className="h-3.5 w-3.5" />
              Edit Posting Times
            </Button>
          </Link>
          <Button type="button" variant="primary" size="sm" onClick={() => openComposer()}>
            <Plus className="h-3.5 w-3.5" />
            Add to Queue
          </Button>
        </div>
      </div>

      {channels.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">No Channels Connected</CardTitle>
            <CardDescription>
              Connect Facebook Pages, Instagram, or a Sandbox channel in{" "}
              <Link
                href={`/${workspaceSlug}/settings/channels`}
                className="text-sky-600 underline dark:text-sky-400"
              >
                Channel Settings
              </Link>{" "}
              to build your posting queue.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="space-y-5">
          {channels.map((channel) => {
            const cap = PLATFORM_CAPABILITIES[channel.platform];
            const channelSlots = slots.filter((s) => s.channelId === channel.id);
            const upcoming = variants
              .filter(
                (v) =>
                  v.channelId === channel.id &&
                  (v.status === "Scheduled" || v.status === "Processing" || v.status === "Retrying")
              )
              .toSorted((a, b) =>
                (a.scheduledAtIso ?? "").localeCompare(b.scheduledAtIso ?? "")
              );

            return (
              <Card key={channel.id}>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white"
                        style={{ backgroundColor: cap.accentColor }}
                      >
                        {channel.displayName.slice(0, 2).toUpperCase()}
                      </span>
                      <div>
                        <CardTitle className="flex items-center gap-2 text-base">
                          {channel.displayName}
                          {channel.queuePaused ? (
                            <Badge variant="warning">Paused</Badge>
                          ) : (
                            <Badge variant="success">Active</Badge>
                          )}
                        </CardTitle>
                        <CardDescription>
                          Timezone: {channel.timezone} · {channelSlots.length} weekly slot(s)
                        </CardDescription>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <form action={toggleChannelQueuePauseAction}>
                        <input type="hidden" name="workspaceId" value={workspaceId} />
                        <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                        <input type="hidden" name="channelId" value={channel.id} />
                        <input
                          type="hidden"
                          name="nextPaused"
                          value={channel.queuePaused ? "false" : "true"}
                        />
                        <Button type="submit" variant="outline" size="sm">
                          {channel.queuePaused ? (
                            <>
                              <Play className="h-3.5 w-3.5" /> Resume Queue
                            </>
                          ) : (
                            <>
                              <Pause className="h-3.5 w-3.5" /> Pause Queue
                            </>
                          )}
                        </Button>
                      </form>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openComposer({ defaultChannelId: channel.id })}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Queue Post
                      </Button>
                    </div>
                  </div>

                  {channelSlots.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-2">
                      {channelSlots.map((slot) => (
                        <span
                          key={slot.id}
                          className="rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400"
                        >
                          {DAY_NAMES[slot.dayOfWeek]} {slot.slotTime}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </CardHeader>

                <CardContent>
                  {upcoming.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      No upcoming posts queued for this channel yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-zinc-100 dark:divide-zinc-900">
                      {upcoming.map((item, idx) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-4 py-3 text-sm"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 text-xs text-zinc-500">
                              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                                {item.scheduledAtIso
                                  ? new Date(item.scheduledAtIso).toLocaleString()
                                  : "Unscheduled"}
                              </span>
                              <Badge variant="info">{item.status}</Badge>
                              {item.isQueuedSlot ? <Badge>Auto-Slot</Badge> : null}
                            </div>
                            <p className="mt-1 truncate text-zinc-700 dark:text-zinc-300">
                              {item.body || "(Media post)"}
                            </p>
                          </div>

                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isPending || idx === 0}
                              onClick={() => swapSlots(item, upcoming[idx - 1]!)}
                              title="Move earlier in queue"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isPending || idx === upcoming.length - 1}
                              onClick={() => swapSlots(item, upcoming[idx + 1]!)}
                              title="Move later in queue"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
