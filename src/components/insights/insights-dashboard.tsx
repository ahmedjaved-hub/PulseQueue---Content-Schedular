"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { BarChart3, Download, Eye, Heart, Lock, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  PLATFORM_CAPABILITIES,
  type SocialPlatform,
} from "@/lib/validation/platforms";
import type { InsightsDashboardDTO } from "@/server/core/inbox-insights-queries";

const CHANNEL_TABS: Array<{ id: SocialPlatform | "all"; label: string }> = [
  { id: "all", label: "All Channels" },
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
  { id: "threads", label: "Threads" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "youtube", label: "YouTube Shorts" },
];

export function InsightsDashboard({
  workspaceSlug,
  activePlatform,
  inDepthUnlocked,
  canExport,
  data,
}: {
  workspaceSlug: string;
  activePlatform: SocialPlatform | "all";
  inDepthUnlocked: boolean;
  canExport: boolean;
  data: InsightsDashboardDTO;
}) {
  const router = useRouter();
  const maxTrendImpressions = Math.max(
    1,
    ...data.monthlyTrends.map((m) => m.impressions)
  );

  return (
    <div className="space-y-6">
      {/* Header + CSV Export */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Performance Insights</h1>
          <p className="text-sm text-zinc-500">
            Automated +1h, +24h, +7d, and +30d snapshots powered by compact PostgreSQL materialized views.
          </p>
        </div>

        {canExport ? (
          <a
            href={`/api/insights/export?workspace=${encodeURIComponent(workspaceSlug)}`}
            download
          >
            <Button type="button" variant="outline" size="sm">
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </a>
        ) : null}
      </div>

      {/* Per-Channel Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 pb-2 dark:border-zinc-800">
        {CHANNEL_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() =>
              router.push(
                tab.id === "all"
                  ? `/${workspaceSlug}/insights`
                  : `/${workspaceSlug}/insights?platform=${tab.id}`
              )
            }
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              activePlatform === tab.id
                ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* KPI Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="p-4">
            <CardDescription className="flex items-center gap-1.5">
              <Eye className="h-3.5 w-3.5 text-sky-500" />
              Total Impressions
            </CardDescription>
            <CardTitle className="text-2xl">
              {data.totalImpressions.toLocaleString()}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="p-4">
            <CardDescription className="flex items-center gap-1.5">
              <Heart className="h-3.5 w-3.5 text-pink-500" />
              Total Engagements
            </CardDescription>
            <CardTitle className="text-2xl">
              {data.totalEngagements.toLocaleString()}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="p-4">
            <CardDescription className="flex items-center gap-1.5">
              <BarChart3 className="h-3.5 w-3.5 text-emerald-500" />
              Avg. Engagement Rate
            </CardDescription>
            <CardTitle className="text-2xl">{data.engagementRatePct}%</CardTitle>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="p-4">
            <CardDescription className="flex items-center gap-1.5">
              <Send className="h-3.5 w-3.5 text-violet-500" />
              Tracked Posts
            </CardDescription>
            <CardTitle className="text-2xl">{data.postsPublished}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Monthly Trend Chart (Zero-Bloat Interactive Bar Visualization) */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base">Monthly Impressions &amp; Engagement Trend</CardTitle>
              <CardDescription>
                Aggregated from <code>daily_channel_stats</code> and nightly refreshed <code>mv_monthly_trends</code>.
              </CardDescription>
            </div>
            {!inDepthUnlocked ? (
              <Link href={`/${workspaceSlug}/settings/billing`}>
                <Badge variant="warning" className="cursor-pointer gap-1">
                  <Lock className="h-3 w-3" /> Upgrade to Pro for 12-Month Breakdown
                </Badge>
              </Link>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {data.monthlyTrends.length === 0 ? (
            <p className="py-8 text-center text-xs text-zinc-500">
              Publish your first post to begin collecting automated +1h / +24h / +7d / +30d snapshots.
            </p>
          ) : (
            <div className="grid h-56 grid-cols-6 items-end gap-4 pt-6">
              {data.monthlyTrends.map((m) => {
                const heightPct = Math.max(
                  8,
                  Math.round((m.impressions / maxTrendImpressions) * 100)
                );
                const engHeightPct = Math.max(
                  4,
                  Math.round((m.engagements / maxTrendImpressions) * 100)
                );

                return (
                  <div
                    key={m.monthLabel}
                    className="group flex h-full flex-col items-center justify-end gap-2"
                  >
                    <div className="text-[10px] font-medium text-zinc-500 opacity-0 transition-opacity group-hover:opacity-100">
                      {m.impressions.toLocaleString()}
                    </div>
                    <div className="relative flex h-40 w-full max-w-14 items-end justify-center gap-1">
                      <div
                        className="w-1/2 rounded-t-md bg-sky-500/85 transition-all group-hover:bg-sky-500"
                        style={{ height: `${heightPct}%` }}
                        title={`Impressions: ${m.impressions.toLocaleString()}`}
                      />
                      <div
                        className="w-1/2 rounded-t-md bg-emerald-500/85 transition-all group-hover:bg-emerald-500"
                        style={{ height: `${engHeightPct}%` }}
                        title={`Engagements: ${m.engagements.toLocaleString()}`}
                      />
                    </div>
                    <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      {m.monthLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Top Performing Posts Leaderboard */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Top Performing Posts</CardTitle>
          <CardDescription>Ranked by total engagements across likes, comments, shares, and saves.</CardDescription>
        </CardHeader>
        <CardContent>
          {data.topPosts.length === 0 ? (
            <p className="text-xs text-zinc-500">No published post snapshots recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="py-2 pr-4">Channel</th>
                    <th className="py-2 pr-4">Post</th>
                    <th className="py-2 pr-4 text-right">Impressions</th>
                    <th className="py-2 pr-4 text-right">Likes</th>
                    <th className="py-2 pr-4 text-right">Comments</th>
                    <th className="py-2 text-right">Total Eng.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {data.topPosts.map((post) => {
                    const cap = PLATFORM_CAPABILITIES[post.platform];
                    return (
                      <tr key={post.variantId}>
                        <td className="py-3 pr-4">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] ${cap.badgeClass}`}>
                            {post.channelName}
                          </span>
                        </td>
                        <td className="max-w-sm truncate py-3 pr-4 text-xs text-zinc-700 dark:text-zinc-300">
                          {post.body}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono text-xs">
                          {post.impressions.toLocaleString()}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono text-xs">
                          {post.likes.toLocaleString()}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono text-xs">
                          {post.comments.toLocaleString()}
                        </td>
                        <td className="py-3 text-right font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          {post.totalEngagements.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
