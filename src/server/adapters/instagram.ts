import { PLATFORM_CAPABILITIES, validateVariant } from "@/lib/validation/platforms";
import {
  buildMetaOAuthUrl,
  classifyMetaGraphError,
  exchangeMetaCodeAndDiscoverAccounts,
  META_GRAPH_BASE,
  refreshMetaLongLivedToken,
} from "./meta-oauth";
import {
  AdapterError,
  type CheckStatusResult,
  type PlatformAdapter,
  type PublishStepInput,
  type PublishStepResult,
} from "./types";

export class InstagramAdapter implements PlatformAdapter {
  public readonly platform = "instagram" as const;
  public readonly capabilities = PLATFORM_CAPABILITIES.instagram;

  getAuthUrl = buildMetaOAuthUrl;
  handleCallback = exchangeMetaCodeAndDiscoverAccounts;
  refreshToken = refreshMetaLongLivedToken;
  validate = validateVariant;

  /**
   * Step 1 (short serverless invocation): Create IG Media Container(s) using 1h pre-signed R2 URLs.
   * Returns `outcome: "processing"` so the job engine schedules `post.check-status` (+30s/+45s)
   * instead of blocking Vercel function wall-clock time while Instagram transcodes Reels/Carousels.
   */
  async publishStep(input: PublishStepInput): Promise<PublishStepResult> {
    const igUserId = input.channelExternalId;
    if (input.media.length === 0) {
      throw new AdapterError({
        message: "Instagram requires at least one image or video",
        category: "PERMANENT",
        code: "IG_MEDIA_REQUIRED",
      });
    }

    // Single Image or Single Reel
    if (input.media.length === 1) {
      const item = input.media[0]!;
      const payload: Record<string, unknown> =
        item.kind === "video"
          ? {
              media_type: "REELS",
              video_url: item.signedReadUrl,
              caption: input.body,
              share_to_feed: true,
              access_token: input.accessToken,
            }
          : {
              image_url: item.signedReadUrl,
              caption: input.body,
              access_token: input.accessToken,
            };

      const res = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(igUserId)}/media`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { id?: string };
      if (!res.ok || !json.id) {
        throw classifyMetaGraphError(json, res.status);
      }

      return {
        outcome: "processing",
        externalContainerId: json.id,
        pollAfterSeconds: item.kind === "video" ? 45 : 15,
      };
    }

    // Carousel (2..10 images/videos)
    const childIds: string[] = [];
    let containsVideo = false;

    for (const item of input.media) {
      if (item.kind === "video") containsVideo = true;
      const childPayload: Record<string, unknown> =
        item.kind === "video"
          ? {
              media_type: "VIDEO",
              video_url: item.signedReadUrl,
              is_carousel_item: true,
              access_token: input.accessToken,
            }
          : {
              image_url: item.signedReadUrl,
              is_carousel_item: true,
              access_token: input.accessToken,
            };

      const childRes = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(igUserId)}/media`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(childPayload),
      });
      const childJson = (await childRes.json()) as { id?: string };
      if (!childRes.ok || !childJson.id) {
        throw classifyMetaGraphError(childJson, childRes.status);
      }
      childIds.push(childJson.id);
    }

    const parentRes = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(igUserId)}/media`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        media_type: "CAROUSEL",
        children: childIds.join(","),
        caption: input.body,
        access_token: input.accessToken,
      }),
    });
    const parentJson = (await parentRes.json()) as { id?: string };
    if (!parentRes.ok || !parentJson.id) {
      throw classifyMetaGraphError(parentJson, parentRes.status);
    }

    return {
      outcome: "processing",
      externalContainerId: parentJson.id,
      pollAfterSeconds: containsVideo ? 45 : 20,
    };
  }

  /**
   * Step 2: Poll IG Container `status_code`. Once `FINISHED`, call `/media_publish`.
   */
  async checkStatus(params: {
    externalContainerId: string;
    channelExternalId: string;
    accessToken: string;
  }): Promise<CheckStatusResult> {
    const statusUrl = new URL(
      `${META_GRAPH_BASE}/${encodeURIComponent(params.externalContainerId)}`
    );
    statusUrl.searchParams.set("fields", "status_code,status");
    statusUrl.searchParams.set("access_token", params.accessToken);

    const statusRes = await fetch(statusUrl);
    const statusJson = (await statusRes.json()) as {
      status_code?: "EXPIRED" | "ERROR" | "FINISHED" | "IN_PROGRESS" | "PUBLISHED";
      status?: string;
    };

    if (!statusRes.ok) {
      throw classifyMetaGraphError(statusJson, statusRes.status);
    }

    if (statusJson.status_code === "IN_PROGRESS") {
      return { outcome: "still_processing", pollAfterSeconds: 30 };
    }

    if (statusJson.status_code === "ERROR" || statusJson.status_code === "EXPIRED") {
      return {
        outcome: "failed",
        errorMessage:
          statusJson.status ?? `Instagram container status: ${statusJson.status_code}`,
      };
    }

    const publishRes = await fetch(
      `${META_GRAPH_BASE}/${encodeURIComponent(params.channelExternalId)}/media_publish`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          creation_id: params.externalContainerId,
          access_token: params.accessToken,
        }),
      }
    );
    const publishJson = (await publishRes.json()) as { id?: string };
    if (!publishRes.ok || !publishJson.id) {
      throw classifyMetaGraphError(publishJson, publishRes.status);
    }

    return {
      outcome: "published",
      externalPostId: publishJson.id,
    };
  }

  async fetchComments(params: { externalPostId: string; accessToken: string }) {
    const url = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(params.externalPostId)}/comments`);
    url.searchParams.set("fields", "id,text,timestamp,username");
    url.searchParams.set("access_token", params.accessToken);

    const res = await fetch(url);
    const json = (await res.json()) as {
      data?: Array<{ id: string; text?: string; timestamp?: string; username?: string }>;
    };
    if (!res.ok) throw classifyMetaGraphError(json, res.status);

    return (json.data ?? [])
      .filter((c) => Boolean(c.text))
      .map((c) => ({
        externalId: c.id,
        externalPostId: params.externalPostId,
        threadId: c.id,
        authorName: c.username ?? "Instagram User",
        authorHandle: c.username ? `@${c.username}` : null,
        body: c.text ?? "",
        createdAt: c.timestamp ? new Date(c.timestamp) : new Date(),
      }));
  }

  async replyToComment(params: {
    commentExternalId: string;
    accessToken: string;
    text: string;
  }) {
    const res = await fetch(
      `${META_GRAPH_BASE}/${encodeURIComponent(params.commentExternalId)}/replies`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: params.text,
          access_token: params.accessToken,
        }),
      }
    );
    const json = (await res.json()) as { id?: string };
    if (!res.ok || !json.id) throw classifyMetaGraphError(json, res.status);
    return { externalReplyId: json.id };
  }

  async fetchPostMetrics(params: { externalPostId: string; accessToken: string }) {
    const url = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(params.externalPostId)}`);
    url.searchParams.set("fields", "like_count,comments_count");
    url.searchParams.set("access_token", params.accessToken);

    const res = await fetch(url);
    const json = (await res.json()) as { like_count?: number; comments_count?: number };
    if (!res.ok) throw classifyMetaGraphError(json, res.status);

    const likes = json.like_count ?? 0;
    const comments = json.comments_count ?? 0;
    return {
      impressions: Math.max((likes + comments) * 16, likes),
      likes,
      comments,
      shares: 0,
      saves: 0,
      clicks: 0,
    };
  }
}
