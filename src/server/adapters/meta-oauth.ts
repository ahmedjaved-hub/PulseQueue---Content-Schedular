import { getServerEnv } from "@/lib/env";
import { AdapterError, type DiscoveredAccount } from "./types";

export const META_GRAPH_BASE = "https://graph.facebook.com/v21.0";

const META_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "instagram_basic",
  "instagram_content_publish",
  "business_management",
].join(",");

export function buildMetaOAuthUrl(params: { state: string; redirectUri: string }): string {
  const env = getServerEnv();
  if (!env.META_APP_ID) {
    throw new AdapterError({
      message: "META_APP_ID is not configured in environment variables",
      category: "PERMANENT",
      code: "MISSING_META_APP_ID",
    });
  }

  const url = new URL("https://www.facebook.com/v21.0/dialog/oauth");
  url.searchParams.set("client_id", env.META_APP_ID);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("state", params.state);
  url.searchParams.set("scope", META_SCOPES);
  url.searchParams.set("response_type", "code");
  return url.toString();
}

export function classifyMetaGraphError(payload: unknown, httpStatus: number): AdapterError {
  const errObj = (payload as { error?: { message?: string; code?: number; error_subcode?: number } })
    ?.error;
  const message = errObj?.message ?? `Meta Graph API HTTP ${httpStatus}`;
  const code = errObj?.code ?? httpStatus;

  if (code === 190 || httpStatus === 401) {
    return new AdapterError({
      message,
      category: "AUTH_EXPIRED",
      code: `META_${code}`,
    });
  }

  if (code === 4 || code === 17 || code === 32 || code === 613 || httpStatus === 429) {
    return new AdapterError({
      message,
      category: "RATE_LIMITED",
      code: `META_${code}`,
      retryAfterMs: 5 * 60_000,
    });
  }

  if (httpStatus >= 500 || code === 1 || code === 2) {
    return new AdapterError({
      message,
      category: "RETRYABLE",
      code: `META_${code}`,
    });
  }

  return new AdapterError({
    message,
    category: "PERMANENT",
    code: `META_${code}`,
  });
}

interface MetaPageNode {
  id: string;
  name: string;
  access_token?: string;
  picture?: { data?: { url?: string } };
  instagram_business_account?: {
    id: string;
    username?: string;
    name?: string;
    profile_picture_url?: string;
  };
}

/**
 * Exchanges OAuth code for a short-lived user token -> 60-day long-lived user token,
 * then discovers all managed Facebook Pages AND linked Instagram Business/Creator accounts.
 */
export async function exchangeMetaCodeAndDiscoverAccounts(params: {
  code: string;
  redirectUri: string;
}): Promise<DiscoveredAccount[]> {
  const env = getServerEnv();
  if (!env.META_APP_ID || !env.META_APP_SECRET) {
    throw new AdapterError({
      message: "META_APP_ID and META_APP_SECRET must be set",
      category: "PERMANENT",
    });
  }

  // 1. Exchange code -> short-lived user token
  const tokenUrl = new URL(`${META_GRAPH_BASE}/oauth/access_token`);
  tokenUrl.searchParams.set("client_id", env.META_APP_ID);
  tokenUrl.searchParams.set("client_secret", env.META_APP_SECRET);
  tokenUrl.searchParams.set("redirect_uri", params.redirectUri);
  tokenUrl.searchParams.set("code", params.code);

  const shortRes = await fetch(tokenUrl);
  const shortJson = (await shortRes.json()) as { access_token?: string };
  if (!shortRes.ok || !shortJson.access_token) {
    throw classifyMetaGraphError(shortJson, shortRes.status);
  }

  // 2. Exchange short-lived -> 60-day long-lived user token
  const longUrl = new URL(`${META_GRAPH_BASE}/oauth/access_token`);
  longUrl.searchParams.set("grant_type", "fb_exchange_token");
  longUrl.searchParams.set("client_id", env.META_APP_ID);
  longUrl.searchParams.set("client_secret", env.META_APP_SECRET);
  longUrl.searchParams.set("fb_exchange_token", shortJson.access_token);

  const longRes = await fetch(longUrl);
  const longJson = (await longRes.json()) as { access_token?: string; expires_in?: number };
  const userAccessToken = longJson.access_token ?? shortJson.access_token;
  const expiresAtIso = longJson.expires_in
    ? new Date(Date.now() + longJson.expires_in * 1000).toISOString()
    : new Date(Date.now() + 59 * 24 * 3600 * 1000).toISOString();

  // 3. Discover Facebook Pages + linked Instagram Business/Creator accounts
  const accountsUrl = new URL(`${META_GRAPH_BASE}/me/accounts`);
  accountsUrl.searchParams.set(
    "fields",
    "id,name,access_token,picture{url},instagram_business_account{id,username,name,profile_picture_url}"
  );
  accountsUrl.searchParams.set("access_token", userAccessToken);

  const pagesRes = await fetch(accountsUrl);
  const pagesJson = (await pagesRes.json()) as { data?: MetaPageNode[] };
  if (!pagesRes.ok) {
    throw classifyMetaGraphError(pagesJson, pagesRes.status);
  }

  const discovered: DiscoveredAccount[] = [];
  for (const page of pagesJson.data ?? []) {
    const pageToken = page.access_token ?? userAccessToken;
    discovered.push({
      platform: "facebook",
      externalId: page.id,
      displayName: page.name,
      handle: `fb.com/${page.id}`,
      avatarUrl: page.picture?.data?.url ?? null,
      accessToken: pageToken,
      tokenExpiresAt: expiresAtIso,
      scopes: META_SCOPES.split(","),
    });

    const ig = page.instagram_business_account;
    if (ig?.id) {
      discovered.push({
        platform: "instagram",
        externalId: ig.id,
        displayName: ig.name ?? ig.username ?? `${page.name} (Instagram)`,
        handle: ig.username ? `@${ig.username}` : null,
        avatarUrl: ig.profile_picture_url ?? page.picture?.data?.url ?? null,
        accessToken: userAccessToken,
        tokenExpiresAt: expiresAtIso,
        scopes: META_SCOPES.split(","),
        metadata: { linkedFacebookPageId: page.id },
      });
    }
  }

  return discovered;
}

export async function refreshMetaLongLivedToken(params: {
  accessToken: string;
}): Promise<{ accessToken: string; expiresAt: Date }> {
  const env = getServerEnv();
  if (!env.META_APP_ID || !env.META_APP_SECRET) {
    throw new AdapterError({
      message: "META_APP_ID and META_APP_SECRET are required to refresh Meta tokens",
      category: "PERMANENT",
    });
  }

  const url = new URL(`${META_GRAPH_BASE}/oauth/access_token`);
  url.searchParams.set("grant_type", "fb_exchange_token");
  url.searchParams.set("client_id", env.META_APP_ID);
  url.searchParams.set("client_secret", env.META_APP_SECRET);
  url.searchParams.set("fb_exchange_token", params.accessToken);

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
