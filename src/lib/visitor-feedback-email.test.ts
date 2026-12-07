import { describe, expect, it, vi } from "vitest";
import { ownerEmailConfigured, sendOwnerFeedbackEmail, OWNER_RECIPIENT } from "./visitor-feedback-email.server";
const env = { RESEND_API_KEY: "fake-test-key", EMAIL_FROM_ADDRESS: "notifier@example.com" };
describe("visitor feedback owner notifications", () => {
  it("does not call email provider when either credential is missing", async () => {
    const request = vi.fn<typeof fetch>();
    expect(ownerEmailConfigured({})).toBe(false);
    expect(await sendOwnerFeedbackEmail("id","test",{},request)).toBe("not_configured");
    expect(await sendOwnerFeedbackEmail("id","test",{ RESEND_API_KEY: "x" },request)).toBe("not_configured");
    expect(request).not.toHaveBeenCalled();
  });
  it("sends an explicitly labelled test only to the fixed owner address", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}",{status:200}));
    expect(await sendOwnerFeedbackEmail("id","test",env,request)).toBe("accepted");
    const [, init] = request.mock.calls[0]!;
    const body = JSON.parse(String(init?.body));
    expect(body.to).toEqual([OWNER_RECIPIENT]);
    expect(body.subject).toContain("notification test");
    expect(body.text).toContain("No visitor data");
    expect(init?.headers).toMatchObject({"Idempotency-Key":"visitor-feedback/test/id"});
  });
  it("sends a generic alert with no visitor content and distinguishes provider failure", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}",{status:403}));
    expect(await sendOwnerFeedbackEmail("id","feedback",env,request)).toBe("failed");
    const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body));
    expect(body.to).toEqual([OWNER_RECIPIENT]);
    expect(body.text).toBe("A visitor left feedback. Sign in to https://torahforthetable.com/admin to read it.");
    request.mockRejectedValueOnce(new Error("network"));
    expect(await sendOwnerFeedbackEmail("id","feedback",env,request)).toBe("failed");
  });
});
