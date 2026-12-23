import { and, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { channels, posts, postVariants } from "@/db/schema";
import { authenticatePublicApiRequest } from "@/server/core/public-api-auth";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await authenticatePublicApiRequest(request, "read");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const db = getDb();

  const [post] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, id), eq(posts.workspaceId, auth.context.workspaceId)))
    .limit(1);

  if (!post) {
    return NextResponse.json({ error: "Post not found" }, { status: 404 });
  }

  const variants = await db
    .select({
      id: postVariants.id,
      channelId: postVariants.channelId,
      platform: channels.platform,
      channelName: channels.displayName,
      status: postVariants.status,
      scheduledAt: postVariants.scheduledAt,
      publishedAt: postVariants.publishedAt,
      externalPostId: postVariants.externalPostId,
      lastError: postVariants.lastError,
      version: postVariants.version,
    })
    .from(postVariants)
    .innerJoin(channels, eq(channels.id, postVariants.channelId))
    .where(eq(postVariants.postId, post.id));

  return NextResponse.json({
    data: {
      ...post,
      variants,
    },
  });
}
