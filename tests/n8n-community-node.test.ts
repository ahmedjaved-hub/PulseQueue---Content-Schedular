import { describe, expect, it, vi } from "vitest";
import { signOutgoingWebhookPayload } from "@/server/integrations/webhooks";
import {
  PulseQueue,
  PulseQueueApi,
  PulseQueueTrigger,
  verifyN8nInboundHmac,
} from "../packages/n8n-nodes-scheduler/src/index";

describe("n8n Community Node Package (n8n-nodes-scheduler)", () => {
  it("exposes PulseQueueApi credential metadata and PulseQueue Action node execution", async () => {
    const creds = new PulseQueueApi();
    expect(creds.name).toBe("pulseQueueApi");
    expect(creds.test.request.url).toBe("/api/v1/channels");

    const actionNode = new PulseQueue();
    const httpRequest = vi.fn().mockResolvedValue({ data: { postId: "post_99" } });

    const out = await actionNode.execute.call({
      getInputData: () => [{ json: {} }],
      getCredentials: async () => ({
        baseUrl: "https://scheduler.example.com/",
        apiKey: "pq_live_testkey",
      }),
      getNodeParameter: (name: string) => {
        if (name === "resource") return "post";
        if (name === "operation") return "create";
        if (name === "body") return "Automated RSS post from n8n!";
        if (name === "channelIdsCsv") return "ch_1, ch_2";
        if (name === "intent") return "queue";
        return "";
      },
      helpers: { httpRequest },
    });

    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        url: "https://scheduler.example.com/api/v1/posts",
        body: {
          body: "Automated RSS post from n8n!",
          channelIds: ["ch_1", "ch_2"],
          intent: "queue",
        },
      })
    );
    expect(out[0]?.[0]?.json).toEqual({ data: { postId: "post_99" } });
  });

  it("verifies HMAC-signed inbound webhook payloads inside PulseQueueTrigger", async () => {
    const trigger = new PulseQueueTrigger();
    const signingSecret = "whsec_n8n_trigger_secret";
    const body = { event: "post.published", data: { variantId: "v1" } };
    const rawBody = JSON.stringify(body);
    const sig = signOutgoingWebhookPayload(rawBody, signingSecret);

    expect(verifyN8nInboundHmac(rawBody, sig, signingSecret)).toBe(true);

    const staticData: Record<string, unknown> = { signingSecret };
    const result = await trigger.webhook.call({
      getHeaderData: () => ({ "x-pulsequeue-signature": sig }),
      getBodyData: () => body,
      getRequestObject: () => ({ rawBody }),
      getWorkflowStaticData: () => staticData,
    });

    expect(result.workflowData?.[0]?.[0]?.json).toEqual(body);

    const badResult = await trigger.webhook.call({
      getHeaderData: () => ({ "x-pulsequeue-signature": "t=1,v1=deadbeef" }),
      getBodyData: () => body,
      getRequestObject: () => ({ rawBody }),
      getWorkflowStaticData: () => staticData,
    });
    expect(badResult.webhookResponse?.status).toBe(401);
  });
});
