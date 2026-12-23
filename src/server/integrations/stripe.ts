import { createHmac, timingSafeEqual } from "node:crypto";
import type { WorkspacePlan } from "@/db/schema";
import { getServerEnv } from "@/lib/env";

const STRIPE_API_BASE = "https://api.stripe.com/v1";

export interface StripeEventPayload {
  id: string;
  type: string;
  data: {
    object: Record<string, unknown>;
  };
}

/**
 * Verifies Stripe's `Stripe-Signature` header (`t=<unix>,v1=<hmac_sha256>`)
 * with replay-attack timestamp protection (`toleranceSeconds = 300`).
 */
export function verifyStripeWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | null;
  webhookSecret: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): StripeEventPayload | null {
  if (!params.signatureHeader || !params.webhookSecret) {
    return null;
  }

  const pairs = params.signatureHeader.split(",").map((p) => p.trim());
  let timestampStr: string | null = null;
  const v1Signatures: string[] = [];

  for (const pair of pairs) {
    const [k, v] = pair.split("=");
    if (k === "t" && v) timestampStr = v;
    if (k === "v1" && v) v1Signatures.push(v);
  }

  if (!timestampStr || v1Signatures.length === 0) {
    return null;
  }

  const timestamp = Number(timestampStr);
  if (!Number.isFinite(timestamp)) return null;

  const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = params.toleranceSeconds ?? 300;
  if (Math.abs(nowSec - timestamp) > tolerance) {
    return null;
  }

  const signedPayload = `${timestampStr}.${params.rawBody}`;
  const expectedHex = createHmac("sha256", params.webhookSecret)
    .update(signedPayload, "utf8")
    .digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");

  const matched = v1Signatures.some((sigHex) => {
    if (!/^[0-9a-fA-F]+$/.test(sigHex) || sigHex.length !== expectedHex.length) {
      return false;
    }
    const candidateBuf = Buffer.from(sigHex, "hex");
    return timingSafeEqual(candidateBuf, expectedBuf);
  });

  if (!matched) return null;

  try {
    return JSON.parse(params.rawBody) as StripeEventPayload;
  } catch {
    return null;
  }
}

export function resolvePlanFromStripePriceId(priceId: string | null | undefined): WorkspacePlan {
  const env = getServerEnv();
  if (priceId && env.STRIPE_TEAM_PRICE_ID && priceId === env.STRIPE_TEAM_PRICE_ID) {
    return "team";
  }
  if (priceId && env.STRIPE_PRO_PRICE_ID && priceId === env.STRIPE_PRO_PRICE_ID) {
    return "pro";
  }
  return "free";
}

export async function createStripeCheckoutSession(params: {
  workspaceId: string;
  workspaceSlug: string;
  customerEmail: string;
  existingCustomerId?: string | null;
  targetPlan: "pro" | "team";
}): Promise<string> {
  const env = getServerEnv();
  if (!env.STRIPE_SECRET_KEY) {
    throw new Error("STRIPE_SECRET_KEY is not configured yet");
  }

  const priceId =
    params.targetPlan === "team" ? env.STRIPE_TEAM_PRICE_ID : env.STRIPE_PRO_PRICE_ID;
  if (!priceId) {
    throw new Error(`Stripe price ID for "${params.targetPlan}" plan is not configured`);
  }

  const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const form = new URLSearchParams();
  form.set("mode", "subscription");
  form.set("line_items[0][price]", priceId);
  form.set("line_items[0][quantity]", "1");
  form.set("success_url", `${baseUrl}/${params.workspaceSlug}/settings/billing?upgraded=1`);
  form.set("cancel_url", `${baseUrl}/${params.workspaceSlug}/settings/billing`);
  form.set("client_reference_id", params.workspaceId);
  form.set("metadata[workspace_id]", params.workspaceId);
  form.set("metadata[target_plan]", params.targetPlan);
  form.set("subscription_data[metadata][workspace_id]", params.workspaceId);
  form.set("subscription_data[metadata][target_plan]", params.targetPlan);

  if (params.existingCustomerId) {
    form.set("customer", params.existingCustomerId);
  } else {
    form.set("customer_email", params.customerEmail);
  }

  const res = await fetch(`${STRIPE_API_BASE}/checkout/sessions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  });

  const json = (await res.json()) as { url?: string; error?: { message?: string } };
  if (!res.ok || !json.url) {
    throw new Error(json.error?.message ?? "Stripe Checkout session creation failed");
  }

  return json.url;
}

export async function createStripeBillingPortalSession(params: {
  stripeCustomerId: string;
  workspaceSlug: string;
}): Promise<string> {
  const env = getServerEnv();
  if (!env.STRIPE_SECRET_KEY) {
    throw new Error("STRIPE_SECRET_KEY is not configured yet");
  }

  const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const form = new URLSearchParams();
  form.set("customer", params.stripeCustomerId);
  form.set("return_url", `${baseUrl}/${params.workspaceSlug}/settings/billing`);

  const res = await fetch(`${STRIPE_API_BASE}/billing_portal/sessions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  });

  const json = (await res.json()) as { url?: string; error?: { message?: string } };
  if (!res.ok || !json.url) {
    throw new Error(json.error?.message ?? "Stripe Billing Portal creation failed");
  }

  return json.url;
}
