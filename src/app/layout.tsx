import type { Metadata } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "PulseQueue — Social Media Scheduler",
    template: "%s · PulseQueue",
  },
  description:
    "Plan, collaborate, and auto-publish content across Facebook Pages, Instagram, Threads, LinkedIn, and YouTube Shorts.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased selection:bg-sky-500/20">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
