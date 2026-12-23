import Link from "next/link";

export const metadata = { title: "Privacy Policy" };

export default function PrivacyPolicyPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-6 px-4 py-14 text-sm leading-7 text-zinc-700 sm:px-6 dark:text-zinc-300">
      <header className="space-y-2 border-b border-zinc-200 pb-6 dark:border-zinc-800">
        <h1 className="text-3xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
          Privacy Policy
        </h1>
        <p className="text-xs text-zinc-500">Last updated: December 23, 2026</p>
      </header>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
          1. Information We Collect
        </h2>
        <p>
          PulseQueue collects account profile information (email address, display name), workspace configurations, social channel profile identifiers and OAuth tokens that you explicitly authorize, and post captions, media files, comments, and performance metrics required to operate the scheduling and analytics service.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
          2. Connected Social Platforms (Meta, LinkedIn, YouTube)
        </h2>
        <p>
          When you connect Facebook Pages, Instagram Business/Creator accounts, Threads profiles, LinkedIn profiles or pages, or YouTube channels, we store OAuth tokens encrypted at rest using AES-256-GCM solely to publish content you schedule, display and reply to comments on your posts, and retrieve post analytics on your behalf. We never sell platform data or post without your explicit schedule or approval action.
        </p>
        <p>
          Our use of YouTube API Services is subject to the{" "}
          <a
            href="https://policies.google.com/privacy"
            target="_blank"
            rel="noreferrer"
            className="text-sky-600 underline dark:text-sky-400"
          >
            Google Privacy Policy
          </a>
          . You may revoke PulseQueue&apos;s access to your Google and YouTube data at any time via{" "}
          <a
            href="https://myaccount.google.com/permissions"
            target="_blank"
            rel="noreferrer"
            className="text-sky-600 underline dark:text-sky-400"
          >
            Google Security Settings
          </a>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
          3. Google Drive Limited Use Disclosure
        </h2>
        <p>
          PulseQueue requests only the non-sensitive <code>drive.file</code> scope via Google Picker. We access strictly the individual image or video files you explicitly select in the picker to upload into your scheduled posts. PulseQueue&apos;s use and transfer of information received from Google APIs adheres to the{" "}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noreferrer"
            className="text-sky-600 underline dark:text-sky-400"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
          4. Media Storage & Retention
        </h2>
        <p>
          Uploaded images and videos are stored privately in Backblaze B2 Cloud Storage while queued for publication. Original media binaries are automatically purged after all scheduled variants have published (within 3 days for videos and 30 days for images), retaining only lightweight preview thumbnails for your calendar history.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
          5. Data Deletion & Revocation
        </h2>
        <p>
          You can disconnect any social channel or delete your workspace at any time from Workspace Settings, or follow our{" "}
          <Link href="/data-deletion" className="text-sky-600 underline dark:text-sky-400">
            Data Deletion Instructions
          </Link>
          .
        </p>
      </section>
    </article>
  );
}
