"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { memberships } from "@/db/schema";
import { isSupabaseConfigured } from "@/lib/env";
import {
  rescheduleVariantSchema,
  savePostInputSchema,
} from "@/lib/validation/posts";
import { assertCan } from "@/server/core/permissions";
import {
  reschedulePostVariant,
  retryFailedVariant,
  saveAndSchedulePost,
} from "@/server/core/publishing";
import { getCurrentUser } from "@/server/core/session";

export async function savePostAction(rawInput: unknown): Promise<{
  ok: boolean;
  error?: string;
  postId?: string;
  demoMode?: boolean;
}> {
  const parsed = savePostInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid post data",
    };
  }

  if (!isSupabaseConfigured()) {
    return {
      ok: true,
      demoMode: true,
      postId: "00000000-0000-0000-0000-000000000001",
    };
  }

  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in required" };

  const db = getDb();
  const [m] = await db
    .select()
    .from(memberships)
    .where(
      and(
        eq(memberships.workspaceId, parsed.data.workspaceId),
        eq(memberships.userId, user.id)
      )
    )
    .limit(1);

  const requiredAction =
    parsed.data.intent === "draft"
      ? "post:create_draft"
      : parsed.data.intent === "review"
        ? "post:submit_review"
        : "post:schedule";

  try {
    assertCan(m?.role, requiredAction);
    const result = await saveAndSchedulePost({
      userId: user.id,
      userEmail: user.email,
      input: parsed.data,
    });
    revalidatePath(`/${parsed.data.workspaceSlug}/calendar`);
    revalidatePath(`/${parsed.data.workspaceSlug}/queue`);
    revalidatePath(`/${parsed.data.workspaceSlug}/approvals`);
    return { ok: true, postId: result.postId };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not save post",
    };
  }
}

export async function rescheduleVariantAction(rawInput: unknown): Promise<{
  ok: boolean;
  error?: string;
}> {
  const parsed = rescheduleVariantSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid reschedule payload",
    };
  }

  if (!isSupabaseConfigured()) {
    return { ok: true };
  }

  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in required" };

  const db = getDb();
  const [m] = await db
    .select()
    .from(memberships)
    .where(
      and(
        eq(memberships.workspaceId, parsed.data.workspaceId),
        eq(memberships.userId, user.id)
      )
    )
    .limit(1);

  try {
    assertCan(m?.role, "post:schedule");
    await reschedulePostVariant({
      workspaceId: parsed.data.workspaceId,
      variantId: parsed.data.variantId,
      expectedVersion: parsed.data.expectedVersion,
      newScheduledAt: new Date(parsed.data.scheduledAtIso),
    });
    revalidatePath(`/${parsed.data.workspaceSlug}/calendar`);
    revalidatePath(`/${parsed.data.workspaceSlug}/queue`);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not reschedule post",
    };
  }
}

export async function retryFailedVariantAction(params: {
  workspaceId: string;
  workspaceSlug: string;
  variantId: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { ok: true };
  }

  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in required" };

  const db = getDb();
  const [m] = await db
    .select()
    .from(memberships)
    .where(
      and(
        eq(memberships.workspaceId, params.workspaceId),
        eq(memberships.userId, user.id)
      )
    )
    .limit(1);

  try {
    assertCan(m?.role, "post:schedule");
    await retryFailedVariant({
      workspaceId: params.workspaceId,
      variantId: params.variantId,
    });
    revalidatePath(`/${params.workspaceSlug}/calendar`);
    revalidatePath(`/${params.workspaceSlug}/queue`);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Retry failed",
    };
  }
}
