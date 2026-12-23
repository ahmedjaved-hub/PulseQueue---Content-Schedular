import Link from "next/link";
import { ArrowLeft, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { signInWithGoogleAction, signUpWithEmailAction } from "@/server/actions/auth";

export const metadata = { title: "Create account" };

export default async function SignupPage(props: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await props.searchParams;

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
          <CardTitle className="text-xl">Create your account</CardTitle>
          <CardDescription>
            Schedule across Facebook, Instagram, Threads, LinkedIn & YouTube Shorts.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          ) : null}

          <form action={signInWithGoogleAction}>
            <Button type="submit" variant="outline" className="w-full">
              Sign up with Google
            </Button>
          </form>

          <div className="relative py-1 text-center text-xs text-zinc-400">
            <span className="bg-white px-2 dark:bg-zinc-950">or use email & password</span>
          </div>

          <form action={signUpWithEmailAction} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="fullName">Full name</Label>
              <Input id="fullName" name="fullName" type="text" placeholder="Alex Morgan" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email">Work email</Label>
              <Input id="email" name="email" type="email" placeholder="you@company.com" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password (8+ characters)</Label>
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
              <Sparkles className="h-4 w-4" />
              Get started free
            </Button>
          </form>

          <p className="pt-1 text-center text-xs text-zinc-500">
            By signing up you agree to our{" "}
            <Link href="/terms" className="underline hover:text-zinc-800 dark:hover:text-zinc-200">
              Terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="underline hover:text-zinc-800 dark:hover:text-zinc-200">
              Privacy Policy
            </Link>
            .
          </p>

          <p className="text-center text-sm text-zinc-500">
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-sky-600 hover:underline dark:text-sky-400">
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
