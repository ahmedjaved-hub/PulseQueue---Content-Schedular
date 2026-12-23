import { createHmac, timingSafeEqual } from "node:crypto";
import type { INodeProperty } from "../../credentials/PulseQueueApi.credentials";

export interface IHookContext {
  getNodeWebhookUrl(name: string): string | undefined;
  getNodeParameter(name: string): unknown;
  getWorkflowStaticData(type: "node"): Record<string, unknown>;
  getCredentials(type: string): Promise<{ baseUrl: string; apiKey: string }>;
  helpers: {
    httpRequest(options: {
      method: "GET" | "POST" | "DELETE";
      url: string;
      headers?: Record<string, string>;
      body?: Record<string, unknown>;
      json?: boolean;
    }): Promise<unknown>;
  };
}

export interface IWebhookContext {
  getHeaderData(): Record<string, string | undefined>;
  getBodyData(): Record<string, unknown>;
  getRequestObject(): { rawBody?: Buffer | string };
  getWorkflowStaticData(type: "node"): Record<string, unknown>;
}

export function verifyN8nInboundHmac(
  rawBody: string,
  signatureHeader: string | undefined,
  signingSecret: string
): boolean {
  if (!signatureHeader || !signingSecret) return false;
  const parts = signatureHeader.split(",").map((s) => s.trim());
  const t = parts.find((p) => p.startsWith("t="))?.slice(2);
  const v1 = parts.find((p) => p.startsWith("v1="))?.slice(3);
  if (!t || !v1) return false;

  const expected = createHmac("sha256", signingSecret)
    .update(`${t}.${rawBody}`, "utf8")
    .digest("hex");

  if (v1.length !== expected.length || !/^[0-9a-fA-F]+$/.test(v1)) return false;
  return timingSafeEqual(Buffer.from(v1, "hex"), Buffer.from(expected, "hex"));
}

export class PulseQueueTrigger {
  public readonly description = {
    displayName: "PulseQueue Trigger",
    name: "pulseQueueTrigger",
    group: ["trigger"],
    version: 1,
    description: "Starts an n8n workflow on PulseQueue social events (published, failed, approved, idea, comment)",
    defaults: {
      name: "PulseQueue Trigger",
    },
    inputs: [],
    outputs: ["main"],
    credentials: [
      {
        name: "pulseQueueApi",
        required: true,
      },
    ],
    webhooks: [
      {
        name: "default",
        httpMethod: "POST",
        responseMode: "onReceived",
        path: "webhook",
      },
    ],
    properties: [
      {
        displayName: "Events",
        name: "events",
        type: "multiOptions",
        required: true,
        default: ["post.published"],
        options: [
          { name: "Post Published", value: "post.published" },
          { name: "Post Failed", value: "post.failed" },
          { name: "Post Approved", value: "post.approved" },
          { name: "Idea Created", value: "idea.created" },
          { name: "Comment Received", value: "comment.received" },
        ],
      },
    ] satisfies INodeProperty[],
  };

  public readonly webhookMethods = {
    default: {
      async checkExists(this: IHookContext): Promise<boolean> {
        const staticData = this.getWorkflowStaticData("node");
        return Boolean(staticData.webhookId);
      },

      async create(this: IHookContext): Promise<boolean> {
        const webhookUrl = this.getNodeWebhookUrl("default");
        if (!webhookUrl) return false;

        const events = this.getNodeParameter("events") as string[];
        const creds = await this.getCredentials("pulseQueueApi");
        const baseUrl = creds.baseUrl.replace(/\/$/, "");

        const response = (await this.helpers.httpRequest({
          method: "POST",
          url: `${baseUrl}/api/v1/webhooks`,
          headers: {
            Authorization: `Bearer ${creds.apiKey}`,
            "Content-Type": "application/json",
          },
          body: {
            name: "n8n Trigger Node",
            targetUrl: webhookUrl,
            events,
          },
          json: true,
        })) as { data?: { id?: string; signingSecret?: string } };

        if (!response.data?.id) return false;

        const staticData = this.getWorkflowStaticData("node");
        staticData.webhookId = response.data.id;
        staticData.signingSecret = response.data.signingSecret;
        return true;
      },

      async delete(this: IHookContext): Promise<boolean> {
        const staticData = this.getWorkflowStaticData("node");
        const webhookId = staticData.webhookId as string | undefined;
        if (!webhookId) return true;

        const creds = await this.getCredentials("pulseQueueApi");
        const baseUrl = creds.baseUrl.replace(/\/$/, "");

        await this.helpers
          .httpRequest({
            method: "DELETE",
            url: `${baseUrl}/api/v1/webhooks?id=${encodeURIComponent(webhookId)}`,
            headers: {
              Authorization: `Bearer ${creds.apiKey}`,
            },
            json: true,
          })
          .catch(() => null);

        delete staticData.webhookId;
        delete staticData.signingSecret;
        return true;
      },
    },
  };

  async webhook(this: IWebhookContext) {
    const staticData = this.getWorkflowStaticData("node");
    const signingSecret = staticData.signingSecret as string | undefined;
    const headers = this.getHeaderData();
    const body = this.getBodyData();

    if (signingSecret) {
      const req = this.getRequestObject();
      const raw =
        typeof req.rawBody === "string"
          ? req.rawBody
          : req.rawBody
            ? req.rawBody.toString("utf8")
            : JSON.stringify(body);
      const sig = headers["x-pulsequeue-signature"];
      if (!verifyN8nInboundHmac(raw, sig, signingSecret)) {
        return { webhookResponse: { status: 401, body: "Invalid signature" } };
      }
    }

    return {
      workflowData: [[{ json: body }]],
    };
  }
}
