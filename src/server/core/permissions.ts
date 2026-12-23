import type { WorkspaceRole } from "@/db/schema";

export type WorkspaceAction =
  | "workspace:view"
  | "workspace:update"
  | "workspace:delete"
  | "workspace:billing"
  | "member:invite"
  | "member:manage"
  | "channel:view"
  | "channel:manage"
  | "post:view"
  | "post:create_draft"
  | "post:submit_review"
  | "post:schedule"
  | "post:approve"
  | "post:delete"
  | "idea:view"
  | "idea:edit"
  | "inbox:view"
  | "inbox:reply"
  | "insights:view"
  | "insights:export"
  | "api_key:manage";

const ROLE_PERMISSIONS: Record<WorkspaceRole, ReadonlySet<WorkspaceAction>> = {
  owner: new Set<WorkspaceAction>([
    "workspace:view",
    "workspace:update",
    "workspace:delete",
    "workspace:billing",
    "member:invite",
    "member:manage",
    "channel:view",
    "channel:manage",
    "post:view",
    "post:create_draft",
    "post:submit_review",
    "post:schedule",
    "post:approve",
    "post:delete",
    "idea:view",
    "idea:edit",
    "inbox:view",
    "inbox:reply",
    "insights:view",
    "insights:export",
    "api_key:manage",
  ]),
  admin: new Set<WorkspaceAction>([
    "workspace:view",
    "workspace:update",
    "member:invite",
    "member:manage",
    "channel:view",
    "channel:manage",
    "post:view",
    "post:create_draft",
    "post:submit_review",
    "post:schedule",
    "post:approve",
    "post:delete",
    "idea:view",
    "idea:edit",
    "inbox:view",
    "inbox:reply",
    "insights:view",
    "insights:export",
    "api_key:manage",
  ]),
  editor: new Set<WorkspaceAction>([
    "workspace:view",
    "channel:view",
    "post:view",
    "post:create_draft",
    "post:submit_review",
    "post:schedule",
    "post:delete",
    "idea:view",
    "idea:edit",
    "inbox:view",
    "inbox:reply",
    "insights:view",
    "insights:export",
  ]),
  contributor: new Set<WorkspaceAction>([
    "workspace:view",
    "channel:view",
    "post:view",
    "post:create_draft",
    "post:submit_review",
    "idea:view",
    "idea:edit",
    "inbox:view",
    "insights:view",
  ]),
  viewer: new Set<WorkspaceAction>([
    "workspace:view",
    "channel:view",
    "post:view",
    "idea:view",
    "inbox:view",
    "insights:view",
  ]),
};

export function can(role: WorkspaceRole | null | undefined, action: WorkspaceAction): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.has(action) ?? false;
}

export class ForbiddenError extends Error {
  public readonly statusCode = 403;
  constructor(action: WorkspaceAction, role: WorkspaceRole | null | undefined) {
    super(`Role "${role ?? "none"}" is not permitted to perform "${action}"`);
    this.name = "ForbiddenError";
  }
}

export function assertCan(
  role: WorkspaceRole | null | undefined,
  action: WorkspaceAction
): asserts role is WorkspaceRole {
  if (!can(role, action)) {
    throw new ForbiddenError(action, role);
  }
}
