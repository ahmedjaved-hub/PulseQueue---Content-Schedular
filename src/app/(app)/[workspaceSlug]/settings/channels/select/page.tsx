import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import { oauthPendingSessions } from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import { PLATFORM_CAPABILITIES } from "@/lib/validation/platforms";
import type { DiscoveredAccount } from "@/server/adapters/types";
import { finalizeOAuthChannelSelectionAction } from "@/server/actions/channels";
import { getCurrentUser } from "@/server/core/session";
import { decryptToken } from "@/server/crypto/token-vault";

export const metadata = { title: "Select Accounts to Connect" };

export default async function SelectOAuthAccountsPage(props: {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<{ session?: string }>;
}) {
  const [{ workspaceSlug }, { session: sessionId }] = await Promise.all([
    props.params,
    props.searchParams,
  ]);

  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!sessionId) redirect(`/${workspaceSlug}/settings/channels`);

  const db = getDb();
  const [session] = await db
    .select()
    .from(oauthPendingSessions)
    .where(and(eq(oauthPendingSessions.id, sessionId), eq(oauthPendingSessions.userId, user.id)))
    .limit(1);

  if (!session || new Date(session.expiresAt).getTime() < Date.now()) {
    redirect(`/${workspaceSlug}/settings/channels?error=OAuth+session+expired`);
  }

  const env = getServerEnv();
  const discovered = JSON.parse(
    decryptToken(session.encryptedPayload, env.TOKEN_ENCRYPTION_KEYS)
  ) as DiscoveredAccount[];

  return (
    <div className="mx-auto max-w-xl py-8">
      <Card>
        <CardHeader>
          <CardTitle>Choose Accounts to Connect</CardTitle>
          <CardDescription>
            Select which discovered Facebook Pages and linked Instagram Business/Creator accounts should belong to this workspace.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={finalizeOAuthChannelSelectionAction} className="space-y-4">
            <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
            <input type="hidden" name="sessionId" value={session.id} />

            <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {discovered.map((acc) => {
                const cap = PLATFORM_CAPABILITIES[acc.platform];
                const key = `${acc.platform}:${acc.externalId}`;
                return (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center justify-between gap-3 p-3.5 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        name="selectedAccount"
                        value={key}
                        defaultChecked
                        className="h-4 w-4 rounded border-zinc-300"
                      />
                      <div>
                        <div className="text-sm font-medium">{acc.displayName}</div>
                        <div className="text-xs text-zinc-500">
                          {cap.label} {acc.handle ? `· ${acc.handle}` : ""}
                        </div>
                      </div>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] ${cap.badgeClass}`}>
                      {cap.label}
                    </span>
                  </label>
                );
              })}
            </div>

            <Button type="submit" variant="primary" className="w-full">
              Connect Selected Accounts
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
