import { and, desc, eq, inArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { channels, postVariants } from "@/db/schema";
import { authenticatePublicApiRequest } from "@/server/core/public-api-auth";
import { saveAndSchedulePost } from "@/server/core/publishing";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, "read");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const db = getDb();
  const rows = await db
    .select({
      id: postVariants.id,
      postId: postVariants.postId,
      channelId: postVariants.channelId,
      platform: channels.platform,
      channelName: channels.displayName,
      body: postVariants.body,
      status: postVariants.status,
      scheduledAt: postVariants.scheduledAt,
      publishedAt: postVariants.publishedAt,
      externalPostId: postVariants.externalPostId,
      lastError: postVariants.lastError,
    })
    .from(postVariants)
    .innerJoin(channels, eq(channels.id, postVariants.channelId))
    .where(eq(postVariants.workspaceId, auth.context.workspaceId))
    .orderBy(desc(postVariants.createdAt))
    .limit(100);

  return NextResponse.json({ data: rows });
}

const createPostApiSchema = z.object({
  body: z.string().min(1).max(65000),
  channelIds: z.array(z.string().uuid()).min(1),
  mediaIds: z.array(z.string().uuid()).max(20).optional().default([]),
  intent: z.enum(["draft", "queue", "schedule", "now"]).optional().default("queue"),
  scheduledAtIso: z.string().datetime().optional(),
  title: z.string().max(100).optional(),
  visibility: z.enum(["public", "unlisted", "private"]).optional(),
});

export async function POST(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, "write");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const parsed = createPostApiSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid post payload" },
      { status: 400 }
    );
  }

  const db = getDb();
  const targetChannels = await db
    .select()
    .from(channels)
    .where(
      and(
        eq(channels.workspaceId, auth.context.workspaceId),
        inArray(channels.id, parsed.data.channelIds)
      )
    );

  if (targetChannels.length === 0) {
    return NextResponse.json(
      { error: "No matching channels found in workspace" },
      { status: 404 }
    );
  }

  try {
    const created = await saveAndSchedulePost({
      userId: auth.context.workspaceCreatorId,
      input: {
        workspaceId: auth.context.workspaceId,
        workspaceSlug: auth.context.workspaceSlug,
        masterBody: parsed.data.body,
        mediaIds: parsed.data.mediaIds,
        intent: parsed.data.intent,
        scheduledAtIso: parsed.data.scheduledAtIso,
        variants: targetChannels.map((ch) => ({
          channelId: ch.id,
          platform: ch.platform,
          body: parsed.data.body,
          title: parsed.data.title,
          visibility: parsed.data.visibility,
        })),
      },
    });

    return NextResponse.json({ data: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create post" },
      { status: 422 }
    );
  }
}
