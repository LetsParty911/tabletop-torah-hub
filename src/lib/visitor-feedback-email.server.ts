// Server-only transport. Fixed owner recipient; no visitor text or personal data.
// Prefer the configured Sender.net integration when no explicit Resend sender is set.
// Never retry via a different provider after a possibly accepted request.
export const OWNER_RECIPIENT = "hello@torahforthetable.com";
export type AlertResult = "not_configured" | "accepted" | "failed";
export type EmailProvider = "sender" | "resend";
type MailEnv = { RESEND_API_KEY?: string; EMAIL_FROM_ADDRESS?: string; SENDER_API_TOKEN?: string };
export function ownerEmailProvider(env: MailEnv = process.env): EmailProvider | null {
  if (env.RESEND_API_KEY?.trim() && env.EMAIL_FROM_ADDRESS?.trim()) return "resend";
  if (env.SENDER_API_TOKEN?.trim()) return "sender";
  return null;
}
export function ownerEmailConfigured(env: MailEnv = process.env): boolean {
  return ownerEmailProvider(env) !== null;
}
export async function sendOwnerFeedbackEmail(
  id: string, kind: "feedback" | "test", env: MailEnv = process.env, request: typeof fetch = fetch,
): Promise<AlertResult> {
  const provider = ownerEmailProvider(env);
  if (!provider) return "not_configured";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  const subject = kind === "test" ? "TFTT — visitor feedback notification test" : "New Torah For The Table visitor feedback";
  const text = kind === "test"
    ? "This is a test from the Torah For The Table website's administrator feedback controls. If you received this email, the notification reached your mailbox. No visitor data was submitted or included."
    : "A visitor left feedback. Sign in to https://torahforthetable.com/admin to read it.";
  try {
    const resend = provider === "resend";
    const token = resend ? env.RESEND_API_KEY!.trim() : env.SENDER_API_TOKEN!.trim();
    const from = env.EMAIL_FROM_ADDRESS?.trim() || OWNER_RECIPIENT;
    const response = await request(resend ? "https://api.resend.com/emails" : "https://api.sender.net/v2/message/send", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: "Bearer " + token,
        "Idempotency-Key": "visitor-feedback/" + kind + "/" + id,
      },
      body: JSON.stringify(resend
        ? {from: "Torah For The Table <" + from + ">", to: [OWNER_RECIPIENT], subject, text}
        : {from: {email: from, name: "Torah For The Table"}, to: {email: OWNER_RECIPIENT}, subject, text}),
    });
    if (!response.ok) return "failed";
    // A 2xx alone is not sufficient for Sender; require its documented success flag and email ID.
    if (!resend) {
      const data = await response.json();
      return data?.success === true && typeof data?.emailId === "string" && data.emailId.length > 0 ? "accepted" : "failed";
    }
    return "accepted";
  } catch {
    return "failed";
  } finally {
    clearTimeout(timer);
  }
}
