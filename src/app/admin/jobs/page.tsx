import Link from "next/link";
import { Activity, Play, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  enqueueDiagnosticPingAction,
  retryJobAction,
  triggerManualTickAction,
} from "@/server/actions/admin-jobs";
import { getQueueDiagnostics } from "@/server/jobs/queue";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin Queue Monitor" };

export default async function AdminJobsPage() {
  let diagnostics: Awaited<ReturnType<typeof getQueueDiagnostics>> | null = null;
  let dbError: string | null = null;

  try {
    diagnostics = await getQueueDiagnostics();
  } catch (err) {
    dbError =
      err instanceof Error
        ? err.message
        : "Database connection unavailable. Start local Supabase (`npx supabase start`) or set DATABASE_URL.";
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-sky-500" />
            <h1 className="text-2xl font-bold tracking-tight">Serverless Job Queue Monitor</h1>
          </div>
          <p className="text-sm text-zinc-500">
            Inspect <code>pg_cron</code> tick heartbeat, claimed leases, and failed job retries.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link href="/app">
            <Button variant="outline" size="sm">
              Back to App
            </Button>
          </Link>
          <form action={enqueueDiagnosticPingAction}>
            <Button type="submit" variant="outline" size="sm" disabled={Boolean(dbError)}>
              Enqueue Ping Job
            </Button>
          </form>
          <form action={triggerManualTickAction}>
            <Button type="submit" variant="primary" size="sm" disabled={Boolean(dbError)}>
              <Play className="h-3.5 w-3.5" />
              Run Tick Now
            </Button>
          </form>
        </div>
      </div>

      {dbError ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-red-600 dark:text-red-400">Database Not Connected Yet</CardTitle>
            <CardDescription>
              Run <code>npx supabase start</code> or point <code>DATABASE_URL</code> to your Supabase Postgres pooler to inspect live jobs. ({dbError})
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card>
              <CardHeader className="p-4">
                <CardDescription>Last Tick</CardDescription>
                <CardTitle className="text-sm">
                  {diagnostics?.heartbeat?.lastTickAt
                    ? new Date(diagnostics.heartbeat.lastTickAt).toLocaleTimeString()
                    : "Never"}
                </CardTitle>
              </CardHeader>
            </Card>
            {(["pending", "running", "completed", "failed"] as const).map((status) => {
              const found = diagnostics?.counts.find((c) => c.status === status)?.count ?? 0;
              return (
                <Card key={status}>
                  <CardHeader className="p-4">
                    <CardDescription className="capitalize">{status}</CardDescription>
                    <CardTitle className="text-2xl">{found}</CardTitle>
                  </CardHeader>
                </Card>
              );
            })}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Recent Jobs</CardTitle>
              <CardDescription>
                Claimed via <code>FOR UPDATE SKIP LOCKED</code> with automatic expired-lease recovery.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!diagnostics || diagnostics.recentJobs.length === 0 ? (
                <p className="text-sm text-zinc-500">
                  No jobs queued yet. Click &ldquo;Enqueue Ping Job&rdquo; then &ldquo;Run Tick Now&rdquo; to test end-to-end dispatch.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
                      <tr>
                        <th className="py-2 pr-4">ID</th>
                        <th className="py-2 pr-4">Type</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4">Attempts</th>
                        <th className="py-2 pr-4">Run At</th>
                        <th className="py-2 pr-4">Last Error</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                      {diagnostics.recentJobs.map((job) => (
                        <tr key={job.id}>
                          <td className="py-2.5 pr-4 font-mono text-xs">#{job.id}</td>
                          <td className="py-2.5 pr-4 font-medium">{job.type}</td>
                          <td className="py-2.5 pr-4">
                            <Badge
                              variant={
                                job.status === "completed"
                                  ? "success"
                                  : job.status === "failed"
                                    ? "danger"
                                    : job.status === "running"
                                      ? "info"
                                      : "warning"
                              }
                            >
                              {job.status}
                            </Badge>
                          </td>
                          <td className="py-2.5 pr-4 text-xs">
                            {job.attempts}/{job.maxAttempts}
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-zinc-500">
                            {new Date(job.runAt).toLocaleString()}
                          </td>
                          <td className="max-w-xs truncate py-2.5 pr-4 text-xs text-red-500">
                            {job.lastError ?? "—"}
                          </td>
                          <td className="py-2.5 text-right">
                            {job.status === "failed" ? (
                              <form action={retryJobAction} className="inline">
                                <input type="hidden" name="jobId" value={job.id} />
                                <Button type="submit" variant="outline" size="sm">
                                  <RefreshCw className="h-3 w-3" />
                                  Retry
                                </Button>
                              </form>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
