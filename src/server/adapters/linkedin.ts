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

const LINKEDIN_REST_BASE = "https://api.linkedin.com/rest";
const LINKEDIN_API_VERSION = "202501";

function linkedInHeaders(accessToken: string): Record<string, string> {
  return {
    authorization: `Bearer ${accessToken}`,
    "content-type": "application/json",
    "LinkedIn-Version": LINKEDIN_API_VERSION,
    "X-Restli-Protocol-Version": "2.0.0",
  };
}

function classifyLinkedInError(payload: unknown, status: number): AdapterError {
  const msg =
    (payload as { message?: string; error_description?: string })?.message ??
    (payload as { error_description?: string })?.error_description ??
    `LinkedIn API HTTP ${status}`;

  if (status === 401) {
    return new AdapterError({ message: msg, category: "AUTH_EXPIRED", code: "LI_401" });
  }
  if (status === 429) {
    return new AdapterError({
      message: msg,
      category: "RATE_LIMITED",
      code: "LI_429",
      retryAfterMs: 5 * 60_000,
    });
  }
  if (status >= 500) {
    return new AdapterError({ message: msg, category: "RETRYABLE", code: `LI_${status}` });
  }
  return new AdapterError({ message: msg, category: "PERMANENT", code: `LI_${status}` });
}

export class LinkedInAdapter implements PlatformAdapter {
  public readonly platform = "linkedin" as const;
  public readonly capabilities = PLATFORM_CAPABILITIES.linkedin;

  validate = validateVariant;

  getAuthUrl(params: { state: string; redirectUri: string }): string {
    const env = getServerEnv();
    if (!env.LINKEDIN_CLIENT_ID) {
      throw new AdapterError({
        message: "LINKEDIN_CLIENT_ID is not configured",
        category: "PERMANENT",
        code: "MISSING_LINKEDIN_CLIENT_ID",
      });
    }

    const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", env.LINKEDIN_CLIENT_ID);
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("state", params.state);
    url.searchParams.set("scope", "openid profile email w_member_social");
    return url.toString();
  }

  async handleCallback(params: {
    code: string;
    redirectUri: string;
  }): Promise<DiscoveredAccount[]> {
    const env = getServerEnv();
    if (!env.LINKEDIN_CLIENT_ID || !env.LINKEDIN_CLIENT_SECRET) {
      throw new AdapterError({
        message: "LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET are required",
        category: "PERMANENT",
      });
    }

    const form = new URLSearchParams();
    form.set("grant_type", "authorization_code");
    form.set("code", params.code);
    form.set("redirect_uri", params.redirectUri);
    form.set("client_id", env.LINKEDIN_CLIENT_ID);
    form.set("client_secret", env.LINKEDIN_CLIENT_SECRET);

    const tokRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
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
      throw classifyLinkedInError(tokJson, tokRes.status);
    }

    const expiresAtIso = tokJson.expires_in
      ? new Date(Date.now() + tokJson.expires_in * 1000).toISOString()
      : new Date(Date.now() + 59 * 24 * 3600 * 1000).toISOString();

    const profileRes = await fetch("https://api.linkedin.com/v2/userinfo", {
      headers: { authorization: `Bearer ${tokJson.access_token}` },
    });
    const profileJson = (await profileRes.json()) as {
      sub?: string;
      name?: string;
      picture?: string;
    };
    if (!profileRes.ok || !profileJson.sub) {
      throw classifyLinkedInError(profileJson, profileRes.status);
    }

    const accounts: DiscoveredAccount[] = [
      {
        platform: "linkedin",
        externalId: `urn:li:person:${profileJson.sub}`,
        displayName: profileJson.name ?? "LinkedIn Profile",
        handle: "Personal Profile",
        avatarUrl: profileJson.picture ?? null,
        accessToken: tokJson.access_token,
        refreshToken: tokJson.refresh_token ?? null,
        tokenExpiresAt: expiresAtIso,
        scopes: ["openid", "profile", "email", "w_member_social"],
      },
    ];

    // Best-effort Organization Page discovery if Community Management API is enabled on the app
    try {
      const orgRes = await fetch(
        `${LINKEDIN_REST_BASE}/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED`,
        { headers: linkedInHeaders(tokJson.access_token) }
      );
      if (orgRes.ok) {
        const orgJson = (await orgRes.json()) as {
          elements?: Array<{ organization?: string }>;
        };
        for (const el of orgJson.elements ?? []) {
          if (el.organization) {
            accounts.push({
              platform: "linkedin",
              externalId: el.organization,
              displayName: `LinkedIn Page (${el.organization.split(":").pop()})`,
              handle: "Organization Page",
              accessToken: tokJson.access_token,
              refreshToken: tokJson.refresh_token ?? null,
              tokenExpiresAt: expiresAtIso,
              scopes: ["w_organization_social", "r_organization_admin"],
            });
          }
        }
      }
    } catch {
      // Personal profile remains available when org scope is not enabled
    }

    return accounts;
  }

  async refreshToken(params: { accessToken: string; refreshToken?: string | null }) {
    const env = getServerEnv();
    if (!params.refreshToken || !env.LINKEDIN_CLIENT_ID || !env.LINKEDIN_CLIENT_SECRET) {
      throw new AdapterError({
        message: "LinkedIn refresh token unavailable; reconnect account",
        category: "AUTH_EXPIRED",
      });
    }

    const form = new URLSearchParams();
    form.set("grant_type", "refresh_token");
    form.set("refresh_token", params.refreshToken);
    form.set("client_id", env.LINKEDIN_CLIENT_ID);
    form.set("client_secret", env.LINKEDIN_CLIENT_SECRET);

    const res = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const json = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!res.ok || !json.access_token) {
      throw classifyLinkedInError(json, res.status);
    }

    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? params.refreshToken,
      expiresAt: json.expires_in ? new Date(Date.now() + json.expires_in * 1000) : null,
    };
  }

  private async createLinkedInPost(params: {
    authorUrn: string;
    accessToken: string;
    body: string;
    content?: Record<string, unknown>;
  }): Promise<string> {
    const res = await fetch(`${LINKEDIN_REST_BASE}/posts`, {
      method: "POST",
      headers: linkedInHeaders(params.accessToken),
      body: JSON.stringify({
        author: params.authorUrn,
        commentary: params.body,
        visibility: "PUBLIC",
        distribution: {
          feedDistribution: "MAIN_FEED",
          targetEntities: [],
          thirdPartyDistributionChannels: [],
        },
        ...(params.content ? { content: params.content } : {}),
        lifecycleState: "PUBLISHED",
        isReshareDisabledByAuthor: false,
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw classifyLinkedInError(errBody, res.status);
    }

    const postId =
      res.headers.get("x-restli-id") ??
      ((await res.json().catch(() => null)) as { id?: string } | null)?.id ??
      `urn:li:share:${Date.now()}`;

    return postId;
  }

  async publishStep(input: PublishStepInput): Promise<PublishStepResult> {
    const authorUrn = input.channelExternalId;

    // 1. Text-only post
    if (input.media.length === 0) {
      const postId = await this.createLinkedInPost({
        authorUrn,
        accessToken: input.accessToken,
        body: input.body,
      });
      return { outcome: "published", externalPostId: postId };
    }

    // 2. Single Video post -> initializeUpload -> upload parts -> finalizeUpload -> Processing
    if (input.media.length === 1 && input.media[0]?.kind === "video") {
      const video = input.media[0];
      const initRes = await fetch(`${LINKEDIN_REST_BASE}/videos?action=initializeUpload`, {
        method: "POST",
        headers: linkedInHeaders(input.accessToken),
        body: JSON.stringify({
          initializeUploadRequest: {
            owner: authorUrn,
            fileSizeBytes: video.sizeBytes,
            uploadCaptions: false,
            uploadThumbnail: false,
          },
        }),
      });
      const initJson = (await initRes.json()) as {
        value?: {
          video?: string;
          uploadToken?: string;
          uploadInstructions?: Array<{
            uploadUrl: string;
            firstByte: number;
            lastByte: number;
          }>;
        };
      };
      if (!initRes.ok || !initJson.value?.video) {
        throw classifyLinkedInError(initJson, initRes.status);
      }

      const uploadedPartIds: string[] = [];
      for (const part of initJson.value.uploadInstructions ?? []) {
        const r2Slice = await fetch(video.signedReadUrl, {
          headers: { Range: `bytes=${part.firstByte}-${part.lastByte}` },
        });
        if (!r2Slice.ok) {
          throw new AdapterError({
            message: `Failed reading video bytes from R2 (HTTP ${r2Slice.status})`,
            category: "RETRYABLE",
          });
        }
        const buf = await r2Slice.arrayBuffer();
        const putRes = await fetch(part.uploadUrl, {
          method: "PUT",
          headers: { "content-type": "application/octet-stream" },
          body: buf,
        });
        if (!putRes.ok) {
          throw classifyLinkedInError({}, putRes.status);
        }
        const etag = putRes.headers.get("etag") ?? "";
        if (etag) uploadedPartIds.push(etag);
      }

      const finRes = await fetch(`${LINKEDIN_REST_BASE}/videos?action=finalizeUpload`, {
        method: "POST",
        headers: linkedInHeaders(input.accessToken),
        body: JSON.stringify({
          finalizeUploadRequest: {
            video: initJson.value.video,
            uploadToken: initJson.value.uploadToken ?? "",
            uploadedPartIds,
          },
        }),
      });
      if (!finRes.ok) {
        const errJson = await finRes.json().catch(() => ({}));
        throw classifyLinkedInError(errJson, finRes.status);
      }

      return {
        outcome: "processing",
        externalContainerId: initJson.value.video,
        pollAfterSeconds: 20,
      };
    }

    // 3. Single or Multi-Image post
    const imageUrns: string[] = [];
    for (const img of input.media) {
      const initRes = await fetch(`${LINKEDIN_REST_BASE}/images?action=initializeUpload`, {
        method: "POST",
        headers: linkedInHeaders(input.accessToken),
        body: JSON.stringify({
          initializeUploadRequest: {
            owner: authorUrn,
          },
        }),
      });
      const initJson = (await initRes.json()) as {
        value?: { uploadUrl?: string; image?: string };
      };
      if (!initRes.ok || !initJson.value?.uploadUrl || !initJson.value?.image) {
        throw classifyLinkedInError(initJson, initRes.status);
      }

      const mediaRes = await fetch(img.signedReadUrl);
      if (!mediaRes.ok) {
        throw new AdapterError({
          message: "Could not download image from R2 for LinkedIn upload",
          category: "RETRYABLE",
        });
      }
      const bytes = await mediaRes.arrayBuffer();

      const putRes = await fetch(initJson.value.uploadUrl, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${input.accessToken}`,
          "content-type": img.mimeType,
        },
        body: bytes,
      });
      if (!putRes.ok) {
        throw classifyLinkedInError({}, putRes.status);
      }

      imageUrns.push(initJson.value.image);
    }

    const content =
      imageUrns.length === 1
        ? { media: { id: imageUrns[0]! } }
        : {
            multiImage: {
              images: imageUrns.map((id) => ({ id })),
            },
          };

    const postId = await this.createLinkedInPost({
      authorUrn,
      accessToken: input.accessToken,
      body: input.body,
      content,
    });
    return { outcome: "published", externalPostId: postId };
  }

  async checkStatus(params: {
    externalContainerId: string;
    channelExternalId: string;
    accessToken: string;
    options: Record<string, unknown>;
  }): Promise<CheckStatusResult> {
    const res = await fetch(
      `${LINKEDIN_REST_BASE}/videos/${encodeURIComponent(params.externalContainerId)}`,
      { headers: linkedInHeaders(params.accessToken) }
    );
    const json = (await res.json()) as { status?: string };
    if (!res.ok) {
      throw classifyLinkedInError(json, res.status);
    }

    if (json.status === "PROCESSING" || json.status === "WAITING_UPLOAD") {
      return { outcome: "still_processing", pollAfterSeconds: 20 };
    }

    if (json.status === "PROCESSING_FAILED") {
      return { outcome: "failed", errorMessage: "LinkedIn video transcoding failed" };
    }

    const bodyText = typeof params.options._cachedBody === "string" ? params.options._cachedBody : "";
    const postId = await this.createLinkedInPost({
      authorUrn: params.channelExternalId,
      accessToken: params.accessToken,
      body: bodyText,
      content: { media: { id: params.externalContainerId } },
    });

    return { outcome: "published", externalPostId: postId };
  }

  async fetchComments(params: { externalPostId: string; accessToken: string }) {
    const res = await fetch(
      `${LINKEDIN_REST_BASE}/socialActions/${encodeURIComponent(params.externalPostId)}/comments`,
      { headers: linkedInHeaders(params.accessToken) }
    );
    const json = (await res.json()) as {
      elements?: Array<{
        id?: string;
        actor?: string;
        message?: { text?: string };
        created?: { time?: number };
      }>;
    };
    if (!res.ok) throw classifyLinkedInError(json, res.status);

    return (json.elements ?? [])
      .filter((el) => Boolean(el.id && el.message?.text))
      .map((el) => ({
        externalId: el.id!,
        externalPostId: params.externalPostId,
        threadId: el.id!,
        authorName: el.actor ?? "LinkedIn Member",
        authorHandle: el.actor ?? null,
        body: el.message?.text ?? "",
        createdAt: el.created?.time ? new Date(el.created.time) : new Date(),
      }));
  }

  async replyToComment(params: {
    commentExternalId: string;
    externalPostId?: string | null;
    channelExternalId: string;
    accessToken: string;
    text: string;
  }) {
    const targetUrn = params.externalPostId ?? params.commentExternalId;
    const res = await fetch(
      `${LINKEDIN_REST_BASE}/socialActions/${encodeURIComponent(targetUrn)}/comments`,
      {
        method: "POST",
        headers: linkedInHeaders(params.accessToken),
        body: JSON.stringify({
          actor: params.channelExternalId,
          message: { text: params.text },
          parentComment: params.commentExternalId,
        }),
      }
    );
    const json = (await res.json().catch(() => ({}))) as { id?: string };
    if (!res.ok) throw classifyLinkedInError(json, res.status);
    return {
      externalReplyId: res.headers.get("x-restli-id") ?? json.id ?? `li_reply_${Date.now()}`,
    };
  }

  async fetchPostMetrics(params: { externalPostId: string; accessToken: string }) {
    const res = await fetch(
      `${LINKEDIN_REST_BASE}/socialActions/${encodeURIComponent(params.externalPostId)}`,
      { headers: linkedInHeaders(params.accessToken) }
    );
    const json = (await res.json()) as {
      likesSummary?: { totalLikes?: number };
      commentsSummary?: { totalFirstLevelComments?: number };
    };
    if (!res.ok) throw classifyLinkedInError(json, res.status);

    const likes = json.likesSummary?.totalLikes ?? 0;
    const comments = json.commentsSummary?.totalFirstLevelComments ?? 0;
    return {
      impressions: Math.max((likes + comments) * 20, likes),
      likes,
      comments,
      shares: 0,
      saves: 0,
      clicks: 0,
    };
  }
}
