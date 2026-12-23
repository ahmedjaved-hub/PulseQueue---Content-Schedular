"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Image as ImageIcon,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useComposer } from "@/components/composer/composer-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PLATFORM_CAPABILITIES } from "@/lib/validation/platforms";
import {
  rescheduleVariantAction,
  retryFailedVariantAction,
} from "@/server/actions/posts";
import type { ChannelDTO, VariantCardDTO } from "@/server/core/publishing-queries";

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function buildCalendarDays(cursor: Date, view: "month" | "week"): Date[] {
  if (view === "week") {
    const day = cursor.getDay();
    const mondayOffset = day === 0 ? -6 : 1 - day;
    const start = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + mondayOffset);
    return Array.from({ length: 7 }, (_, i) =>
      new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    );
  }

  const firstOfMonth = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const firstWeekday = firstOfMonth.getDay();
  const leadOffset = firstWeekday === 0 ? -6 : 1 - firstWeekday;
  const gridStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1 + leadOffset);

  return Array.from({ length: 35 }, (_, i) =>
    new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i)
  );
}

export function CalendarBoard({
  workspaceId,
  workspaceSlug,
  channels,
  initialVariants,
}: {
  workspaceId: string;
  workspaceSlug: string;
  channels: ChannelDTO[];
  initialVariants: VariantCardDTO[];
}) {
  const router = useRouter();
  const { openComposer } = useComposer();
  const [, startTransition] = useTransition();

  const [view, setView] = useState<"month" | "week">("month");
  const [cursor, setCursor] = useState(() => new Date());
  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [optimisticVariants, applyOptimisticMove] = useOptimistic(
    initialVariants,
    (
      state: VariantCardDTO[],
      update: { id: string; nextIso: string; nextStatus?: VariantCardDTO["status"] }
    ) =>
      state.map((v) =>
        v.id === update.id
          ? {
              ...v,
              scheduledAtIso: update.nextIso,
              status: update.nextStatus ?? v.status,
              lastError: null,
            }
          : v
      )
  );

  const days = buildCalendarDays(cursor, view);
  const todayKey = dateKey(new Date());

  const filteredVariants = optimisticVariants.filter(
    (v) => channelFilter === "all" || v.channelId === channelFilter
  );

  const variantsByDate = new Map<string, VariantCardDTO[]>();
  for (const v of filteredVariants) {
    if (!v.scheduledAtIso) continue;
    const k = dateKey(new Date(v.scheduledAtIso));
    const bucket = variantsByDate.get(k) ?? [];
    bucket.push(v);
    variantsByDate.set(k, bucket);
  }

  function shiftCursor(direction: -1 | 1) {
    setCursor((prev) =>
      view === "month"
        ? new Date(prev.getFullYear(), prev.getMonth() + direction, 1)
        : new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + direction * 7)
    );
  }

  function handleDropOnDay(targetDay: Date, variantId: string) {
    setDragOverKey(null);
    setBannerError(null);

    const targetVariant = optimisticVariants.find((v) => v.id === variantId);
    if (!targetVariant || targetVariant.status === "Published") return;

    const currentDate = targetVariant.scheduledAtIso
      ? new Date(targetVariant.scheduledAtIso)
      : new Date();
    const nextDate = new Date(
      targetDay.getFullYear(),
      targetDay.getMonth(),
      targetDay.getDate(),
      currentDate.getHours() || 9,
      currentDate.getMinutes() || 0,
      0
    );
    const nextIso = nextDate.toISOString();

    startTransition(async () => {
      applyOptimisticMove({ id: variantId, nextIso, nextStatus: "Scheduled" });
      const res = await rescheduleVariantAction({
        workspaceId,
        workspaceSlug,
        variantId,
        expectedVersion: targetVariant.version,
        scheduledAtIso: nextIso,
      });
      if (!res.ok) {
        setBannerError(res.error ?? "Failed to reschedule post");
      }
      router.refresh();
    });
  }

  function handleRetry(variantId: string) {
    setBannerError(null);
    const nowIso = new Date().toISOString();
    startTransition(async () => {
      applyOptimisticMove({ id: variantId, nextIso: nowIso, nextStatus: "Scheduled" });
      const res = await retryFailedVariantAction({
        workspaceId,
        workspaceSlug,
        variantId,
      });
      if (!res.ok) {
        setBannerError(res.error ?? "Retry failed");
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {bannerError ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {bannerError}
        </div>
      ) : null}

      {/* Calendar Controls & Channel Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => shiftCursor(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-36 text-center text-sm font-semibold">
            {cursor.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => shiftCursor(1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setCursor(new Date())}
          >
            Today
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="h-8 rounded-md border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
          >
            <option value="all">All channels ({channels.length})</option>
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.displayName}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-zinc-200 p-0.5 dark:border-zinc-800">
            {(["month", "week"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setView(mode)}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium capitalize ${
                  view === mode
                    ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                    : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <Button type="button" variant="primary" size="sm" onClick={() => openComposer()}>
            <Plus className="h-3.5 w-3.5" />
            New Post
          </Button>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-950">
        <div className="grid grid-cols-7 border-b border-zinc-200 bg-zinc-50 text-center text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/50">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="py-2">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 divide-x divide-y divide-zinc-200 dark:divide-zinc-800">
          {days.map((day) => {
            const k = dateKey(day);
            const dayVariants = variantsByDate.get(k) ?? [];
            const isToday = k === todayKey;
            const isCurrentMonth = day.getMonth() === cursor.getMonth();

            return (
              <div
                key={k}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverKey(k);
                }}
                onDragLeave={() => setDragOverKey((curr) => (curr === k ? null : curr))}
                onDrop={(e) => {
                  e.preventDefault();
                  const variantId = e.dataTransfer.getData("text/plain");
                  if (variantId) handleDropOnDay(day, variantId);
                }}
                className={`group flex flex-col justify-between p-2 transition-colors ${
                  view === "week" ? "min-h-80" : "min-h-32"
                } ${
                  dragOverKey === k
                    ? "bg-sky-500/10"
                    : !isCurrentMonth && view === "month"
                      ? "bg-zinc-50/60 text-zinc-400 dark:bg-zinc-900/30"
                      : ""
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium ${
                        isToday
                          ? "bg-sky-600 text-white"
                          : "text-zinc-700 dark:text-zinc-300"
                      }`}
                    >
                      {day.getDate()}
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        const preset = new Date(
                          day.getFullYear(),
                          day.getMonth(),
                          day.getDate(),
                          9,
                          0
                        ).toISOString();
                        openComposer({ defaultScheduledAtIso: preset });
                      }}
                      title="Schedule post on this day"
                      className="cursor-pointer rounded p-0.5 text-zinc-400 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {dayVariants.map((variant) => {
                      const cap = PLATFORM_CAPABILITIES[variant.platform];
                      const isFailed = variant.status === "Failed";
                      const timeLabel = variant.scheduledAtIso
                        ? new Date(variant.scheduledAtIso).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "";

                      return (
                        <div
                          key={variant.id}
                          draggable={variant.status !== "Published"}
                          onDragStart={(e) => {
                            e.dataTransfer.setData("text/plain", variant.id);
                          }}
                          className={`rounded-lg border p-1.5 text-[11px] shadow-2xs transition-transform ${
                            variant.status !== "Published" ? "cursor-grab active:cursor-grabbing" : ""
                          } ${
                            isFailed
                              ? "border-red-500/50 bg-red-500/10 text-red-900 dark:text-red-200"
                              : "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1 font-semibold truncate">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: cap.accentColor }}
                              />
                              {timeLabel}
                            </span>
                            <Badge
                              variant={
                                variant.status === "Published"
                                  ? "success"
                                  : isFailed
                                    ? "danger"
                                    : variant.status === "Processing" ||
                                        variant.status === "Publishing"
                                      ? "info"
                                      : "default"
                              }
                              className="px-1.5 py-0 text-[10px]"
                            >
                              {variant.status}
                            </Badge>
                          </div>

                          <p className="mt-1 line-clamp-2 text-zinc-600 dark:text-zinc-300">
                            {variant.body || "(Media post)"}
                          </p>

                          <div className="mt-1 flex items-center justify-between">
                            {variant.mediaCount > 0 ? (
                              <span className="inline-flex items-center gap-0.5 text-[10px] text-zinc-400">
                                {variant.firstMediaKind === "video" ? (
                                  <Film className="h-3 w-3" />
                                ) : (
                                  <ImageIcon className="h-3 w-3" />
                                )}
                                {variant.mediaCount}
                              </span>
                            ) : (
                              <span />
                            )}

                            {isFailed ? (
                              <button
                                type="button"
                                onClick={() => handleRetry(variant.id)}
                                title={variant.lastError ?? "Retry failed post"}
                                className="inline-flex cursor-pointer items-center gap-0.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-red-500"
                              >
                                <RefreshCw className="h-2.5 w-2.5" />
                                Retry
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
