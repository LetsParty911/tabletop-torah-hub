import { describe, it, expect } from "vitest";
import { resolveAnnouncementDisplay } from "./announcement-display";

const base = { enabled: true, text: "Yom Tov schedule posted", linkUrl: null, linkLabel: null };

describe("announcement banner display", () => {
  it("hides when disabled, even with saved text", () => {
    expect(resolveAnnouncementDisplay({ ...base, enabled: false })).toBeNull();
  });
  it("hides when enabled but text empty/whitespace (current saved state)", () => {
    expect(resolveAnnouncementDisplay({ ...base, text: null })).toBeNull();
    expect(resolveAnnouncementDisplay({ ...base, text: "   " })).toBeNull();
    expect(resolveAnnouncementDisplay(null)).toBeNull();
  });
  it("shows the saved text exactly (trimmed) with no link", () => {
    expect(resolveAnnouncementDisplay({ ...base, text: "  Hello  " })).toEqual({ text: "Hello", linkUrl: null, linkLabel: null, isExternal: false, shortcut: false });
  });
  it("normalizes the former series name in public text without changing the saved URL", () => {
    const saved = { ...base, text: "Read The Parsha in Pictures", linkLabel: "The Parsha in Pictures", linkUrl: "/publication/parsha-in-pictures" };
    expect(resolveAnnouncementDisplay(saved)).toMatchObject({ text: "Read The Illustrated Parsha", linkLabel: "The Illustrated Parsha", linkUrl: saved.linkUrl });
    expect(saved.text).toBe("Read The Parsha in Pictures");
  });
  it("uses the saved link and marks external links", () => {
    const d = resolveAnnouncementDisplay({ ...base, linkUrl: "https://x.org", linkLabel: "Read" });
    expect(d).toMatchObject({ linkUrl: "https://x.org", linkLabel: "Read", isExternal: true });
  });
  it("adds Subscribe link only for email/subscribe text without a saved link", () => {
    expect(resolveAnnouncementDisplay({ ...base, text: "Get the weekly email" })).toMatchObject({ linkUrl: "#weekly-email-signup", linkLabel: "Subscribe", isExternal: false });
  });
});

describe("P26 packet shortcut", () => {
  it("shows the print-your-picks promo as a plain shortcut without NEW", () => {
    const d = resolveAnnouncementDisplay({ enabled: true, text: "NEW: Print your picks as one PDF", linkUrl: "/#my-table", linkLabel: "Open" });
    expect(d).toMatchObject({ shortcut: true, text: "Print your picks as one PDF", linkUrl: "/#my-table", linkLabel: "Open" });
  });
  it("leaves other announcements as they are", () => {
    const d = resolveAnnouncementDisplay({ enabled: true, text: "NEW: Stories series this week", linkUrl: null, linkLabel: null });
    expect(d).toMatchObject({ shortcut: false, text: "NEW: Stories series this week" });
  });
});
