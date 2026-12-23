import { afterEach, describe, expect, it, vi } from "vitest";
import { countHashtags, PLATFORM_CAPABILITIES } from "@/lib/validation/platforms";
import { repurposeIdeaForPlatform } from "@/server/core/repurpose";
import {
  resetGeminiCooldownForTests,
  rewriteDraftWithGemini,
} from "@/server/integrations/gemini";

describe("Idea Repurposing & Gemini Free-Tier AI Assist", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetGeminiCooldownForTests();
    delete process.env.GEMINI_API_KEY;
  });

  it("trims Threads variant to <=500 chars and generates YouTube Shorts <=100-char title + #Shorts", () => {
    const longNotes = "Insightful breakdown on organic video retention. ".repeat(30);
    const tags = Array.from({ length: 25 }, (_, i) => `topic${i}`);

    const threadsDraft = repurposeIdeaForPlatform({
      title: "Retention Playbook",
      notes: longNotes,
      tags,
      platform: "threads",
    });
    expect([...threadsDraft.body].length).toBeLessThanOrEqual(
      PLATFORM_CAPABILITIES.threads.maxChars
    );

    const igDraft = repurposeIdeaForPlatform({
      title: "Retention Playbook",
      notes: longNotes,
      tags,
      platform: "instagram",
    });
    expect(countHashtags(igDraft.body)).toBeLessThanOrEqual(30);
    expect([...igDraft.body].length).toBeLessThanOrEqual(
      PLATFORM_CAPABILITIES.instagram.maxChars
    );

    const ytDraft = repurposeIdeaForPlatform({
      title: "A Very Detailed Title That Should Never Exceed One Hundred Characters Even With Extra Words Added On",
      notes: "Step-by-step guide",
      tags: ["creators"],
      platform: "youtube",
    });
    expect([...(ytDraft.youtubeTitle ?? "")].length).toBeLessThanOrEqual(100);
    expect(ytDraft.body).toMatch(/#Shorts/i);
  });

  it("calls Gemini when GEMINI_API_KEY is present and trips 429 quota circuit breaker cleanly", async () => {
    process.env.GEMINI_API_KEY = "test_gemini_key";
    const fetchMock = vi.spyOn(globalThis, "fetch");

    // 1. Successful Gemini rewrite
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: "Polished LinkedIn hook with clear takeaway! #engineering" }],
              },
            },
          ],
        }),
        { status: 200 }
      )
    );

    const okRes = await rewriteDraftWithGemini({
      text: "raw notes about shipping",
      platform: "linkedin",
    });
    expect(okRes.source).toBe("gemini");
    expect(okRes.rewritten).toContain("Polished LinkedIn hook");

    // 2. Rate-limited 429 -> trips circuit breaker without throwing
    fetchMock.mockResolvedValueOnce(new Response("Quota exceeded", { status: 429 }));

    const limitedRes = await rewriteDraftWithGemini({
      text: "second draft",
      platform: "threads",
    });
    expect(limitedRes.source).toBe("fallback");
    expect(limitedRes.quotaExhausted).toBe(true);
  });
});
