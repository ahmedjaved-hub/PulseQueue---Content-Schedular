import { getServerEnv } from "@/lib/env";
import { PLATFORM_CAPABILITIES, validateVariant } from "@/lib/validation/platforms";
import { classifyMetaGraphError } from "./meta-oauth";
import {
  AdapterError,
  type CheckStatusResult,
  type DiscoveredAccount,
  type PlatformAdapter,
  type PublishStepInput,
  type PublishStepResult,
} from "./types";

const THREADS_GRAPH_BASE = "https://graph.threads.net/v1.0";
const THREADS_SCOPES = [
  "threads_basic",
  "threads_content_publish",
  "threads_manage_replies",
  "threads_manage_insights",
].join(",");

export class ThreadsAdapter implements PlatformAdapter {
  public readonly platform = "threads" as const;
  public readonly capabilities = PLATFORM_CAPABILITIES.threads;

  validate = validateVariant;

  getAuthUrl(params: { state: string; redirectUri: string }): string {
    const env = getServerEnv();
    const appId = env.THREADS_APP_ID ?? env.META_APP_ID;
    if (!appId) {
      throw new AdapterError({
        message: "THREADS_APP_ID (or META_APP_ID) is not configured",
        category: "PERMANENT",
        code: "MISSING_THREADS_APP_ID",
      });
    }

    const url = new URL("https://threads.net/oauth/authorize");
    url.searchParams.set("client_id", appId);
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("scope", THREADS_SCOPES);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("state", params.state);
    return url.toString();
  }

  async handleCallback(params: {
    code: string;
    redirectUri: string;
  }): Promise<DiscoveredAccount[]> {
    const env = getServerEnv();
    const appId = env.THREADS_APP_ID ?? env.META_APP_ID;
    const appSecret = env.THREADS_APP_SECRET ?? env.META_APP_SECRET;

    if (!appId || !appSecret) {
      throw new AdapterError({
        message: "THREADS_APP_ID and THREADS_APP_SECRET are required",
        category: "PERMANENT",
      });
    }

    const form = new URLSearchParams();
    form.set("client_id", appId);
    form.set("client_secret", appSecret);
    form.set("grant_type", "authorization_code");
    form.set("redirect_uri", params.redirectUri);
    form.set("code", params.code);

    const shortRes = await fetch("https://graph.threads.net/oauth/access_token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const shortJson = (await shortRes.json()) as { access_token?: string };
    if (!shortRes.ok || !shortJson.access_token) {
      throw classifyMetaGraphError(shortJson, shortRes.status);
    }

    // Exchange for 60-day long-lived Threads token
    const longUrl = new URL("https://graph.threads.net/access_token");
    longUrl.searchParams.set("grant_type", "th_exchange_token");
    longUrl.searchParams.set("client_secret", appSecret);
    longUrl.searchParams.set("access_token", shortJson.access_token);

    const longRes = await fetch(longUrl);
    const longJson = (await longRes.json()) as { access_token?: string; expires_in?: number };
    const finalToken = longJson.access_token ?? shortJson.access_token;
    const expiresAtIso = longJson.expires_in
      ? new Date(Date.now() + longJson.expires_in * 1000).toISOString()
      : new Date(Date.now() + 59 * 24 * 3600 * 1000).toISOString();

    const meUrl = new URL(`${THREADS_GRAPH_BASE}/me`);
    meUrl.searchParams.set("fields", "id,username,name,threads_profile_picture_url");
    meUrl.searchParams.set("access_token", finalToken);

    const meRes = await fetch(meUrl);
    const meJson = (await meRes.json()) as {
      id?: string;
      username?: string;
      name?: string;
      threads_profile_picture_url?: string;
    };
    if (!meRes.ok || !meJson.id) {
      throw classifyMetaGraphError(meJson, meRes.status);
    }

    return [
      {
        platform: "threads",
        externalId: meJson.id,
        displayName: meJson.name ?? meJson.username ?? "Threads Profile",
        handle: meJson.username ? `@${meJson.username}` : null,
        avatarUrl: meJson.threads_profile_picture_url ?? null,
        accessToken: finalToken,
        tokenExpiresAt: expiresAtIso,
        scopes: THREADS_SCOPES.split(","),
      },
    ];
  }

  async refreshToken(params: { accessToken: string }) {
    const url = new URL("https://graph.threads.net/refresh_access_token");
    url.searchParams.set("grant_type", "th_refresh_token");
    url.searchParams.set("access_token", params.accessToken);

    const res = await fetch(url);
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!res.ok || !json.access_token) {
      throw classifyMetaGraphError(json, res.status);
    }

    return {
      accessToken: json.access_token,
      expiresAt: json.expires_in
        ? new Date(Date.now() + json.expires_in * 1000)
        : new Date(Date.now() + 59 * 24 * 3600 * 1000),
    };
  }

  async publishStep(input: PublishStepInput): Promise<PublishStepResult> {
    const userId = input.channelExternalId;

    // Text-only Thread
    if (input.media.length === 0) {
      const res = await fetch(`${THREADS_GRAPH_BASE}/${encodeURIComponent(userId)}/threads`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          media_type: "TEXT",
          text: input.body,
          access_token: input.accessToken,
        }),
      });
      const json = (await res.json()) as { id?: string };
      if (!res.ok || !json.id) {
        throw classifyMetaGraphError(json, res.status);
      }

      return {
        outcome: "processing",
        externalContainerId: json.id,
        pollAfterSeconds: 5,
      };
    }

    // Single Image or Video Thread
    if (input.media.length === 1) {
      const item = input.media[0]!;
      const payload =
        item.kind === "video"
          ? {
              media_type: "VIDEO",
              video_url: item.signedReadUrl,
              text: input.body,
              access_token: input.accessToken,
            }
          : {
              media_type: "IMAGE",
              image_url: item.signedReadUrl,
              text: input.body,
              access_token: input.accessToken,
            };

      const res = await fetch(`${THREADS_GRAPH_BASE}/${encodeURIComponent(userId)}/threads`, {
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
        pollAfterSeconds: item.kind === "video" ? 30 : 10,
      };
    }

    // Carousel Thread (2..20 items)
    const childIds: string[] = [];
    let hasVideo = false;
    for (const item of input.media) {
      if (item.kind === "video") hasVideo = true;
      const childRes = await fetch(
        `${THREADS_GRAPH_BASE}/${encodeURIComponent(userId)}/threads`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            item.kind === "video"
              ? {
                  media_type: "VIDEO",
                  video_url: item.signedReadUrl,
                  is_carousel_item: true,
                  access_token: input.accessToken,
                }
              : {
                  media_type: "IMAGE",
                  image_url: item.signedReadUrl,
                  is_carousel_item: true,
                  access_token: input.accessToken,
                }
          ),
        }
      );
      const childJson = (await childRes.json()) as { id?: string };
      if (!childRes.ok || !childJson.id) {
        throw classifyMetaGraphError(childJson, childRes.status);
      }
      childIds.push(childJson.id);
    }

    const parentRes = await fetch(
      `${THREADS_GRAPH_BASE}/${encodeURIComponent(userId)}/threads`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          media_type: "CAROUSEL",
          children: childIds.join(","),
          text: input.body,
          access_token: input.accessToken,
        }),
      }
    );
    const parentJson = (await parentRes.json()) as { id?: string };
    if (!parentRes.ok || !parentJson.id) {
      throw classifyMetaGraphError(parentJson, parentRes.status);
    }

    return {
      outcome: "processing",
      externalContainerId: parentJson.id,
      pollAfterSeconds: hasVideo ? 35 : 15,
    };
  }

  async checkStatus(params: {
    externalContainerId: string;
    channelExternalId: string;
    accessToken: string;
  }): Promise<CheckStatusResult> {
    const statusUrl = new URL(
      `${THREADS_GRAPH_BASE}/${encodeURIComponent(params.externalContainerId)}`
    );
    statusUrl.searchParams.set("fields", "status,error_message");
    statusUrl.searchParams.set("access_token", params.accessToken);

    const statusRes = await fetch(statusUrl);
    const statusJson = (await statusRes.json()) as {
      status?: "EXPIRED" | "ERROR" | "FINISHED" | "IN_PROGRESS" | "PUBLISHED";
      error_message?: string;
    };

    if (!statusRes.ok) {
      throw classifyMetaGraphError(statusJson, statusRes.status);
    }

    if (statusJson.status === "IN_PROGRESS") {
      return { outcome: "still_processing", pollAfterSeconds: 20 };
    }

    if (statusJson.status === "ERROR" || statusJson.status === "EXPIRED") {
      return {
        outcome: "failed",
        errorMessage:
          statusJson.error_message ?? `Threads container failed (${statusJson.status})`,
      };
    }

    const publishRes = await fetch(
      `${THREADS_GRAPH_BASE}/${encodeURIComponent(params.channelExternalId)}/threads_publish`,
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
    const url = new URL(
      `${THREADS_GRAPH_BASE}/${encodeURIComponent(params.externalPostId)}/replies`
    );
    url.searchParams.set("fields", "id,text,timestamp,username");
    url.searchParams.set("access_token", params.accessToken);

    const res = await fetch(url);
    const json = (await res.json()) as {
      data?: Array<{ id: string; text?: string; timestamp?: string; username?: string }>;
    };
    if (!res.ok) throw classifyMetaGraphError(json, res.status);

    return (json.data ?? [])
      .filter((r) => Boolean(r.text))
      .map((r) => ({
        externalId: r.id,
        externalPostId: params.externalPostId,
        threadId: r.id,
        authorName: r.username ?? "Threads User",
        authorHandle: r.username ? `@${r.username}` : null,
        body: r.text ?? "",
        createdAt: r.timestamp ? new Date(r.timestamp) : new Date(),
      }));
  }

  async replyToComment(params: {
    commentExternalId: string;
    channelExternalId: string;
    accessToken: string;
    text: string;
  }) {
    const createRes = await fetch(
      `${THREADS_GRAPH_BASE}/${encodeURIComponent(params.channelExternalId)}/threads`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          media_type: "TEXT",
          text: params.text,
          reply_to_id: params.commentExternalId,
          access_token: params.accessToken,
        }),
      }
    );
    const createJson = (await createRes.json()) as { id?: string };
    if (!createRes.ok || !createJson.id) throw classifyMetaGraphError(createJson, createRes.status);

    const pubRes = await fetch(
      `${THREADS_GRAPH_BASE}/${encodeURIComponent(params.channelExternalId)}/threads_publish`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          creation_id: createJson.id,
          access_token: params.accessToken,
        }),
      }
    );
    const pubJson = (await pubRes.json()) as { id?: string };
    if (!pubRes.ok || !pubJson.id) throw classifyMetaGraphError(pubJson, pubRes.status);
    return { externalReplyId: pubJson.id };
  }

  async fetchPostMetrics(params: { externalPostId: string; accessToken: string }) {
    const url = new URL(
      `${THREADS_GRAPH_BASE}/${encodeURIComponent(params.externalPostId)}/insights`
    );
    url.searchParams.set("metric", "views,likes,replies,reposts");
    url.searchParams.set("access_token", params.accessToken);

    const res = await fetch(url);
    const json = (await res.json()) as {
      data?: Array<{ name?: string; values?: Array<{ value?: number }> }>;
    };
    if (!res.ok) throw classifyMetaGraphError(json, res.status);

    const readMetric = (name: string) =>
      json.data?.find((d) => d.name === name)?.values?.[0]?.value ?? 0;

    return {
      impressions: readMetric("views"),
      likes: readMetric("likes"),
      comments: readMetric("replies"),
      shares: readMetric("reposts"),
      saves: 0,
      clicks: 0,
    };
  }
}
