import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck2,
  FolderSync,
  MessageSquareText,
  ShieldCheck,
  Users,
  Webhook,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const FEATURES = [
  {
    icon: CalendarCheck2,
    title: "5 Core Social Channels",
    description:
      "Customize captions, aspect ratios, and previews per platform for Facebook Pages, Instagram, Threads, LinkedIn, and YouTube Shorts.",
  },
  {
    icon: FolderSync,
    title: "Direct Google Drive & B2 Media",
    description:
      "Pick large Reels and Shorts straight from Google Drive and stream directly to Backblaze B2 storage without upload bottlenecks.",
  },
  {
    icon: Users,
    title: "Team Roles & Client Approvals",
    description:
      "Owner, Admin, Editor, Contributor, and Viewer roles with 1-click approval workflows and live shared calendars.",
  },
  {
    icon: MessageSquareText,
    title: "Unified Community Inbox",
    description:
      "Respond to Facebook, Instagram, Threads, LinkedIn, and YouTube comments from one real-time inbox with saved replies.",
  },
  {
    icon: Webhook,
    title: "Native n8n Automation",
    description:
      "Automate content pipelines with workspace REST API keys, HMAC-signed outgoing webhooks, and our n8n community node.",
  },
  {
    icon: ShieldCheck,
    title: "Encrypted & Tenant-Isolated",
    description:
      "Every workspace is isolated by PostgreSQL Row-Level Security with AES-256-GCM encrypted OAuth credentials.",
  },
];

export default function LandingPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
      <section className="mx-auto max-w-3xl space-y-6 text-center">
        <Badge variant="info">Public Beta · Free Forever Starter Plan</Badge>
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-6xl">
          Schedule video & social posts across every channel that matters.
        </h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          One clean calendar for Facebook Pages, Instagram Reels, Threads, LinkedIn, and YouTube Shorts — with Google Drive media imports, team approvals, and n8n webhooks built in.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link href="/signup">
            <Button variant="primary" size="lg">
              Create free workspace
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
          <Link href="/app">
            <Button variant="outline" size="lg">
              Explore app shell
            </Button>
          </Link>
        </div>
      </section>

      <section className="mt-20 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((feature) => {
          const Icon = feature.icon;
          return (
            <Card key={feature.title}>
              <CardHeader>
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
                  <Icon className="h-5 w-5" />
                </div>
                <CardTitle className="text-base">{feature.title}</CardTitle>
                <CardDescription>{feature.description}</CardDescription>
              </CardHeader>
            </Card>
          );
        })}
      </section>
    </div>
  );
}
