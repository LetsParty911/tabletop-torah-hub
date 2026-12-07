import { describe, expect, it } from "vitest";
import { canInvite, feedbackSchema, isWelcomePath, WELCOME_MIN_MS, WELCOME_MAX_MS, isFeedbackHash } from "./visitor-feedback";
const id = "0b35cc3b-d5d2-49a8-a849-b16a8304cd7c";
describe("visitor feedback", () => {
  it("accepts normalized router hash and browser hash", () => {
    expect(isFeedbackHash("visitor-feedback")).toBe(true);
    expect(isFeedbackHash("#visitor-feedback")).toBe(true);
    expect(isFeedbackHash("#contact")).toBe(false);
  });
  it("accepts anonymous answers without email", () => {
    expect(feedbackSchema.parse({id, source:"shul"}).email).toBe("");
    expect(feedbackSchema.parse({id, message:" Hello "}).message).toBe("Hello");
  });
  it("rejects blank, invalid email, oversized and unknown source", () => {
    for (const input of [{id},{id,email:"bad"},{id,message:"a".repeat(2001)},{id,source:"unexpected"}]) expect(feedbackSchema.safeParse(input).success).toBe(false);
  });
  it("allows only browsing routes, not direct PDFs, admin, login or contact", () => {
    for (const path of ["/","/archive","/parsha/miketz","/originals","/publications/x"]) expect(isWelcomePath(path)).toBe(true);
    for (const path of ["/view/123","/pdf/123","/download/123","/admin","/admin-analytics","/contact","/api/test","/auth"]) expect(isWelcomePath(path)).toBe(false);
  });
  it("requires engagement, visibility, elapsed time and no competing UI", () => {
    const input={elapsed:WELCOME_MIN_MS, engaged:true, seen:false, visible:true, busy:false};
    expect(canInvite(input)).toBe(true);
    expect(canInvite({...input,elapsed:WELCOME_MAX_MS+1})).toBe(false);
    for (const patch of [{elapsed:WELCOME_MIN_MS-1},{engaged:false},{seen:true},{visible:false},{busy:true}]) expect(canInvite({...input,...patch})).toBe(false);
  });
});
