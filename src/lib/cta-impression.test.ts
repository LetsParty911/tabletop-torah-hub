// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: "s-1" as string | null, track: vi.fn() }));
vi.mock("@/lib/first-party-analytics", () => ({
  peekActiveSessionId: () => mocks.session,
  trackFp: (...args: unknown[]) => mocks.track(...args),
}));
import { claimCtaImpression, recordCtaImpression, sanitizeCtaImpression } from "./cta-impression";

beforeEach(() => {
  sessionStorage.clear();
  mocks.track.mockReset();
  mocks.session = `s-${Math.random()}`;
});
afterEach(() => vi.useRealTimers());

describe("P23 CTA impression contract", () => {
  it("keeps only known feature and placement pairs and drops every other field", () => {
    expect(
      sanitizeCtaImpression({ feature: "install_app", placement: "header", email: "x@y.z" }),
    ).toEqual({ feature: "install_app", placement: "header", tracking_version: 1 });
    expect(
      sanitizeCtaImpression({ feature: "calendar_reminder", placement: "pdf_return" }),
    ).toEqual({ feature: "calendar_reminder", placement: "pdf_return", tracking_version: 1 });
    expect(sanitizeCtaImpression({ feature: "install_app", placement: "pdf_return" })).toBeNull();
    expect(sanitizeCtaImpression({ feature: "calendar_reminder", placement: "header" })).toBeNull();
    expect(sanitizeCtaImpression({ feature: "share", placement: "homepage" })).toBeNull();
    expect(sanitizeCtaImpression({})).toBeNull();
  });

  it("counts one impression per visit and placement; a new visit counts again", () => {
    expect(claimCtaImpression("a", "install_app:header", sessionStorage)).toBe(true);
    expect(claimCtaImpression("a", "install_app:header", sessionStorage)).toBe(false);
    expect(claimCtaImpression("a", "install_app:homepage", sessionStorage)).toBe(true);
    expect(claimCtaImpression("b", "install_app:header", sessionStorage)).toBe(true);
  });

  it("survives broken storage with in-memory de-duplication", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(claimCtaImpression("c", "k", broken)).toBe(true);
    expect(claimCtaImpression("c", "k", broken)).toBe(false);
  });

  it("records once, stamped at the page view, and never inside no visit", () => {
    recordCtaImpression("calendar_reminder", "homepage");
    recordCtaImpression("calendar_reminder", "homepage");
    expect(mocks.track).toHaveBeenCalledTimes(1);
    expect(mocks.track).toHaveBeenCalledWith("cta_impression", {
      metadata: { feature: "calendar_reminder", placement: "homepage", tracking_version: 1 },
      pageViewTime: true,
    });
    mocks.session = null;
    recordCtaImpression("install_app", "header");
    expect(mocks.track).toHaveBeenCalledTimes(1);
  });

  it("never throws when analytics fails", () => {
    mocks.track.mockImplementation(() => {
      throw new Error("offline");
    });
    expect(() => recordCtaImpression("install_app", "homepage")).not.toThrow();
  });
});
