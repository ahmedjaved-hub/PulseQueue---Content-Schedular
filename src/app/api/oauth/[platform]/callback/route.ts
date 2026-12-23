import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { oauthPendingSessions } from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import { SUPPORTED_PLATFORMS, type SocialPlatform } from "@/lib/validation/platforms";
import { getPlatformAdapter } from "@/server/adapters/registry";
import { assertCan } from "@/server/core/permissions";
import { getCurrentUser, getWorkspaceContextBySlug } from "@/server/core/session";
import { timingSafeSecretEquals } from "@/server/crypto/webhook-verify";
import { encryptToken } from "@/server/crypto/token-vault";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ platform: string }> }
) {
  const { platform } = await context.params;
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const oauthError = request.nextUrl.searchParams.get("error_description");

  const cookieStore = await cookies();
  const expectedState = cookieStore.get("pq_oauth_state")?.value ?? "";
  cookieStore.delete("pq_oauth_state");

  const [, workspaceSlug = "app"] = (state ?? expectedState).split(":");

  if (oauthError) {
    return NextResponse.redirect(
      new URL(
        `/${workspaceSlug}/settings/channels?error=${encodeURIComponent(oauthError)}`,
        request.url
      )
    );
  }

  if (
    !code ||
    !state ||
    !expectedState ||
    !timingSafeSecretEquals(state, expectedState) ||
    !(SUPPORTED_PLATFORMS as readonly string[]).includes(platform)
  ) {
    return NextResponse.redirect(
      new URL(
        `/${workspaceSlug}/settings/channels?error=Invalid+or+expired+OAuth+state`,
        request.url
      )
    );
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const wsCtx = await getWorkspaceContextBySlug(workspaceSlug, user.id);
  if (!wsCtx) {
    return NextResponse.redirect(new URL("/app", request.url));
  }
  assertCan(wsCtx.role, "channel:manage");

  const env = getServerEnv();
  const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const redirectUri = `${baseUrl}/api/oauth/${platform}/callback`;

  try {
    const adapter = getPlatformAdapter(platform as SocialPlatform);
    const discovered = await adapter.handleCallback({ code, redirectUri });

    if (discovered.length === 0) {
      return NextResponse.redirect(
        new URL(
          `/${workspaceSlug}/settings/channels?error=No+Facebook+Pages+or+Instagram+Business+accounts+found`,
          request.url
        )
      );
    }

    const encryptedPayload = encryptToken(
      JSON.stringify(discovered),
      env.TOKEN_ENCRYPTION_KEYS
    );

    const db = getDb();
    const [pending] = await db
      .insert(oauthPendingSessions)
      .values({
        workspaceId: wsCtx.workspace.id,
        userId: user.id,
        platform: platform as SocialPlatform,
        encryptedPayload,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      })
      .returning();

    return NextResponse.redirect(
      new URL(
        `/${workspaceSlug}/settings/channels/select?session=${encodeURIComponent(pending!.id)}`,
        request.url
      )
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "OAuth token exchange failed";
    return NextResponse.redirect(
      new URL(
        `/${workspaceSlug}/settings/channels?error=${encodeURIComponent(msg)}`,
        request.url
      )
    );
  }
}
