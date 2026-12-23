import Link from "next/link";
import { ArrowLeft, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { signInWithEmailAction, signInWithGoogleAction } from "@/server/actions/auth";

export const metadata = { title: "Log in" };

export default async function LoginPage(props: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { error, notice } = await props.searchParams;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-12 dark:bg-zinc-950">
      <div className="mb-6 w-full max-w-md">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to home
        </Link>
      </div>

      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">Welcome back</CardTitle>
          <CardDescription>Sign in to manage your workspace schedule and channels.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          ) : null}

          {notice ? (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">
              {notice}
            </div>
          ) : null}

          <form action={signInWithGoogleAction}>
            <Button type="submit" variant="outline" className="w-full">
              Continue with Google
            </Button>
          </form>

          <div className="relative py-1 text-center text-xs text-zinc-400">
            <span className="bg-white px-2 dark:bg-zinc-950">or continue with email</span>
          </div>

          <form action={signInWithEmailAction} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" placeholder="you@company.com" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                placeholder="••••••••"
                minLength={8}
                required
              />
            </div>
            <Button type="submit" variant="primary" className="w-full">
              <Mail className="h-4 w-4" />
              Sign in
            </Button>
          </form>

          <p className="pt-2 text-center text-sm text-zinc-500">
            New here?{" "}
            <Link href="/signup" className="font-medium text-sky-600 hover:underline dark:text-sky-400">
              Create a free account
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
