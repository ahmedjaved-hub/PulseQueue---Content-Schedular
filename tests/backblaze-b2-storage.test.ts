import { afterEach, describe, expect, it } from "vitest";
import {
  createPresignedReadUrl,
  createPresignedUploadUrl,
  inferB2RegionFromEndpoint,
} from "@/server/integrations/r2";

describe("Backblaze B2 S3-Compatible Storage Signer", () => {
  afterEach(() => {
    delete process.env.B2_ENDPOINT;
    delete process.env.B2_REGION;
    delete process.env.B2_KEY_ID;
    delete process.env.B2_APPLICATION_KEY;
    delete process.env.B2_BUCKET_NAME;
  });

  it("extracts exact SigV4 region from Backblaze B2 S3 endpoints", () => {
    expect(inferB2RegionFromEndpoint("https://s3.us-west-004.backblazeb2.com")).toBe(
      "us-west-004"
    );
    expect(inferB2RegionFromEndpoint("https://s3.eu-central-003.backblazeb2.com")).toBe(
      "eu-central-003"
    );
    expect(
      inferB2RegionFromEndpoint("https://s3.us-west-004.backblazeb2.com", "us-east-005")
    ).toBe("us-east-005");
  });

  it("generates Backblaze B2 pre-signed PUT and typed GET URLs without broken CRC32 checksum headers", async () => {
    process.env.B2_ENDPOINT = "https://s3.us-west-004.backblazeb2.com";
    process.env.B2_KEY_ID = "004testkeyid123";
    process.env.B2_APPLICATION_KEY = "K004testsecretapplicationkey987";
    process.env.B2_BUCKET_NAME = "pulsequeue-media";

    const putUrl = await createPresignedUploadUrl({
      objectKey: "workspaces/w1/media/reel.mp4",
      contentType: "video/mp4",
    });

    expect(putUrl).toContain("s3.us-west-004.backblazeb2.com");
    expect(putUrl).toContain("us-west-004%2Fs3%2Faws4_request");
    // Must NOT include x-amz-checksum-crc32 which breaks browser XHR PUTs on Backblaze B2
    expect(putUrl).not.toContain("x-amz-checksum-crc32");

    const getUrl = await createPresignedReadUrl({
      objectKey: "workspaces/w1/media/reel.mp4",
      responseContentType: "video/mp4",
    });

    expect(getUrl).toContain("response-content-type=video%2Fmp4");
    expect(getUrl).toContain("us-west-004%2Fs3%2Faws4_request");
  });
});
