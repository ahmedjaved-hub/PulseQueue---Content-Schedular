import { NextResponse, type NextRequest } from "next/server";
import { getServerEnv } from "@/lib/env";
import { timingSafeSecretEquals } from "@/server/crypto/webhook-verify";
import {
  claimDueJobs,
  dispatchClaimedJobs,
  recordTickHeartbeat,
} from "@/server/jobs/queue";
import { scanAndScheduleExpiringTokens } from "@/server/core/token-refresh";
import { scanAndEnqueueDueCommentPolls } from "@/server/core/inbox";
import { scanAndScheduleDailyR2Cleanup } from "@/server/core/media-cleanup";

export const dynamic = "force-dynamic";

async function handleTick(request: NextRequest) {
  const env = getServerEnv();
  const providedSecret =
    request.headers.get("x-cron-secret") ??
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    null;

  if (!timingSafeSecretEquals(providedSecret, env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await Promise.allSettled([
    scanAndScheduleExpiringTokens(),
    scanAndEnqueueDueCommentPolls(),
    scanAndScheduleDailyR2Cleanup(),
  ]);
  const claimed = await claimDueJobs(50);
  await recordTickHeartbeat(claimed.length);
  const dispatchResult = await dispatchClaimedJobs(claimed);

  return NextResponse.json({
    ok: true,
    claimed: claimed.length,
    dispatched: dispatchResult.dispatched,
    dispatchMode: dispatchResult.mode,
    timestamp: new Date().toISOString(),
  });
}

export async function POST(request: NextRequest) {
  return handleTick(request);
}

export async function GET(request: NextRequest) {
  return handleTick(request);
}
