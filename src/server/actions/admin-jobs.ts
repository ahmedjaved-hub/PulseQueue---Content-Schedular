"use server";

import { revalidatePath } from "next/cache";
import {
  claimDueJobs,
  dispatchClaimedJobs,
  enqueueJob,
  recordTickHeartbeat,
  retryFailedJob,
} from "@/server/jobs/queue";

export async function enqueueDiagnosticPingAction() {
  await enqueueJob({
    type: "system.ping",
    payload: { requestedAt: new Date().toISOString() },
  });
  revalidatePath("/admin/jobs");
}

export async function triggerManualTickAction() {
  const claimed = await claimDueJobs(50);
  await recordTickHeartbeat(claimed.length);
  await dispatchClaimedJobs(claimed);
  revalidatePath("/admin/jobs");
}

export async function retryJobAction(formData: FormData) {
  const id = Number(formData.get("jobId"));
  if (Number.isInteger(id) && id > 0) {
    await retryFailedJob(id);
  }
  revalidatePath("/admin/jobs");
}
