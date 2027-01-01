// Server-only transport. Fixed owner recipient; no visitor text or personal data.
// Sender.net is the sole transport for visitor feedback. Never use legacy Resend credentials.
export const OWNER_RECIPIENT = "hello@torahforthetable.com";
export type AlertResult = "not_configured" | "accepted" | "failed";
export type EmailProvider = "sender";
type MailEnv = { SENDER_API_TOKEN?: string; };
export function ownerEmailProvider(env: MailEnv = process.env): EmailProvider | null {
  if (env.SENDER_API_TOKEN?.trim()) return "sender";
  return null;
}
export function ownerEmailConfigured(env: MailEnv = process.env): boolean {
  return ownerEmailProvider(env) !== null;
}
export async function sendOwnerFeedbackEmail(
  id: string, kind: "feedback" | "test" | "contact", env: MailEnv = process.env, request: typeof fetch = fetch,
): Promise<AlertResult> {
  const provider = ownerEmailProvider(env);
  if (!provider) return "not_configured";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  const subject = kind === "test" ? "TFTT — visitor feedback notification test" : kind === "contact" ? "New Torah For The Table contact message" : "New Torah For The Table visitor feedback";
  const text = kind === "test"
    ? "This is a test from the Torah For The Table website's administrator feedback controls. If you received this email, the notification reached your mailbox. No visitor data was submitted or included."
    : kind === "contact" ? "A visitor submitted a message. Sign in to https://torahforthetable.com/admin to read it." : "A visitor left feedback. Sign in to https://torahforthetable.com/admin to read it.";
  try {
    const token = env.SENDER_API_TOKEN!.trim();
    const response = await request("https://api.sender.net/v2/message/send", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: "Bearer " + token,
        "Idempotency-Key": "visitor-feedback/" + kind + "/" + id,
      },
      body: JSON.stringify({from: {email: OWNER_RECIPIENT, name: "Torah For The Table"}, to: {email: OWNER_RECIPIENT}, subject, text}),
    });
    if (!response.ok) return "failed";
    // Acceptance is not delivery; require the documented success flag and email ID.
    const data = await response.json();
    return data?.success === true && typeof data?.emailId === "string" && data.emailId.length > 0 ? "accepted" : "failed";
  } catch {
    return "failed";
  } finally {
    clearTimeout(timer);
  }
}
