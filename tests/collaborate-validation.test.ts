import { describe, expect, it } from "vitest";
import {
  createIdeaSchema,
  parseTagsCsv,
  reviewApprovalSchema,
} from "@/lib/validation/collaborate";

describe("Collaborate & Ideas Validation", () => {
  it("normalizes and deduplicates CSV tags cleanly", () => {
    const tags = parseTagsCsv(" #Reels, GROWTH , #reels, a, bts-2026 ");
    expect(tags).toEqual(["reels", "growth", "bts-2026"]);
  });

  it("validates idea creation and enforces feedback notes when requesting changes on an approval", () => {
    const validIdea = createIdeaSchema.safeParse({
      workspaceId: "11111111-1111-4111-8111-111111111111",
      workspaceSlug: "acme-studio",
      title: "Q1 Product Teaser",
      notes: "3-part carousel",
      columnStatus: "writing",
    });
    expect(validIdea.success).toBe(true);

    // Requesting changes WITHOUT a feedback note must fail validation
    const missingNote = reviewApprovalSchema.safeParse({
      workspaceId: "11111111-1111-4111-8111-111111111111",
      workspaceSlug: "acme-studio",
      approvalId: "22222222-2222-4222-8222-222222222222",
      decision: "changes_requested",
      feedbackNote: "",
    });
    expect(missingNote.success).toBe(false);

    // Approving without a note is valid
    const approveNoNote = reviewApprovalSchema.safeParse({
      workspaceId: "11111111-1111-4111-8111-111111111111",
      workspaceSlug: "acme-studio",
      approvalId: "22222222-2222-4222-8222-222222222222",
      decision: "approved",
    });
    expect(approveNoNote.success).toBe(true);
  });
});
