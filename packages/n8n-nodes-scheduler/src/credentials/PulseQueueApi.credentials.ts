export interface INodeProperty {
  displayName: string;
  name: string;
  type: "string" | "options" | "multiOptions" | "boolean";
  default: unknown;
  required?: boolean;
  typeOptions?: Record<string, unknown>;
  description?: string;
  options?: Array<{ name: string; value: string; description?: string }>;
  displayOptions?: {
    show?: Record<string, string[]>;
  };
}

export class PulseQueueApi {
  public readonly name = "pulseQueueApi";
  public readonly displayName = "PulseQueue API";
  public readonly documentationUrl = "https://github.com/your-org/schedular";

  public readonly properties: INodeProperty[] = [
    {
      displayName: "Base URL",
      name: "baseUrl",
      type: "string",
      default: "https://your-app.vercel.app",
      required: true,
      description: "Root URL of your deployed PulseQueue web application",
    },
    {
      displayName: "Workspace API Key",
      name: "apiKey",
      type: "string",
      typeOptions: { password: true },
      default: "",
      required: true,
      description: "Workspace API key starting with pq_live_ from Settings -> Integrations",
    },
  ];

  public readonly authenticate = {
    type: "generic",
    properties: {
      headers: {
        Authorization: "=Bearer {{$credentials.apiKey}}",
      },
    },
  };

  public readonly test = {
    request: {
      baseURL: "={{$credentials.baseUrl}}",
      url: "/api/v1/channels",
      method: "GET",
    },
  };
}
