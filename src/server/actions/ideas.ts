"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { ideas, memberships } from "@/db/schema";
import { isSupabaseConfigured } from "@/lib/env";
import {
  createIdeaSchema,
  moveIdeaColumnSchema,
  parseTagsCsv,
} from "@/lib/validation/collaborate";
import { SUPPORTED_PLATFORMS, type SocialPlatform } from "@/lib/validation/platforms";
import { assertCan } from "@/server/core/permissions";
import { getCurrentUser } from "@/server/core/session";
import { rewriteDraftWithGemini } from "@/server/integrations/gemini";
import { emitWorkspaceWebhookEvent } from "@/server/integrations/webhooks";

async function requireMemberRole(workspaceId: string, userId: string) {
  const db = getDb();
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return m?.role ?? null;
}

export async function createIdeaAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) {
    revalidatePath(`/${slug}/create`);
    return;
  }

  const user = await getCurrentUser();
  if (!user) return;

  const parsed = createIdeaSchema.safeParse({
    workspaceId: formData.get("workspaceId"),
    workspaceSlug: slug,
    title: formData.get("title"),
    notes: formData.get("notes") ?? "",
    tagsCsv: formData.get("tagsCsv") ?? "",
    columnStatus: formData.get("columnStatus") ?? "backlog",
  });
  if (!parsed.success) return;

  const role = await requireMemberRole(parsed.data.workspaceId, user.id);
  assertCan(role, "idea:edit");

  const db = getDb();
  const [created] = await db
    .insert(ideas)
    .values({
      workspaceId: parsed.data.workspaceId,
      createdBy: user.id,
      title: parsed.data.title,
      notes: parsed.data.notes,
      tags: parseTagsCsv(parsed.data.tagsCsv),
      columnStatus: parsed.data.columnStatus,
    })
    .returning();

  if (created) {
    await emitWorkspaceWebhookEvent({
      workspaceId: parsed.data.workspaceId,
      eventType: "idea.created",
      data: {
        ideaId: created.id,
        title: created.title,
        tags: created.tags,
        columnStatus: created.columnStatus,
      },
    }).catch(() => 0);
  }

  revalidatePath(`/${slug}/create`);
}

export async function moveIdeaColumnAction(rawInput: unknown): Promise<{ ok: boolean }> {
  const parsed = moveIdeaColumnSchema.safeParse(rawInput);
  if (!parsed.success) return { ok: false };
  if (!isSupabaseConfigured()) return { ok: true };

  const user = await getCurrentUser();
  if (!user) return { ok: false };

  const role = await requireMemberRole(parsed.data.workspaceId, user.id);
  assertCan(role, "idea:edit");

  const db = getDb();
  await db
    .update(ideas)
    .set({
      columnStatus: parsed.data.columnStatus,
      updatedAt: new Date(),
    })
    .where(
      and(eq(ideas.id, parsed.data.ideaId), eq(ideas.workspaceId, parsed.data.workspaceId))
    );

  revalidatePath(`/${parsed.data.workspaceSlug}/create`);
  return { ok: true };
}

export async function deleteIdeaAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) return;

  const user = await getCurrentUser();
  if (!user) return;

  const workspaceId = String(formData.get("workspaceId") ?? "");
  const ideaId = String(formData.get("ideaId") ?? "");

  const role = await requireMemberRole(workspaceId, user.id);
  assertCan(role, "idea:edit");

  const db = getDb();
  await db
    .delete(ideas)
    .where(and(eq(ideas.id, ideaId), eq(ideas.workspaceId, workspaceId)));

  revalidatePath(`/${slug}/create`);
}

export async function aiRewriteCaptionAction(params: {
  workspaceId: string;
  text: string;
  platform: SocialPlatform;
  tone?: "concise" | "engaging" | "professional";
}): Promise<{
  ok: boolean;
  rewritten?: string;
  source?: "gemini" | "fallback";
  quotaExhausted?: boolean;
  error?: string;
}> {
  if (!params.text.trim()) {
    return { ok: false, error: "Write a draft sentence or bullet points first." };
  }
  if (!(SUPPORTED_PLATFORMS as readonly string[]).includes(params.platform)) {
    return { ok: false, error: "Invalid target platform" };
  }

  if (isSupabaseConfigured()) {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "Sign in required" };
    const role = await requireMemberRole(params.workspaceId, user.id);
    try {
      assertCan(role, "post:create_draft");
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Forbidden" };
    }
  }

  const res = await rewriteDraftWithGemini({
    text: params.text,
    platform: params.platform,
    tone: params.tone,
  });

  return {
    ok: true,
    rewritten: res.rewritten,
    source: res.source,
    quotaExhausted: res.quotaExhausted,
  };
}
