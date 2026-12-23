import { z } from "zod";

export const IDEA_COLUMNS = ["backlog", "writing", "ready"] as const;

export const createIdeaSchema = z.object({
  workspaceId: z.string().uuid(),
  workspaceSlug: z.string().min(2).max(48),
  title: z.string().trim().min(1, "Idea title is required").max(160),
  notes: z.string().trim().max(10000).default(""),
  tagsCsv: z.string().max(300).optional(),
  columnStatus: z.enum(IDEA_COLUMNS).default("backlog"),
});

export const moveIdeaColumnSchema = z.object({
  workspaceId: z.string().uuid(),
  workspaceSlug: z.string().min(2).max(48),
  ideaId: z.string().uuid(),
  columnStatus: z.enum(IDEA_COLUMNS),
});

export const reviewApprovalSchema = z
  .object({
    workspaceId: z.string().uuid(),
    workspaceSlug: z.string().min(2).max(48),
    approvalId: z.string().uuid(),
    decision: z.enum(["approved", "changes_requested"]),
    feedbackNote: z.string().trim().max(2000).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.decision === "changes_requested" && (!val.feedbackNote || val.feedbackNote.length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["feedbackNote"],
        message: "Provide a short feedback note explaining what changes are needed.",
      });
    }
  });

export const postNoteSchema = z.object({
  workspaceId: z.string().uuid(),
  workspaceSlug: z.string().min(2).max(48),
  postId: z.string().uuid(),
  body: z.string().trim().min(1, "Note cannot be empty").max(2000),
});

export function parseTagsCsv(raw?: string): string[] {
  if (!raw) return [];
  const unique = new Set(
    raw
      .split(",")
      .map((t) => t.trim().toLowerCase().replace(/^#+/, "").replace(/[^a-z0-9-_]/g, ""))
      .filter((t) => t.length >= 2 && t.length <= 32)
  );
  return Array.from(unique).slice(0, 8);
}
