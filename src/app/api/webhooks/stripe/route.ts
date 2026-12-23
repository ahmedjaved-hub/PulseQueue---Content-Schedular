import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { stripeWebhookEvents, workspaces, type WorkspacePlan } from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import {
  resolvePlanFromStripePriceId,
  verifyStripeWebhookSignature,
} from "@/server/integrations/stripe";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const env = getServerEnv();
  if (!env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Stripe webhook secret not configured" }, { status: 503 });
  }

  const rawBody = await request.text();
  const signatureHeader = request.headers.get("stripe-signature");

  const event = verifyStripeWebhookSignature({
    rawBody,
    signatureHeader,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET,
  });

  if (!event) {
    return NextResponse.json({ error: "Invalid Stripe signature" }, { status: 400 });
  }

  const db = getDb();

  // Idempotency check: skip if we already processed this Stripe event_id
  const [insertedEvent] = await db
    .insert(stripeWebhookEvents)
    .values({
      eventId: event.id,
      eventType: event.type,
    })
    .onConflictDoNothing()
    .returning();

  if (!insertedEvent) {
    return NextResponse.json({ ok: true, deduplicated: true });
  }

  const obj = event.data.object;

  if (event.type === "checkout.session.completed") {
    const metadata = (obj.metadata as Record<string, string> | undefined) ?? {};
    const workspaceId = metadata.workspace_id ?? (obj.client_reference_id as string | undefined);
    const targetPlan = (metadata.target_plan as WorkspacePlan | undefined) ?? "pro";
    const customerId = typeof obj.customer === "string" ? obj.customer : null;
    const subscriptionId = typeof obj.subscription === "string" ? obj.subscription : null;

    if (workspaceId && (targetPlan === "pro" || targetPlan === "team")) {
      await db
        .update(workspaces)
        .set({
          plan: targetPlan,
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscriptionId,
          subscriptionStatus: "active",
          updatedAt: new Date(),
        })
        .where(eq(workspaces.id, workspaceId));
    }
  } else if (
    event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted"
  ) {
    const subscriptionId = typeof obj.id === "string" ? obj.id : null;
    const customerId = typeof obj.customer === "string" ? obj.customer : null;
    const status = typeof obj.status === "string" ? obj.status : "canceled";
    const periodEndUnix =
      typeof obj.current_period_end === "number" ? obj.current_period_end : null;

    const itemsData = (
      obj.items as { data?: Array<{ price?: { id?: string } }> } | undefined
    )?.data;
    const priceId = itemsData?.[0]?.price?.id;
    const metadata = (obj.metadata as Record<string, string> | undefined) ?? {};

    const isActive = status === "active" || status === "trialing";
    const resolvedPlan: WorkspacePlan =
      event.type === "customer.subscription.deleted" || !isActive
        ? "free"
        : (metadata.target_plan as WorkspacePlan | undefined) ??
          resolvePlanFromStripePriceId(priceId);

    if (subscriptionId) {
      await db
        .update(workspaces)
        .set({
          plan: resolvedPlan,
          subscriptionStatus: status,
          currentPeriodEnd: periodEndUnix ? new Date(periodEndUnix * 1000) : null,
          updatedAt: new Date(),
        })
        .where(eq(workspaces.stripeSubscriptionId, subscriptionId));
    } else if (customerId) {
      await db
        .update(workspaces)
        .set({
          plan: resolvedPlan,
          subscriptionStatus: status,
          currentPeriodEnd: periodEndUnix ? new Date(periodEndUnix * 1000) : null,
          updatedAt: new Date(),
        })
        .where(eq(workspaces.stripeCustomerId, customerId));
    }
  }

  return NextResponse.json({ ok: true });
}
