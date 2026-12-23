import Link from "next/link";
import { cn } from "@/lib/utils";

export function SettingsTabs({
  workspaceSlug,
  active,
}: {
  workspaceSlug: string;
  active: "general" | "channels" | "posting-times" | "integrations" | "billing";
}) {
  const tabs = [
    { id: "general" as const, label: "General & Team", href: `/${workspaceSlug}/settings` },
    { id: "channels" as const, label: "Channels", href: `/${workspaceSlug}/settings/channels` },
    {
      id: "posting-times" as const,
      label: "Posting Times",
      href: `/${workspaceSlug}/settings/posting-times`,
    },
    {
      id: "integrations" as const,
      label: "Integrations & n8n API",
      href: `/${workspaceSlug}/settings/integrations`,
    },
    {
      id: "billing" as const,
      label: "Billing & Usage",
      href: `/${workspaceSlug}/settings/billing`,
    },
  ];

  return (
    <div className="flex flex-wrap gap-1 border-b border-zinc-200 pb-2 dark:border-zinc-800">
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          className={cn(
            "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
            active === tab.id
              ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
              : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
          )}
        >
          {tab.label}
        </Link>
      ))}
    </div>
  );
}
