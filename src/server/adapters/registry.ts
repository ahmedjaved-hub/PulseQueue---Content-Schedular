import type { SocialPlatform } from "@/lib/validation/platforms";
import { FacebookPagesAdapter } from "./facebook";
import { InstagramAdapter } from "./instagram";
import { LinkedInAdapter } from "./linkedin";
import { SandboxAdapter } from "./sandbox";
import { ThreadsAdapter } from "./threads";
import type { PlatformAdapter } from "./types";
import { YouTubeShortsAdapter } from "./youtube";

const adapters: Record<SocialPlatform, PlatformAdapter> = {
  facebook: new FacebookPagesAdapter(),
  instagram: new InstagramAdapter(),
  threads: new ThreadsAdapter(),
  linkedin: new LinkedInAdapter(),
  youtube: new YouTubeShortsAdapter(),
  sandbox: new SandboxAdapter(),
};

export function getPlatformAdapter(platform: SocialPlatform): PlatformAdapter {
  return adapters[platform];
}
