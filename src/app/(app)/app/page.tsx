import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/env";
import { getCurrentUser, getUserWorkspaces } from "@/server/core/session";

export default async function AppIndexRedirectPage() {
  if (!isSupabaseConfigured()) {
    redirect("/demo-workspace/calendar");
  }

  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const workspaces = await getUserWorkspaces(user.id);
  const first = workspaces[0];
  if (!first) {
    redirect("/onboarding");
  }

  redirect(`/${first.slug}/calendar`);
}
