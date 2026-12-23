import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { OnboardingForm } from "@/components/onboarding-form";

export const metadata = { title: "Set up workspace" };

export default async function OnboardingPage(props: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await props.searchParams;

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 py-12 dark:bg-zinc-950">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle className="text-xl">Set up your workspace</CardTitle>
          <CardDescription>
            Workspaces keep your connected channels, team roles, queue slots, and analytics isolated.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          ) : null}

          <OnboardingForm />
        </CardContent>
      </Card>
    </div>
  );
}
