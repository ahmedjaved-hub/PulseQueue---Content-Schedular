"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const HIDDEN_DISCONNECT_MS = 5 * 60_000;

/**
 * Subscribes to Supabase Realtime changes on `post_variants` scoped to `workspaceId`.
 * Automatically disconnects when a background tab stays hidden >5 minutes to protect
 * the 200-connection free-tier cap, reconnecting immediately on tab focus.
 */
export function WorkspaceRealtimeListener({
  workspaceId,
  enabled,
}: {
  workspaceId: string;
  enabled: boolean;
}) {
  const router = useRouter();

  useEffect(() => {
    if (!enabled) return;

    const supabase = createSupabaseBrowserClient();
    let activeChannel: ReturnType<typeof supabase.channel> | null = null;
    let hiddenTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (activeChannel) return;
      activeChannel = supabase
        .channel(`ws-collab:${workspaceId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "post_variants",
            filter: `workspace_id=eq.${workspaceId}`,
          },
          () => router.refresh()
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "ideas",
            filter: `workspace_id=eq.${workspaceId}`,
          },
          () => router.refresh()
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "approvals",
            filter: `workspace_id=eq.${workspaceId}`,
          },
          () => router.refresh()
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "inbox_items",
            filter: `workspace_id=eq.${workspaceId}`,
          },
          () => router.refresh()
        )
        .subscribe();
    };

    const disconnect = () => {
      if (!activeChannel) return;
      void supabase.removeChannel(activeChannel);
      activeChannel = null;
    };

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenTimer = setTimeout(disconnect, HIDDEN_DISCONNECT_MS);
      } else {
        if (hiddenTimer) {
          clearTimeout(hiddenTimer);
          hiddenTimer = null;
        }
        connect();
      }
    };

    connect();
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      if (hiddenTimer) clearTimeout(hiddenTimer);
      document.removeEventListener("visibilitychange", handleVisibility);
      disconnect();
    };
  }, [workspaceId, enabled, router]);

  return null;
}
