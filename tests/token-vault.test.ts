import { describe, expect, it } from "vitest";
import { decryptToken, encryptToken, parseKeyRing } from "@/server/crypto/token-vault";

const KEY_V1 = "1:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const KEY_V2_AND_V1 =
  "2:fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210,1:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("Token Vault (versioned AES-256-GCM)", () => {
  it("encrypts and decrypts OAuth tokens round-trip", () => {
    const secret = "EAABwzLixnjYBO_meta_long_lived_page_token_12345";
    const encrypted = encryptToken(secret, KEY_V1);

    expect(encrypted.readUInt8(0)).toBe(1);
    expect(encrypted.toString("utf8")).not.toContain("EAAB");
    expect(decryptToken(encrypted, KEY_V1)).toBe(secret);
  });

  it("supports zero-downtime key rotation (encrypts with v2, still decrypts old v1 blobs)", () => {
    const oldToken = "old_v1_refresh_token";
    const oldCipher = encryptToken(oldToken, KEY_V1);

    const rotatedRing = parseKeyRing(KEY_V2_AND_V1);
    expect(rotatedRing.primaryVersion).toBe(2);

    const newCipher = encryptToken("fresh_v2_access_token", KEY_V2_AND_V1);
    expect(newCipher.readUInt8(0)).toBe(2);

    expect(decryptToken(oldCipher, KEY_V2_AND_V1)).toBe(oldToken);
    expect(decryptToken(newCipher, KEY_V2_AND_V1)).toBe("fresh_v2_access_token");
  });

  it("rejects tampered ciphertext via GCM authentication tag", () => {
    const encrypted = encryptToken("sensitive_oauth_token", KEY_V1);
    const tampered = Buffer.from(encrypted);
    const lastIdx = tampered.length - 1;
    tampered[lastIdx] = (tampered[lastIdx] ?? 0) ^ 0xff;

    expect(() => decryptToken(tampered, KEY_V1)).toThrow();
  });
});
