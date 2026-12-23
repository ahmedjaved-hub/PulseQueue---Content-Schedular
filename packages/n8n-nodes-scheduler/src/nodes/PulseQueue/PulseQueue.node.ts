import type { INodeProperty } from "../../credentials/PulseQueueApi.credentials";

export interface IExecuteContext {
  getInputData(): Array<{ json: Record<string, unknown> }>;
  getNodeParameter(name: string, itemIndex: number, fallback?: unknown): unknown;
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

export class PulseQueue {
  public readonly description = {
    displayName: "PulseQueue",
    name: "pulseQueue",
    group: ["transform"],
    version: 1,
    subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
    description: "Create ideas, schedule multi-channel social posts, and query inbox items in PulseQueue",
    defaults: {
      name: "PulseQueue",
    },
    inputs: ["main"],
    outputs: ["main"],
    credentials: [
      {
        name: "pulseQueueApi",
        required: true,
      },
    ],
    properties: [
      {
        displayName: "Resource",
        name: "resource",
        type: "options",
        default: "post",
        options: [
          { name: "Channel", value: "channel" },
          { name: "Idea", value: "idea" },
          { name: "Post", value: "post" },
          { name: "Inbox", value: "inbox" },
        ],
      },
      {
        displayName: "Operation",
        name: "operation",
        type: "options",
        default: "create",
        displayOptions: { show: { resource: ["post"] } },
        options: [
          { name: "Create / Schedule Post", value: "create" },
          { name: "Get Post Status", value: "get" },
          { name: "List Posts", value: "list" },
        ],
      },
      {
        displayName: "Operation",
        name: "operation",
        type: "options",
        default: "create",
        displayOptions: { show: { resource: ["idea"] } },
        options: [
          { name: "Create Idea", value: "create" },
          { name: "List Ideas", value: "list" },
        ],
      },
      {
        displayName: "Operation",
        name: "operation",
        type: "options",
        default: "list",
        displayOptions: { show: { resource: ["channel", "inbox"] } },
        options: [{ name: "List", value: "list" }],
      },
      {
        displayName: "Caption Body",
        name: "body",
        type: "string",
        default: "",
        required: true,
        displayOptions: { show: { resource: ["post"], operation: ["create"] } },
      },
      {
        displayName: "Channel IDs (comma-separated UUIDs)",
        name: "channelIdsCsv",
        type: "string",
        default: "",
        required: true,
        displayOptions: { show: { resource: ["post"], operation: ["create"] } },
      },
      {
        displayName: "Schedule Mode",
        name: "intent",
        type: "options",
        default: "queue",
        displayOptions: { show: { resource: ["post"], operation: ["create"] } },
        options: [
          { name: "Add to Next Queue Slot", value: "queue" },
          { name: "Publish Immediately", value: "now" },
          { name: "Exact Timestamp", value: "schedule" },
          { name: "Save Draft", value: "draft" },
        ],
      },
      {
        displayName: "Post ID",
        name: "postId",
        type: "string",
        default: "",
        required: true,
        displayOptions: { show: { resource: ["post"], operation: ["get"] } },
      },
      {
        displayName: "Idea Title",
        name: "title",
        type: "string",
        default: "",
        required: true,
        displayOptions: { show: { resource: ["idea"], operation: ["create"] } },
      },
      {
        displayName: "Idea Notes",
        name: "notes",
        type: "string",
        default: "",
        displayOptions: { show: { resource: ["idea"], operation: ["create"] } },
      },
    ] satisfies INodeProperty[],
  };

  async execute(this: IExecuteContext) {
    const items = this.getInputData();
    const creds = await this.getCredentials("pulseQueueApi");
    const baseUrl = creds.baseUrl.replace(/\/$/, "");
    const headers = {
      Authorization: `Bearer ${creds.apiKey}`,
      "Content-Type": "application/json",
    };

    const results: Array<{ json: unknown }> = [];

    for (let i = 0; i < items.length; i++) {
      const resource = String(this.getNodeParameter("resource", i));
      const operation = String(this.getNodeParameter("operation", i));

      if (resource === "channel") {
        const res = await this.helpers.httpRequest({
          method: "GET",
          url: `${baseUrl}/api/v1/channels`,
          headers,
          json: true,
        });
        results.push({ json: res });
      } else if (resource === "inbox") {
        const res = await this.helpers.httpRequest({
          method: "GET",
          url: `${baseUrl}/api/v1/inbox`,
          headers,
          json: true,
        });
        results.push({ json: res });
      } else if (resource === "idea" && operation === "create") {
        const title = String(this.getNodeParameter("title", i));
        const notes = String(this.getNodeParameter("notes", i, ""));
        const res = await this.helpers.httpRequest({
          method: "POST",
          url: `${baseUrl}/api/v1/ideas`,
          headers,
          body: { title, notes },
          json: true,
        });
        results.push({ json: res });
      } else if (resource === "idea") {
        const res = await this.helpers.httpRequest({
          method: "GET",
          url: `${baseUrl}/api/v1/ideas`,
          headers,
          json: true,
        });
        results.push({ json: res });
      } else if (resource === "post" && operation === "create") {
        const body = String(this.getNodeParameter("body", i));
        const channelIds = String(this.getNodeParameter("channelIdsCsv", i))
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const intent = String(this.getNodeParameter("intent", i, "queue"));

        const res = await this.helpers.httpRequest({
          method: "POST",
          url: `${baseUrl}/api/v1/posts`,
          headers,
          body: { body, channelIds, intent },
          json: true,
        });
        results.push({ json: res });
      } else if (resource === "post" && operation === "get") {
        const postId = String(this.getNodeParameter("postId", i));
        const res = await this.helpers.httpRequest({
          method: "GET",
          url: `${baseUrl}/api/v1/posts/${encodeURIComponent(postId)}`,
          headers,
          json: true,
        });
        results.push({ json: res });
      } else {
        const res = await this.helpers.httpRequest({
          method: "GET",
          url: `${baseUrl}/api/v1/posts`,
          headers,
          json: true,
        });
        results.push({ json: res });
      }
    }

    return [results];
  }
}
