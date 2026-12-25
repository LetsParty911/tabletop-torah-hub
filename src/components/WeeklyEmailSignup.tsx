import { useId, useRef, useState } from "react";
import { subscribeEmail } from "@/integrations/supabase/api.functions";
import { trackEvent, trackEventOnce } from "@/lib/analytics";
import { captureSignupAttribution, trackFp } from "@/lib/first-party-analytics";
import { Button } from "@/components/ui/button";
import { markKnownWeeklySubscriber, WEEKLY_SUBSCRIBED_EVENT } from "@/lib/weekly-reminder";

type WeeklyEmailSignupProps = {
  /** Distinguishes the once-per-page analytics key across routes. */
  sourceId?: string;
  /** Preserve the existing lower-form anchor; additional forms must supply a unique ID. */
  anchorId?: string;
  className?: string;
  /** "compact" renders a small inline strip instead of the full parchment card. */
  variant?: "full" | "compact";
  /** Label above the compact form. */
  ctaLabel?: string;
  /** Optional heading for the full signup card. */
  heading?: string;
  /** Optional supporting copy for the full signup card. */
  description?: string;
};

export function WeeklyEmailSignup({
  sourceId = "page",
  anchorId = "weekly-email-signup",
  className = "",
  variant = "full",
  ctaLabel = "Get the new Shabbos collection every Thursday",
  heading = "Don't Miss a Week",
  description = "Get a weekly email when the new collection is ready. Read and print the selections on our website.",
}: WeeklyEmailSignupProps) {
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [signupMsg, setSignupMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const consentRef = useRef<HTMLInputElement | null>(null);
  const instanceId = useId();
  const emailId = `${anchorId}-email-${instanceId}`;
  const messageId = `${anchorId}-message-${instanceId}`;

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSignupMsg(null);

    if (!consent) {
      setSignupMsg("Please agree to receive emails before subscribing.");
      consentRef.current?.focus();
      return;
    }

    setSubmitting(true);
    trackFp("signup_attempt", { metadata: { source_id: sourceId, form_id: "weekly_torah_notifications" } });

    trackEvent("newsletter_signup_submit", {
      form_name: "weekly_torah_notifications",
    });

    try {
      const attribution = captureSignupAttribution();
      const r = await subscribeEmail({ data: { email, consent: true, source: sourceId, ...(attribution ? { attribution } : {}) } });
      if (r.ok) {
        // Only a confirmed response teaches this browser to hide the separate
        // engagement reminder. The visible signup and all analytics stay intact.
        markKnownWeeklySubscriber();
        window.dispatchEvent(new Event(WEEKLY_SUBSCRIBED_EVENT));
        setDone(true);
        trackEventOnce(
          "newsletter_signup",
          {
            form_name: "weekly_torah_notifications",
            already_subscribed: !!r.alreadySubscribed,
          },
          `tftt:analytics-sent:newsletter_signup:${sourceId}`,
        );
        trackFp("signup", {
          metadata: {
            form_id: "weekly_torah_notifications",
            source_id: sourceId,
            already_subscribed: !!r.alreadySubscribed,
          },
        });
      } else {
        trackFp("signup_failure", { metadata: { source_id: sourceId, form_id: "weekly_torah_notifications", failure_type: "service_response" } });
        setSignupMsg(
          r.error ?? "We couldn't complete your subscription right now. Please try again.",
        );
      }
    } catch (error) {
      trackFp("signup_failure", { metadata: { source_id: sourceId, form_id: "weekly_torah_notifications", failure_type: "network_or_runtime" } });
      console.error("[newsletter-signup] error", error);
      setSignupMsg("We couldn't complete your subscription right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const consentInput = (
    <input
      ref={consentRef}
      type="checkbox"
      checked={consent}
      onChange={(e) => {
        setConsent(e.target.checked);
        if (e.target.checked) setSignupMsg(null);
      }}
      className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--gold-decorative,currentColor)]"
    />
  );

  if (variant === "compact") {
    return (
      <div id={anchorId} className={`scroll-mt-8 ${className}`}>
        {done ? (
          <p
            role="status"
            aria-live="polite"
            className="rounded-lg border border-accent/50 bg-accent/10 px-3 py-2 text-center font-serif text-sm text-primary"
          >
            Thank you! Please check your inbox for a welcome email. If nothing arrives, please contact us.
          </p>
        ) : (
          <>
            <p className="text-center font-serif text-sm font-semibold leading-relaxed text-primary">
              {ctaLabel}
            </p>
            <p className="mt-1 text-center text-sm leading-relaxed text-muted-foreground">{description}</p>
            <form aria-label={`Weekly Torah signup — ${sourceId}`} onSubmit={handleSignup} className="mt-2 flex flex-col gap-2" noValidate>
              <div className="flex flex-col gap-2 sm:flex-row">
                <label htmlFor={emailId} className="sr-only">Email address for weekly Torah reminders</label>
                <input
                  id={emailId}
                  type="email"
                  aria-label="Email address for weekly Torah reminders"
                  aria-describedby={signupMsg ? messageId : undefined}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email address"
                  className="min-h-11 min-w-0 flex-1 rounded-full border border-accent/50 bg-background px-4 py-2 font-serif text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
                <Button
                  type="submit"
                  disabled={submitting}
                  className="h-auto min-h-11 rounded-full bg-primary px-5 py-2 font-serif text-sm font-semibold text-primary-foreground transition-colors hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? "Subscribing…" : "Subscribe"}
                </Button>
              </div>
              <label className="flex min-h-11 items-start gap-2 py-1 text-left text-sm text-muted-foreground">
                {consentInput}
                <span>
                  I agree to receive emails from Torah For The Table. You can unsubscribe at any
                  time.{" "}<a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">Privacy policy</a>.
                </span>
              </label>
            </form>
            {signupMsg && (
              <p id={messageId} className="mt-2 text-xs text-accent-readable font-serif" role="alert">
                {signupMsg}
              </p>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <section
      id={anchorId}
      className={`parchment-frame max-w-2xl mx-auto scroll-mt-8 ${className}`}
    >
      <div className="parchment-panel py-4 px-4 sm:px-6 sm:py-5 text-center">
        <div className="flex items-center justify-center gap-3 text-accent mb-2">
          <span aria-hidden className="h-px w-8 sm:w-12 bg-accent/60" />
          <span className="font-sans text-[11px] sm:text-xs uppercase tracking-[0.25em] sm:tracking-[0.3em]">
            Stay Updated
          </span>
          <span aria-hidden className="h-px w-8 sm:w-12 bg-accent/60" />
        </div>
        <h2 className="font-serif text-xl sm:text-2xl font-bold text-primary">
          {heading}
        </h2>
        <p className="mt-2 font-serif italic font-medium text-sm sm:text-base text-primary max-w-md mx-auto">
          {description}
        </p>
        {done ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-5 mx-auto max-w-md rounded-2xl border-2 border-accent/60 bg-accent/10 px-5 py-4"
          >
            <p className="font-serif text-base sm:text-lg font-semibold text-primary">
              Thank you! Please check your inbox for a welcome email. If nothing arrives, please contact us.
            </p>
          </div>
        ) : (
          <>
            <form aria-label={`Weekly Torah signup — ${sourceId}`} onSubmit={handleSignup} className="mt-3 flex flex-col gap-2 max-w-md mx-auto" noValidate>
              <div className="flex flex-col sm:flex-row gap-2">
                <label htmlFor={emailId} className="sr-only">Email address for weekly Torah reminders</label>
                <input
                  id={emailId}
                  type="email"
                  aria-label="Email address for weekly Torah reminders"
                  aria-describedby={signupMsg ? messageId : undefined}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email address"
                  className="flex-1 rounded-full border-2 border-accent/50 bg-background px-4 py-2.5 font-serif text-foreground placeholder:font-serif placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors"
                />
              </div>
              <label className="flex min-h-11 items-start gap-2 py-1 text-left text-sm text-foreground">
                {consentInput}
                <span>
                  I agree to receive emails from Torah For The Table. You can unsubscribe at any
                  time.{" "}<a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">Privacy policy</a>.
                </span>
              </label>
              <Button type="submit" disabled={submitting} className="h-auto min-h-11 rounded-full bg-primary px-6 py-2.5 font-serif font-semibold text-primary-foreground hover:bg-accent hover:text-accent-foreground disabled:opacity-60 disabled:cursor-not-allowed">
                {submitting ? "Subscribing…" : "Subscribe"}
              </Button>
            </form>
            {signupMsg && (
              <p id={messageId} className="mt-4 text-sm text-accent font-serif" role="alert">
                {signupMsg}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
