"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { memberships, workspaces } from "@/db/schema";
import { isSupabaseConfigured } from "@/lib/env";
import { assertCan } from "@/server/core/permissions";
import { getCurrentUser } from "@/server/core/session";
import {
  createStripeBillingPortalSession,
  createStripeCheckoutSession,
} from "@/server/integrations/stripe";

export async function startSubscriptionCheckoutAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  const workspaceId = String(formData.get("workspaceId") ?? "");
  const targetPlan = formData.get("targetPlan") === "team" ? "team" : "pro";

  if (!isSupabaseConfigured()) {
    redirect(
      `/${slug}/settings/billing?error=Configure+Supabase+and+STRIPE_SECRET_KEY+in+.env.local+to+launch+Stripe+Checkout`
    );
  }

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const db = getDb();
  const [[ws], [membership]] = await Promise.all([
    db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1),
    db
      .select()
      .from(memberships)
      .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, user.id)))
      .limit(1),
  ]);

  if (!ws) redirect("/app");
  assertCan(membership?.role, "workspace:billing");

  let checkoutUrl: string;
  try {
    checkoutUrl = await createStripeCheckoutSession({
      workspaceId: ws.id,
      workspaceSlug: ws.slug,
      customerEmail: user.email,
      existingCustomerId: ws.stripeCustomerId,
      targetPlan,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not create Stripe Checkout session";
    redirect(`/${slug}/settings/billing?error=${encodeURIComponent(msg)}`);
  }

  redirect(checkoutUrl);
}

export async function openStripePortalAction(formData: FormData) {
  const slug = String(formData.get("workspaceSlug") ?? "");
  const workspaceId = String(formData.get("workspaceId") ?? "");

  if (!isSupabaseConfigured()) {
    redirect(`/${slug}/settings/billing?error=Preview+mode+has+no+active+Stripe+customer`);
  }

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const db = getDb();
  const [[ws], [membership]] = await Promise.all([
    db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1),
    db
      .select()
      .from(memberships)
      .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, user.id)))
      .limit(1),
  ]);

  if (!ws || !ws.stripeCustomerId) {
    redirect(`/${slug}/settings/billing?error=No+Stripe+customer+linked+to+this+workspace`);
  }
  assertCan(membership?.role, "workspace:billing");

  let portalUrl: string;
  try {
    portalUrl = await createStripeBillingPortalSession({
      stripeCustomerId: ws.stripeCustomerId,
      workspaceSlug: ws.slug,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not open Billing Portal";
    redirect(`/${slug}/settings/billing?error=${encodeURIComponent(msg)}`);
  }

  redirect(portalUrl);
}
