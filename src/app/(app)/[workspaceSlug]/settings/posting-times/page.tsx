import { Plus, Trash2 } from "lucide-react";
import { SettingsTabs } from "@/components/layout/settings-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { isSupabaseConfigured } from "@/lib/env";
import {
  addPostingSlotAction,
  deletePostingSlotAction,
} from "@/server/actions/channels";
import {
  getWorkspaceChannels,
  getWorkspacePostingSlots,
} from "@/server/core/publishing-queries";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export const metadata = { title: "Posting Times" };

const DAYS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
];

export default async function PostingTimesSettingsPage(props: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ workspaceSlug }, { error }] = await Promise.all([
    props.params,
    props.searchParams,
  ]);

  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const ctx =
    configured && user ? await getWorkspaceContextBySlug(workspaceSlug, user.id) : null;

  const workspaceId = ctx?.workspace.id ?? "00000000-0000-0000-0000-000000000000";
  const [channels, slots] = await Promise.all([
    getWorkspaceChannels(workspaceId),
    getWorkspacePostingSlots(workspaceId),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Weekly Posting Times</h1>
        <p className="text-sm text-zinc-500">
          Define recurring time slots per channel. &ldquo;Add to Queue&rdquo; automatically picks the next open slot in that channel&apos;s timezone (DST-safe).
        </p>
      </div>

      <SettingsTabs workspaceSlug={workspaceSlug} active="posting-times" />

      {error ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {channels.map((ch) => {
        const channelSlots = slots.filter((s) => s.channelId === ch.id);
        return (
          <Card key={ch.id}>
            <CardHeader>
              <CardTitle className="text-base">{ch.displayName}</CardTitle>
              <CardDescription>Channel timezone: {ch.timezone}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {channelSlots.length === 0 ? (
                  <span className="text-xs text-zinc-500">
                    No custom slots yet (defaults to weekdays 09:00).
                  </span>
                ) : (
                  channelSlots.map((slot) => (
                    <form
                      key={slot.id}
                      action={deletePostingSlotAction}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      <input type="hidden" name="workspaceId" value={workspaceId} />
                      <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                      <input type="hidden" name="slotId" value={slot.id} />
                      <span>
                        {DAYS[slot.dayOfWeek]?.label.slice(0, 3)} · <strong>{slot.slotTime}</strong>
                      </span>
                      <button
                        type="submit"
                        className="cursor-pointer text-zinc-400 hover:text-red-500"
                        title="Remove slot"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ))
                )}
              </div>

              <form action={addPostingSlotAction} className="flex flex-wrap items-end gap-3 pt-1">
                <input type="hidden" name="workspaceId" value={workspaceId} />
                <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                <input type="hidden" name="channelId" value={ch.id} />

                <div className="space-y-1">
                  <Label className="text-xs">Day</Label>
                  <select
                    name="dayOfWeek"
                    defaultValue="1"
                    className="flex h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    {DAYS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Time (24h)</Label>
                  <Input
                    name="slotTime"
                    type="time"
                    defaultValue="09:00"
                    className="h-9 w-32 text-xs"
                    required
                  />
                </div>

                <Button type="submit" variant="outline" size="sm">
                  <Plus className="h-3.5 w-3.5" />
                  Add Slot
                </Button>
              </form>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
