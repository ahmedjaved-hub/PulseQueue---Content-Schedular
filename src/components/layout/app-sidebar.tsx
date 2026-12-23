"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Inbox,
  Layers,
  Lightbulb,
  Menu,
  Plus,
  Settings,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useComposer } from "@/components/composer/composer-context";

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: string;
}

interface AppSidebarProps {
  currentWorkspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
  userEmail: string;
  signOutAction: () => Promise<void>;
}

export function AppSidebar({
  currentWorkspace,
  workspaces,
  userEmail,
  signOutAction,
}: AppSidebarProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { openComposer } = useComposer();
  const base = `/${currentWorkspace.slug}`;

  const navItems = [
    { label: "Calendar", href: `${base}/calendar`, icon: CalendarDays },
    { label: "Queue", href: `${base}/queue`, icon: Layers },
    { label: "Create", href: `${base}/create`, icon: Lightbulb },
    { label: "Inbox", href: `${base}/inbox`, icon: Inbox },
    { label: "Insights", href: `${base}/insights`, icon: BarChart3 },
    { label: "Approvals", href: `${base}/approvals`, icon: CheckCircle2 },
    { label: "Settings", href: `${base}/settings`, icon: Settings },
  ];

  const sidebarBody = (
    <div className="flex h-full flex-col justify-between border-r border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <Link href={`${base}/calendar`} className="flex items-center gap-2 font-semibold">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-xs font-bold text-sky-400 dark:bg-zinc-800">
              PQ
            </span>
            <span>PulseQueue</span>
          </Link>
          <Badge variant="info" className="capitalize">
            {currentWorkspace.role}
          </Badge>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-zinc-400">Workspace</label>
          <div className="flex flex-col gap-1">
            {workspaces.map((ws) => (
              <Link
                key={ws.id}
                href={`/${ws.slug}/calendar`}
                className={cn(
                  "flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm transition-colors",
                  ws.slug === currentWorkspace.slug
                    ? "bg-zinc-100 font-medium text-zinc-950 dark:bg-zinc-900 dark:text-zinc-50"
                    : "text-zinc-600 hover:bg-zinc-50 dark:text-zinc-400 dark:hover:bg-zinc-900/60"
                )}
              >
                <span className="truncate">{ws.name}</span>
              </Link>
            ))}
            <Link
              href="/onboarding"
              className="mt-0.5 inline-flex items-center gap-1 px-2.5 py-1 text-xs text-sky-600 hover:underline dark:text-sky-400"
            >
              <Plus className="h-3.5 w-3.5" />
              New workspace
            </Link>
          </div>
        </div>

        <Button
          type="button"
          variant="primary"
          className="w-full"
          onClick={() => {
            setMobileOpen(false);
            openComposer();
          }}
        >
          <Plus className="h-4 w-4" />
          New Post
        </Button>

        <nav className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-sky-500/10 text-sky-700 dark:text-sky-400"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
        <div className="truncate text-xs text-zinc-500">{userEmail}</div>
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/admin/jobs"
            className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
          >
            Queue Monitor
          </Link>
          <form action={signOutAction}>
            <button
              type="submit"
              className="cursor-pointer text-xs font-medium text-red-600 hover:underline dark:text-red-400"
            >
              Sign out
            </button>
          </form>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="flex items-center justify-between border-b border-zinc-200 bg-white px-4 py-3 md:hidden dark:border-zinc-800 dark:bg-zinc-950">
        <span className="font-semibold">{currentWorkspace.name}</span>
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label="Toggle menu"
          className="rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-900"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen ? <div className="h-[calc(100vh-53px)] md:hidden">{sidebarBody}</div> : null}

      <aside className="hidden md:fixed md:inset-y-0 md:flex md:w-64 md:flex-col">
        {sidebarBody}
      </aside>
    </>
  );
}
