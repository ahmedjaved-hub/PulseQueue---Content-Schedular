import { InsightsDashboard } from "@/components/insights/insights-dashboard";
import { isSupabaseConfigured } from "@/lib/env";
import {
  SUPPORTED_PLATFORMS,
  type SocialPlatform,
} from "@/lib/validation/platforms";
import { getWorkspaceInsightsDashboard } from "@/server/core/inbox-insights-queries";
import { can } from "@/server/core/permissions";
import { PLAN_ENTITLEMENTS } from "@/server/core/plans";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export const metadata = { title: "Insights" };

export default async function InsightsPage(props: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<{ platform?: string }>;
}) {
  const [{ workspaceSlug }, { platform }] = await Promise.all([
    props.params,
    props.searchParams,
  ]);

  const activePlatform: SocialPlatform | "all" =
    platform && (SUPPORTED_PLATFORMS as readonly string[]).includes(platform)
      ? (platform as SocialPlatform)
      : "all";

  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const ctx =
    configured && user ? await getWorkspaceContextBySlug(workspaceSlug, user.id) : null;

  const workspaceId = ctx?.workspace.id ?? "00000000-0000-0000-0000-000000000000";
  const plan = ctx?.workspace.plan ?? "free";
  const role = ctx?.role ?? "owner";
  const entitlement = PLAN_ENTITLEMENTS[plan];

  const data = await getWorkspaceInsightsDashboard({
    workspaceId,
    platformFilter: activePlatform,
  });

  return (
    <InsightsDashboard
      workspaceSlug={workspaceSlug}
      activePlatform={activePlatform}
      inDepthUnlocked={entitlement.inDepthInsights}
      canExport={can(role, "insights:export")}
      data={data}
    />
  );
}
