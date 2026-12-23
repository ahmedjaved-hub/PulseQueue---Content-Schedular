import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { jobs } from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import { timingSafeSecretEquals } from "@/server/crypto/webhook-verify";
import { completeJob, failOrRetryJob } from "@/server/jobs/queue";
import { getJobHandler, PermanentJobError } from "@/server/jobs/handlers";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  jobId: z.number().int().positive(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ type: string }> }
) {
  const env = getServerEnv();
  const providedSecret = request.headers.get("x-cron-secret");

  if (!timingSafeSecretEquals(providedSecret, env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { type } = await context.params;
  const parsedBody = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsedBody.success) {
    return NextResponse.json({ error: "Invalid job payload" }, { status: 400 });
  }

  const db = getDb();
  const [job] = await db
    .select()
    .from(jobs)
    .where(eq(jobs.id, parsedBody.data.jobId))
    .limit(1);

  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  if (job.status !== "running") {
    return NextResponse.json({ skipped: true, status: job.status });
  }

  const handler = getJobHandler(type);
  if (!handler) {
    await failOrRetryJob({
      jobId: job.id,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      errorMessage: `No job handler registered for type "${type}"`,
      permanent: true,
    });
    return NextResponse.json({ error: `Unknown job type: ${type}` }, { status: 422 });
  }

  try {
    await handler({
      jobId: job.id,
      workspaceId: job.workspaceId,
      type: job.type,
      platform: job.platform,
      payload: job.payload,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
    });
    await completeJob(job.id);
    return NextResponse.json({ ok: true, jobId: job.id, status: "completed" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown job execution error";
    const outcome = await failOrRetryJob({
      jobId: job.id,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      errorMessage: message,
      permanent: err instanceof PermanentJobError,
    });

    return NextResponse.json(
      {
        ok: false,
        jobId: job.id,
        status: outcome.finalStatus,
        nextRunAt: outcome.nextRunAt?.toISOString() ?? null,
        error: message,
      },
      { status: 500 }
    );
  }
}
