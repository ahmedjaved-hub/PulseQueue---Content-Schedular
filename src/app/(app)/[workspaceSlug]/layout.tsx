import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { ComposerProvider } from "@/components/composer/composer-context";
import { ComposerModal } from "@/components/composer/composer-modal";
import { AppSidebar, type WorkspaceSummary } from "@/components/layout/app-sidebar";
import { WorkspaceRealtimeListener } from "@/components/realtime/workspace-realtime-listener";
import { isSupabaseConfigured } from "@/lib/env";
import { signOutAction } from "@/server/actions/auth";
import {
  getWorkspaceBillingAndUsageSummary,
  getWorkspaceChannels,
} from "@/server/core/publishing-queries";
import {
  getCurrentUser,
  getUserWorkspaces,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export default async function WorkspaceLayout(props: {
  children: React.ReactNode;
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await props.params;

  if (!isSupabaseConfigured()) {
    const demoId = "00000000-0000-0000-0000-000000000000";
    const demoWorkspace: WorkspaceSummary = {
      id: demoId,
      name: "Demo Workspace (Local Preview)",
      slug: workspaceSlug,
      role: "owner",
    };
    const demoChannels = await getWorkspaceChannels(demoId);

    return (
      <ComposerProvider>
        <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950">
          <AppSidebar
            currentWorkspace={demoWorkspace}
            workspaces={[demoWorkspace]}
            userEmail="preview@localhost (connect Supabase in .env.local)"
            signOutAction={signOutAction}
          />
          <main className="md:pl-64">
            <div className="mx-auto max-w-6xl p-6">{props.children}</div>
          </main>
          <ComposerModal
            workspaceId={demoId}
            workspaceSlug={workspaceSlug}
            channels={demoChannels}
          />
        </div>
      </ComposerProvider>
    );
  }

  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const [ctx, allWorkspaces] = await Promise.all([
    getWorkspaceContextBySlug(workspaceSlug, user.id),
    getUserWorkspaces(user.id),
  ]);

  if (!ctx) {
    if (allWorkspaces.length === 0) {
      redirect("/onboarding");
    }
    notFound();
  }

  const [workspaceChannels, usageSummary] = await Promise.all([
    getWorkspaceChannels(ctx.workspace.id),
    getWorkspaceBillingAndUsageSummary(ctx.workspace.id),
  ]);
  const brokenChannels = workspaceChannels.filter((c) => c.status === "reconnect_required");

  const currentSummary: WorkspaceSummary = {
    id: ctx.workspace.id,
    name: ctx.workspace.name,
    slug: ctx.workspace.slug,
    role: ctx.role,
  };

  return (
    <ComposerProvider>
      <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950">
        <WorkspaceRealtimeListener workspaceId={ctx.workspace.id} enabled />
        <AppSidebar
          currentWorkspace={currentSummary}
          workspaces={allWorkspaces}
          userEmail={user.email}
          signOutAction={signOutAction}
        />
        <main className="md:pl-64">
          {brokenChannels.length > 0 ? (
            <div className="border-b border-red-500/30 bg-red-500/10 px-6 py-2.5 text-xs text-red-800 dark:text-red-200">
              <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  {brokenChannels.length} channel(s) require OAuth reconnection (
                  {brokenChannels.map((c) => c.displayName).join(", ")}).
                </span>
                <Link
                  href={`/${ctx.workspace.slug}/settings/channels`}
                  className="font-semibold underline"
                >
                  Reconnect now
                </Link>
              </div>
            </div>
          ) : null}
          <div className="mx-auto max-w-6xl p-6">{props.children}</div>
        </main>
        <ComposerModal
          workspaceId={ctx.workspace.id}
          workspaceSlug={ctx.workspace.slug}
          userRole={ctx.role}
          channels={workspaceChannels}
          youtubeUploadsRemainingToday={usageSummary.youtubeUploadsRemainingToday}
        />
      </div>
    </ComposerProvider>
  );
}
