import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getServerEnv } from "@/lib/env";

let cachedStorageClient: S3Client | null = null;
let cachedStorageKeyFingerprint: string | null = null;

/**
 * Extracts the Backblaze B2 S3 region (e.g. `us-west-004`, `eu-central-003`) directly from
 * `https://s3.<region>.backblazeb2.com` so SigV4 signatures always match the bucket's region.
 */
export function inferB2RegionFromEndpoint(
  endpoint: string,
  explicitRegion?: string
): string {
  if (explicitRegion?.trim()) {
    return explicitRegion.trim();
  }
  const b2Match = endpoint.match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/i);
  if (b2Match?.[1]) {
    return b2Match[1];
  }
  if (endpoint.includes("r2.cloudflarestorage.com")) {
    return "auto";
  }
  return "us-west-004";
}

export function getStorageBucketName(): string {
  const env = getServerEnv();
  return env.R2_BUCKET_NAME || env.B2_BUCKET_NAME || "schedular-media";
}

export function getStorageClient(): S3Client {
  const env = getServerEnv();
  const endpoint =
    env.B2_ENDPOINT ??
    env.R2_ENDPOINT ??
    (env.R2_ACCOUNT_ID ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : undefined);
  const accessKeyId = env.B2_KEY_ID ?? env.R2_ACCESS_KEY_ID;
  const secretAccessKey = env.B2_APPLICATION_KEY ?? env.R2_SECRET_ACCESS_KEY;

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "Backblaze B2 credentials are not configured (set B2_ENDPOINT, B2_KEY_ID, and B2_APPLICATION_KEY)"
    );
  }

  const normalizedEndpoint = endpoint.startsWith("http") ? endpoint : `https://${endpoint}`;
  const region = inferB2RegionFromEndpoint(normalizedEndpoint, env.B2_REGION);
  const fingerprint = `${normalizedEndpoint}|${region}|${accessKeyId}`;

  if (cachedStorageClient && cachedStorageKeyFingerprint === fingerprint) {
    return cachedStorageClient;
  }

  cachedStorageClient = new S3Client({
    region,
    endpoint: normalizedEndpoint,
    // CRITICAL for Backblaze B2 + AWS SDK v3.729+: prevents injecting `x-amz-checksum-crc32=AAAAAA==`
    // into browser pre-signed PUT URLs, which otherwise fail with 400 BadDigest on real files.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });
  cachedStorageKeyFingerprint = fingerprint;
  return cachedStorageClient;
}

export const getR2Client = getStorageClient;

export async function createPresignedUploadUrl(params: {
  objectKey: string;
  contentType: string;
  contentLengthBytes?: number;
  expiresInSeconds?: number;
}): Promise<string> {
  const bucket = getStorageBucketName();
  const client = getStorageClient();

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: params.objectKey,
    ContentType: params.contentType,
  });

  return getSignedUrl(client, command, { expiresIn: params.expiresInSeconds ?? 900 });
}

/**
 * Generates a short-lived pre-signed GET URL with explicit ResponseContentType
 * so Meta (Facebook / Instagram / Threads) crawlers can ingest media directly from private Backblaze B2.
 */
export async function createPresignedReadUrl(params: {
  objectKey: string;
  responseContentType: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const bucket = getStorageBucketName();
  const client = getStorageClient();

  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: params.objectKey,
    ResponseContentType: params.responseContentType,
  });

  return getSignedUrl(client, command, { expiresIn: params.expiresInSeconds ?? 3600 });
}
