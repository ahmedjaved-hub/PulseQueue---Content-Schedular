import { PLATFORM_CAPABILITIES, type SocialPlatform } from "@/lib/validation/platforms";

export interface RepurposedDraft {
  platform: SocialPlatform;
  body: string;
  youtubeTitle?: string;
}

function smartTrim(text: string, maxChars: number): string {
  const chars = [...text];
  if (chars.length <= maxChars) return text;
  const sliced = chars.slice(0, Math.max(0, maxChars - 1)).join("");
  const lastSpace = sliced.lastIndexOf(" ");
  const clean = lastSpace > maxChars * 0.7 ? sliced.slice(0, lastSpace) : sliced;
  return `${clean.trimEnd()}…`;
}

function formatHashtags(tags: string[], limit: number): string {
  return tags
    .slice(0, limit)
    .map((t) => `#${t.replace(/^#+/, "").replace(/[^a-zA-Z0-9_]/g, "")}`)
    .filter((t) => t.length > 1)
    .join(" ");
}

/**
 * Deterministically adapts an Idea (`title`, `notes`, `tags`) into a platform-compliant
 * draft Variant respecting each channel's character, hashtag, and formatting rules.
 */
export function repurposeIdeaForPlatform(params: {
  title: string;
  notes: string;
  tags: string[];
  platform: SocialPlatform;
}): RepurposedDraft {
  const cap = PLATFORM_CAPABILITIES[params.platform];
  const cleanTitle = params.title.trim();
  const cleanNotes = params.notes.trim();

  if (params.platform === "threads") {
    const tagSuffix = params.tags[0] ? `\n\n${formatHashtags(params.tags, 1)}` : "";
    const budget = cap.maxChars - [...tagSuffix].length;
    const core = cleanNotes ? `${cleanTitle}\n\n${cleanNotes}` : cleanTitle;
    return {
      platform: "threads",
      body: `${smartTrim(core, budget)}${tagSuffix}`,
    };
  }

  if (params.platform === "instagram") {
    const tagBlock = params.tags.length > 0 ? `\n\n.\n.\n${formatHashtags(params.tags, 15)}` : "";
    const budget = cap.maxChars - [...tagBlock].length;
    const core = cleanNotes ? `${cleanTitle}\n\n${cleanNotes}` : cleanTitle;
    return {
      platform: "instagram",
      body: `${smartTrim(core, budget)}${tagBlock}`,
    };
  }

  if (params.platform === "linkedin") {
    const tagBlock = params.tags.length > 0 ? `\n\n${formatHashtags(params.tags, 4)}` : "";
    const cta = "\n\nWhat has your experience been with this?";
    const budget = cap.maxChars - [...tagBlock].length - [...cta].length;
    const core = cleanNotes ? `${cleanTitle}\n\n${cleanNotes}` : cleanTitle;
    return {
      platform: "linkedin",
      body: `${smartTrim(core, budget)}${cta}${tagBlock}`,
    };
  }

  if (params.platform === "youtube") {
    const ytTitle = smartTrim(cleanTitle || "New Short", cap.maxTitleChars ?? 100);
    const tagsStr = formatHashtags(["Shorts", ...params.tags], 6);
    const baseDesc = cleanNotes ? `${cleanNotes}\n\n${tagsStr}` : `${cleanTitle}\n\n${tagsStr}`;
    return {
      platform: "youtube",
      youtubeTitle: ytTitle,
      body: smartTrim(baseDesc, cap.maxChars),
    };
  }

  // Facebook Page & Sandbox
  const tagBlock = params.tags.length > 0 ? `\n\n${formatHashtags(params.tags, 5)}` : "";
  const core = cleanNotes ? `${cleanTitle}\n\n${cleanNotes}` : cleanTitle;
  return {
    platform: params.platform,
    body: smartTrim(`${core}${tagBlock}`, cap.maxChars),
  };
}
