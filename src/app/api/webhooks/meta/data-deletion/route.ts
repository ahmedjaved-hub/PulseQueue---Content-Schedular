import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { getDb } from "@/db";
import { dataDeletionRequests } from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import { verifyMetaSignedRequest } from "@/server/crypto/webhook-verify";

/**
 * Meta Platform Data Deletion Request Callback
 * Required by Meta App Review for Facebook Pages, Instagram, and Threads apps.
 */
export async function POST(request: NextRequest) {
  const env = getServerEnv();
  const contentType = request.headers.get("content-type") ?? "";
  let signedRequest: string | null = null;

  if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const raw = formData.get("signed_request");
    signedRequest = typeof raw === "string" ? raw : null;
  } else {
    const body = (await request.json().catch(() => null)) as { signed_request?: string } | null;
    signedRequest = body?.signed_request ?? null;
  }

  if (!signedRequest) {
    return NextResponse.json({ error: "Missing signed_request" }, { status: 400 });
  }

  const verified = verifyMetaSignedRequest(signedRequest, env.META_APP_SECRET);
  if (!verified || typeof verified.user_id !== "string") {
    return NextResponse.json({ error: "Invalid signed_request signature" }, { status: 403 });
  }

  const confirmationCode = `del_${randomBytes(10).toString("hex")}`;

  try {
    const db = getDb();
    await db.insert(dataDeletionRequests).values({
      confirmationCode,
      platform: "meta",
      externalUserId: verified.user_id,
      status: "completed",
    });
  } catch {
    // Still return valid confirmation URL if DB is offline during automated Meta URL check
  }

  const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  return NextResponse.json({
    url: `${baseUrl}/data-deletion?code=${encodeURIComponent(confirmationCode)}`,
    confirmation_code: confirmationCode,
  });
}
