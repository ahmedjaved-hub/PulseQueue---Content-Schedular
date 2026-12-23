import { and, eq, inArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { channels } from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import {
  ingestNormalizedComments,
  verifyMetaWebhookHmac,
} from "@/server/core/inbox";
import { timingSafeSecretEquals } from "@/server/crypto/webhook-verify";

export const dynamic = "force-dynamic";

/**
 * Meta Webhook Subscription Verification (GET challenge handshake)
 */
export async function GET(request: NextRequest) {
  const env = getServerEnv();
  const mode = request.nextUrl.searchParams.get("hub.mode");
  const token = request.nextUrl.searchParams.get("hub.verify_token");
  const challenge = request.nextUrl.searchParams.get("hub.challenge");

  if (
    mode === "subscribe" &&
    challenge &&
    timingSafeSecretEquals(token, env.META_WEBHOOK_VERIFY_TOKEN)
  ) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "content-type": "text/plain" },
    });
  }

  return NextResponse.json({ error: "Verification failed" }, { status: 403 });
}

interface MetaWebhookBody {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: {
        id?: string;
        comment_id?: string;
        post_id?: string;
        parent_id?: string;
        text?: string;
        message?: string;
        item?: string;
        verb?: string;
        created_time?: number;
        from?: { id?: string; name?: string; username?: string };
        media?: { id?: string };
      };
    }>;
  }>;
}

/**
 * Meta Real-Time Comments Webhook (Facebook Pages `feed` & Instagram `comments`)
 */
export async function POST(request: NextRequest) {
  const env = getServerEnv();
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");

  if (!verifyMetaWebhookHmac(rawBody, signature, env.META_APP_SECRET)) {
    return NextResponse.json({ error: "Invalid X-Hub-Signature-256" }, { status: 401 });
  }

  let payload: MetaWebhookBody;
  try {
    payload = JSON.parse(rawBody) as MetaWebhookBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const db = getDb();

  for (const entry of payload.entry ?? []) {
    const accountExternalId = entry.id;
    if (!accountExternalId) continue;

    const matchingChannels = await db
      .select()
      .from(channels)
      .where(
        and(
          eq(channels.externalId, accountExternalId),
          inArray(channels.platform, ["facebook", "instagram"])
        )
      );

    if (matchingChannels.length === 0) continue;

    for (const change of entry.changes ?? []) {
      const val = change.value;
      if (!val) continue;

      // Facebook Page feed comment add OR Instagram comment webhook
      const isFbComment =
        change.field === "feed" && val.item === "comment" && (val.verb === "add" || !val.verb);
      const isIgComment = change.field === "comments";
      if (!isFbComment && !isIgComment) continue;

      const commentId = val.comment_id ?? val.id;
      const text = val.message ?? val.text;
      if (!commentId || !text) continue;

      // Ignore self-authored Page comments to avoid echo loops
      if (val.from?.id && val.from.id === accountExternalId) continue;

      const externalPostId = val.post_id ?? val.media?.id ?? "";
      const threadId = val.parent_id && val.parent_id !== externalPostId ? val.parent_id : commentId;
      const authorName = val.from?.name ?? val.from?.username ?? "Follower";
      const authorHandle = val.from?.username ? `@${val.from.username}` : null;
      const createdAt = val.created_time ? new Date(val.created_time * 1000) : new Date();

      for (const ch of matchingChannels) {
        await ingestNormalizedComments({
          workspaceId: ch.workspaceId,
          channelId: ch.id,
          comments: [
            {
              externalId: commentId,
              externalPostId,
              threadId,
              authorName,
              authorHandle,
              body: text,
              createdAt,
            },
          ],
        });
      }
    }
  }

  return NextResponse.json({ ok: true });
}
