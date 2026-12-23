import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { getServerEnv } from "@/lib/env";
import { SUPPORTED_PLATFORMS, type SocialPlatform } from "@/lib/validation/platforms";
import { getPlatformAdapter } from "@/server/adapters/registry";
import { assertCan } from "@/server/core/permissions";
import { getCurrentUser, getWorkspaceContextBySlug } from "@/server/core/session";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ platform: string }> }
) {
  const { platform } = await context.params;
  const workspaceSlug = request.nextUrl.searchParams.get("workspace") ?? "";

  if (!(SUPPORTED_PLATFORMS as readonly string[]).includes(platform)) {
    return NextResponse.json({ error: "Unsupported platform" }, { status: 400 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const wsCtx = await getWorkspaceContextBySlug(workspaceSlug, user.id);
  if (!wsCtx) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }
  assertCan(wsCtx.role, "channel:manage");

  const env = getServerEnv();
  const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const redirectUri = `${baseUrl}/api/oauth/${platform}/callback`;
  const nonce = randomBytes(16).toString("hex");
  const state = `${nonce}:${wsCtx.workspace.slug}`;

  const cookieStore = await cookies();
  cookieStore.set("pq_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });

  try {
    const adapter = getPlatformAdapter(platform as SocialPlatform);
    const authUrl = adapter.getAuthUrl({ state, redirectUri });
    return NextResponse.redirect(authUrl);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "OAuth setup incomplete";
    return NextResponse.redirect(
      new URL(
        `/${wsCtx.workspace.slug}/settings/channels?error=${encodeURIComponent(msg)}`,
        request.url
      )
    );
  }
}
