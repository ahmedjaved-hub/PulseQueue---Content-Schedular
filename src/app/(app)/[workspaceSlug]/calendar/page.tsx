import Link from "next/link";
import { CalendarBoard } from "@/components/calendar/calendar-board";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isSupabaseConfigured } from "@/lib/env";
import {
  getWorkspaceChannels,
  getWorkspaceVariants,
} from "@/server/core/publishing-queries";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export const metadata = { title: "Calendar" };

export default async function CalendarPage(props: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await props.params;
  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const ctx =
    configured && user ? await getWorkspaceContextBySlug(workspaceSlug, user.id) : null;

  const workspaceId = ctx?.workspace.id ?? "00000000-0000-0000-0000-000000000000";
  const [channels, variants] = await Promise.all([
    getWorkspaceChannels(workspaceId),
    getWorkspaceVariants(workspaceId),
  ]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Content Calendar</h1>
          <p className="text-sm text-zinc-500">
            Drag posts across days to reschedule, click Retry on failed posts, or hover any day to compose.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!configured ? <Badge variant="warning">Preview Demo Data</Badge> : null}
          <Link href={`/${workspaceSlug}/settings/channels`}>
            <Button variant="outline" size="sm">
              Manage Channels ({channels.length})
            </Button>
          </Link>
        </div>
      </div>

      <CalendarBoard
        workspaceId={workspaceId}
        workspaceSlug={workspaceSlug}
        channels={channels}
        initialVariants={variants}
      />
    </div>
  );
}
