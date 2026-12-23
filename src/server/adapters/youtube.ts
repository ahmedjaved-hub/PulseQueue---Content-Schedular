import { getServerEnv } from "@/lib/env";
import { PLATFORM_CAPABILITIES, validateVariant } from "@/lib/validation/platforms";
import {
  AdapterError,
  type CheckStatusResult,
  type DiscoveredAccount,
  type PlatformAdapter,
  type PublishStepInput,
  type PublishStepResult,
} from "./types";

/**
 * YouTube Resumable Upload API mandates every non-final chunk be a multiple of 256 KB.
 * 8 MB = 32 * 256 KB = 8,388,608 bytes (low Node memory footprint + fast R2 Range streaming).
 */
export const YOUTUBE_CHUNK_BYTES = 8 * 1024 * 1024;
const INVOCATION_SAFE_BUDGET_MS = 32_000;

const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
].join(" ");

function classifyYouTubeError(payload: unknown, status: number): AdapterError {
  const errObj = (
    payload as {
      error?: { message?: string; errors?: Array<{ reason?: string }> };
    }
  )?.error;
  const message = errObj?.message ?? `YouTube Data API HTTP ${status}`;
  const reason = errObj?.errors?.[0]?.reason ?? "";

  if (status === 401 || reason === "authError") {
    return new AdapterError({ message, category: "AUTH_EXPIRED", code: "YT_401" });
  }
  if (
    status === 429 ||
    reason === "quotaExceeded" ||
    reason === "rateLimitExceeded" ||
    reason === "uploadLimitExceeded"
  ) {
    return new AdapterError({
      message,
      category: reason === "quotaExceeded" ? "PERMANENT" : "RATE_LIMITED",
      code: `YT_${reason || status}`,
      retryAfterMs: 15 * 60_000,
    });
  }
  if (status >= 500 || status === 408) {
    return new AdapterError({ message, category: "RETRYABLE", code: `YT_${status}` });
  }
  return new AdapterError({ message, category: "PERMANENT", code: `YT_${status}` });
}

function ensureShortsHashtag(text: string): string {
  if (/#shorts\b/i.test(text)) return text;
  return text.trim() ? `${text.trim()} #Shorts` : "#Shorts";
}

export class YouTubeShortsAdapter implements PlatformAdapter {
  public readonly platform = "youtube" as const;
  public readonly capabilities = PLATFORM_CAPABILITIES.youtube;

  validate = validateVariant;

  getAuthUrl(params: { state: string; redirectUri: string }): string {
    const env = getServerEnv();
    if (!env.GOOGLE_CLIENT_ID) {
      throw new AdapterError({
        message: "GOOGLE_CLIENT_ID is not configured",
        category: "PERMANENT",
        code: "MISSING_GOOGLE_CLIENT_ID",
      });
    }

    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", YOUTUBE_SCOPES);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("state", params.state);
    return url.toString();
  }

  async handleCallback(params: {
    code: string;
    redirectUri: string;
  }): Promise<DiscoveredAccount[]> {
    const env = getServerEnv();
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      throw new AdapterError({
        message: "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required",
        category: "PERMANENT",
      });
    }

    const form = new URLSearchParams();
    form.set("code", params.code);
    form.set("client_id", env.GOOGLE_CLIENT_ID);
    form.set("client_secret", env.GOOGLE_CLIENT_SECRET);
    form.set("redirect_uri", params.redirectUri);
    form.set("grant_type", "authorization_code");

    const tokRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const tokJson = (await tokRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!tokRes.ok || !tokJson.access_token) {
      throw classifyYouTubeError(tokJson, tokRes.status);
    }

    const expiresAtIso = tokJson.expires_in
      ? new Date(Date.now() + tokJson.expires_in * 1000).toISOString()
      : new Date(Date.now() + 3500 * 1000).toISOString();

    const chRes = await fetch(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      {
        headers: { authorization: `Bearer ${tokJson.access_token}` },
      }
    );
    const chJson = (await chRes.json()) as {
      items?: Array<{
        id: string;
        snippet?: {
          title?: string;
          customUrl?: string;
          thumbnails?: { default?: { url?: string } };
        };
      }>;
    };
    if (!chRes.ok) {
      throw classifyYouTubeError(chJson, chRes.status);
    }

    return (chJson.items ?? []).map((item) => ({
      platform: "youtube" as const,
      externalId: item.id,
      displayName: item.snippet?.title ?? "YouTube Channel",
      handle: item.snippet?.customUrl ?? null,
      avatarUrl: item.snippet?.thumbnails?.default?.url ?? null,
      accessToken: tokJson.access_token!,
      refreshToken: tokJson.refresh_token ?? null,
      tokenExpiresAt: expiresAtIso,
      scopes: YOUTUBE_SCOPES.split(" "),
    }));
  }

  async refreshToken(params: { accessToken: string; refreshToken?: string | null }) {
    const env = getServerEnv();
    if (!params.refreshToken || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      throw new AdapterError({
        message: "Google OAuth refresh token missing; reconnect YouTube channel",
        category: "AUTH_EXPIRED",
      });
    }

    const form = new URLSearchParams();
    form.set("client_id", env.GOOGLE_CLIENT_ID);
    form.set("client_secret", env.GOOGLE_CLIENT_SECRET);
    form.set("refresh_token", params.refreshToken);
    form.set("grant_type", "refresh_token");

    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!res.ok || !json.access_token) {
      throw classifyYouTubeError(json, res.status);
    }

    return {
      accessToken: json.access_token,
      refreshToken: params.refreshToken,
      expiresAt: new Date(Date.now() + (json.expires_in ?? 3500) * 1000),
    };
  }

  /**
   * Streams 256 KB-aligned 8 MB byte ranges from R2 to YouTube's resumable upload session URI.
   * Loops within a 32s safety budget per serverless call and returns `chunk_continue` with saved
   * `{ ytUploadUrl, ytNextOffset, ytTotalBytes }` whenever remaining chunks need a fresh invocation.
   */
  async publishStep(input: PublishStepInput): Promise<PublishStepResult> {
    const video = input.media[0];
    if (!video || video.kind !== "video") {
      throw new AdapterError({
        message: "YouTube Shorts requires a video attachment",
        category: "PERMANENT",
        code: "YT_VIDEO_REQUIRED",
      });
    }

    const stepStartedAt = Date.now();
    const totalBytes = video.sizeBytes;
    const chunkSize =
      typeof input.options.ytChunkBytes === "number" &&
      input.options.ytChunkBytes % (256 * 1024) === 0
        ? input.options.ytChunkBytes
        : YOUTUBE_CHUNK_BYTES;

    const maxChunksThisRun =
      typeof input.options.maxChunksPerInvocation === "number"
        ? input.options.maxChunksPerInvocation
        : Number.POSITIVE_INFINITY;

    let uploadUrl =
      typeof input.options.ytUploadUrl === "string" ? input.options.ytUploadUrl : null;
    let offset =
      typeof input.options.ytNextOffset === "number" ? input.options.ytNextOffset : 0;

    // Step 0: Initiate YouTube Resumable Upload Session if not started yet
    if (!uploadUrl) {
      const rawTitle =
        typeof input.options.title === "string" && input.options.title.trim()
          ? input.options.title.trim()
          : input.body.slice(0, 80).trim() || "New Short";
      const privacyStatus =
        input.options.visibility === "private" || input.options.visibility === "unlisted"
          ? input.options.visibility
          : "public";

      const initRes = await fetch(
        "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${input.accessToken}`,
            "content-type": "application/json; charset=UTF-8",
            "X-Upload-Content-Length": String(totalBytes),
            "X-Upload-Content-Type": video.mimeType || "video/mp4",
          },
          body: JSON.stringify({
            snippet: {
              title: rawTitle.slice(0, 100),
              description: ensureShortsHashtag(input.body),
              categoryId: "22",
            },
            status: {
              privacyStatus,
              selfDeclaredMadeForKids: false,
            },
          }),
        }
      );

      if (!initRes.ok) {
        const errBody = await initRes.json().catch(() => ({}));
        throw classifyYouTubeError(errBody, initRes.status);
      }

      uploadUrl = initRes.headers.get("location");
      if (!uploadUrl) {
        throw new AdapterError({
          message: "YouTube did not return a resumable upload Location header",
          category: "RETRYABLE",
        });
      }
      offset = 0;
    }

    let chunksSentThisRun = 0;

    while (offset < totalBytes) {
      const endByte = Math.min(offset + chunkSize - 1, totalBytes - 1);
      const expectedSliceLength = endByte - offset + 1;

      // Stream strictly this 8 MB slice from Cloudflare R2
      const r2Res = await fetch(video.signedReadUrl, {
        headers: {
          Range: `bytes=${offset}-${endByte}`,
        },
      });

      if (!r2Res.ok) {
        throw new AdapterError({
          message: `Failed streaming byte range ${offset}-${endByte} from R2 (HTTP ${r2Res.status})`,
          category: "RETRYABLE",
        });
      }

      const chunkBuffer = await r2Res.arrayBuffer();

      const putRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          "content-length": String(chunkBuffer.byteLength || expectedSliceLength),
          "content-range": `bytes ${offset}-${endByte}/${totalBytes}`,
          "content-type": video.mimeType || "video/mp4",
        },
        body: chunkBuffer,
      });

      chunksSentThisRun += 1;

      // Intermediate chunk acknowledged by YouTube (`308 Resume Incomplete`)
      if (putRes.status === 308) {
        const rangeHeader = putRes.headers.get("range");
        const match = rangeHeader?.match(/bytes=0-(\d+)/i);
        offset = match?.[1] ? Number(match[1]) + 1 : endByte + 1;

        const budgetElapsed = Date.now() - stepStartedAt >= INVOCATION_SAFE_BUDGET_MS;
        const hitChunkCap = chunksSentThisRun >= maxChunksThisRun;

        if (offset < totalBytes && (budgetElapsed || hitChunkCap)) {
          return {
            outcome: "chunk_continue",
            updatedOptions: {
              ...input.options,
              ytUploadUrl: uploadUrl,
              ytNextOffset: offset,
              ytTotalBytes: totalBytes,
            },
          };
        }
        continue;
      }

      // Final chunk completed (`200 OK` or `201 Created`)
      if (putRes.ok) {
        const doneJson = (await putRes.json()) as { id?: string };
        if (!doneJson.id) {
          throw new AdapterError({
            message: "YouTube upload succeeded without returning a video ID",
            category: "PERMANENT",
          });
        }
        return {
          outcome: "processing",
          externalContainerId: doneJson.id,
          pollAfterSeconds: 20,
        };
      }

      // Expired resumable session (`404` / `410`) -> clear session URL so retry restarts cleanly
      if (putRes.status === 404 || putRes.status === 410) {
        throw new AdapterError({
          message: "YouTube resumable upload session expired; restarting upload",
          category: "RETRYABLE",
          code: "YT_SESSION_EXPIRED",
        });
      }

      const errJson = await putRes.json().catch(() => ({}));
      throw classifyYouTubeError(errJson, putRes.status);
    }

    throw new AdapterError({
      message: "YouTube chunk loop exited unexpectedly before completion",
      category: "RETRYABLE",
    });
  }

  async checkStatus(params: {
    externalContainerId: string;
    accessToken: string;
  }): Promise<CheckStatusResult> {
    const url = new URL("https://www.googleapis.com/youtube/v3/videos");
    url.searchParams.set("part", "status,processingDetails");
    url.searchParams.set("id", params.externalContainerId);

    const res = await fetch(url, {
      headers: { authorization: `Bearer ${params.accessToken}` },
    });
    const json = (await res.json()) as {
      items?: Array<{
        status?: { uploadStatus?: string; rejectionReason?: string };
        processingDetails?: { processingStatus?: string };
      }>;
    };

    if (!res.ok) {
      throw classifyYouTubeError(json, res.status);
    }

    const item = json.items?.[0];
    if (!item) {
      return { outcome: "still_processing", pollAfterSeconds: 20 };
    }

    const uploadStatus = item.status?.uploadStatus;
    const procStatus = item.processingDetails?.processingStatus;

    if (uploadStatus === "rejected" || uploadStatus === "failed" || procStatus === "failed" || procStatus === "terminated") {
      return {
        outcome: "failed",
        errorMessage: `YouTube rejected video (${item.status?.rejectionReason ?? procStatus ?? uploadStatus})`,
      };
    }

    if (procStatus === "processing") {
      return { outcome: "still_processing", pollAfterSeconds: 25 };
    }

    return {
      outcome: "published",
      externalPostId: params.externalContainerId,
    };
  }

  async fetchComments(params: { externalPostId: string; accessToken: string }) {
    const url = new URL("https://www.googleapis.com/youtube/v3/commentThreads");
    url.searchParams.set("part", "snippet");
    url.searchParams.set("videoId", params.externalPostId);
    url.searchParams.set("maxResults", "50");

    const res = await fetch(url, {
      headers: { authorization: `Bearer ${params.accessToken}` },
    });
    const json = (await res.json()) as {
      items?: Array<{
        id: string;
        snippet?: {
          topLevelComment?: {
            id?: string;
            snippet?: {
              authorDisplayName?: string;
              authorProfileImageUrl?: string;
              textOriginal?: string;
              publishedAt?: string;
            };
          };
        };
      }>;
    };
    if (!res.ok) throw classifyYouTubeError(json, res.status);

    return (json.items ?? [])
      .map((item) => {
        const top = item.snippet?.topLevelComment;
        const s = top?.snippet;
        if (!top?.id || !s?.textOriginal) return null;
        return {
          externalId: top.id,
          externalPostId: params.externalPostId,
          threadId: top.id,
          authorName: s.authorDisplayName ?? "YouTube Viewer",
          authorAvatarUrl: s.authorProfileImageUrl ?? null,
          body: s.textOriginal,
          createdAt: s.publishedAt ? new Date(s.publishedAt) : new Date(),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }

  async replyToComment(params: {
    commentExternalId: string;
    accessToken: string;
    text: string;
  }) {
    const res = await fetch("https://www.googleapis.com/youtube/v3/comments?part=snippet", {
      method: "POST",
      headers: {
        authorization: `Bearer ${params.accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        snippet: {
          parentId: params.commentExternalId,
          textOriginal: params.text,
        },
      }),
    });
    const json = (await res.json()) as { id?: string };
    if (!res.ok || !json.id) throw classifyYouTubeError(json, res.status);
    return { externalReplyId: json.id };
  }

  async fetchPostMetrics(params: { externalPostId: string; accessToken: string }) {
    const url = new URL("https://www.googleapis.com/youtube/v3/videos");
    url.searchParams.set("part", "statistics");
    url.searchParams.set("id", params.externalPostId);

    const res = await fetch(url, {
      headers: { authorization: `Bearer ${params.accessToken}` },
    });
    const json = (await res.json()) as {
      items?: Array<{
        statistics?: {
          viewCount?: string;
          likeCount?: string;
          commentCount?: string;
        };
      }>;
    };
    if (!res.ok) throw classifyYouTubeError(json, res.status);

    const stats = json.items?.[0]?.statistics;
    return {
      impressions: Number(stats?.viewCount ?? 0),
      likes: Number(stats?.likeCount ?? 0),
      comments: Number(stats?.commentCount ?? 0),
      shares: 0,
      saves: 0,
      clicks: 0,
    };
  }
}
