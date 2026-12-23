"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { inboxItems, memberships, savedReplies } from "@/db/schema";
import { isSupabaseConfigured } from "@/lib/env";
import { assertCan } from "@/server/core/permissions";
import { getCurrentUser } from "@/server/core/session";
import { claimDueJobs, dispatchClaimedJobs, enqueueJob } from "@/server/jobs/queue";

async function requireMemberRole(workspaceId: string, userId: string) {
  const db = getDb();
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return m?.role ?? null;
}

const replySchema = z.object({
  workspaceId: z.string().uuid(),
  workspaceSlug: z.string().min(2).max(48),
  rootItemId: z.string().uuid(),
  replyText: z.string().trim().min(1, "Reply cannot be empty").max(2000),
});

export async function sendInboxReplyAction(rawInput: unknown): Promise<{
  ok: boolean;
  demoMode?: boolean;
  error?: string;
}> {
  const parsed = replySchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid reply" };
  }

  if (!isSupabaseConfigured()) {
    return { ok: true, demoMode: true };
  }

  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in required" };

  const role = await requireMemberRole(parsed.data.workspaceId, user.id);
  try {
    assertCan(role, "inbox:reply");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Forbidden" };
  }

  await enqueueJob({
    workspaceId: parsed.data.workspaceId,
    type: "inbox.reply",
    payload: {
      inboxItemId: parsed.data.rootItemId,
      replyText: parsed.data.replyText,
      authorName: user.fullName || user.email,
    },
  });

  // Trigger immediate execution so interactive replies go out in seconds
  const claimed = await claimDueJobs(5);
  await dispatchClaimedJobs(claimed);

  revalidatePath(`/${parsed.data.workspaceSlug}/inbox`);
  return { ok: true };
}

export async function updateInboxThreadMetaAction(params: {
  workspaceId: string;
  workspaceSlug: string;
  rootItemId: string;
  status?: "open" | "replied" | "done";
  assigneeId?: string | null;
}): Promise<{ ok: boolean }> {
  if (!isSupabaseConfigured()) return { ok: true };

  const user = await getCurrentUser();
  if (!user) return { ok: false };

  const role = await requireMemberRole(params.workspaceId, user.id);
  assertCan(role, "inbox:reply");

  const db = getDb();
  await db
    .update(inboxItems)
    .set({
      ...(params.status ? { status: params.status } : {}),
      ...(params.assigneeId !== undefined ? { assigneeId: params.assigneeId } : {}),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(inboxItems.id, params.rootItemId),
        eq(inboxItems.workspaceId, params.workspaceId)
      )
    );

  revalidatePath(`/${params.workspaceSlug}/inbox`);
  return { ok: true };
}

export async function createSavedReplyAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) return;

  const user = await getCurrentUser();
  if (!user) return;

  const workspaceId = String(formData.get("workspaceId") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  if (!title || !body) return;

  const role = await requireMemberRole(workspaceId, user.id);
  assertCan(role, "inbox:reply");

  const db = getDb();
  await db.insert(savedReplies).values({
    workspaceId,
    title: title.slice(0, 80),
    body: body.slice(0, 2000),
    createdBy: user.id,
  });

  revalidatePath(`/${slug}/inbox`);
}
