import { Check, CreditCard, ExternalLink, Youtube } from "lucide-react";
import { SettingsTabs } from "@/components/layout/settings-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/env";
import {
  openStripePortalAction,
  startSubscriptionCheckoutAction,
} from "@/server/actions/billing";
import { can } from "@/server/core/permissions";
import { PLAN_ENTITLEMENTS } from "@/server/core/plans";
import { getWorkspaceBillingAndUsageSummary } from "@/server/core/publishing-queries";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export const metadata = { title: "Billing & Usage" };

function UsageBar({
  label,
  used,
  limit,
  unitLabel = "",
}: {
  label: string;
  used: number;
  limit: number | null;
  unitLabel?: string;
}) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 18;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-zinc-700 dark:text-zinc-300">{label}</span>
        <span className="text-zinc-500">
          {used.toLocaleString()} / {limit === null ? "Unlimited" : limit.toLocaleString()}{" "}
          {unitLabel}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
        <div
          className={`h-full rounded-full transition-all ${
            limit && used >= limit ? "bg-amber-500" : "bg-sky-500"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default async function BillingSettingsPage(props: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<{ upgraded?: string; error?: string }>;
}) {
  const [{ workspaceSlug }, { upgraded, error }] = await Promise.all([
    props.params,
    props.searchParams,
  ]);

  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const ctx =
    configured && user ? await getWorkspaceContextBySlug(workspaceSlug, user.id) : null;

  const workspaceId = ctx?.workspace.id ?? "00000000-0000-0000-0000-000000000000";
  const role = ctx?.role ?? "owner";
  const canManageBilling = can(role, "workspace:billing");
  const summary = await getWorkspaceBillingAndUsageSummary(workspaceId);
  const currentEntitlement = PLAN_ENTITLEMENTS[summary.plan];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Billing & Plan Usage</h1>
          <p className="text-sm text-zinc-500">
            Monitor workspace quotas, YouTube daily upload units, and manage your Stripe subscription.
          </p>
        </div>
        <Badge variant="info" className="uppercase">
          {currentEntitlement.label} (${currentEntitlement.monthlyPriceUsd}/mo)
        </Badge>
      </div>

      <SettingsTabs workspaceSlug={workspaceSlug} active="billing" />

      {upgraded ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
          Subscription activated! Your new plan limits are live.
        </div>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Workspace Usage Meters</CardTitle>
            <CardDescription>
              Real-time resource usage against your {currentEntitlement.label} entitlements.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <UsageBar
              label="Connected Social Channels"
              used={summary.channelsUsed}
              limit={summary.channelsLimit}
            />
            <UsageBar
              label="Active Queued / Scheduled Posts"
              used={summary.scheduledPostsUsed}
              limit={summary.scheduledPostsLimit}
            />
            <UsageBar
              label="Team Seats"
              used={summary.membersUsed}
              limit={summary.membersLimit}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Youtube className="h-4 w-4 text-red-500" />
              YouTube Shorts Daily API Quota
            </CardTitle>
            <CardDescription>
              Each YouTube resumable upload costs ~1,600 Google API units (resets daily at midnight PT).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <UsageBar
              label="Daily Upload Units Used"
              used={summary.youtubeUnitsUsedToday}
              limit={summary.youtubeUnitsDailyLimit}
              unitLabel="units"
            />
            <p className="text-xs text-zinc-500">
              Remaining today:{" "}
              <strong className="text-zinc-900 dark:text-zinc-100">
                ~{summary.youtubeUploadsRemainingToday} YouTube Shorts upload(s)
              </strong>
              . Submit Google&apos;s free YouTube Data API v3 quota extension form to raise `YOUTUBE_DAILY_QUOTA_UNITS`.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Subscription Management / Plan Cards */}
      {summary.hasStripeCustomer ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Active Stripe Subscription</CardTitle>
            <CardDescription>
              Status: <strong className="capitalize">{summary.subscriptionStatus}</strong>
              {summary.currentPeriodEndIso
                ? ` · Renews ${new Date(summary.currentPeriodEndIso).toLocaleDateString()}`
                : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={openStripePortalAction}>
              <input type="hidden" name="workspaceId" value={workspaceId} />
              <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
              <Button type="submit" variant="outline" disabled={!canManageBilling}>
                <CreditCard className="h-4 w-4" />
                Open Stripe Customer Portal
                <ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        {(["pro", "team"] as const).map((tierKey) => {
          const ent = PLAN_ENTITLEMENTS[tierKey];
          const isCurrent = summary.plan === tierKey;
          return (
            <Card key={tierKey} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{ent.label}</CardTitle>
                  <span className="text-xl font-bold">${ent.monthlyPriceUsd}/mo</span>
                </div>
                <CardDescription>
                  Up to {ent.maxChannels} social channels · {ent.maxMembers} team seats · Unlimited scheduled posts
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ul className="space-y-2 text-xs text-zinc-600 dark:text-zinc-300">
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    Facebook, Instagram, Threads, LinkedIn &amp; YouTube Shorts
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    Full Insights analytics + CSV export + n8n webhooks
                  </li>
                </ul>

                <form action={startSubscriptionCheckoutAction}>
                  <input type="hidden" name="workspaceId" value={workspaceId} />
                  <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                  <input type="hidden" name="targetPlan" value={tierKey} />
                  <Button
                    type="submit"
                    variant={isCurrent ? "outline" : "primary"}
                    className="w-full"
                    disabled={isCurrent || !canManageBilling}
                  >
                    {isCurrent ? "Current Plan" : `Upgrade to ${ent.label}`}
                  </Button>
                </form>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
