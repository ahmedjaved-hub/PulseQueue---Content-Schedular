import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-white text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50">
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/80 backdrop-blur dark:border-zinc-800/80 dark:bg-zinc-950/80">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-900 text-xs font-bold text-sky-400 dark:bg-zinc-800">
              PQ
            </span>
            <span>PulseQueue</span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm text-zinc-600 md:flex dark:text-zinc-400">
            <Link href="/pricing" className="hover:text-zinc-950 dark:hover:text-white">
              Pricing
            </Link>
            <Link href="/privacy" className="hover:text-zinc-950 dark:hover:text-white">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-zinc-950 dark:hover:text-white">
              Terms
            </Link>
            <Link href="/app" className="hover:text-zinc-950 dark:hover:text-white">
              Live Demo Shell
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link href="/login">
              <Button variant="ghost" size="sm">
                Log in
              </Button>
            </Link>
            <Link href="/signup">
              <Button variant="primary" size="sm">
                Start free
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-zinc-200 py-10 text-sm text-zinc-500 dark:border-zinc-800">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <p>© {new Date().getFullYear()} PulseQueue. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/pricing" className="hover:text-zinc-900 dark:hover:text-zinc-200">
              Pricing
            </Link>
            <Link href="/privacy" className="hover:text-zinc-900 dark:hover:text-zinc-200">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-zinc-900 dark:hover:text-zinc-200">
              Terms of Service
            </Link>
            <Link href="/data-deletion" className="hover:text-zinc-900 dark:hover:text-zinc-200">
              Data Deletion
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
