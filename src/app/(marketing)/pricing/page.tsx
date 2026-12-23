import Link from "next/link";
import { Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Pricing" };

const TIERS = [
  {
    name: "Free Beta",
    price: "$0",
    period: "/month",
    description: "For solo creators testing multi-channel scheduling.",
    badge: "Current Beta",
    features: [
      "1 workspace · up to 3 connected channels",
      "30 scheduled posts in queue",
      "Google Drive media picker",
      "Basic 30-day post metrics",
    ],
  },
  {
    name: "Pro",
    price: "$15",
    period: "/month",
    description: "For full-time creators and growing brands.",
    badge: "Most Popular",
    features: [
      "Up to 10 connected social channels",
      "Unlimited scheduled posts & queue slots",
      "Unified Inbox + saved replies",
      "Full Insights trends + CSV export",
      "REST API & n8n webhook triggers",
    ],
  },
  {
    name: "Team",
    price: "$39",
    period: "/month",
    description: "For agencies and marketing teams with client approvals.",
    badge: null,
    features: [
      "Unlimited workspaces & 25 channels",
      "5 team seats (Owner, Admin, Editor, Contributor, Viewer)",
      "Client approval workflows & team notes",
      "Priority webhook & publishing throughput",
    ],
  },
];

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      <div className="mx-auto max-w-2xl space-y-3 text-center">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Simple, transparent pricing</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Start free during our public beta and upgrade only when your channels and team grow.
        </p>
      </div>

      <div className="mt-12 grid gap-6 md:grid-cols-3">
        {TIERS.map((tier) => (
          <Card key={tier.name} className="flex flex-col justify-between">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>{tier.name}</CardTitle>
                {tier.badge ? <Badge variant="info">{tier.badge}</Badge> : null}
              </div>
              <div className="pt-2">
                <span className="text-3xl font-extrabold">{tier.price}</span>
                <span className="text-sm text-zinc-500">{tier.period}</span>
              </div>
              <CardDescription>{tier.description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <ul className="space-y-2.5 text-sm">
                {tier.features.map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Link href="/signup" className="block">
                <Button variant="primary" className="w-full">
                  Get started
                </Button>
              </Link>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
