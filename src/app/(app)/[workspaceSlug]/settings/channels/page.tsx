import Link from "next/link";
import { Link2, RefreshCw, Trash2 } from "lucide-react";
import { SettingsTabs } from "@/components/layout/settings-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/env";
import { PLATFORM_CAPABILITIES } from "@/lib/validation/platforms";
import {
  connectSandboxChannelAction,
  disconnectChannelAction,
} from "@/server/actions/channels";
import { getWorkspaceChannels } from "@/server/core/publishing-queries";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export const metadata = { title: "Connected Channels" };

const OAUTH_PROVIDERS = [
  {
    platform: "facebook" as const,
    title: "Facebook Pages & Instagram",
    description:
      "One Meta OAuth login discovers managed Facebook Pages and linked Instagram Business/Creator accounts.",
    cta: "Connect Meta Accounts",
  },
  {
    platform: "threads" as const,
    title: "Threads",
    description:
      "Publish text, image, video, and 20-item carousel Threads with 60-day auto-refreshed tokens.",
    cta: "Connect Threads",
  },
  {
    platform: "linkedin" as const,
    title: "LinkedIn Profile & Pages",
    description:
      "Publish posts, multi-image galleries, and native videos to your personal profile or company pages.",
    cta: "Connect LinkedIn",
  },
  {
    platform: "youtube" as const,
    title: "YouTube Shorts",
    description:
      "Chunked 8 MB resumable video uploads straight from Backblaze B2 with automatic daily quota protection.",
    cta: "Connect YouTube",
  },
];

export default async function ChannelsSettingsPage(props: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const [{ workspaceSlug }, { notice, error }] = await Promise.all([
    props.params,
    props.searchParams,
  ]);

  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const ctx =
    configured && user ? await getWorkspaceContextBySlug(workspaceSlug, user.id) : null;

  const workspaceId = ctx?.workspace.id ?? "00000000-0000-0000-0000-000000000000";
  const timezone = ctx?.workspace.timezone ?? "Asia/Karachi";
  const channels = await getWorkspaceChannels(workspaceId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Connected Channels</h1>
        <p className="text-sm text-zinc-500">
          Connect all 5 social platforms or add a Sandbox channel for offline testing. Tokens auto-refresh 7 days before expiry.
        </p>
      </div>

      <SettingsTabs workspaceSlug={workspaceSlug} active="channels" />

      {notice ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {OAUTH_PROVIDERS.map((provider) => (
          <Card key={provider.platform} className="flex flex-col justify-between">
            <CardHeader>
              <CardTitle className="text-base">{provider.title}</CardTitle>
              <CardDescription>{provider.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <Link
                href={`/api/oauth/${provider.platform}/start?workspace=${encodeURIComponent(
                  workspaceSlug
                )}`}
              >
                <Button variant="primary" size="sm" className="w-full">
                  <Link2 className="h-3.5 w-3.5" />
                  {provider.cta}
                </Button>
              </Link>
            </CardContent>
          </Card>
        ))}

        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle className="text-base">Sandbox Test Channel</CardTitle>
            <CardDescription>
              Test full scheduling, retries, and container status polling offline without burning live API quotas.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={connectSandboxChannelAction}>
              <input type="hidden" name="workspaceId" value={workspaceId} />
              <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
              <input type="hidden" name="timezone" value={timezone} />
              <Button type="submit" variant="outline" size="sm" className="w-full">
                + Add Sandbox Channel
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Active Workspace Channels ({channels.length})</CardTitle>
          <CardDescription>
            OAuth tokens are encrypted with versioned AES-256-GCM in <code>channel_credentials</code> and physically isolated from browser clients.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {channels.length === 0 ? (
            <p className="text-sm text-zinc-500">No channels connected yet.</p>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {channels.map((ch) => {
                const cap = PLATFORM_CAPABILITIES[ch.platform];
                const oauthPlatform = ch.platform === "instagram" ? "facebook" : ch.platform;
                return (
                  <div
                    key={ch.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold text-white"
                        style={{ backgroundColor: cap.accentColor }}
                      >
                        {ch.displayName.slice(0, 2).toUpperCase()}
                      </span>
                      <div>
                        <div className="flex items-center gap-2 font-medium">
                          {ch.displayName}
                          <span className={`rounded-full px-2 py-0.5 text-[11px] ${cap.badgeClass}`}>
                            {cap.label}
                          </span>
                        </div>
                        <div className="text-xs text-zinc-500">
                          {ch.handle ?? ch.platform} · Timezone: {ch.timezone}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Badge
                        variant={
                          ch.status === "active"
                            ? "success"
                            : ch.status === "reconnect_required"
                              ? "danger"
                              : "warning"
                        }
                      >
                        {ch.status.replace("_", " ")}
                      </Badge>

                      {ch.status === "reconnect_required" && ch.platform !== "sandbox" ? (
                        <Link
                          href={`/api/oauth/${oauthPlatform}/start?workspace=${encodeURIComponent(
                            workspaceSlug
                          )}`}
                        >
                          <Button variant="outline" size="sm">
                            <RefreshCw className="h-3.5 w-3.5" />
                            Reconnect
                          </Button>
                        </Link>
                      ) : null}

                      <form action={disconnectChannelAction}>
                        <input type="hidden" name="workspaceId" value={workspaceId} />
                        <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                        <input type="hidden" name="channelId" value={ch.id} />
                        <Button type="submit" variant="ghost" size="sm">
                          <Trash2 className="h-4 w-4 text-red-500" />
                        </Button>
                      </form>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
