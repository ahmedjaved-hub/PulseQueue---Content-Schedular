export const metadata = { title: "Terms of Service" };

export default function TermsOfServicePage() {
  return (
    <article className="mx-auto max-w-3xl space-y-6 px-4 py-14 text-sm leading-7 text-zinc-700 sm:px-6 dark:text-zinc-300">
      <header className="space-y-2 border-b border-zinc-200 pb-6 dark:border-zinc-800">
        <h1 className="text-3xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
          Terms of Service
        </h1>
        <p className="text-xs text-zinc-500">Last updated: December 23, 2026</p>
      </header>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
          1. Acceptance of Terms
        </h2>
        <p>
          By accessing or using PulseQueue, you agree to these Terms of Service and to the platform policies of each third-party social network you connect, including Meta (Facebook, Instagram, Threads), LinkedIn, and YouTube. When connecting a YouTube channel, you also agree to be bound by the{" "}
          <a
            href="https://www.youtube.com/t/terms"
            target="_blank"
            rel="noreferrer"
            className="text-sky-600 underline dark:text-sky-400"
          >
            YouTube Terms of Service
          </a>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
          2. Content Ownership & Acceptable Use
        </h2>
        <p>
          You retain full ownership of all text, images, and videos you upload or schedule. You represent that you have all necessary rights to publish submitted content and agree not to use PulseQueue for spam, coordinated inauthentic behavior, copyright infringement, or violations of connected platform API limits.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
          3. Third-Party Platform Availability
        </h2>
        <p>
          Publishing, comment delivery, and analytics depend on third-party platform APIs, rate limits, and valid OAuth permissions. While PulseQueue automatically retries transient failures and notifies workspace owners of expired credentials, we cannot guarantee delivery if a social network revokes access or experiences an outage.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
          4. Account Termination
        </h2>
        <p>
          You may cancel your subscription or delete your workspace at any time. Upon workspace deletion, all queued jobs are cancelled and stored OAuth credentials and media objects are permanently removed.
        </p>
      </section>
    </article>
  );
}
