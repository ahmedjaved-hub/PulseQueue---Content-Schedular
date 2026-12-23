import { randomUUID } from "node:crypto";
import { PLATFORM_CAPABILITIES, validateVariant } from "@/lib/validation/platforms";
import {
  AdapterError,
  type CheckStatusResult,
  type DiscoveredAccount,
  type PlatformAdapter,
  type PublishStepInput,
  type PublishStepResult,
} from "./types";

export class SandboxAdapter implements PlatformAdapter {
  public readonly platform = "sandbox" as const;
  public readonly capabilities = PLATFORM_CAPABILITIES.sandbox;

  getAuthUrl(params: { state: string; redirectUri: string }): string {
    return `${params.redirectUri}?code=sandbox_dev_code&state=${encodeURIComponent(params.state)}`;
  }

  async handleCallback(): Promise<DiscoveredAccount[]> {
    return [
      {
        platform: "sandbox",
        externalId: `sbx_${randomUUID().slice(0, 8)}`,
        displayName: "Sandbox Test Channel",
        handle: "@sandbox-dev",
        accessToken: `sbx_tok_${randomUUID()}`,
        scopes: ["publish", "comments", "metrics"],
      },
    ];
  }

  validate = validateVariant;

  async publishStep(input: PublishStepInput): Promise<PublishStepResult> {
    if (input.options.simulateTransientError === true) {
      throw new AdapterError({
        message: "Simulated upstream 503 Service Unavailable",
        category: "RETRYABLE",
        code: "SANDBOX_503",
      });
    }

    if (input.options.simulateAuthExpired === true) {
      throw new AdapterError({
        message: "Simulated expired OAuth token",
        category: "AUTH_EXPIRED",
        code: "SANDBOX_401",
      });
    }

    if (input.options.simulateProcessing === true) {
      return {
        outcome: "processing",
        externalContainerId: `sbx_container_${input.variantId.slice(0, 8)}`,
        pollAfterSeconds: 15,
      };
    }

    return {
      outcome: "published",
      externalPostId: `sbx_post_${Date.now()}`,
    };
  }

  async checkStatus(params: {
    externalContainerId: string;
    options: Record<string, unknown>;
  }): Promise<CheckStatusResult> {
    if (params.options.simulateMediaRejected === true) {
      return {
        outcome: "failed",
        errorMessage: "Simulated media container codec rejection",
      };
    }
    return {
      outcome: "published",
      externalPostId: `sbx_published_from_${params.externalContainerId}`,
    };
  }

  async fetchComments(params: { externalPostId: string }) {
    return [
      {
        externalId: `sbx_cmt_${params.externalPostId}_1`,
        externalPostId: params.externalPostId,
        threadId: `sbx_cmt_${params.externalPostId}_1`,
        authorName: "Test Follower",
        authorHandle: "@follower_dev",
        body: "How does the chunked video upload handle slow connections?",
        createdAt: new Date(),
      },
    ];
  }

  async replyToComment() {
    return { externalReplyId: `sbx_reply_${Date.now()}` };
  }

  async fetchPostMetrics() {
    return {
      impressions: 1250,
      likes: 84,
      comments: 12,
      shares: 9,
      saves: 18,
      clicks: 31,
    };
  }
}
