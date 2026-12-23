import { SettingsTabs } from "@/components/layout/settings-tabs";
import { IntegrationsPanel } from "@/components/settings/integrations-panel";
import { isSupabaseConfigured } from "@/lib/env";
import { getWorkspaceIntegrationsBundle } from "@/server/core/integrations-queries";
import { can } from "@/server/core/permissions";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export const metadata = { title: "Integrations & n8n API" };

export default async function IntegrationsSettingsPage(props: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await props.params;
  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const ctx =
    configured && user ? await getWorkspaceContextBySlug(workspaceSlug, user.id) : null;

  const workspaceId = ctx?.workspace.id ?? "00000000-0000-0000-0000-000000000000";
  const role = ctx?.role ?? "owner";
  const bundle = await getWorkspaceIntegrationsBundle(workspaceId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Integrations &amp; n8n Automation</h1>
        <p className="text-sm text-zinc-500">
          Connect self-hosted n8n or n8n Cloud using workspace API keys, signed webhooks, and the included <code>n8n-nodes-scheduler</code> package.
        </p>
      </div>

      <SettingsTabs workspaceSlug={workspaceSlug} active="integrations" />

      <IntegrationsPanel
        workspaceId={workspaceId}
        workspaceSlug={workspaceSlug}
        canManage={can(role, "api_key:manage")}
        apiKeys={bundle.apiKeys}
        webhooks={bundle.webhooks}
        deliveries={bundle.deliveries}
      />
    </div>
  );
}
