import { IdeasKanban } from "@/components/create/ideas-kanban";
import { isSupabaseConfigured } from "@/lib/env";
import { getWorkspaceIdeas } from "@/server/core/collaborate-queries";
import { getWorkspaceChannels } from "@/server/core/publishing-queries";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export const metadata = { title: "Create · Ideas Board" };

export default async function CreatePage(props: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<{ q?: string; tag?: string }>;
}) {
  const [{ workspaceSlug }, { q = "", tag = "" }] = await Promise.all([
    props.params,
    props.searchParams,
  ]);

  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const ctx =
    configured && user ? await getWorkspaceContextBySlug(workspaceSlug, user.id) : null;

  const workspaceId = ctx?.workspace.id ?? "00000000-0000-0000-0000-000000000000";
  const [channels, ideas] = await Promise.all([
    getWorkspaceChannels(workspaceId),
    getWorkspaceIdeas({ workspaceId, searchQuery: q, tag }),
  ]);

  return (
    <IdeasKanban
      workspaceId={workspaceId}
      workspaceSlug={workspaceSlug}
      channels={channels}
      initialIdeas={ideas}
      initialSearch={q}
      initialTag={tag}
    />
  );
}
