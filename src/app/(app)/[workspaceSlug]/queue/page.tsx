import { QueueManager } from "@/components/queue/queue-manager";
import { isSupabaseConfigured } from "@/lib/env";
import {
  getWorkspaceChannels,
  getWorkspacePostingSlots,
  getWorkspaceVariants,
} from "@/server/core/publishing-queries";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export const metadata = { title: "Queue" };

export default async function QueuePage(props: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await props.params;
  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const ctx =
    configured && user ? await getWorkspaceContextBySlug(workspaceSlug, user.id) : null;

  const workspaceId = ctx?.workspace.id ?? "00000000-0000-0000-0000-000000000000";
  const [channels, slots, variants] = await Promise.all([
    getWorkspaceChannels(workspaceId),
    getWorkspacePostingSlots(workspaceId),
    getWorkspaceVariants(workspaceId),
  ]);

  return (
    <QueueManager
      workspaceId={workspaceId}
      workspaceSlug={workspaceSlug}
      channels={channels}
      slots={slots}
      variants={variants}
    />
  );
}
