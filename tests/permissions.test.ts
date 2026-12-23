import { describe, expect, it } from "vitest";
import { assertCan, can, ForbiddenError } from "@/server/core/permissions";

describe("Workspace RBAC Policy (can & assertCan)", () => {
  it("enforces owner-only billing and workspace deletion", () => {
    expect(can("owner", "workspace:delete")).toBe(true);
    expect(can("owner", "workspace:billing")).toBe(true);

    expect(can("admin", "workspace:delete")).toBe(false);
    expect(can("admin", "workspace:billing")).toBe(false);
  });

  it("allows admins to manage channels, invites, approvals, and API keys", () => {
    expect(can("admin", "channel:manage")).toBe(true);
    expect(can("admin", "member:invite")).toBe(true);
    expect(can("admin", "post:approve")).toBe(true);
    expect(can("admin", "api_key:manage")).toBe(true);
  });

  it("allows editors to schedule directly and reply in inbox, without approving or managing channels", () => {
    expect(can("editor", "post:schedule")).toBe(true);
    expect(can("editor", "inbox:reply")).toBe(true);
    expect(can("editor", "post:approve")).toBe(false);
    expect(can("editor", "channel:manage")).toBe(false);
  });

  it("restricts contributors to drafts and review submissions (cannot directly schedule)", () => {
    expect(can("contributor", "post:create_draft")).toBe(true);
    expect(can("contributor", "post:submit_review")).toBe(true);
    expect(can("contributor", "post:schedule")).toBe(false);
    expect(can("contributor", "inbox:reply")).toBe(false);
  });

  it("restricts viewers to read-only actions and throws ForbiddenError on write assertions", () => {
    expect(can("viewer", "post:view")).toBe(true);
    expect(can("viewer", "insights:view")).toBe(true);
    expect(can("viewer", "post:create_draft")).toBe(false);
    expect(() => assertCan("viewer", "post:schedule")).toThrow(ForbiddenError);
    expect(() => assertCan(null, "workspace:view")).toThrow(ForbiddenError);
  });
});
