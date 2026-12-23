import { UserPlus, X } from "lucide-react";
import { SettingsTabs } from "@/components/layout/settings-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { isSupabaseConfigured } from "@/lib/env";
import { COMMON_TIMEZONES } from "@/lib/validation/workspace";
import {
  inviteTeamMemberAction,
  revokeInvitationAction,
  updateMemberRoleAction,
} from "@/server/actions/team";
import { updateWorkspaceAction } from "@/server/actions/workspace";
import { getPendingWorkspaceInvites } from "@/server/core/collaborate-queries";
import { can } from "@/server/core/permissions";
import { PLAN_ENTITLEMENTS } from "@/server/core/plans";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
  getWorkspaceMembers,
} from "@/server/core/session";

export const metadata = { title: "Settings" };

export default async function WorkspaceSettingsPage(props: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const [{ workspaceSlug }, { saved, error }] = await Promise.all([
    props.params,
    props.searchParams,
  ]);

  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const ctx =
    configured && user ? await getWorkspaceContextBySlug(workspaceSlug, user.id) : null;

  const workspaceId = ctx?.workspace.id ?? "00000000-0000-0000-0000-000000000000";
  const [members, pendingInvites] = await Promise.all([
    ctx ? getWorkspaceMembers(ctx.workspace.id) : Promise.resolve([]),
    ctx ? getPendingWorkspaceInvites(ctx.workspace.id) : Promise.resolve([]),
  ]);

  const workspaceName = ctx?.workspace.name ?? "Demo Workspace";
  const workspaceTimezone = ctx?.workspace.timezone ?? "Asia/Karachi";
  const workspacePlan = ctx?.workspace.plan ?? "free";
  const role = ctx?.role ?? "owner";
  const canEdit = can(role, "workspace:update") && configured;
  const canInvite = can(role, "member:invite");
  const canManageRoles = can(role, "member:manage") && configured;
  const entitlement = PLAN_ENTITLEMENTS[workspacePlan];
  const timezones = Array.from(new Set([workspaceTimezone, ...COMMON_TIMEZONES]));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Workspace Settings</h1>
          <p className="text-sm text-zinc-500">Manage workspace preferences, timezone, and team access.</p>
        </div>
        <Badge variant="info" className="uppercase">
          {workspacePlan} plan
        </Badge>
      </div>

      <SettingsTabs workspaceSlug={workspaceSlug} active="general" />

      {saved ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
          Workspace settings updated.
        </div>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>General</CardTitle>
          <CardDescription>
            Default timezone controls how weekly queue slots and calendar dates display.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={updateWorkspaceAction} className="max-w-lg space-y-4">
            <input type="hidden" name="workspaceId" value={workspaceId} />
            <input type="hidden" name="slug" value={workspaceSlug} />

            <div className="space-y-1.5">
              <Label htmlFor="name">Workspace Name</Label>
              <Input
                id="name"
                name="name"
                defaultValue={workspaceName}
                disabled={!canEdit}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="timezone">Default Timezone</Label>
              <select
                id="timezone"
                name="timezone"
                defaultValue={workspaceTimezone}
                disabled={!canEdit}
                className="flex h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-950 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50"
              >
                {timezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <Button type="submit" variant="primary" disabled={!canEdit}>
              Save changes
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Invite & Manage Team */}
      <Card>
        <CardHeader>
          <CardTitle>
            Team Members ({Math.max(1, members.length)} / {entitlement.maxMembers} seats)
          </CardTitle>
          <CardDescription>
            Roles are enforced twice: in PostgreSQL Row-Level Security policies and Server Action guards. Contributors must submit posts for approval.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {canInvite ? (
            <form action={inviteTeamMemberAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="workspaceId" value={workspaceId} />
              <input type="hidden" name="workspaceSlug" value={workspaceSlug} />

              <div className="min-w-60 flex-1 space-y-1">
                <Label htmlFor="invite-email" className="text-xs">
                  Teammate Email
                </Label>
                <Input
                  id="invite-email"
                  name="email"
                  type="email"
                  placeholder="teammate@company.com"
                  className="h-9 text-xs"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="invite-role" className="text-xs">
                  Role
                </Label>
                <select
                  id="invite-role"
                  name="role"
                  defaultValue="contributor"
                  className="flex h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <option value="admin">Admin (Approver + Channels)</option>
                  <option value="editor">Editor (Direct Schedule)</option>
                  <option value="contributor">Contributor (Needs Approval)</option>
                  <option value="viewer">Viewer / Client (Read-only)</option>
                </select>
              </div>

              <Button type="submit" variant="primary" size="sm">
                <UserPlus className="h-3.5 w-3.5" />
                Send Invite
              </Button>
            </form>
          ) : null}

          {pendingInvites.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-zinc-500">Pending Invitations</div>
              <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 px-3 dark:divide-zinc-800 dark:border-zinc-800">
                {pendingInvites.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between py-2 text-xs">
                    <div>
                      <span className="font-medium">{inv.email}</span> ·{" "}
                      <span className="capitalize text-zinc-500">{inv.role}</span>
                    </div>
                    <form action={revokeInvitationAction}>
                      <input type="hidden" name="workspaceId" value={workspaceId} />
                      <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                      <input type="hidden" name="inviteId" value={inv.id} />
                      <button
                        type="submit"
                        className="cursor-pointer text-zinc-400 hover:text-red-500"
                        title="Revoke invitation"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {members.length === 0 ? (
            <p className="text-sm text-zinc-500">
              Connect Supabase in <code>.env.local</code> to load live workspace members.
            </p>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {members.map((m) => (
                <div
                  key={m.membershipId}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <div>
                    <div className="font-medium">{m.fullName || m.email}</div>
                    <div className="text-xs text-zinc-500">{m.email}</div>
                  </div>

                  {m.role === "owner" || !canManageRoles ? (
                    <Badge className="capitalize">{m.role}</Badge>
                  ) : (
                    <form action={updateMemberRoleAction} className="flex items-center gap-2">
                      <input type="hidden" name="workspaceId" value={workspaceId} />
                      <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                      <input type="hidden" name="membershipId" value={m.membershipId} />
                      <select
                        name="role"
                        defaultValue={m.role}
                        className="h-8 rounded-md border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                      >
                        <option value="admin">Admin</option>
                        <option value="editor">Editor</option>
                        <option value="contributor">Contributor</option>
                        <option value="viewer">Viewer</option>
                      </select>
                      <Button type="submit" variant="outline" size="sm">
                        Update
                      </Button>
                    </form>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
