import { afterEach, describe, expect, it, vi } from "vitest";
import { LinkedInAdapter } from "@/server/adapters/linkedin";
import { ThreadsAdapter } from "@/server/adapters/threads";

describe("ThreadsAdapter & LinkedInAdapter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ThreadsAdapter creates container -> polls FINISHED -> publishes via /threads_publish", async () => {
    const threads = new ThreadsAdapter();
    const fetchMock = vi.spyOn(globalThis, "fetch");

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "th_container_123" }), { status: 200 })
    );

    const step1 = await threads.publishStep({
      variantId: "v_th_1",
      channelExternalId: "th_user_42",
      accessToken: "th_tok",
      body: "Shipping Milestone 2 on Threads!",
      options: {},
      media: [],
    });

    expect(step1).toEqual({
      outcome: "processing",
      externalContainerId: "th_container_123",
      pollAfterSeconds: 5,
    });

    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "FINISHED" }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "th_post_live_999" }), { status: 200 })
      );

    const check = await threads.checkStatus({
      externalContainerId: "th_container_123",
      channelExternalId: "th_user_42",
      accessToken: "th_tok",
    });

    expect(check).toEqual({
      outcome: "published",
      externalPostId: "th_post_live_999",
    });
  });

  it("LinkedInAdapter initializes image upload, uploads binary from R2, and creates /rest/posts", async () => {
    const linkedin = new LinkedInAdapter();
    const fetchMock = vi.spyOn(globalThis, "fetch");

    // 1. POST /rest/images?action=initializeUpload
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          value: {
            uploadUrl: "https://api.linkedin.com/mediaUpload/123",
            image: "urn:li:image:abc123",
          },
        }),
        { status: 200 }
      )
    );
    // 2. GET image bytes from R2
    fetchMock.mockResolvedValueOnce(
      new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 })
    );
    // 3. PUT binary to LinkedIn uploadUrl
    fetchMock.mockResolvedValueOnce(new Response("", { status: 201 }));
    // 4. POST /rest/posts returning x-restli-id
    fetchMock.mockResolvedValueOnce(
      new Response("", {
        status: 201,
        headers: { "x-restli-id": "urn:li:share:7299999999" },
      })
    );

    const res = await linkedin.publishStep({
      variantId: "v_li_1",
      channelExternalId: "urn:li:organization:5555",
      accessToken: "li_tok",
      body: "Quarterly engineering update!",
      options: {},
      media: [
        {
          id: "img1",
          kind: "image",
          mimeType: "image/jpeg",
          sizeBytes: 4,
          r2Key: "workspaces/w1/media/chart.jpg",
          signedReadUrl: "https://r2.signed.example/chart.jpg",
        },
      ],
    });

    expect(res).toEqual({
      outcome: "published",
      externalPostId: "urn:li:share:7299999999",
    });
  });
});
