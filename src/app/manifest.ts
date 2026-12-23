import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PulseQueue — Social Content Scheduler",
    short_name: "PulseQueue",
    description: "Plan, approve, and auto-publish across Facebook, Instagram, Threads, LinkedIn, and YouTube Shorts.",
    start_url: "/app",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#09090b",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
