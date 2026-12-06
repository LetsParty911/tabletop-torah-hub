import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { WeeklyNotificationOptions } from "./WeeklyNotificationOptions";

vi.mock("@/components/WeeklyEmailSignup", () => ({
  WeeklyEmailSignup: () => <form aria-label="Weekly Torah signup — homepage" />,
}));
vi.mock("@/components/WeeklyCalendarReminder", () => ({
  WeeklyCalendarReminder: () => <p>Add a weekly reminder to your calendar</p>,
}));
afterEach(cleanup);

describe("weekly notification options", () => {
  it("exposes only active free channels by default; no fake SMS signup", () => {
    render(<WeeklyNotificationOptions />);
    expect(screen.getByRole("region", { name: "Stay connected" }).id).toBe("stay-connected");
    expect(screen.getByRole("form", { name: "Weekly Torah signup — homepage" })).toBeTruthy();
    expect(screen.getByText("Add a weekly reminder to your calendar")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /text reminders/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /WhatsApp Channel/i })).toBeNull();
  });

  it("supports separately activated, reviewed provider links", () => {
    render(<WeeklyNotificationOptions links={{
      smsSignupUrl: "https://signup.example.test/sms",
      whatsappChannelUrl: "https://www.whatsapp.com/channel/Example123",
    }} />);
    const sms = screen.getByRole("link", { name: /text reminders/i });
    const wa = screen.getByRole("link", { name: /WhatsApp Channel/i });
    expect(sms.getAttribute("href")).toBe("https://signup.example.test/sms");
    expect(wa.getAttribute("href")).toBe("https://www.whatsapp.com/channel/Example123");
    expect(sms.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByRole("form", { name: "Weekly Torah signup — homepage" })).toBeTruthy();
  });

  it.each([
    ["javascript:alert(1)", "https://chat.whatsapp.com/Example123"],
    ["http://signup.example.test/", "https://whatsapp.com.evil.example/channel/Example123"],
    ["https://username:password@signup.example.test/", "https://www.whatsapp.com/group/Example123"],
    [null, "https://www.whatsapp.com:444/channel/Example123"],
  ])("rejects unsafe SMS or non-channel WhatsApp URLs", (smsSignupUrl, whatsappChannelUrl) => {
    render(<WeeklyNotificationOptions links={{ smsSignupUrl, whatsappChannelUrl }} />);
    expect(screen.queryByRole("link", { name: /text reminders/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /WhatsApp Channel/i })).toBeNull();
  });
});
