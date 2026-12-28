// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { captureEventAttribution, getSessionId } from "./first-party-analytics";

beforeAll(() => {
  const blocked = () => {
    throw new Error("storage blocked");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
});
afterAll(() => vi.restoreAllMocks());

describe("a browser that blocks storage", () => {
  it("keeps the session and campaign while the reader moves between pages", () => {
    window.history.replaceState(
      {},
      "",
      "/?utm_source=antwerp_bulletin&utm_medium=whatsapp&utm_campaign=antwerp_launch_5787",
    );
    const arrival = captureEventAttribution("/");
    const session = getSessionId();

    window.history.replaceState({}, "", "/view/example");
    const later = captureEventAttribution("/view/example");

    expect(getSessionId()).toBe(session);
    expect(arrival.source_group).toBe("WhatsApp");
    expect(later.utm_campaign).toBe("antwerp_launch_5787");
    expect(later.source_group).toBe("WhatsApp");
  });
});
