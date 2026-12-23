import { ApprovalsQueue } from "@/components/approvals/approvals-queue";
import { isSupabaseConfigured } from "@/lib/env";
import { getWorkspaceApprovals } from "@/server/core/collaborate-queries";
import { can } from "@/server/core/permissions";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export const metadata = { title: "Approvals" };

export default async function ApprovalsPage(props: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await props.params;
  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const ctx =
    configured && user ? await getWorkspaceContextBySlug(workspaceSlug, user.id) : null;

  const workspaceId = ctx?.workspace.id ?? "00000000-0000-0000-0000-000000000000";
  const role = ctx?.role ?? "owner";
  const approvals = await getWorkspaceApprovals(workspaceId);

  return (
    <ApprovalsQueue
      workspaceId={workspaceId}
      workspaceSlug={workspaceSlug}
      canApprove={can(role, "post:approve")}
      approvals={approvals}
    />
  );
}
