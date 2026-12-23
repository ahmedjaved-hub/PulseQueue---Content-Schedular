import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const HEADER_VERSION_BYTES = 1;

export interface ParsedKeyRing {
  primaryVersion: number;
  keys: Map<number, Buffer>;
}

/**
 * Parses a key-ring string in format: "2:<64-hex-chars>,1:<64-hex-chars>".
 * The first listed version is used for all new encryptions; older versions remain decryptable.
 */
export function parseKeyRing(rawKeySpec: string): ParsedKeyRing {
  const entries = rawKeySpec
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    throw new Error("TOKEN_ENCRYPTION_KEYS must contain at least one key");
  }

  const keys = new Map<number, Buffer>();
  let primaryVersion: number | null = null;

  for (const entry of entries) {
    const [versionStr, hexKey] = entry.split(":");
    const version = Number(versionStr);
    if (
      !Number.isInteger(version) ||
      version < 1 ||
      version > 255 ||
      !hexKey ||
      !/^[0-9a-fA-F]{64}$/.test(hexKey)
    ) {
      throw new Error(
        `Invalid TOKEN_ENCRYPTION_KEYS entry "${versionStr ?? ""}". Expected "<1..255>:<64-hex-chars>".`
      );
    }
    const keyBuf = Buffer.from(hexKey, "hex");
    keys.set(version, keyBuf);
    if (primaryVersion === null) {
      primaryVersion = version;
    }
  }

  return { primaryVersion: primaryVersion!, keys };
}

/**
 * Binary envelope format: [version (1B) | iv (12B) | authTag (16B) | ciphertext (NB)]
 */
export function encryptToken(plaintext: string, rawKeySpec: string): Buffer {
  if (!plaintext) {
    throw new Error("Cannot encrypt empty token");
  }
  const { primaryVersion, keys } = parseKeyRing(rawKeySpec);
  const key = keys.get(primaryVersion)!;
  const iv = randomBytes(IV_BYTES);

  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([Buffer.from([primaryVersion]), iv, authTag, encrypted]);
}

export function decryptToken(envelope: Buffer, rawKeySpec: string): string {
  const minLength = HEADER_VERSION_BYTES + IV_BYTES + AUTH_TAG_BYTES + 1;
  if (!Buffer.isBuffer(envelope) || envelope.length < minLength) {
    throw new Error("Invalid encrypted token envelope");
  }

  const version = envelope.readUInt8(0);
  const { keys } = parseKeyRing(rawKeySpec);
  const key = keys.get(version);
  if (!key) {
    throw new Error(`Unknown encryption key version: v${version}`);
  }

  const ivStart = HEADER_VERSION_BYTES;
  const tagStart = ivStart + IV_BYTES;
  const cipherStart = tagStart + AUTH_TAG_BYTES;

  const iv = envelope.subarray(ivStart, tagStart);
  const authTag = envelope.subarray(tagStart, cipherStart);
  const ciphertext = envelope.subarray(cipherStart);

  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
