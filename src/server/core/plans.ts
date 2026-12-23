import type { WorkspacePlan } from "@/db/schema";

export interface PlanEntitlements {
  plan: WorkspacePlan;
  label: string;
  monthlyPriceUsd: number;
  maxChannels: number;
  maxScheduledPosts: number | null; // null = unlimited
  maxMembers: number;
  inDepthInsights: boolean;
  publicApiAndWebhooks: boolean;
}

export const PLAN_ENTITLEMENTS: Record<WorkspacePlan, PlanEntitlements> = {
  free: {
    plan: "free",
    label: "Free Beta",
    monthlyPriceUsd: 0,
    maxChannels: 3,
    maxScheduledPosts: 30,
    maxMembers: 1,
    inDepthInsights: false,
    publicApiAndWebhooks: false,
  },
  pro: {
    plan: "pro",
    label: "Pro",
    monthlyPriceUsd: 15,
    maxChannels: 10,
    maxScheduledPosts: null,
    maxMembers: 2,
    inDepthInsights: true,
    publicApiAndWebhooks: true,
  },
  team: {
    plan: "team",
    label: "Team",
    monthlyPriceUsd: 39,
    maxChannels: 25,
    maxScheduledPosts: null,
    maxMembers: 5,
    inDepthInsights: true,
    publicApiAndWebhooks: true,
  },
};

export function canAddChannels(
  plan: WorkspacePlan,
  currentCount: number,
  addingCount = 1
): { allowed: boolean; maxChannels: number } {
  const ent = PLAN_ENTITLEMENTS[plan];
  return {
    allowed: currentCount + addingCount <= ent.maxChannels,
    maxChannels: ent.maxChannels,
  };
}

export function canScheduleMorePosts(
  plan: WorkspacePlan,
  currentActiveScheduled: number,
  addingCount = 1
): { allowed: boolean; maxScheduledPosts: number | null } {
  const ent = PLAN_ENTITLEMENTS[plan];
  if (ent.maxScheduledPosts === null) {
    return { allowed: true, maxScheduledPosts: null };
  }
  return {
    allowed: currentActiveScheduled + addingCount <= ent.maxScheduledPosts,
    maxScheduledPosts: ent.maxScheduledPosts,
  };
}
