import { and, desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { channels, inboxItems } from "@/db/schema";
import { authenticatePublicApiRequest } from "@/server/core/public-api-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, "read");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const statusParam = request.nextUrl.searchParams.get("status");
  const conditions = [eq(inboxItems.workspaceId, auth.context.workspaceId)];
  if (statusParam === "open" || statusParam === "replied" || statusParam === "done") {
    conditions.push(eq(inboxItems.status, statusParam));
  }

  const db = getDb();
  const rows = await db
    .select({
      id: inboxItems.id,
      threadId: inboxItems.threadId,
      platform: channels.platform,
      channelName: channels.displayName,
      authorName: inboxItems.authorName,
      authorHandle: inboxItems.authorHandle,
      body: inboxItems.body,
      status: inboxItems.status,
      sentiment: inboxItems.sentiment,
      externalCreatedAt: inboxItems.externalCreatedAt,
    })
    .from(inboxItems)
    .innerJoin(channels, eq(channels.id, inboxItems.channelId))
    .where(and(...conditions))
    .orderBy(desc(inboxItems.externalCreatedAt))
    .limit(100);

  return NextResponse.json({ data: rows });
}
