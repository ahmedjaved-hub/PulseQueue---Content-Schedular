import { desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { ideas } from "@/db/schema";
import { IDEA_COLUMNS } from "@/lib/validation/collaborate";
import { authenticatePublicApiRequest } from "@/server/core/public-api-auth";
import { emitWorkspaceWebhookEvent } from "@/server/integrations/webhooks";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, "read");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(ideas)
    .where(eq(ideas.workspaceId, auth.context.workspaceId))
    .orderBy(desc(ideas.createdAt))
    .limit(100);

  return NextResponse.json({ data: rows });
}

const createIdeaApiSchema = z.object({
  title: z.string().trim().min(1).max(160),
  notes: z.string().max(10000).optional().default(""),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).optional().default([]),
  columnStatus: z.enum(IDEA_COLUMNS).optional().default("backlog"),
});

export async function POST(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, "write");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const parsed = createIdeaApiSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid idea payload" },
      { status: 400 }
    );
  }

  const db = getDb();
  const [created] = await db
    .insert(ideas)
    .values({
      workspaceId: auth.context.workspaceId,
      createdBy: auth.context.workspaceCreatorId,
      title: parsed.data.title,
      notes: parsed.data.notes,
      tags: parsed.data.tags,
      columnStatus: parsed.data.columnStatus,
    })
    .returning();

  if (created) {
    await emitWorkspaceWebhookEvent({
      workspaceId: auth.context.workspaceId,
      eventType: "idea.created",
      data: {
        ideaId: created.id,
        title: created.title,
        tags: created.tags,
        columnStatus: created.columnStatus,
      },
    }).catch(() => 0);
  }

  return NextResponse.json({ data: created }, { status: 201 });
}
