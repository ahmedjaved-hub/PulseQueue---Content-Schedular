import {
  executeCheckStatusJob,
  executePreflightJob,
  executePublishJob,
} from "@/server/core/publishing";
import { executeRefreshTokenJob } from "@/server/core/token-refresh";
import {
  executePollCommentsJob,
  executeReplyCommentJob,
} from "@/server/core/inbox";
import { executeCollectPostMetricsJob } from "@/server/core/insights";
import { executeCleanupR2MediaJob } from "@/server/core/media-cleanup";
import { executeDeliverWebhookJob } from "@/server/integrations/webhooks";

export interface JobExecutionContext {
  jobId: number;
  workspaceId: string | null;
  type: string;
  platform: string | null;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
}

export class PermanentJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentJobError";
  }
}

export type JobHandler = (ctx: JobExecutionContext) => Promise<void>;

const handlers: Record<string, JobHandler> = {
  "system.ping": async (ctx) => {
    if (ctx.payload.simulateFailure === true) {
      throw new Error("Simulated transient failure requested by diagnostic ping");
    }
  },
  "media.cleanup-r2": async () => {
    await executeCleanupR2MediaJob();
  },
  "post.preflight": executePreflightJob,
  "post.publish": executePublishJob,
  "post.check-status": executeCheckStatusJob,
  "channel.refresh-token": executeRefreshTokenJob,
  "inbox.poll-comments": executePollCommentsJob,
  "inbox.reply": executeReplyCommentJob,
  "metrics.collect-post": executeCollectPostMetricsJob,
  "webhook.deliver": executeDeliverWebhookJob,
};

export function getJobHandler(type: string): JobHandler | undefined {
  return handlers[type];
}

export function registerJobHandler(type: string, handler: JobHandler): void {
  handlers[type] = handler;
}
