import Link from "next/link";
import { UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { acceptWorkspaceInviteAction } from "@/server/actions/team";
import { getCurrentUser } from "@/server/core/session";

export const metadata = { title: "Accept Workspace Invitation" };

export default async function AcceptInvitePage(props: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await props.params;
  const user = await getCurrentUser();

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 py-12 dark:bg-zinc-950">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">Workspace Invitation</CardTitle>
          <CardDescription>
            Join this PulseQueue workspace to collaborate on scheduling, ideas, and approvals.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {user ? (
            <form action={acceptWorkspaceInviteAction} className="space-y-3">
              <input type="hidden" name="token" value={token} />
              <p className="text-xs text-zinc-500">
                Signed in as <strong>{user.email}</strong>
              </p>
              <Button type="submit" variant="primary" className="w-full">
                <UserCheck className="h-4 w-4" />
                Accept &amp; Open Workspace
              </Button>
            </form>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-zinc-500">
                Sign in or create an account first to accept this invitation.
              </p>
              <Link href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}>
                <Button variant="primary" className="w-full">
                  Sign in to Accept
                </Button>
              </Link>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
