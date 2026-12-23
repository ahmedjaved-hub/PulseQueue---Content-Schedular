import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  approvals,
  channels,
  ideas,
  postActivityLogs,
  postNotes,
  posts,
  postVariants,
  profiles,
  workspaceInvitations,
  type ApprovalDecision,
  type IdeaColumn,
  type WorkspaceRole,
} from "@/db/schema";
import { isSupabaseConfigured } from "@/lib/env";
import type { SocialPlatform } from "@/lib/validation/platforms";

export interface IdeaCardDTO {
  id: string;
  title: string;
  notes: string;
  tags: string[];
  columnStatus: IdeaColumn;
  createdAtIso: string;
}

export interface ApprovalItemDTO {
  id: string;
  postId: string;
  decision: ApprovalDecision;
  requesterName: string;
  requesterEmail: string;
  requestedScheduleAtIso: string | null;
  requestedIsQueuedSlot: boolean;
  feedbackNote: string | null;
  createdAtIso: string;
  reviewedAtIso: string | null;
  masterBody: string;
  variants: Array<{
    id: string;
    platform: SocialPlatform;
    channelName: string;
    body: string;
    status: string;
  }>;
  notes: Array<{
    id: string;
    authorName: string;
    body: string;
    createdAtIso: string;
  }>;
  activities: Array<{
    id: number;
    action: string;
    createdAtIso: string;
  }>;
}

export interface PendingInviteDTO {
  id: string;
  email: string;
  role: WorkspaceRole;
  expiresAtIso: string;
}

const DEMO_IDEAS: IdeaCardDTO[] = [
  {
    id: "iiii1111-1111-4111-8111-111111111111",
    title: "3 Lessons from Shipping Our New Zero-Egress Video Workflow",
    notes:
      "1. Stream straight from browser or Google Drive to R2.\n2. Strip EXIF metadata via HTML5 canvas.\n3. Chunk YouTube Shorts in 8 MB slices so serverless calls never time out.",
    tags: ["engineering", "video", "creators"],
    columnStatus: "ready",
    createdAtIso: new Date().toISOString(),
  },
  {
    id: "iiii2222-2222-4222-8222-222222222222",
    title: "Customer Spotlight: How Acme Cut Weekly Scheduling from 4h to 20m",
    notes:
      "Show before/after screenshots, highlight Contributor approval queue, and ask followers for their #1 scheduling bottleneck.",
    tags: ["casestudy", "workflow"],
    columnStatus: "writing",
    createdAtIso: new Date().toISOString(),
  },
  {
    id: "iiii3333-3333-4333-8333-333333333333",
    title: "Behind-the-Scenes 45s Desk Tour (9:16 Reel + Short)",
    notes: "Quick B-roll cuts + voiceover hook in the first 2 seconds.",
    tags: ["shorts", "reels", "bts"],
    columnStatus: "backlog",
    createdAtIso: new Date().toISOString(),
  },
];

const DEMO_APPROVALS: ApprovalItemDTO[] = [
  {
    id: "appr1111-1111-4111-8111-111111111111",
    postId: "pppp9999-9999-4999-8999-999999999999",
    decision: "pending",
    requesterName: "Sara Malik",
    requesterEmail: "sara.contributor@acmestudio.co",
    requestedScheduleAtIso: new Date(Date.now() + 26 * 3600_000).toISOString(),
    requestedIsQueuedSlot: true,
    feedbackNote: null,
    createdAtIso: new Date(Date.now() - 45 * 60_000).toISOString(),
    reviewedAtIso: null,
    masterBody:
      "January Q&A Thread: Drop your toughest growth & content distribution questions below and our team will answer live this Friday!",
    variants: [
      {
        id: "v_rev_1",
        platform: "instagram",
        channelName: "Acme Studio IG",
        body: "January Q&A: Drop your toughest content questions below! #qanda #creators",
        status: "InReview",
      },
      {
        id: "v_rev_2",
        platform: "facebook",
        channelName: "Acme Studio Official",
        body: "January Q&A Thread: Drop your toughest growth & content distribution questions below and our team will answer live this Friday!",
        status: "InReview",
      },
    ],
    notes: [
      {
        id: "n1",
        authorName: "Sara Malik",
        body: "Attached square graphic version — ready for Friday morning slot if approved.",
        createdAtIso: new Date(Date.now() - 40 * 60_000).toISOString(),
      },
    ],
    activities: [
      {
        id: 1,
        action: "submitted_for_approval",
        createdAtIso: new Date(Date.now() - 45 * 60_000).toISOString(),
      },
    ],
  },
];

export async function getWorkspaceIdeas(params: {
  workspaceId: string;
  searchQuery?: string;
  tag?: string;
}): Promise<IdeaCardDTO[]> {
  if (!isSupabaseConfigured()) {
    let list = DEMO_IDEAS;
    if (params.tag) {
      list = list.filter((i) => i.tags.includes(params.tag!));
    }
    if (params.searchQuery?.trim()) {
      const q = params.searchQuery.toLowerCase();
      list = list.filter(
        (i) =>
          i.title.toLowerCase().includes(q) ||
          i.notes.toLowerCase().includes(q) ||
          i.tags.some((t) => t.includes(q))
      );
    }
    return list;
  }

  try {
    const db = getDb();
    const q = params.searchQuery?.trim();
    const conditions = [eq(ideas.workspaceId, params.workspaceId)];

    if (q) {
      conditions.push(sql`fts @@ websearch_to_tsquery('english', ${q})`);
    }
    if (params.tag) {
      conditions.push(sql`${params.tag} = any(${ideas.tags})`);
    }

    const rows = await db
      .select()
      .from(ideas)
      .where(and(...conditions))
      .orderBy(asc(ideas.position), desc(ideas.createdAt))
      .limit(200);

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      notes: r.notes,
      tags: r.tags,
      columnStatus: r.columnStatus,
      createdAtIso: r.createdAt.toISOString(),
    }));
  } catch {
    return [];
  }
}

export async function getWorkspaceApprovals(workspaceId: string): Promise<ApprovalItemDTO[]> {
  if (!isSupabaseConfigured()) {
    return DEMO_APPROVALS;
  }

  try {
    const db = getDb();
    const rows = await db
      .select({
        approval: approvals,
        post: posts,
        requester: profiles,
      })
      .from(approvals)
      .innerJoin(posts, eq(posts.id, approvals.postId))
      .innerJoin(profiles, eq(profiles.id, approvals.requestedBy))
      .where(eq(approvals.workspaceId, workspaceId))
      .orderBy(desc(approvals.createdAt))
      .limit(50);

    if (rows.length === 0) return [];

    const [allVariants, allNotes, allLogs] = await Promise.all([
      db
        .select({ variant: postVariants, channel: channels })
        .from(postVariants)
        .innerJoin(channels, eq(channels.id, postVariants.channelId))
        .where(eq(postVariants.workspaceId, workspaceId)),
      db
        .select({ note: postNotes, author: profiles })
        .from(postNotes)
        .innerJoin(profiles, eq(profiles.id, postNotes.authorId))
        .where(eq(postNotes.workspaceId, workspaceId))
        .orderBy(asc(postNotes.createdAt)),
      db
        .select()
        .from(postActivityLogs)
        .where(eq(postActivityLogs.workspaceId, workspaceId))
        .orderBy(desc(postActivityLogs.createdAt))
        .limit(150),
    ]);

    return rows.map(({ approval, post, requester }) => ({
      id: approval.id,
      postId: post.id,
      decision: approval.decision,
      requesterName: requester.fullName || requester.email,
      requesterEmail: requester.email,
      requestedScheduleAtIso: approval.requestedScheduleAt?.toISOString() ?? null,
      requestedIsQueuedSlot: approval.requestedIsQueuedSlot,
      feedbackNote: approval.feedbackNote,
      createdAtIso: approval.createdAt.toISOString(),
      reviewedAtIso: approval.reviewedAt?.toISOString() ?? null,
      masterBody: post.masterBody,
      variants: allVariants
        .filter((v) => v.variant.postId === post.id)
        .map((v) => ({
          id: v.variant.id,
          platform: v.channel.platform,
          channelName: v.channel.displayName,
          body: v.variant.body,
          status: v.variant.status,
        })),
      notes: allNotes
        .filter((n) => n.note.postId === post.id)
        .map((n) => ({
          id: n.note.id,
          authorName: n.author.fullName || n.author.email,
          body: n.note.body,
          createdAtIso: n.note.createdAt.toISOString(),
        })),
      activities: allLogs
        .filter((l) => l.postId === post.id)
        .slice(0, 6)
        .map((l) => ({
          id: l.id,
          action: l.action,
          createdAtIso: l.createdAt.toISOString(),
        })),
    }));
  } catch {
    return [];
  }
}

export async function getPendingWorkspaceInvites(
  workspaceId: string
): Promise<PendingInviteDTO[]> {
  if (!isSupabaseConfigured()) {
    return [];
  }

  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(workspaceInvitations)
      .where(
        and(
          eq(workspaceInvitations.workspaceId, workspaceId),
          isNull(workspaceInvitations.acceptedAt)
        )
      )
      .orderBy(desc(workspaceInvitations.createdAt));

    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      role: r.role,
      expiresAtIso: r.expiresAt.toISOString(),
    }));
  } catch {
    return [];
  }
}
