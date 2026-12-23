"use server";

import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import {
  memberships,
  profiles,
  workspaceInvitations,
  workspaces,
  type WorkspaceRole,
} from "@/db/schema";
import { isSupabaseConfigured } from "@/lib/env";
import { inviteMemberSchema } from "@/lib/validation/workspace";
import { assertCan } from "@/server/core/permissions";
import { PLAN_ENTITLEMENTS } from "@/server/core/plans";
import { getCurrentUser } from "@/server/core/session";
import { sendWorkspaceInvitationEmail } from "@/server/integrations/email";

function sha256Hex(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

async function requireMemberRole(workspaceId: string, userId: string) {
  const db = getDb();
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return m?.role ?? null;
}

export async function inviteTeamMemberAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) {
    redirect(`/${slug}/settings?error=Connect+Supabase+in+.env.local+to+send+team+invitations`);
  }

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const parsed = inviteMemberSchema.safeParse({
    workspaceId: formData.get("workspaceId"),
    email: formData.get("email"),
    role: formData.get("role"),
  });

  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Invalid invitation details";
    redirect(`/${slug}/settings?error=${encodeURIComponent(msg)}`);
  }

  const db = getDb();
  const [callerRole, [ws], [memberCount], [pendingCount]] = await Promise.all([
    requireMemberRole(parsed.data.workspaceId, user.id),
    db.select().from(workspaces).where(eq(workspaces.id, parsed.data.workspaceId)).limit(1),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(memberships)
      .where(eq(memberships.workspaceId, parsed.data.workspaceId)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(workspaceInvitations)
      .where(
        and(
          eq(workspaceInvitations.workspaceId, parsed.data.workspaceId),
          isNull(workspaceInvitations.acceptedAt)
        )
      ),
  ]);

  assertCan(callerRole, "member:invite");
  if (!ws) redirect("/app");

  const ent = PLAN_ENTITLEMENTS[ws.plan];
  const seatsUsedOrPending = (memberCount?.count ?? 1) + (pendingCount?.count ?? 0);
  if (seatsUsedOrPending >= ent.maxMembers) {
    redirect(
      `/${slug}/settings?error=${encodeURIComponent(
        `Your ${ent.label} plan includes ${ent.maxMembers} seat(s). Upgrade to Pro or Team in Billing.`
      )}`
    );
  }

  const rawToken = randomBytes(24).toString("hex");
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);

  const [created] = await db
    .insert(workspaceInvitations)
    .values({
      workspaceId: ws.id,
      email: parsed.data.email.toLowerCase(),
      role: parsed.data.role,
      tokenHash,
      invitedBy: user.id,
      expiresAt,
    })
    .returning();

  if (created) {
    await sendWorkspaceInvitationEmail({
      recipientEmail: created.email,
      workspaceName: ws.name,
      role: created.role,
      inviteToken: rawToken,
      invitationId: created.id,
    }).catch(() => false);
  }

  revalidatePath(`/${slug}/settings`);
  redirect(`/${slug}/settings?saved=1`);
}

export async function revokeInvitationAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) redirect(`/${slug}/settings`);

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const workspaceId = String(formData.get("workspaceId") ?? "");
  const inviteId = String(formData.get("inviteId") ?? "");

  const role = await requireMemberRole(workspaceId, user.id);
  assertCan(role, "member:manage");

  const db = getDb();
  await db
    .delete(workspaceInvitations)
    .where(
      and(
        eq(workspaceInvitations.id, inviteId),
        eq(workspaceInvitations.workspaceId, workspaceId)
      )
    );

  revalidatePath(`/${slug}/settings`);
}

export async function updateMemberRoleAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  if (!isSupabaseConfigured()) redirect(`/${slug}/settings`);

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const workspaceId = String(formData.get("workspaceId") ?? "");
  const membershipId = String(formData.get("membershipId") ?? "");
  const nextRole = String(formData.get("role") ?? "") as WorkspaceRole;

  if (!["admin", "editor", "contributor", "viewer"].includes(nextRole)) {
    redirect(`/${slug}/settings?error=Invalid+role`);
  }

  const callerRole = await requireMemberRole(workspaceId, user.id);
  assertCan(callerRole, "member:manage");

  const db = getDb();
  const [target] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.id, membershipId), eq(memberships.workspaceId, workspaceId)))
    .limit(1);

  if (target?.role === "owner") {
    redirect(`/${slug}/settings?error=Workspace+owner+role+cannot+be+downgraded`);
  }

  await db
    .update(memberships)
    .set({ role: nextRole })
    .where(and(eq(memberships.id, membershipId), eq(memberships.workspaceId, workspaceId)));

  revalidatePath(`/${slug}/settings`);
}

export async function acceptWorkspaceInviteAction(formData: FormData) {
  const rawToken = String(formData.get("token") ?? "");
  if (!rawToken || !isSupabaseConfigured()) {
    redirect("/login");
  }

  const user = await getCurrentUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/invite/${rawToken}`)}`);
  }

  const tokenHash = sha256Hex(rawToken);
  const db = getDb();

  const [invite] = await db
    .select()
    .from(workspaceInvitations)
    .where(and(eq(workspaceInvitations.tokenHash, tokenHash), isNull(workspaceInvitations.acceptedAt)))
    .limit(1);

  if (!invite || new Date(invite.expiresAt).getTime() < Date.now()) {
    redirect("/app?error=Invitation+invalid+or+expired");
  }

  const [ws] = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, invite.workspaceId))
    .limit(1);

  if (!ws) redirect("/app");

  await db.transaction(async (tx) => {
    await tx
      .insert(profiles)
      .values({
        id: user.id,
        email: user.email,
        fullName: user.fullName,
      })
      .onConflictDoNothing();

    await tx
      .insert(memberships)
      .values({
        workspaceId: invite.workspaceId,
        userId: user.id,
        role: invite.role,
      })
      .onConflictDoNothing();

    await tx
      .update(workspaceInvitations)
      .set({ acceptedAt: new Date() })
      .where(eq(workspaceInvitations.id, invite.id));
  });

  redirect(`/${ws.slug}/calendar`);
}
