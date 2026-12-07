// Server-only email transport. No visitor feedback content or personal data leaves the database.
export const OWNER_RECIPIENT = "hello@torahforthetable.com";
export type AlertResult = "not_configured" | "accepted" | "failed";
type MailEnv = { RESEND_API_KEY?: string; EMAIL_FROM_ADDRESS?: string };
export function ownerEmailConfigured(env: MailEnv = process.env): boolean {
  return Boolean(env.RESEND_API_KEY?.trim() && env.EMAIL_FROM_ADDRESS?.trim());
}
export async function sendOwnerFeedbackEmail(
  id: string, kind: "feedback" | "test", env: MailEnv = process.env, request: typeof fetch = fetch,
): Promise<AlertResult> {
  if (!ownerEmailConfigured(env)) return "not_configured";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await request("https://api.resend.com/emails", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + env.RESEND_API_KEY!.trim(),
        "Idempotency-Key": "visitor-feedback/" + kind + "/" + id,
      },
      body: JSON.stringify({
        from: "Torah For The Table <" + env.EMAIL_FROM_ADDRESS!.trim() + ">",
        to: [OWNER_RECIPIENT],
        subject: kind === "test" ? "TFTT — visitor feedback notification test" : "New Torah For The Table visitor feedback",
        text: kind === "test"
          ? "This is a test from the Torah For The Table website's administrator feedback controls. If you received this email, the notification reached your mailbox. No visitor data was submitted or included."
          : "A visitor left feedback. Sign in to https://torahforthetable.com/admin to read it.",
      }),
    });
    return response.ok ? "accepted" : "failed";
  } catch {
    return "failed";
  } finally {
    clearTimeout(timer);
  }
}
