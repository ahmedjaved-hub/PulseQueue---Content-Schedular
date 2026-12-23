import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { jobs, systemHeartbeat, type JobStatus } from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import { computeNextRetryDate, JOB_LEASE_SECONDS } from "./backoff";

export interface ClaimedJobRow {
  id: number;
  workspace_id: string | null;
  type: string;
  platform: string | null;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
}

export async function enqueueJob(input: {
  workspaceId?: string | null;
  type: string;
  platform?: string | null;
  payload?: Record<string, unknown>;
  runAt?: Date;
  maxAttempts?: number;
  dedupeKey?: string | null;
}) {
  const db = getDb();
  const [inserted] = await db
    .insert(jobs)
    .values({
      workspaceId: input.workspaceId ?? null,
      type: input.type,
      platform: input.platform ?? null,
      payload: input.payload ?? {},
      runAt: input.runAt ?? new Date(),
      maxAttempts: input.maxAttempts ?? 5,
      dedupeKey: input.dedupeKey ?? null,
      status: "pending",
    })
    .onConflictDoNothing()
    .returning();

  return inserted ?? null;
}

/**
 * Atomically reclaims expired running leases AND claims up to `limit` due pending jobs
 * using Postgres `FOR UPDATE SKIP LOCKED`.
 */
export async function claimDueJobs(limit = 50): Promise<ClaimedJobRow[]> {
  const db = getDb();

  const claimed = await db.execute(sql`
    with candidates as (
      select id
      from public.jobs
      where
        (status = 'pending' and run_at <= now())
        or (status = 'running' and locked_until is not null and locked_until <= now())
      order by run_at asc
      limit ${limit}
      for update skip locked
    )
    update public.jobs j
    set
      status = 'running',
      attempts = j.attempts + 1,
      locked_until = now() + (${JOB_LEASE_SECONDS} * interval '1 second'),
      updated_at = now()
    from candidates c
    where j.id = c.id
    returning
      j.id,
      j.workspace_id,
      j.type,
      j.platform,
      j.payload,
      j.attempts,
      j.max_attempts;
  `);

  return claimed as unknown as ClaimedJobRow[];
}

export async function recordTickHeartbeat(claimedCount: number): Promise<void> {
  const db = getDb();
  await db
    .insert(systemHeartbeat)
    .values({
      id: "primary",
      lastTickAt: new Date(),
      lastTickJobsClaimed: claimedCount,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: systemHeartbeat.id,
      set: {
        lastTickAt: new Date(),
        lastTickJobsClaimed: claimedCount,
        updatedAt: new Date(),
      },
    });
}

/**
 * Dispatches claimed jobs via Supabase `pg_net` asynchronous background worker when installed
 * (preventing Vercel serverless Lambda freeze on un-awaited fetch), falling back cleanly
 * to parallel local HTTP fetches during local development.
 */
export async function dispatchClaimedJobs(claimed: ClaimedJobRow[]): Promise<{
  mode: "pg_net" | "http";
  dispatched: number;
}> {
  if (claimed.length === 0) {
    return { mode: "http", dispatched: 0 };
  }

  const env = getServerEnv();
  const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const db = getDb();

  if (env.NODE_ENV === "production") {
    try {
      for (const job of claimed) {
        const targetUrl = `${baseUrl}/api/jobs/${encodeURIComponent(job.type)}`;
        const bodyJson = JSON.stringify({ jobId: job.id });
        const headersJson = JSON.stringify({
          "content-type": "application/json",
          "x-cron-secret": env.CRON_SECRET,
        });
        await db.execute(sql`
          select net.http_post(
            url := ${targetUrl},
            body := ${bodyJson}::jsonb,
            headers := ${headersJson}::jsonb
          );
        `);
      }
      return { mode: "pg_net", dispatched: claimed.length };
    } catch {
      // Fallback to direct HTTP fan-out if pg_net extension is not enabled yet
    }
  }

  await Promise.allSettled(
    claimed.map((job) =>
      fetch(`${baseUrl}/api/jobs/${encodeURIComponent(job.type)}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-cron-secret": env.CRON_SECRET,
        },
        body: JSON.stringify({ jobId: job.id }),
      })
    )
  );

  return { mode: "http", dispatched: claimed.length };
}

export async function completeJob(jobId: number): Promise<void> {
  const db = getDb();
  await db
    .update(jobs)
    .set({
      status: "completed",
      lockedUntil: null,
      completedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(jobs.id, jobId));
}

export async function failOrRetryJob(params: {
  jobId: number;
  attempts: number;
  maxAttempts: number;
  errorMessage: string;
  permanent?: boolean;
}): Promise<{ finalStatus: JobStatus; nextRunAt: Date | null }> {
  const db = getDb();
  const exhausted = params.permanent || params.attempts >= params.maxAttempts;

  if (exhausted) {
    await db
      .update(jobs)
      .set({
        status: "failed",
        lockedUntil: null,
        lastError: params.errorMessage.slice(0, 2000),
        updatedAt: new Date(),
      })
      .where(eq(jobs.id, params.jobId));

    return { finalStatus: "failed", nextRunAt: null };
  }

  const nextRunAt = computeNextRetryDate(params.attempts);
  await db
    .update(jobs)
    .set({
      status: "pending",
      runAt: nextRunAt,
      lockedUntil: null,
      lastError: params.errorMessage.slice(0, 2000),
      updatedAt: new Date(),
    })
    .where(eq(jobs.id, params.jobId));

  return { finalStatus: "pending", nextRunAt };
}

export async function retryFailedJob(jobId: number): Promise<void> {
  const db = getDb();
  await db
    .update(jobs)
    .set({
      status: "pending",
      attempts: 0,
      runAt: new Date(),
      lockedUntil: null,
      lastError: null,
      updatedAt: new Date(),
    })
    .where(eq(jobs.id, jobId));
}

export async function getQueueDiagnostics() {
  const db = getDb();
  const [heartbeatRows, recentJobs, statusCounts] = await Promise.all([
    db.select().from(systemHeartbeat).where(eq(systemHeartbeat.id, "primary")).limit(1),
    db.select().from(jobs).orderBy(desc(jobs.createdAt)).limit(40),
    db.execute(sql`
      select status, count(*)::int as count
      from public.jobs
      group by status
    `),
  ]);

  return {
    heartbeat: heartbeatRows[0] ?? null,
    recentJobs,
    counts: statusCounts as unknown as Array<{ status: JobStatus; count: number }>,
  };
}
