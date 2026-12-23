import { createHmac, timingSafeEqual } from "node:crypto";

export function timingSafeSecretEquals(provided: string | null, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface MetaSignedPayload {
  algorithm?: string;
  user_id?: string;
  issued_at?: number;
  [key: string]: unknown;
}

export function verifyMetaSignedRequest(
  signedRequest: string,
  appSecret: string
): MetaSignedPayload | null {
  const parts = signedRequest.split(".");
  if (parts.length !== 2) return null;
  const [encodedSig, encodedPayload] = parts;
  if (!encodedSig || !encodedPayload) return null;

  const sigBuffer = Buffer.from(encodedSig.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const expectedSig = createHmac("sha256", appSecret).update(encodedPayload).digest();

  if (sigBuffer.length !== expectedSig.length || !timingSafeEqual(sigBuffer, expectedSig)) {
    return null;
  }

  try {
    const json = Buffer.from(
      encodedPayload.replace(/-/g, "+").replace(/_/g, "/"),
      "base64"
    ).toString("utf8");
    const parsed = JSON.parse(json) as MetaSignedPayload;
    if (parsed.algorithm && parsed.algorithm.toUpperCase() !== "HMAC-SHA256") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
