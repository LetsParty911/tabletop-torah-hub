import { describe, expect, it, vi } from "vitest";
import { ownerEmailConfigured, ownerEmailProvider, sendOwnerFeedbackEmail, OWNER_RECIPIENT } from "./visitor-feedback-email.server";
const env = { RESEND_API_KEY: "fake-test-key", EMAIL_FROM_ADDRESS: "notifier@example.com" };
describe("visitor feedback owner notifications", () => {
  const senderEnv = { SENDER_API_TOKEN: "fake-sender-token" };
  it("recognizes Sender as configured without requiring another email service", () => {
    expect(ownerEmailConfigured(senderEnv)).toBe(true);
    expect(ownerEmailProvider(senderEnv)).toBe("sender");
    expect(ownerEmailProvider({...senderEnv,...env})).toBe("sender");
    expect(ownerEmailConfigured({...env,SENDER_API_TOKEN:undefined})).toBe(false);
    expect(ownerEmailConfigured({SENDER_API_TOKEN:"  "})).toBe(false);
  });
  it("uses the documented Sender API request and response contract", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({success:true,message:"Email sent",emailId:"test-email-id"}),{status:200}));
    expect(await sendOwnerFeedbackEmail("sender-id","test",senderEnv,request)).toBe("accepted");
    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe("https://api.sender.net/v2/message/send");
    expect(init?.headers).toMatchObject({"Authorization":"Bearer fake-sender-token","Idempotency-Key":"visitor-feedback/test/sender-id"});
    const body=JSON.parse(String(init?.body));
    expect(body.from).toEqual({email:OWNER_RECIPIENT,name:"Torah For The Table"});
    expect(body.to).toEqual({email:OWNER_RECIPIENT});
    expect(body.subject).toContain("notification test");
    expect(body.text).toContain("No visitor data");
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("does not report success for rejected, incomplete or invalid Sender responses", async () => {
    for(const body of [{success:false,emailId:"id"},{success:true},{success:true,emailId:""}]){
      const request=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body),{status:200}));
      expect(await sendOwnerFeedbackEmail("sender-id","feedback",senderEnv,request)).toBe("failed");
      expect(request).toHaveBeenCalledTimes(1);
    }
    for(const status of [401,422,429,500]){
      const request=vi.fn<typeof fetch>().mockResolvedValue(new Response("{}",{status}));
      expect(await sendOwnerFeedbackEmail("sender-id","feedback",senderEnv,request)).toBe("failed");
      expect(request).toHaveBeenCalledTimes(1);
    }
    const request=vi.fn<typeof fetch>().mockResolvedValue(new Response("invalid JSON",{status:200}));
    expect(await sendOwnerFeedbackEmail("sender-id","feedback",senderEnv,request)).toBe("failed");
  });
  it("does not call any provider without the Sender token, even when legacy Resend credentials exist", async () => {
    const request = vi.fn<typeof fetch>();
    expect(ownerEmailConfigured({})).toBe(false);
    expect(await sendOwnerFeedbackEmail("id","test",{},request)).toBe("not_configured");
    expect(await sendOwnerFeedbackEmail("id","test",{...env,SENDER_API_TOKEN:undefined},request)).toBe("not_configured");
    expect(request).not.toHaveBeenCalled();
  });
  it("sends an explicitly labelled test only to the fixed owner address", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({success:true,emailId:"test-id"}),{status:200}));
    expect(await sendOwnerFeedbackEmail("id","test",{...senderEnv,...env},request)).toBe("accepted");
    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe("https://api.sender.net/v2/message/send");
    const body = JSON.parse(String(init?.body));
    expect(body.to).toEqual({email:OWNER_RECIPIENT});
    expect(body.from).toEqual({email:OWNER_RECIPIENT,name:"Torah For The Table"});
    expect(body.subject).toContain("notification test");
    expect(body.text).toContain("No visitor data");
    expect(init?.headers).toMatchObject({"Idempotency-Key":"visitor-feedback/test/id"});
  });
  it("sends a generic alert with no visitor content and distinguishes provider failure", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}",{status:403}));
    expect(await sendOwnerFeedbackEmail("id","feedback",senderEnv,request)).toBe("failed");
    const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body));
    expect(body.to).toEqual({email:OWNER_RECIPIENT});
    expect(body.from).toEqual({email:OWNER_RECIPIENT,name:"Torah For The Table"});
    expect(body.text).toBe("A visitor left feedback. Sign in to https://torahforthetable.com/admin to read it.");
    request.mockRejectedValueOnce(new Error("network"));
    expect(await sendOwnerFeedbackEmail("id","feedback",senderEnv,request)).toBe("failed");
  });
});
