"use client";

import { useState } from "react";
import { HardDriveDownload } from "lucide-react";

declare global {
  interface Window {
    gapi?: {
      load(name: string, callback: () => void): void;
    };
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient(config: {
            client_id: string;
            scope: string;
            callback: (resp: { access_token?: string; error?: string }) => void;
          }): { requestAccessToken(opts?: { prompt?: string }): void };
        };
      };
      picker?: {
        ViewId: { DOCS_IMAGES_AND_VIDEOS: string };
        Action: { PICKED: string };
        PickerBuilder: new () => {
          setOAuthToken(token: string): unknown;
          setDeveloperKey(key: string): unknown;
          setAppId(appId: string): unknown;
          addView(viewId: string): unknown;
          setCallback(
            cb: (data: {
              action: string;
              docs?: Array<{ id: string; name: string; mimeType: string }>;
            }) => void
          ): unknown;
          build(): { setVisible(v: boolean): void };
        };
      };
    };
  }
}

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

/**
 * Browser-Side Google Drive Picker (`drive.file` non-sensitive scope):
 * Streams selected media directly from Google Drive API into the browser and hands the File
 * to the Composer's direct-to-R2 pre-signed upload flow — zero Vercel bandwidth or payload limits.
 */
export function GoogleDrivePickerButton({
  onFilesPicked,
  onError,
}: {
  onFilesPicked: (files: File[]) => void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  async function handleOpenPicker() {
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    const apiKey = process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY;
    const appId = process.env.NEXT_PUBLIC_GOOGLE_APP_ID;

    if (!clientId || !apiKey) {
      onError(
        "Configure NEXT_PUBLIC_GOOGLE_CLIENT_ID and NEXT_PUBLIC_GOOGLE_PICKER_API_KEY in .env.local to import directly from Google Drive."
      );
      return;
    }

    setBusy(true);
    try {
      await Promise.all([
        loadScriptOnce("https://accounts.google.com/gsi/client"),
        loadScriptOnce("https://apis.google.com/js/api.js"),
      ]);

      await new Promise<void>((resolve) => {
        window.gapi?.load("picker", resolve);
      });

      const tokenClient = window.google?.accounts?.oauth2?.initTokenClient({
        client_id: clientId,
        // Strictly non-sensitive drive.file scope — avoids paid Google CASA security audit
        scope: "https://www.googleapis.com/auth/drive.file",
        callback: (tokenResp) => {
          if (tokenResp.error || !tokenResp.access_token) {
            setBusy(false);
            onError(tokenResp.error ?? "Google Drive authorization cancelled");
            return;
          }

          const accessToken = tokenResp.access_token;
          const pickerApi = window.google?.picker;
          if (!pickerApi) {
            setBusy(false);
            onError("Google Picker SDK failed to initialize");
            return;
          }

          const builder = new pickerApi.PickerBuilder();
          builder.setOAuthToken(accessToken);
          builder.setDeveloperKey(apiKey);
          if (appId) builder.setAppId(appId);
          builder.addView(pickerApi.ViewId.DOCS_IMAGES_AND_VIDEOS);
          builder.setCallback(async (data) => {
            if (data.action !== pickerApi.Action.PICKED || !data.docs?.length) {
              setBusy(false);
              return;
            }

            try {
              const downloaded: File[] = [];
              for (const doc of data.docs) {
                const res = await fetch(
                  `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
                    doc.id
                  )}?alt=media`,
                  {
                    headers: { Authorization: `Bearer ${accessToken}` },
                  }
                );
                if (!res.ok) {
                  throw new Error(`Could not stream "${doc.name}" from Google Drive`);
                }
                const blob = await res.blob();
                downloaded.push(
                  new File([blob], doc.name, {
                    type: doc.mimeType || blob.type || "application/octet-stream",
                  })
                );
              }
              onFilesPicked(downloaded);
            } catch (err) {
              onError(err instanceof Error ? err.message : "Google Drive import failed");
            } finally {
              setBusy(false);
            }
          });

          builder.build().setVisible(true);
        },
      });

      tokenClient?.requestAccessToken({ prompt: "" });
    } catch (err) {
      setBusy(false);
      onError(err instanceof Error ? err.message : "Could not load Google Drive Picker");
    }
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void handleOpenPicker()}
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-sky-500 hover:text-sky-600 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
    >
      <HardDriveDownload className="h-3.5 w-3.5 text-sky-500" />
      {busy ? "Connecting Drive..." : "Import from Google Drive"}
    </button>
  );
}
