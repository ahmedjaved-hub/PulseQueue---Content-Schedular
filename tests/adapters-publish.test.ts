import { afterEach, describe, expect, it, vi } from "vitest";
import { FacebookPagesAdapter } from "@/server/adapters/facebook";
import { InstagramAdapter } from "@/server/adapters/instagram";
import { SandboxAdapter } from "@/server/adapters/sandbox";
import { AdapterError } from "@/server/adapters/types";

describe("Platform Adapters (Sandbox, Facebook Pages, Instagram 2-Step Container)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("SandboxAdapter supports instant publish, simulated Processing container, and transient 503", async () => {
    const sandbox = new SandboxAdapter();

    const instant = await sandbox.publishStep({
      variantId: "11111111-1111-4111-8111-111111111111",
      channelExternalId: "sbx_1",
      accessToken: "tok",
      body: "Hello Sandbox",
      options: {},
      media: [],
    });
    expect(instant.outcome).toBe("published");

    const processing = await sandbox.publishStep({
      variantId: "11111111-1111-4111-8111-111111111111",
      channelExternalId: "sbx_1",
      accessToken: "tok",
      body: "Container flow",
      options: { simulateProcessing: true },
      media: [],
    });
    expect(processing.outcome).toBe("processing");

    await expect(
      sandbox.publishStep({
        variantId: "11111111-1111-4111-8111-111111111111",
        channelExternalId: "sbx_1",
        accessToken: "tok",
        body: "Fail transiently",
        options: { simulateTransientError: true },
        media: [],
      })
    ).rejects.toMatchObject({ category: "RETRYABLE" });
  });

  it("InstagramAdapter creates REELS container -> polls IN_PROGRESS -> publishes on FINISHED", async () => {
    const ig = new InstagramAdapter();
    const fetchMock = vi.spyOn(globalThis, "fetch");

    // 1. Create container
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "ig_container_99" }), { status: 200 })
    );

    const step1 = await ig.publishStep({
      variantId: "v1",
      channelExternalId: "1784140000",
      accessToken: "ig_token",
      body: "New Reel #shorts",
      options: {},
      media: [
        {
          id: "m1",
          kind: "video",
          mimeType: "video/mp4",
          sizeBytes: 15_000_000,
          r2Key: "workspaces/w1/media/m1.mp4",
          signedReadUrl: "https://r2.signed.example/m1.mp4",
        },
      ],
    });

    expect(step1).toEqual({
      outcome: "processing",
      externalContainerId: "ig_container_99",
      pollAfterSeconds: 45,
    });

    // 2. First checkStatus -> IN_PROGRESS
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ status_code: "IN_PROGRESS" }), { status: 200 })
    );
    const poll1 = await ig.checkStatus({
      externalContainerId: "ig_container_99",
      channelExternalId: "1784140000",
      accessToken: "ig_token",
    });
    expect(poll1.outcome).toBe("still_processing");

    // 3. Second checkStatus -> FINISHED + media_publish -> Published!
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status_code: "FINISHED" }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "ig_media_published_777" }), { status: 200 })
      );

    const poll2 = await ig.checkStatus({
      externalContainerId: "ig_container_99",
      channelExternalId: "1784140000",
      accessToken: "ig_token",
    });
    expect(poll2).toEqual({
      outcome: "published",
      externalPostId: "ig_media_published_777",
    });
  });

  it("FacebookPagesAdapter classifies Graph code 190 as AUTH_EXPIRED", async () => {
    const fb = new FacebookPagesAdapter();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: { message: "Error validating access token: Session has expired", code: 190 },
        }),
        { status: 400 }
      )
    );

    let caught: unknown = null;
    try {
      await fb.publishStep({
        variantId: "v2",
        channelExternalId: "page_123",
        accessToken: "expired_tok",
        body: "Hello Page",
        options: {},
        media: [],
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AdapterError);
    expect((caught as AdapterError).category).toBe("AUTH_EXPIRED");
  });
});
