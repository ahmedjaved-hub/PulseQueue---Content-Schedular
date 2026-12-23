import { randomBytes } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { webhookSubscriptions } from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import { authenticatePublicApiRequest } from "@/server/core/public-api-auth";
import { encryptToken } from "@/server/crypto/token-vault";
import { WEBHOOK_EVENT_TYPES } from "@/server/integrations/webhooks";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, "read");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const db = getDb();
  const rows = await db
    .select({
      id: webhookSubscriptions.id,
      name: webhookSubscriptions.name,
      targetUrl: webhookSubscriptions.targetUrl,
      events: webhookSubscriptions.events,
      enabled: webhookSubscriptions.enabled,
      lastDeliveredAt: webhookSubscriptions.lastDeliveredAt,
      lastStatusCode: webhookSubscriptions.lastStatusCode,
      createdAt: webhookSubscriptions.createdAt,
    })
    .from(webhookSubscriptions)
    .where(eq(webhookSubscriptions.workspaceId, auth.context.workspaceId))
    .orderBy(desc(webhookSubscriptions.createdAt));

  return NextResponse.json({ data: rows });
}

const subscribeSchema = z.object({
  name: z.string().trim().min(1).max(80).optional().default("n8n Webhook"),
  targetUrl: z.string().url(),
  events: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1),
});

export async function POST(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, "write");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const parsed = subscribeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid webhook subscription" },
      { status: 400 }
    );
  }

  const env = getServerEnv();
  const rawSigningSecret = `whsec_${randomBytes(24).toString("hex")}`;
  const signingSecretEnc = encryptToken(rawSigningSecret, env.TOKEN_ENCRYPTION_KEYS);

  const db = getDb();
  const [created] = await db
    .insert(webhookSubscriptions)
    .values({
      workspaceId: auth.context.workspaceId,
      name: parsed.data.name,
      targetUrl: parsed.data.targetUrl,
      events: parsed.data.events,
      signingSecretEnc,
      enabled: true,
      createdBy: auth.context.workspaceCreatorId,
    })
    .returning({
      id: webhookSubscriptions.id,
      name: webhookSubscriptions.name,
      targetUrl: webhookSubscriptions.targetUrl,
      events: webhookSubscriptions.events,
      enabled: webhookSubscriptions.enabled,
      createdAt: webhookSubscriptions.createdAt,
    });

  return NextResponse.json(
    {
      data: {
        ...created,
        signingSecret: rawSigningSecret,
      },
    },
    { status: 201 }
  );
}

export async function DELETE(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, "write");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const id = request.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing ?id= parameter" }, { status: 400 });
  }

  const db = getDb();
  await db
    .delete(webhookSubscriptions)
    .where(
      and(
        eq(webhookSubscriptions.id, id),
        eq(webhookSubscriptions.workspaceId, auth.context.workspaceId)
      )
    );

  return NextResponse.json({ ok: true });
}
