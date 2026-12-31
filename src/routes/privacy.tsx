import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteFooter } from "@/components/SiteFooter";

const PRIVACY_EMAIL = "hello@torahforthetable.com";
const LAST_UPDATED = "December 31, 2026";

const mailLink = (
  <a
    href={`mailto:${PRIVACY_EMAIL}`}
    className="text-accent underline hover:text-primary transition-colors"
  >
    {PRIVACY_EMAIL}
  </a>
);

const microsoftPrivacyLink = (
  <a
    href="https://privacy.microsoft.com/privacystatement"
    target="_blank"
    rel="noopener noreferrer"
    className="text-accent underline hover:text-primary transition-colors"
  >
    https://privacy.microsoft.com/privacystatement
  </a>
);

const googlePrivacyLink = (
  <a
    href="https://business.safety.google/privacy/"
    target="_blank"
    rel="noopener noreferrer"
    className="text-accent underline hover:text-primary transition-colors"
  >
    https://business.safety.google/privacy/
  </a>
);

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
  head: () => {
    const title = "Privacy Policy — Torah For The Table";
    const description = "What information Torah For The Table collects and how it is used.";
    const url = "https://torahforthetable.com/privacy";
    const image = "https://torahforthetable.com/brand/f3-v2/social-share.jpg";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        { property: "og:site_name", content: "Torah For The Table" },
        { property: "og:image", content: image },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
});

function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-3 py-5 sm:px-4 sm:py-8 md:px-8 md:py-14 space-y-6 sm:space-y-8">
        <section className="parchment-frame">
          <div className="parchment-panel">
            <div className="text-center">
              <Link
                to="/"
                className="inline-block text-sm text-accent hover:text-primary transition-colors"
              >
                ← Back to Home
              </Link>
              <h1 className="mt-4 font-serif text-3xl sm:text-4xl md:text-5xl font-bold text-primary">
                Privacy Policy
              </h1>
              <p className="mt-3 font-serif italic text-base text-accent">
                Last updated: {LAST_UPDATED}
              </p>
            </div>

            <div className="mt-8 space-y-6 font-serif text-base sm:text-lg text-foreground leading-relaxed max-w-2xl mx-auto text-left">
              <p>
                Torah For The Table collects information you choose to provide, such as an email
                address or contact message, and technical and usage information generated when you
                use the site.
              </p>

              <p>
                We use cookies and similar technologies to understand site use, maintain security, and
                improve the site. These include our own first-party analytics, Google Analytics and
                Microsoft Clarity. Google Analytics and Clarity are loaded through Google Tag Manager, a
                Google service that loads those tools and doesn't collect information of its own for us.
                Analytics may include device and network information, approximate location, referral
                information, site activity such as clicks, scrolling and page interactions, and a
                pseudonymous identifier: a random ID kept in your browser that lets us count repeat
                visits without knowing who you are. Microsoft Clarity may record how pages are used
                (session replays and heatmaps). Google explains how it processes information from sites
                that use its services at {googlePrivacyLink}, and Microsoft explains its practices at{" "}
                {microsoftPrivacyLink}.
              </p>

              <p>
                When you subscribe to our weekly emails, we may note with your subscription limited
                referral and campaign information, the publication you were viewing, and the timing of
                your recorded site visits. We use this to measure which outreach efforts help readers
                discover and subscribe to our publications. The subscriber record keeps only those
                details: it does not store the browser's pseudonymous analytics ID, IP addresses,
                fingerprints, or full referring URLs. Access is restricted to authorized administrators.
              </p>

              <p>
                When visitor feedback is enabled, you may optionally share your location, how you found us, a message, and contact details. We use this information to improve the site and respond if requested; it does not enroll you in our newsletter. We use the existing first-visit recognition and a local browser preference to avoid repeating the invitation, and count invitation displays, form opens and audio plays separately from feedback text. The feedback feature does not store visitor identifiers with your answers.
              </p>
              <p>
                We may disclose information to service providers that support hosting, analytics,
                security, data storage, and email delivery.
              </p>

              <p>
                You may unsubscribe from emails using the unsubscribe link. Where applicable, you
                may request access to, correction of, or deletion of personal information, or appeal
                a privacy-request decision, by emailing {mailLink}.
              </p>

              <p>
                Material changes to this policy will be posted on this page with a new effective
                date.
              </p>
            </div>
          </div>
        </section>

        <SiteFooter />
      </div>
    </div>
  );
}
