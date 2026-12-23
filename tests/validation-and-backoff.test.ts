import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { timingSafeSecretEquals, verifyMetaSignedRequest } from "@/server/crypto/webhook-verify";
import { createWorkspaceSchema } from "@/lib/validation/workspace";
import { computeRetryBackoffMs } from "@/server/jobs/backoff";

describe("Validation, Backoff Schedule & Signed Webhook Security", () => {
  it("validates workspace creation slugs and IANA timezones", () => {
    const valid = createWorkspaceSchema.safeParse({
      name: "Acme Studio",
      slug: "acme-studio",
      timezone: "Asia/Karachi",
    });
    expect(valid.success).toBe(true);

    const badTz = createWorkspaceSchema.safeParse({
      name: "Acme Studio",
      slug: "acme-studio",
      timezone: "Mars/Olympus_Mons",
    });
    expect(badTz.success).toBe(false);

    const badSlug = createWorkspaceSchema.safeParse({
      name: "Acme Studio",
      slug: "Acme Studio!!",
      timezone: "UTC",
    });
    expect(badSlug.success).toBe(false);
  });

  it("follows 1m -> 5m -> 15m -> 60m serverless job retry backoff", () => {
    expect(computeRetryBackoffMs(1)).toBe(1 * 60_000);
    expect(computeRetryBackoffMs(2)).toBe(5 * 60_000);
    expect(computeRetryBackoffMs(3)).toBe(15 * 60_000);
    expect(computeRetryBackoffMs(4)).toBe(60 * 60_000);
    expect(computeRetryBackoffMs(7)).toBe(60 * 60_000);
  });

  it("verifies authentic Meta signed_request and rejects forged signatures", () => {
    const appSecret = "meta_test_secret_key";
    const payloadObj = {
      algorithm: "HMAC-SHA256",
      user_id: "1029384756",
      issued_at: 1735000000,
    };
    const encodedPayload = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
    const validSig = createHmac("sha256", appSecret).update(encodedPayload).digest("base64url");

    const parsed = verifyMetaSignedRequest(`${validSig}.${encodedPayload}`, appSecret);
    expect(parsed?.user_id).toBe("1029384756");

    expect(verifyMetaSignedRequest(`${validSig}.${encodedPayload}`, "wrong_secret")).toBeNull();
  });

  it("compares cron secrets in constant time safely across unequal lengths", () => {
    expect(timingSafeSecretEquals("my-secret-123456", "my-secret-123456")).toBe(true);
    expect(timingSafeSecretEquals("short", "my-secret-123456")).toBe(false);
    expect(timingSafeSecretEquals(null, "my-secret-123456")).toBe(false);
  });
});
