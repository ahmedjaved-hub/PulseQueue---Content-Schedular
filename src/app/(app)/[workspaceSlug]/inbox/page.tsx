import { UnifiedInbox } from "@/components/inbox/unified-inbox";
import { isSupabaseConfigured } from "@/lib/env";
import { getWorkspaceInboxBundle } from "@/server/core/inbox-insights-queries";
import { can } from "@/server/core/permissions";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export const metadata = { title: "Unified Inbox" };

export default async function InboxPage(props: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await props.params;
  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const ctx =
    configured && user ? await getWorkspaceContextBySlug(workspaceSlug, user.id) : null;

  const workspaceId = ctx?.workspace.id ?? "00000000-0000-0000-0000-000000000000";
  const currentUserId = user?.id ?? "00000000-0000-0000-0000-000000000000";
  const role = ctx?.role ?? "owner";

  const bundle = await getWorkspaceInboxBundle(workspaceId);

  return (
    <UnifiedInbox
      workspaceId={workspaceId}
      workspaceSlug={workspaceSlug}
      currentUserId={currentUserId}
      canReply={can(role, "inbox:reply")}
      initialThreads={bundle.threads}
      savedReplies={bundle.savedReplies}
      assignees={bundle.assignees}
    />
  );
}
