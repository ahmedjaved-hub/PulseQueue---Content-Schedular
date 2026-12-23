import type {
  PlatformCapabilities,
  SocialPlatform,
  ValidatableVariantInput,
  ValidationIssue,
} from "@/lib/validation/platforms";

export type AdapterErrorCategory =
  | "RETRYABLE"
  | "RATE_LIMITED"
  | "AUTH_EXPIRED"
  | "PERMANENT";

export class AdapterError extends Error {
  public readonly category: AdapterErrorCategory;
  public readonly code: string;
  public readonly retryAfterMs?: number;

  constructor(params: {
    message: string;
    category: AdapterErrorCategory;
    code?: string;
    retryAfterMs?: number;
  }) {
    super(params.message);
    this.name = "AdapterError";
    this.category = params.category;
    this.code = params.code ?? params.category;
    this.retryAfterMs = params.retryAfterMs;
  }
}

export interface DiscoveredAccount {
  platform: SocialPlatform;
  externalId: string;
  displayName: string;
  handle?: string | null;
  avatarUrl?: string | null;
  accessToken: string;
  refreshToken?: string | null;
  tokenExpiresAt?: string | null; // ISO string for encrypted JSON session serialization
  scopes?: string[];
  metadata?: Record<string, unknown>;
}

export interface ResolvedMediaForPublish {
  id: string;
  kind: "image" | "video";
  mimeType: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
  r2Key: string;
  signedReadUrl: string;
}

export interface PublishStepInput {
  variantId: string;
  channelExternalId: string;
  accessToken: string;
  body: string;
  options: Record<string, unknown>;
  media: ResolvedMediaForPublish[];
}

export type PublishStepResult =
  | {
      outcome: "published";
      externalPostId: string;
    }
  | {
      outcome: "processing";
      externalContainerId: string;
      pollAfterSeconds: number;
    }
  | {
      outcome: "chunk_continue";
      updatedOptions: Record<string, unknown>;
    };

export type CheckStatusResult =
  | {
      outcome: "published";
      externalPostId: string;
    }
  | {
      outcome: "still_processing";
      pollAfterSeconds: number;
    }
  | {
      outcome: "failed";
      errorMessage: string;
    };

export interface NormalizedInboundComment {
  externalId: string;
  externalPostId: string;
  threadId: string;
  authorName: string;
  authorHandle?: string | null;
  authorAvatarUrl?: string | null;
  body: string;
  createdAt: Date;
}

export interface NormalizedPostMetrics {
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  clicks: number;
}

export interface PlatformAdapter {
  readonly platform: SocialPlatform;
  readonly capabilities: PlatformCapabilities;
  getAuthUrl(params: { state: string; redirectUri: string }): string;
  handleCallback(params: { code: string; redirectUri: string }): Promise<DiscoveredAccount[]>;
  refreshToken?(params: {
    accessToken: string;
    refreshToken?: string | null;
  }): Promise<{ accessToken: string; refreshToken?: string | null; expiresAt?: Date | null }>;
  validate(input: ValidatableVariantInput): ValidationIssue[];
  publishStep(input: PublishStepInput): Promise<PublishStepResult>;
  checkStatus?(params: {
    externalContainerId: string;
    channelExternalId: string;
    accessToken: string;
    options: Record<string, unknown>;
  }): Promise<CheckStatusResult>;
  fetchComments?(params: {
    externalPostId: string;
    channelExternalId: string;
    accessToken: string;
    since?: Date;
  }): Promise<NormalizedInboundComment[]>;
  replyToComment?(params: {
    commentExternalId: string;
    externalPostId?: string | null;
    channelExternalId: string;
    accessToken: string;
    text: string;
  }): Promise<{ externalReplyId: string }>;
  fetchPostMetrics?(params: {
    externalPostId: string;
    channelExternalId: string;
    accessToken: string;
  }): Promise<NormalizedPostMetrics>;
}
