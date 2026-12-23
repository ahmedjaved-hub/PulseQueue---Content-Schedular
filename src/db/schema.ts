import {
  bigint,
  bigserial,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const workspaceRoleEnum = pgEnum("workspace_role", [
  "owner",
  "admin",
  "editor",
  "contributor",
  "viewer",
]);

export const workspacePlanEnum = pgEnum("workspace_plan", ["free", "pro", "team"]);

export const jobStatusEnum = pgEnum("job_status", [
  "pending",
  "running",
  "completed",
  "failed",
  "cancelled",
]);

export type WorkspaceRole = (typeof workspaceRoleEnum.enumValues)[number];
export type WorkspacePlan = (typeof workspacePlanEnum.enumValues)[number];
export type JobStatus = (typeof jobStatusEnum.enumValues)[number];

export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull(),
  fullName: text("full_name"),
  avatarUrl: text("avatar_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    timezone: text("timezone").default("UTC").notNull(),
    plan: workspacePlanEnum("plan").default("free").notNull(),
    stripeCustomerId: text("stripe_customer_id").unique(),
    stripeSubscriptionId: text("stripe_subscription_id").unique(),
    subscriptionStatus: text("subscription_status").default("inactive").notNull(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("workspaces_created_by_idx").on(table.createdBy)]
);

export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    role: workspaceRoleEnum("role").default("viewer").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("memberships_workspace_id_user_id_key").on(table.workspaceId, table.userId),
    index("memberships_user_id_idx").on(table.userId),
    index("memberships_workspace_role_idx").on(table.workspaceId, table.role),
  ]
);

export const workspaceInvitations = pgTable(
  "workspace_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: workspaceRoleEnum("role").default("editor").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: uuid("invited_by").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("workspace_invitations_workspace_idx").on(table.workspaceId)]
);

export const systemHeartbeat = pgTable("system_heartbeat", {
  id: text("id").default("primary").primaryKey(),
  lastTickAt: timestamp("last_tick_at", { withTimezone: true }).defaultNow().notNull(),
  lastTickJobsClaimed: integer("last_tick_jobs_claimed").default(0).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const jobs = pgTable(
  "jobs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, {
      onDelete: "cascade",
    }),
    type: text("type").notNull(),
    platform: text("platform"),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    status: jobStatusEnum("status").default("pending").notNull(),
    runAt: timestamp("run_at", { withTimezone: true }).defaultNow().notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").default(5).notNull(),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    dedupeKey: text("dedupe_key"),
    lastError: text("last_error"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("jobs_active_dedupe_idx")
      .on(table.dedupeKey)
      .where(sql`${table.dedupeKey} is not null and ${table.status} in ('pending', 'running')`),
    index("jobs_pending_due_idx")
      .on(table.runAt)
      .where(sql`${table.status} = 'pending'`),
    index("jobs_expired_lease_idx")
      .on(table.lockedUntil)
      .where(sql`${table.status} = 'running'`),
    index("jobs_workspace_status_idx").on(table.workspaceId, table.status, table.createdAt),
  ]
);

export const rateLimits = pgTable("rate_limits", {
  bucketKey: text("bucket_key").primaryKey(),
  count: integer("count").default(0).notNull(),
  windowStartsAt: timestamp("window_starts_at", { withTimezone: true }).defaultNow().notNull(),
  windowSeconds: integer("window_seconds").default(60).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const dataDeletionRequests = pgTable("data_deletion_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  confirmationCode: text("confirmation_code").notNull().unique(),
  platform: text("platform").notNull(),
  externalUserId: text("external_user_id").notNull(),
  status: text("status").default("completed").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// ============================================================================
// Milestone 1: Publishing Domain Tables
// ============================================================================

export const socialPlatformEnum = pgEnum("social_platform", [
  "facebook",
  "instagram",
  "threads",
  "linkedin",
  "youtube",
  "sandbox",
]);

export const channelStatusEnum = pgEnum("channel_status", [
  "active",
  "reconnect_required",
  "paused",
]);

export const postVariantStatusEnum = pgEnum("post_variant_status", [
  "Draft",
  "InReview",
  "Scheduled",
  "Publishing",
  "Processing",
  "Published",
  "Retrying",
  "Failed",
]);

export const mediaKindEnum = pgEnum("media_kind", ["image", "video"]);

export type ChannelStatus = (typeof channelStatusEnum.enumValues)[number];
export type PostVariantStatus = (typeof postVariantStatusEnum.enumValues)[number];
export type MediaKind = (typeof mediaKindEnum.enumValues)[number];

export const channels = pgTable(
  "channels",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    platform: socialPlatformEnum("platform").notNull(),
    externalId: text("external_id").notNull(),
    displayName: text("display_name").notNull(),
    handle: text("handle"),
    avatarUrl: text("avatar_url"),
    status: channelStatusEnum("status").default("active").notNull(),
    timezone: text("timezone").default("UTC").notNull(),
    queuePaused: boolean("queue_paused").default(false).notNull(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    nextPollAt: timestamp("next_poll_at", { withTimezone: true }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("channels_workspace_platform_external_key").on(
      table.workspaceId,
      table.platform,
      table.externalId
    ),
    index("channels_workspace_idx").on(table.workspaceId),
  ]
);

export const channelCredentials = pgTable("channel_credentials", {
  channelId: uuid("channel_id")
    .primaryKey()
    .references(() => channels.id, { onDelete: "cascade" }),
  accessTokenEnc: bytea("access_token_enc").notNull(),
  refreshTokenEnc: bytea("refresh_token_enc"),
  scopes: text("scopes").array().default([]).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const oauthPendingSessions = pgTable(
  "oauth_pending_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    platform: socialPlatformEnum("platform").notNull(),
    encryptedPayload: bytea("encrypted_payload").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("oauth_pending_sessions_expires_idx").on(table.expiresAt)]
);

export const postingSlots = pgTable(
  "posting_slots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    dayOfWeek: smallint("day_of_week").notNull(),
    slotTime: text("slot_time").notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("posting_slots_channel_day_time_key").on(
      table.channelId,
      table.dayOfWeek,
      table.slotTime
    ),
    index("posting_slots_channel_idx").on(table.channelId),
    index("posting_slots_workspace_idx").on(table.workspaceId),
  ]
);

export const mediaAssets = pgTable(
  "media_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    uploadedBy: uuid("uploaded_by").notNull(),
    kind: mediaKindEnum("kind").notNull(),
    r2Key: text("r2_key").notNull().unique(),
    thumbnailR2Key: text("thumbnail_r2_key"),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    width: integer("width"),
    height: integer("height"),
    durationSec: doublePrecision("duration_sec"),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("media_assets_workspace_idx").on(table.workspaceId, table.createdAt)]
);

export const posts = pgTable(
  "posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").notNull(),
    masterBody: text("master_body").default("").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("posts_workspace_idx").on(table.workspaceId, table.createdAt)]
);

export const postMedia = pgTable(
  "post_media",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    mediaId: uuid("media_id")
      .notNull()
      .references(() => mediaAssets.id, { onDelete: "restrict" }),
    position: smallint("position").default(0).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.mediaId] }),
    index("post_media_media_idx").on(table.mediaId),
  ]
);

export const postVariants = pgTable(
  "post_variants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    body: text("body").default("").notNull(),
    options: jsonb("options").$type<Record<string, unknown>>().default({}).notNull(),
    status: postVariantStatusEnum("status").default("Draft").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    isQueuedSlot: boolean("is_queued_slot").default(false).notNull(),
    externalPostId: text("external_post_id"),
    externalContainerId: text("external_container_id"),
    lastError: text("last_error"),
    version: integer("version").default(1).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("post_variants_post_channel_key").on(table.postId, table.channelId),
    index("post_variants_workspace_schedule_idx").on(table.workspaceId, table.scheduledAt),
    index("post_variants_channel_status_idx").on(
      table.channelId,
      table.status,
      table.scheduledAt
    ),
  ]
);

export const publishAttempts = pgTable(
  "publish_attempts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => postVariants.id, { onDelete: "cascade" }),
    attemptNumber: integer("attempt_number").default(1).notNull(),
    step: text("step").notNull(),
    outcome: text("outcome").notNull(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("publish_attempts_variant_idx").on(table.variantId, table.createdAt)]
);

export const stripeWebhookEvents = pgTable("stripe_webhook_events", {
  eventId: text("event_id").primaryKey(),
  eventType: text("event_type").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }).defaultNow().notNull(),
});

// ============================================================================
// Milestone 3: Create (Ideas Kanban) & Collaborate (Approvals, Notes, Activity)
// ============================================================================

export const ideaColumnEnum = pgEnum("idea_column", ["backlog", "writing", "ready"]);

export const approvalDecisionEnum = pgEnum("approval_decision", [
  "pending",
  "approved",
  "changes_requested",
]);

export type IdeaColumn = (typeof ideaColumnEnum.enumValues)[number];
export type ApprovalDecision = (typeof approvalDecisionEnum.enumValues)[number];

export const ideas = pgTable(
  "ideas",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").notNull(),
    title: text("title").notNull(),
    notes: text("notes").default("").notNull(),
    contentJson: jsonb("content_json").$type<Record<string, unknown>>().default({}).notNull(),
    tags: text("tags").array().default([]).notNull(),
    columnStatus: ideaColumnEnum("column_status").default("backlog").notNull(),
    position: integer("position").default(0).notNull(),
    convertedPostId: uuid("converted_post_id").references(() => posts.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("ideas_workspace_column_idx").on(table.workspaceId, table.columnStatus, table.position),
  ]
);

export const approvals = pgTable(
  "approvals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    reviewedBy: uuid("reviewed_by").references(() => profiles.id, { onDelete: "set null" }),
    decision: approvalDecisionEnum("decision").default("pending").notNull(),
    requestedScheduleAt: timestamp("requested_schedule_at", { withTimezone: true }),
    requestedIsQueuedSlot: boolean("requested_is_queued_slot").default(false).notNull(),
    feedbackNote: text("feedback_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  },
  (table) => [
    index("approvals_workspace_decision_idx").on(
      table.workspaceId,
      table.decision,
      table.createdAt
    ),
    index("approvals_post_idx").on(table.postId, table.createdAt),
  ]
);

export const postNotes = pgTable(
  "post_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("post_notes_post_idx").on(table.postId, table.createdAt)]
);

export const postActivityLogs = pgTable(
  "post_activity_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => profiles.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("post_activity_logs_post_idx").on(table.postId, table.createdAt)]
);

// ============================================================================
// Milestone 4: Unified Inbox & Compact Postgres Insights
// ============================================================================

export const inboxItemStatusEnum = pgEnum("inbox_item_status", [
  "open",
  "replied",
  "done",
]);

export const inboxSentimentEnum = pgEnum("inbox_sentiment_flag", [
  "neutral",
  "question",
  "negative",
]);

export type InboxItemStatus = (typeof inboxItemStatusEnum.enumValues)[number];
export type InboxSentimentFlag = (typeof inboxSentimentEnum.enumValues)[number];

export const inboxItems = pgTable(
  "inbox_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id").references(() => postVariants.id, {
      onDelete: "set null",
    }),
    externalId: text("external_id").notNull(),
    externalPostId: text("external_post_id"),
    threadId: text("thread_id").notNull(),
    parentItemId: uuid("parent_item_id"),
    authorName: text("author_name").notNull(),
    authorHandle: text("author_handle"),
    authorAvatarUrl: text("author_avatar_url"),
    isFromCreator: boolean("is_from_creator").default(false).notNull(),
    body: text("body").notNull(),
    status: inboxItemStatusEnum("status").default("open").notNull(),
    sentiment: inboxSentimentEnum("sentiment").default("neutral").notNull(),
    assigneeId: uuid("assignee_id").references(() => profiles.id, {
      onDelete: "set null",
    }),
    externalCreatedAt: timestamp("external_created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("inbox_items_channel_external_key").on(table.channelId, table.externalId),
    index("inbox_items_workspace_status_idx").on(
      table.workspaceId,
      table.status,
      table.externalCreatedAt
    ),
    index("inbox_items_thread_idx").on(
      table.workspaceId,
      table.threadId,
      table.externalCreatedAt
    ),
  ]
);

export const savedReplies = pgTable(
  "saved_replies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("saved_replies_workspace_idx").on(table.workspaceId, table.createdAt)]
);

export const metricSnapshots = pgTable(
  "metric_snapshots",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => postVariants.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    windowLabel: text("window_label").notNull(),
    impressions: integer("impressions").default(0).notNull(),
    likes: integer("likes").default(0).notNull(),
    comments: integer("comments").default(0).notNull(),
    shares: integer("shares").default(0).notNull(),
    saves: integer("saves").default(0).notNull(),
    clicks: integer("clicks").default(0).notNull(),
    capturedAt: timestamp("captured_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("metric_snapshots_variant_window_key").on(table.variantId, table.windowLabel),
    index("metric_snapshots_workspace_captured_idx").on(table.workspaceId, table.capturedAt),
  ]
);

export const dailyChannelStats = pgTable(
  "daily_channel_stats",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    statDate: date("stat_date").notNull(),
    followers: integer("followers").default(0).notNull(),
    impressions: integer("impressions").default(0).notNull(),
    engagements: integer("engagements").default(0).notNull(),
    postsPublished: integer("posts_published").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("daily_channel_stats_channel_date_key").on(table.channelId, table.statDate),
    index("daily_channel_stats_workspace_date_idx").on(table.workspaceId, table.statDate),
  ]
);

// ============================================================================
// Milestone 5: Public REST API Keys & Outgoing n8n Webhooks
// ============================================================================

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyPrefix: text("key_prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    scopes: text("scopes").array().default(["read", "write"]).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("api_keys_workspace_idx").on(table.workspaceId, table.createdAt)]
);

export const webhookSubscriptions = pgTable(
  "webhook_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").default("n8n Workflow").notNull(),
    targetUrl: text("target_url").notNull(),
    events: text("events").array().default([]).notNull(),
    signingSecretEnc: bytea("signing_secret_enc").notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    consecutiveFailures: integer("consecutive_failures").default(0).notNull(),
    lastDeliveredAt: timestamp("last_delivered_at", { withTimezone: true }),
    lastStatusCode: integer("last_status_code"),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("webhook_subscriptions_workspace_enabled_idx").on(table.workspaceId, table.enabled),
  ]
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    subscriptionId: uuid("subscription_id")
      .notNull()
      .references(() => webhookSubscriptions.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    statusCode: integer("status_code"),
    success: boolean("success").default(false).notNull(),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("webhook_deliveries_workspace_idx").on(table.workspaceId, table.createdAt)]
);
