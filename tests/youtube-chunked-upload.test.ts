import { afterEach, describe, expect, it, vi } from "vitest";
import { YOUTUBE_CHUNK_BYTES, YouTubeShortsAdapter } from "@/server/adapters/youtube";

describe("YouTubeShortsAdapter — 256 KB-Aligned Chunked Resumable Serverless Engine", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces 256 KB alignment on default 8 MB chunk size", () => {
    expect(YOUTUBE_CHUNK_BYTES).toBe(8 * 1024 * 1024);
    expect(YOUTUBE_CHUNK_BYTES % (256 * 1024)).toBe(0);
  });

  it("streams a 20 MB Short across 3 chunks and 2 serverless invocations via chunk_continue -> processing -> published", async () => {
    const yt = new YouTubeShortsAdapter();
    const fetchMock = vi.spyOn(globalThis, "fetch");

    const totalBytes = 20 * 1024 * 1024; // 20 MB -> 8 MB + 8 MB + 4 MB
    const sessionUri = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session_abc";

    // Invocation 1 (capped at 2 chunks to simulate 32s serverless time budget boundary):
    // 1. POST resumable session init -> returns Location header
    fetchMock.mockResolvedValueOnce(
      new Response("", {
        status: 200,
        headers: { location: sessionUri },
      })
    );
    // 2. GET R2 bytes 0..8388607
    fetchMock.mockResolvedValueOnce(
      new Response(new Uint8Array(8 * 1024 * 1024), { status: 206 })
    );
    // 3. PUT YouTube chunk 1 -> 308 Resume Incomplete
    fetchMock.mockResolvedValueOnce(
      new Response("", {
        status: 308,
        headers: { range: `bytes=0-${8 * 1024 * 1024 - 1}` },
      })
    );
    // 4. GET R2 bytes 8388608..16777215
    fetchMock.mockResolvedValueOnce(
      new Response(new Uint8Array(8 * 1024 * 1024), { status: 206 })
    );
    // 5. PUT YouTube chunk 2 -> 308 Resume Incomplete
    fetchMock.mockResolvedValueOnce(
      new Response("", {
        status: 308,
        headers: { range: `bytes=0-${16 * 1024 * 1024 - 1}` },
      })
    );

    const media = [
      {
        id: "vid1",
        kind: "video" as const,
        mimeType: "video/mp4",
        sizeBytes: totalBytes,
        width: 1080,
        height: 1920,
        durationSec: 45,
        r2Key: "workspaces/w1/media/short.mp4",
        signedReadUrl: "https://r2.signed.example/short.mp4",
      },
    ];

    const run1 = await yt.publishStep({
      variantId: "var_yt_1",
      channelExternalId: "UC_channel_1",
      accessToken: "yt_access_tok",
      body: "Behind the scenes clip",
      options: {
        title: "60s Workflow Breakdown",
        visibility: "unlisted",
        maxChunksPerInvocation: 2,
      },
      media,
    });

    expect(run1).toEqual({
      outcome: "chunk_continue",
      updatedOptions: {
        title: "60s Workflow Breakdown",
        visibility: "unlisted",
        maxChunksPerInvocation: 2,
        ytUploadUrl: sessionUri,
        ytNextOffset: 16 * 1024 * 1024,
        ytTotalBytes: totalBytes,
      },
    });

    // Invocation 2 resumes directly from byte 16,777,216 without re-initializing session!
    // 6. GET R2 final 4 MB slice (16777216..20971519)
    fetchMock.mockResolvedValueOnce(
      new Response(new Uint8Array(4 * 1024 * 1024), { status: 206 })
    );
    // 7. PUT YouTube final chunk -> 200 OK with video ID
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "yt_short_xyz987" }), { status: 200 })
    );

    const run2 = await yt.publishStep({
      variantId: "var_yt_1",
      channelExternalId: "UC_channel_1",
      accessToken: "yt_access_tok",
      body: "Behind the scenes clip",
      options: run1.outcome === "chunk_continue" ? run1.updatedOptions : {},
      media,
    });

    expect(run2).toEqual({
      outcome: "processing",
      externalContainerId: "yt_short_xyz987",
      pollAfterSeconds: 20,
    });

    // Status poll confirms YouTube finished HD processing
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          items: [
            {
              status: { uploadStatus: "processed" },
              processingDetails: { processingStatus: "succeeded" },
            },
          ],
        }),
        { status: 200 }
      )
    );

    const statusCheck = await yt.checkStatus({
      externalContainerId: "yt_short_xyz987",
      accessToken: "yt_access_tok",
    });

    expect(statusCheck).toEqual({
      outcome: "published",
      externalPostId: "yt_short_xyz987",
    });
  });
});
