import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canAddChannels, canScheduleMorePosts } from "@/server/core/plans";
import { verifyStripeWebhookSignature } from "@/server/integrations/stripe";

describe("Stripe Webhook Signature Security & Plan Entitlements", () => {
  const secret = "whsec_test_signing_secret_123";

  it("verifies valid Stripe-Signature HMAC-SHA256 header and rejects tampering or replay attacks", () => {
    const nowSec = 1766460000;
    const rawBody = JSON.stringify({
      id: "evt_123",
      type: "checkout.session.completed",
      data: { object: { customer: "cus_abc", metadata: { workspace_id: "ws_1", target_plan: "pro" } } },
    });

    const sig = createHmac("sha256", secret)
      .update(`${nowSec}.${rawBody}`, "utf8")
      .digest("hex");

    const verified = verifyStripeWebhookSignature({
      rawBody,
      signatureHeader: `t=${nowSec},v1=${sig}`,
      webhookSecret: secret,
      nowSeconds: nowSec + 15,
    });
    expect(verified?.id).toBe("evt_123");

    // Reject tampered body
    const tampered = verifyStripeWebhookSignature({
      rawBody: rawBody.replace("pro", "team"),
      signatureHeader: `t=${nowSec},v1=${sig}`,
      webhookSecret: secret,
      nowSeconds: nowSec + 15,
    });
    expect(tampered).toBeNull();

    // Reject replay attack older than 300s tolerance
    const replayed = verifyStripeWebhookSignature({
      rawBody,
      signatureHeader: `t=${nowSec},v1=${sig}`,
      webhookSecret: secret,
      nowSeconds: nowSec + 600,
    });
    expect(replayed).toBeNull();
  });

  it("enforces Free, Pro, and Team channel & queue limits", () => {
    expect(canAddChannels("free", 2, 1).allowed).toBe(true);
    expect(canAddChannels("free", 3, 1).allowed).toBe(false);
    expect(canAddChannels("pro", 9, 1).allowed).toBe(true);
    expect(canAddChannels("team", 24, 1).allowed).toBe(true);

    expect(canScheduleMorePosts("free", 29, 1).allowed).toBe(true);
    expect(canScheduleMorePosts("free", 30, 1).allowed).toBe(false);
    expect(canScheduleMorePosts("pro", 5000, 10).allowed).toBe(true);
  });
});
