import { MessageCircle, MessageSquare } from "lucide-react";
import { WeeklyEmailSignup } from "@/components/WeeklyEmailSignup";
import { WeeklyCalendarReminder } from "@/components/WeeklyCalendarReminder";

export type PublicReminderLinks = Readonly<{
  smsSignupUrl: string | null;
  whatsappChannelUrl: string | null;
}>;

// Change only after the corresponding provider, opt-in and public links have
// been verified and approved. Never populate these from a request or query string.
const LIVE_REMINDER_LINKS: PublicReminderLinks = {
  smsSignupUrl: null,
  whatsappChannelUrl: null,
};

function safeHttpsUrl(value: string | null): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function WeeklyNotificationOptions({
  initialNow,
  links = LIVE_REMINDER_LINKS,
}: {
  initialNow?: number;
  links?: PublicReminderLinks;
}) {
  const sms = safeHttpsUrl(links.smsSignupUrl);
  const candidate = safeHttpsUrl(links.whatsappChannelUrl);
  const whatsapp =
    candidate &&
    (candidate.hostname === "www.whatsapp.com" || candidate.hostname === "whatsapp.com") &&
    !candidate.port &&
    /^\/channel\/[A-Za-z0-9]+\/?$/.test(candidate.pathname)
      ? candidate
      : null;
  const linkClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-accent/50 px-4 py-2 text-sm font-semibold text-primary hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

  return (
    <section id="stay-connected" aria-label="Stay connected" className="mx-auto w-full max-w-2xl scroll-mt-8 rounded-xl border border-accent/40 bg-card/60 px-3 py-3 sm:px-5">
      <p className="mb-2 text-center font-serif text-base font-semibold text-primary">
        Your weekly Divrei Torah. Your choice of reminders.
      </p>
      <WeeklyEmailSignup
        sourceId="homepage"
        variant="compact"
        ctaLabel="Your Shabbos Torah. Every Thursday."
        description="Get a free weekly email when the new collection is ready. Read and print the Divrei Torah on our website."
      />
      <WeeklyCalendarReminder initialNow={initialNow} />
      {(sms || whatsapp) && (
        <div className="mt-2 flex flex-wrap justify-center gap-2 border-t border-accent/30 pt-2">
          {sms && (
            <a href={sms.href} target="_blank" rel="noopener noreferrer" className={linkClass}>
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              Get weekly text reminders (U.S.)
            </a>
          )}
          {whatsapp && (
            <a href={whatsapp.href} target="_blank" rel="noopener noreferrer" className={linkClass}>
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              Follow our WhatsApp Channel
            </a>
          )}
        </div>
      )}
    </section>
  );
}
