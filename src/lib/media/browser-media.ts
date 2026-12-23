"use client";

export interface PreparedBrowserMedia {
  kind: "image" | "video";
  uploadBlob: Blob;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  width: number;
  height: number;
  durationSec: number | null;
  thumbnailBlob: Blob | null;
  previewObjectUrl: string;
}

function createScaledCanvasBlob(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
  mimeType: string,
  quality = 0.85
): Promise<{ blob: Blob; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
    const width = Math.max(1, Math.round(srcWidth * scale));
    const height = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      reject(new Error("Canvas 2D context unavailable"));
      return;
    }

    ctx.drawImage(source, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Canvas blob encoding failed"));
          return;
        }
        resolve({ blob, width, height });
      },
      mimeType,
      quality
    );
  });
}

/**
 * Inspects image or video metadata natively in the browser (no COOP/COEP headers required),
 * strips EXIF location data from images via `<canvas>` re-encode, and produces a compact WebP thumbnail.
 */
export async function prepareMediaInBrowser(file: File): Promise<PreparedBrowserMedia> {
  const isVideo = file.type.startsWith("video/");
  const objectUrl = URL.createObjectURL(file);

  if (!isVideo) {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image file"));
      el.src = objectUrl;
    });

    // Re-encoding through <canvas> automatically strips EXIF GPS & camera metadata
    const outMime = file.type === "image/png" ? "image/png" : "image/jpeg";
    const sanitized = await createScaledCanvasBlob(
      img,
      img.naturalWidth,
      img.naturalHeight,
      2160,
      outMime,
      0.92
    );

    const thumb = await createScaledCanvasBlob(
      img,
      img.naturalWidth,
      img.naturalHeight,
      480,
      "image/webp",
      0.8
    ).catch(() => null);

    return {
      kind: "image",
      uploadBlob: sanitized.blob,
      mimeType: outMime,
      fileName: file.name,
      sizeBytes: sanitized.blob.size,
      width: sanitized.width,
      height: sanitized.height,
      durationSec: null,
      thumbnailBlob: thumb?.blob ?? null,
      previewObjectUrl: objectUrl,
    };
  }

  // Video inspection + poster frame capture via native <video> + <canvas>
  const videoMeta = await new Promise<{
    width: number;
    height: number;
    durationSec: number;
    thumbBlob: Blob | null;
  }>((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    video.onloadeddata = async () => {
      const width = video.videoWidth || 1080;
      const height = video.videoHeight || 1920;
      const durationSec = Number.isFinite(video.duration) ? video.duration : 0;

      const thumb = await createScaledCanvasBlob(
        video,
        width,
        height,
        480,
        "image/webp",
        0.8
      ).catch(() => null);

      resolve({
        width,
        height,
        durationSec,
        thumbBlob: thumb?.blob ?? null,
      });
    };

    video.onerror = () => reject(new Error("Could not read video metadata"));
    video.src = objectUrl;
  });

  return {
    kind: "video",
    uploadBlob: file,
    mimeType: file.type || "video/mp4",
    fileName: file.name,
    sizeBytes: file.size,
    width: videoMeta.width,
    height: videoMeta.height,
    durationSec: videoMeta.durationSec,
    thumbnailBlob: videoMeta.thumbBlob,
    previewObjectUrl: objectUrl,
  };
}

export function uploadBlobWithProgress(params: {
  uploadUrl: string;
  blob: Blob;
  contentType: string;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", params.uploadUrl, true);
    xhr.setRequestHeader("Content-Type", params.contentType);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && params.onProgress) {
        params.onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress?.(100);
        resolve();
      } else {
        reject(new Error(`Storage upload failed (HTTP ${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error("Network error uploading media to R2"));
    xhr.send(params.blob);
  });
}
