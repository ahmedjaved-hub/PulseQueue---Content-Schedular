import { and, eq } from "drizzle-orm";
import { cache } from "react";
import { getDb } from "@/db";
import { memberships, profiles, workspaces, type WorkspaceRole } from "@/db/schema";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string | null;
}

export const getCurrentUser = cache(async (): Promise<AuthenticatedUser | null> => {
  if (!isSupabaseConfigured()) {
    return null;
  }
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return null;
    return {
      id: user.id,
      email: user.email ?? "",
      fullName:
        (user.user_metadata?.full_name as string | undefined) ??
        (user.user_metadata?.name as string | undefined) ??
        null,
    };
  } catch {
    return null;
  }
});

export const getUserWorkspaces = cache(async (userId: string) => {
  try {
    const db = getDb();
    return await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        timezone: workspaces.timezone,
        plan: workspaces.plan,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(workspaces, eq(memberships.workspaceId, workspaces.id))
      .where(eq(memberships.userId, userId));
  } catch {
    return [];
  }
});

export async function getWorkspaceContextBySlug(slug: string, userId: string): Promise<{
  workspace: typeof workspaces.$inferSelect;
  role: WorkspaceRole;
} | null> {
  try {
    const db = getDb();
    const rows = await db
      .select({
        workspace: workspaces,
        role: memberships.role,
      })
      .from(workspaces)
      .innerJoin(
        memberships,
        and(eq(memberships.workspaceId, workspaces.id), eq(memberships.userId, userId))
      )
      .where(eq(workspaces.slug, slug))
      .limit(1);

    return rows[0] ?? null;
  } catch {
    return null;
  }
}

export async function getWorkspaceMembers(workspaceId: string) {
  try {
    const db = getDb();
    return await db
      .select({
        membershipId: memberships.id,
        role: memberships.role,
        joinedAt: memberships.createdAt,
        userId: profiles.id,
        email: profiles.email,
        fullName: profiles.fullName,
      })
      .from(memberships)
      .innerJoin(profiles, eq(profiles.id, memberships.userId))
      .where(eq(memberships.workspaceId, workspaceId));
  } catch {
    return [];
  }
}
