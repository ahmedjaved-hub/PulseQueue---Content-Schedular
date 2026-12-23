import { asc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { channels } from "@/db/schema";
import { authenticatePublicApiRequest } from "@/server/core/public-api-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, "read");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const db = getDb();
  const rows = await db
    .select({
      id: channels.id,
      platform: channels.platform,
      displayName: channels.displayName,
      handle: channels.handle,
      status: channels.status,
      timezone: channels.timezone,
      queuePaused: channels.queuePaused,
      createdAt: channels.createdAt,
    })
    .from(channels)
    .where(eq(channels.workspaceId, auth.context.workspaceId))
    .orderBy(asc(channels.createdAt));

  return NextResponse.json({ data: rows });
}
