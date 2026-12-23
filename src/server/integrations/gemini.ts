import { getServerEnv } from "@/lib/env";
import { PLATFORM_CAPABILITIES, type SocialPlatform } from "@/lib/validation/platforms";
import { repurposeIdeaForPlatform } from "@/server/core/repurpose";

let quotaCooldownUntilMs = 0;

export function isGeminiAssistConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.GEMINI_API_KEY && Date.now() >= quotaCooldownUntilMs);
}

export function resetGeminiCooldownForTests(): void {
  quotaCooldownUntilMs = 0;
}

/**
 * Rewrites a draft caption for `platform` using the Google Gemini API free tier.
 * Degrades cleanly if `GEMINI_API_KEY` is unset or rate-limited (`HTTP 429`), tripping a
 * 15-minute cooldown circuit breaker and falling back to deterministic platform formatting.
 */
export async function rewriteDraftWithGemini(params: {
  text: string;
  platform: SocialPlatform;
  tone?: "concise" | "engaging" | "professional";
}): Promise<{
  rewritten: string;
  source: "gemini" | "fallback";
  quotaExhausted?: boolean;
}> {
  const env = getServerEnv();
  const cap = PLATFORM_CAPABILITIES[params.platform];
  const tone = params.tone ?? "engaging";

  if (!env.GEMINI_API_KEY || Date.now() < quotaCooldownUntilMs) {
    const firstLine = params.text.split("\n")[0] ?? params.text.slice(0, 80);
    const rest = params.text.split("\n").slice(1).join("\n");
    const fallback = repurposeIdeaForPlatform({
      title: firstLine,
      notes: rest,
      tags: [],
      platform: params.platform,
    });
    return {
      rewritten: fallback.body,
      source: "fallback",
      quotaExhausted: Date.now() < quotaCooldownUntilMs,
    };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    env.GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;

  const systemInstruction = [
    `Rewrite the user's social media draft specifically for ${cap.label}.`,
    `Tone: ${tone}.`,
    `Strict maximum length: ${Math.min(cap.maxChars, 2000)} characters.`,
    cap.maxHashtags ? `Maximum hashtags: ${Math.min(cap.maxHashtags, 10)}.` : "",
    "Return ONLY the rewritten post caption text with no surrounding commentary or quotes.",
  ]
    .filter(Boolean)
    .join(" ");

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: `${systemInstruction}\n\nDraft:\n${params.text}` }],
          },
        ],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 600,
        },
      }),
    });

    if (res.status === 429 || res.status === 403) {
      quotaCooldownUntilMs = Date.now() + 15 * 60_000;
      return {
        rewritten: params.text.slice(0, cap.maxChars),
        source: "fallback",
        quotaExhausted: true,
      };
    }

    if (!res.ok) {
      return { rewritten: params.text.slice(0, cap.maxChars), source: "fallback" };
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const candidateText = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

    if (!candidateText) {
      return { rewritten: params.text.slice(0, cap.maxChars), source: "fallback" };
    }

    return {
      rewritten: [...candidateText].slice(0, cap.maxChars).join(""),
      source: "gemini",
    };
  } catch {
    return { rewritten: params.text.slice(0, cap.maxChars), source: "fallback" };
  }
}
