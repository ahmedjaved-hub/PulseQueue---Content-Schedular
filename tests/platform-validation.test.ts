import { describe, expect, it } from "vitest";
import { hasBlockingErrors, validateVariant } from "@/lib/validation/platforms";

describe("Isomorphic Platform Capabilities & Validation", () => {
  it("enforces Instagram media requirement, 30-hashtag cap, and 4:5..1.91:1 aspect ratio", () => {
    const noMediaIssues = validateVariant({
      platform: "instagram",
      body: "Text only post",
      media: [],
    });
    expect(noMediaIssues.some((i) => i.code === "MEDIA_REQUIRED")).toBe(true);

    const tooTallImage = validateVariant({
      platform: "instagram",
      body: "Ultra tall image",
      media: [
        {
          kind: "image",
          mimeType: "image/jpeg",
          sizeBytes: 500_000,
          width: 600,
          height: 1400, // ratio 0.42 < 0.79
        },
      ],
    });
    expect(tooTallImage.some((i) => i.code === "IMAGE_ASPECT_RATIO")).toBe(true);

    const hashtags32 = Array.from({ length: 32 }, (_, i) => `#tag${i}`).join(" ");
    const hashtagIssues = validateVariant({
      platform: "instagram",
      body: hashtags32,
      media: [
        {
          kind: "image",
          mimeType: "image/jpeg",
          sizeBytes: 500_000,
          width: 1080,
          height: 1350, // exact 4:5 portrait = 0.80
        },
      ],
    });
    expect(hashtagIssues.some((i) => i.code === "TOO_MANY_HASHTAGS")).toBe(true);
  });

  it("allows valid Instagram 9:16 Reel and Facebook multi-photo posts", () => {
    const validReel = validateVariant({
      platform: "instagram",
      body: "Launching our new workflow! #launch #reels",
      media: [
        {
          kind: "video",
          mimeType: "video/mp4",
          sizeBytes: 24_000_000,
          width: 1080,
          height: 1920,
          durationSec: 42,
        },
      ],
    });
    expect(hasBlockingErrors(validReel)).toBe(false);

    const validFbAlbum = validateVariant({
      platform: "facebook",
      body: "Event recap gallery",
      media: [
        { kind: "image", mimeType: "image/jpeg", sizeBytes: 400_000, width: 1200, height: 800 },
        { kind: "image", mimeType: "image/jpeg", sizeBytes: 450_000, width: 1200, height: 800 },
      ],
    });
    expect(hasBlockingErrors(validFbAlbum)).toBe(false);
  });

  it("enforces YouTube Shorts title, vertical video, and <=180s duration", () => {
    const horizontalIssues = validateVariant({
      platform: "youtube",
      body: "Description",
      title: "",
      media: [
        {
          kind: "video",
          mimeType: "video/mp4",
          sizeBytes: 30_000_000,
          width: 1920,
          height: 1080,
          durationSec: 210,
        },
      ],
    });
    expect(horizontalIssues.some((i) => i.code === "TITLE_REQUIRED")).toBe(true);
    expect(horizontalIssues.some((i) => i.code === "SHORTS_ASPECT_RATIO")).toBe(true);
    expect(horizontalIssues.some((i) => i.code === "VIDEO_TOO_LONG")).toBe(true);
  });
});
