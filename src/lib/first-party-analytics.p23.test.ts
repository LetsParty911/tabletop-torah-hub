// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("./analytics-delivery", async (orig) => ({
  ...(await orig<typeof import("./analytics-delivery")>()),
  startDelivery: () => {},
  deliverEvents: (events: Array<Record<string, unknown>>) => {
    sent.push(...events);
  },
}));
import {
  flushEvents,
  getSessionId,
  peekActiveSessionId,
  trackFp,
  trackRouteView,
} from "./first-party-analytics";

beforeEach(() => {
  localStorage.clear();
  sent.length = 0;
});

describe("P23 passive impressions in the tracker", () => {
  it("peeks at a running visit without starting or extending one", () => {
    expect(peekActiveSessionId()).toBeNull();
    expect(localStorage.getItem("tftt:fp-session")).toBeNull();
    const id = getSessionId();
    const before = localStorage.getItem("tftt:fp-session");
    expect(peekActiveSessionId()).toBe(id);
    expect(localStorage.getItem("tftt:fp-session")).toBe(before);
    expect(peekActiveSessionId(Date.now() + 31 * 60_000)).toBeNull();
  });

  it("stamps an impression with its page view's time, never later", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T15:00:00.000Z"));
    trackRouteView("/");
    const before = localStorage.getItem("tftt:fp-session");
    vi.setSystemTime(new Date("2026-12-31T15:00:09.000Z"));
    trackFp("cta_impression", {
      metadata: { feature: "install_app", placement: "header" },
      pageViewTime: true,
    });
    expect(localStorage.getItem("tftt:fp-session")).toBe(before);
    trackFp("app_install", { metadata: { action: "button_click" } });
    flushEvents();
    vi.useRealTimers();
    const events = sent;
    const at = (name: string) => events.find((e) => e.event_name === name)?.occurred_at;
    expect(at("page_view")).toBe("2026-12-31T15:00:00.000Z");
    expect(at("cta_impression")).toBe("2026-12-31T15:00:00.000Z");
    expect(at("app_install")).toBe("2026-12-31T15:00:09.000Z");
  });
});
