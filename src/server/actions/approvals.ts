"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { memberships, postNotes } from "@/db/schema";
import { isSupabaseConfigured } from "@/lib/env";
import { postNoteSchema, reviewApprovalSchema } from "@/lib/validation/collaborate";
import {
  approvePostSubmission,
  requestChangesOnSubmission,
} from "@/server/core/approvals";
import { assertCan } from "@/server/core/permissions";
import { getCurrentUser } from "@/server/core/session";

async function requireMemberRole(workspaceId: string, userId: string) {
  const db = getDb();
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return m?.role ?? null;
}

export async function reviewApprovalAction(rawInput: unknown): Promise<{
  ok: boolean;
  error?: string;
  demoMode?: boolean;
}> {
  const parsed = reviewApprovalSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid approval review input",
    };
  }

  if (!isSupabaseConfigured()) {
    return { ok: true, demoMode: true };
  }

  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in required" };

  const role = await requireMemberRole(parsed.data.workspaceId, user.id);
  try {
    assertCan(role, "post:approve");

    if (parsed.data.decision === "approved") {
      await approvePostSubmission({
        workspaceId: parsed.data.workspaceId,
        workspaceSlug: parsed.data.workspaceSlug,
        approvalId: parsed.data.approvalId,
        reviewerId: user.id,
        feedbackNote: parsed.data.feedbackNote,
      });
    } else {
      await requestChangesOnSubmission({
        workspaceId: parsed.data.workspaceId,
        workspaceSlug: parsed.data.workspaceSlug,
        approvalId: parsed.data.approvalId,
        reviewerId: user.id,
        feedbackNote: parsed.data.feedbackNote ?? "Changes requested",
      });
    }

    revalidatePath(`/${parsed.data.workspaceSlug}/approvals`);
    revalidatePath(`/${parsed.data.workspaceSlug}/calendar`);
    revalidatePath(`/${parsed.data.workspaceSlug}/queue`);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not process approval",
    };
  }
}

export async function addPostNoteAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) return;

  const user = await getCurrentUser();
  if (!user) return;

  const parsed = postNoteSchema.safeParse({
    workspaceId: formData.get("workspaceId"),
    workspaceSlug: slug,
    postId: formData.get("postId"),
    body: formData.get("body"),
  });
  if (!parsed.success) return;

  const role = await requireMemberRole(parsed.data.workspaceId, user.id);
  assertCan(role, "post:create_draft");

  const db = getDb();
  await db.insert(postNotes).values({
    workspaceId: parsed.data.workspaceId,
    postId: parsed.data.postId,
    authorId: user.id,
    body: parsed.data.body,
  });

  revalidatePath(`/${slug}/approvals`);
}
