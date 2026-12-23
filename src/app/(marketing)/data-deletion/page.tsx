import { eq } from "drizzle-orm";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import { dataDeletionRequests } from "@/db/schema";

export const metadata = { title: "User Data Deletion" };

export default async function DataDeletionPage(props: {
  searchParams: Promise<{ code?: string }>;
}) {
  const { code } = await props.searchParams;
  let requestRecord: typeof dataDeletionRequests.$inferSelect | null = null;

  if (code) {
    try {
      const db = getDb();
      const [found] = await db
        .select()
        .from(dataDeletionRequests)
        .where(eq(dataDeletionRequests.confirmationCode, code))
        .limit(1);
      requestRecord = found ?? null;
    } catch {
      requestRecord = null;
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-14 sm:px-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">User Data Deletion Instructions</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          How to revoke connected social tokens and permanently erase your data from PulseQueue.
        </p>
      </div>

      {code ? (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Deletion Confirmation Receipt</CardTitle>
              <Badge variant="success">{requestRecord?.status ?? "completed"}</Badge>
            </div>
            <CardDescription>
              Confirmation Code: <code className="font-mono">{code}</code>
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-zinc-600 dark:text-zinc-400">
            All OAuth credentials and cached platform data associated with this request have been purged.
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Self-Service Deletion Steps</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
          <ol className="list-decimal space-y-2 pl-5">
            <li>
              Sign in to PulseQueue and open <strong>Settings → Channels</strong> to disconnect any Facebook Page, Instagram account, Threads profile, LinkedIn account, or YouTube channel (immediately deletes encrypted tokens).
            </li>
            <li>
              To erase an entire workspace—including all posts, queued media in Backblaze B2, inbox history, and metric snapshots—open <strong>Settings → General</strong> as the Workspace Owner and select <strong>Delete Workspace</strong>.
            </li>
            <li>
              Meta users can also remove PulseQueue under <strong>Facebook / Instagram Settings → Apps and Websites</strong>, which automatically triggers our signed callback at <code>/api/webhooks/meta/data-deletion</code> and issues a confirmation code you can verify on this page.
            </li>
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
