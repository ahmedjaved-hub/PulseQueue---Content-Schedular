"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Copy, KeyRound, Send, Trash2, Webhook } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import {
  createApiKeyAction,
  createWebhookSubscriptionAction,
  deleteWebhookSubscriptionAction,
  revokeApiKeyAction,
  sendTestWebhookPingAction,
} from "@/server/actions/integrations";
import type {
  ApiKeyDTO,
  WebhookDeliveryDTO,
  WebhookSubDTO,
} from "@/server/core/integrations-queries";

const AVAILABLE_EVENTS = [
  "post.published",
  "post.failed",
  "post.approved",
  "idea.created",
  "comment.received",
] as const;

export function IntegrationsPanel({
  workspaceId,
  workspaceSlug,
  canManage,
  apiKeys,
  webhooks,
  deliveries,
}: {
  workspaceId: string;
  workspaceSlug: string;
  canManage: boolean;
  apiKeys: ApiKeyDTO[];
  webhooks: WebhookSubDTO[];
  deliveries: WebhookDeliveryDTO[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [keyName, setKeyName] = useState("");
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  const [whName, setWhName] = useState("n8n Workflow");
  const [whUrl, setWhUrl] = useState("");
  const [whEvents, setWhEvents] = useState<string[]>(["post.published", "post.failed"]);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pingNotice, setPingNotice] = useState<string | null>(null);

  function handleCreateKey(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    startTransition(async () => {
      const res = await createApiKeyAction({
        workspaceId,
        workspaceSlug,
        name: keyName,
      });
      if (!res.ok) {
        setErrorMsg(res.error ?? "Could not create API key");
        return;
      }
      setRevealedKey(res.rawKey ?? null);
      setKeyName("");
      router.refresh();
    });
  }

  function handleCreateWebhook(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    startTransition(async () => {
      const res = await createWebhookSubscriptionAction({
        workspaceId,
        workspaceSlug,
        name: whName,
        targetUrl: whUrl,
        events: whEvents,
      });
      if (!res.ok) {
        setErrorMsg(res.error ?? "Could not create webhook");
        return;
      }
      setRevealedSecret(res.signingSecret ?? null);
      setWhUrl("");
      router.refresh();
    });
  }

  function handleTestPing() {
    setPingNotice(null);
    startTransition(async () => {
      const res = await sendTestWebhookPingAction({ workspaceId, workspaceSlug });
      setPingNotice(`Dispatched signed test.ping to ${res.count} active webhook endpoint(s).`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {errorMsg ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      ) : null}

      {pingNotice ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {pingNotice}
        </div>
      ) : null}

      {/* Section 1: Workspace API Keys for n8n HTTP Request / Community Node */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4 text-sky-500" />
            Workspace API Keys (<code>/api/v1</code>)
          </CardTitle>
          <CardDescription>
            Authenticate n8n&apos;s HTTP Request node or the <code>n8n-nodes-scheduler</code> community node. Keys are SHA-256 hashed at rest and rate-limited to 60 req/min.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {revealedKey ? (
            <div className="space-y-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
              <div className="font-semibold text-amber-800 dark:text-amber-300">
                Copy this API key now — it will never be shown again:
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950 px-3 py-2 font-mono text-sky-400">
                <span className="truncate">{revealedKey}</span>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(revealedKey)}
                  className="cursor-pointer text-zinc-400 hover:text-white"
                  title="Copy API key"
                >
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : null}

          {canManage ? (
            <form onSubmit={handleCreateKey} className="flex flex-wrap items-end gap-2.5">
              <div className="min-w-60 flex-1 space-y-1">
                <Label htmlFor="api-key-name" className="text-xs">
                  New Key Label
                </Label>
                <Input
                  id="api-key-name"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  placeholder="e.g. Self-hosted n8n RSS Pipeline"
                  className="h-9 text-xs"
                  required
                />
              </div>
              <Button type="submit" variant="primary" size="sm" disabled={isPending}>
                Generate API Key
              </Button>
            </form>
          ) : null}

          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {apiKeys.map((k) => (
              <div key={k.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <div className="flex items-center gap-2 font-medium">
                    {k.name}
                    <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] dark:bg-zinc-900">
                      {k.keyPrefix}••••••••
                    </code>
                    {k.revokedAtIso ? (
                      <Badge variant="danger">Revoked</Badge>
                    ) : (
                      <Badge variant="success">Active</Badge>
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Last used:{" "}
                    {k.lastUsedAtIso
                      ? new Date(k.lastUsedAtIso).toLocaleString()
                      : "Never"}
                  </div>
                </div>

                {!k.revokedAtIso && canManage ? (
                  <form action={revokeApiKeyAction}>
                    <input type="hidden" name="workspaceId" value={workspaceId} />
                    <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                    <input type="hidden" name="keyId" value={k.id} />
                    <Button type="submit" variant="ghost" size="sm">
                      <Trash2 className="h-3.5 w-3.5 text-red-500" />
                    </Button>
                  </form>
                ) : null}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Section 2: Outgoing HMAC Webhooks for n8n Webhook Trigger */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Webhook className="h-4 w-4 text-violet-500" />
                Outgoing n8n Webhooks (HMAC-SHA256)
              </CardTitle>
              <CardDescription>
                Paste your n8n Webhook URL to trigger workflows on social events. Signed via <code>X-PulseQueue-Signature</code>.
              </CardDescription>
            </div>
            {webhooks.length > 0 && canManage ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={handleTestPing}
              >
                <Send className="h-3.5 w-3.5" />
                Send Test Ping
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {revealedSecret ? (
            <div className="space-y-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
              <div className="font-semibold text-amber-800 dark:text-amber-300">
                Webhook HMAC Signing Secret (copy once to verify signatures in n8n):
              </div>
              <code className="block rounded-lg bg-zinc-950 px-3 py-2 font-mono text-emerald-400">
                {revealedSecret}
              </code>
            </div>
          ) : null}

          {canManage ? (
            <form onSubmit={handleCreateWebhook} className="space-y-3 rounded-xl border border-zinc-200 p-3.5 dark:border-zinc-800">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label className="text-xs">Workflow Name</Label>
                  <Input
                    value={whName}
                    onChange={(e) => setWhName(e.target.value)}
                    className="h-9 text-xs"
                    required
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs">n8n Webhook Endpoint URL</Label>
                  <Input
                    type="url"
                    value={whUrl}
                    onChange={(e) => setWhUrl(e.target.value)}
                    placeholder="https://n8n.yourdomain.com/webhook/..."
                    className="h-9 text-xs"
                    required
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {AVAILABLE_EVENTS.map((evt) => {
                  const checked = whEvents.includes(evt);
                  return (
                    <label
                      key={evt}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-zinc-200 px-2.5 py-1 text-xs dark:border-zinc-800"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setWhEvents((prev) =>
                            prev.includes(evt)
                              ? prev.filter((e) => e !== evt)
                              : [...prev, evt]
                          )
                        }
                      />
                      <code>{evt}</code>
                    </label>
                  );
                })}
              </div>

              <Button type="submit" variant="primary" size="sm" disabled={isPending}>
                Add Webhook Subscription
              </Button>
            </form>
          ) : null}

          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {webhooks.map((wh) => (
              <div
                key={wh.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-medium">
                    {wh.name}
                    <Badge variant={wh.enabled ? "success" : "danger"}>
                      {wh.enabled ? "Enabled" : "Auto-disabled"}
                    </Badge>
                    {wh.lastStatusCode ? (
                      <span className="font-mono text-[11px] text-zinc-500">
                        HTTP {wh.lastStatusCode}
                      </span>
                    ) : null}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500">{wh.targetUrl}</div>
                  <div className="flex flex-wrap gap-1">
                    {wh.events.map((e) => (
                      <span
                        key={e}
                        className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] dark:bg-zinc-900"
                      >
                        {e}
                      </span>
                    ))}
                  </div>
                </div>

                {canManage ? (
                  <form action={deleteWebhookSubscriptionAction}>
                    <input type="hidden" name="workspaceId" value={workspaceId} />
                    <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                    <input type="hidden" name="subscriptionId" value={wh.id} />
                    <Button type="submit" variant="ghost" size="sm">
                      <Trash2 className="h-3.5 w-3.5 text-red-500" />
                    </Button>
                  </form>
                ) : null}
              </div>
            ))}
          </div>

          {deliveries.length > 0 ? (
            <div className="space-y-1.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <div className="text-xs font-semibold text-zinc-500">Recent Webhook Deliveries</div>
              {deliveries.slice(0, 6).map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between text-[11px] text-zinc-500"
                >
                  <span>
                    <code>{d.eventType}</code> ·{" "}
                    <strong className={d.success ? "text-emerald-600" : "text-red-500"}>
                      {d.statusCode ? `HTTP ${d.statusCode}` : "Failed"}
                    </strong>
                  </span>
                  <span>{new Date(d.createdAtIso).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
