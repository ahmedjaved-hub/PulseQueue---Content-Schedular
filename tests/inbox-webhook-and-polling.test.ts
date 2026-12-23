import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  classifyCommentSentiment,
  computeNextChannelPollAt,
  verifyMetaWebhookHmac,
} from "@/server/core/inbox";

describe("Unified Inbox: Meta Webhook HMAC, Triage Tagger & Adaptive Tiered Polling", () => {
  it("verifies authentic X-Hub-Signature-256 and rejects tampered webhook payloads", () => {
    const secret = "meta_webhook_secret_456";
    const body = JSON.stringify({
      object: "instagram",
      entry: [{ id: "17841400", changes: [{ field: "comments", value: { id: "c1", text: "Nice!" } }] }],
    });

    const sig = createHmac("sha256", secret).update(body, "utf8").digest("hex");
    expect(verifyMetaWebhookHmac(body, `sha256=${sig}`, secret)).toBe(true);
    expect(verifyMetaWebhookHmac(`${body} `, `sha256=${sig}`, secret)).toBe(false);
    expect(verifyMetaWebhookHmac(body, "sha256=deadbeef", secret)).toBe(false);
  });

  it("classifies questions, negative issues, and neutral praise accurately", () => {
    expect(classifyCommentSentiment("How much does the Pro plan cost")).toBe("question");
    expect(classifyCommentSentiment("Is there a free tier?")).toBe("question");
    expect(classifyCommentSentiment("Your checkout link is broken on Safari")).toBe("negative");
    expect(classifyCommentSentiment("Awesome breakdown, shared with our team!")).toBe("neutral");
  });

  it("scales polling frequency by post recency (<48h -> 8m, 2-30d -> 3h, >30d -> 24h)", () => {
    const now = new Date("2026-12-23T10:00:00.000Z");

    const recent2h = new Date(now.getTime() - 2 * 3600_000);
    expect(computeNextChannelPollAt(recent2h, now).getTime() - now.getTime()).toBe(8 * 60_000);

    const fiveDaysOld = new Date(now.getTime() - 5 * 24 * 3600_000);
    expect(computeNextChannelPollAt(fiveDaysOld, now).getTime() - now.getTime()).toBe(
      3 * 3600_000
    );

    const fortyFiveDaysOld = new Date(now.getTime() - 45 * 24 * 3600_000);
    expect(computeNextChannelPollAt(fortyFiveDaysOld, now).getTime() - now.getTime()).toBe(
      24 * 3600_000
    );

    expect(computeNextChannelPollAt(null, now).getTime() - now.getTime()).toBe(24 * 3600_000);
  });
});
