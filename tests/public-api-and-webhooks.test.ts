import { describe, expect, it } from "vitest";
import { isMediaEligibleForR2Purge } from "@/server/core/media-cleanup";
import { generateWorkspaceApiKey, hashApiKey } from "@/server/core/public-api-auth";
import {
  signOutgoingWebhookPayload,
  verifyOutgoingWebhookSignature,
} from "@/server/integrations/webhooks";

describe("Public API Keys, Outgoing n8n Webhooks & R2 Media Retention", () => {
  it("generates prefixed pq_live_ API keys and deterministic SHA-256 hashes", () => {
    const gen = generateWorkspaceApiKey();
    expect(gen.rawKey.startsWith("pq_live_")).toBe(true);
    expect(gen.rawKey.length).toBe("pq_live_".length + 48);
    expect(gen.keyPrefix).toBe(gen.rawKey.slice(0, 14));
    expect(hashApiKey(gen.rawKey)).toBe(gen.keyHash);
  });

  it("signs and verifies outgoing X-PulseQueue-Signature HMAC-SHA256 headers", () => {
    const secret = "whsec_n8n_signing_secret_789";
    const body = JSON.stringify({ event: "post.published", data: { postId: "p1" } });
    const nowSec = 1766465000;

    const header = signOutgoingWebhookPayload(body, secret, nowSec);
    expect(
      verifyOutgoingWebhookSignature({
        rawBody: body,
        signatureHeader: header,
        secret,
        nowSeconds: nowSec + 10,
      })
    ).toBe(true);

    // Reject tampered body
    expect(
      verifyOutgoingWebhookSignature({
        rawBody: body.replace("p1", "p2"),
        signatureHeader: header,
        secret,
        nowSeconds: nowSec + 10,
      })
    ).toBe(false);

    // Reject replayed timestamp > 300s old
    expect(
      verifyOutgoingWebhookSignature({
        rawBody: body,
        signatureHeader: header,
        secret,
        nowSeconds: nowSec + 600,
      })
    ).toBe(false);
  });

  it("enforces 3-day post-publish purge for videos and 30-day purge for images", () => {
    const now = new Date("2026-12-23T12:00:00.000Z");
    const fourDaysAgo = new Date(now.getTime() - 4 * 24 * 3600_000);
    const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 3600_000);
    const thirtyOneDaysAgo = new Date(now.getTime() - 31 * 24 * 3600_000);

    // Video published 4 days ago on ALL variants -> eligible for R2 purge
    expect(
      isMediaEligibleForR2Purge({
        kind: "video",
        variants: [{ status: "Published", publishedAt: fourDaysAgo }],
        now,
      })
    ).toBe(true);

    // Video with 1 Published variant and 1 still Scheduled variant -> NEVER purge yet!
    expect(
      isMediaEligibleForR2Purge({
        kind: "video",
        variants: [
          { status: "Published", publishedAt: fourDaysAgo },
          { status: "Scheduled", publishedAt: null },
        ],
        now,
      })
    ).toBe(false);

    // Video published only 2 days ago -> keep inside 3-day window
    expect(
      isMediaEligibleForR2Purge({
        kind: "video",
        variants: [{ status: "Published", publishedAt: twoDaysAgo }],
        now,
      })
    ).toBe(false);

    // Image published 4 days ago -> keep inside 30-day window; 31 days ago -> eligible
    expect(
      isMediaEligibleForR2Purge({
        kind: "image",
        variants: [{ status: "Published", publishedAt: fourDaysAgo }],
        now,
      })
    ).toBe(false);
    expect(
      isMediaEligibleForR2Purge({
        kind: "image",
        variants: [{ status: "Published", publishedAt: thirtyOneDaysAgo }],
        now,
      })
    ).toBe(true);
  });
});
