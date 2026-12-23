"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { memberships, profiles, workspaces } from "@/db/schema";
import { createWorkspaceSchema, updateWorkspaceSchema } from "@/lib/validation/workspace";
import { assertCan } from "@/server/core/permissions";
import { getCurrentUser } from "@/server/core/session";

export async function createWorkspaceAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const parsed = createWorkspaceSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug"),
    timezone: formData.get("timezone") || "UTC",
  });

  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Invalid workspace details";
    redirect(`/onboarding?error=${encodeURIComponent(msg)}`);
  }

  const db = getDb();
  let createdSlug = parsed.data.slug;

  try {
    await db.transaction(async (tx) => {
      await tx
        .insert(profiles)
        .values({
          id: user.id,
          email: user.email,
          fullName: user.fullName,
        })
        .onConflictDoNothing();

      const [ws] = await tx
        .insert(workspaces)
        .values({
          name: parsed.data.name,
          slug: parsed.data.slug,
          timezone: parsed.data.timezone,
          createdBy: user.id,
        })
        .returning();

      if (!ws) {
        throw new Error("Failed to create workspace");
      }

      createdSlug = ws.slug;

      await tx.insert(memberships).values({
        workspaceId: ws.id,
        userId: user.id,
        role: "owner",
      });
    });
  } catch (err) {
    const message =
      err instanceof Error && err.message.includes("unique")
        ? "That workspace URL slug is already taken. Try another one."
        : "Could not create workspace. Check database connection.";
    redirect(`/onboarding?error=${encodeURIComponent(message)}`);
  }

  redirect(`/${createdSlug}/calendar`);
}

export async function updateWorkspaceAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const parsed = updateWorkspaceSchema.safeParse({
    workspaceId: formData.get("workspaceId"),
    name: formData.get("name"),
    timezone: formData.get("timezone"),
  });

  const slug = String(formData.get("slug") ?? "");
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Invalid settings";
    redirect(`/${slug}/settings?error=${encodeURIComponent(msg)}`);
  }

  const db = getDb();
  const [membership] = await db
    .select()
    .from(memberships)
    .where(
      and(
        eq(memberships.workspaceId, parsed.data.workspaceId),
        eq(memberships.userId, user.id)
      )
    )
    .limit(1);

  assertCan(membership?.role, "workspace:update");

  await db
    .update(workspaces)
    .set({
      name: parsed.data.name,
      timezone: parsed.data.timezone,
      updatedAt: new Date(),
    })
    .where(eq(workspaces.id, parsed.data.workspaceId));

  revalidatePath(`/${slug}/settings`);
  redirect(`/${slug}/settings?saved=1`);
}
