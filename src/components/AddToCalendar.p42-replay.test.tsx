// @vitest-environment jsdom
// P42 / P3: synthetic end-to-end replay of the Thursday-reminder button.
// Real button + real first-party tracker in the browser, then the real
// /api/events handler with a fake database. Proves every calendar action a
// reader can take is sent and stored, so a 0 in the report is a real 0.
import React from "react";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AddToCalendarButton } from "./AddToCalendarButton";
import { P42_CALENDAR_WIRE } from "@/lib/p42-calendar-wire.fixture";

const bodies: string[] = [];
beforeEach(() => {
  bodies.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} unobserve() {} takeRecords() { return []; } });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (typeof init?.body === "string") bodies.push(init.body);
    return new Response(null, { status: 204 });
  }));
  Object.defineProperty(navigator, "sendBeacon", {
    configurable: true,
    value: (_url: string, blob: Blob) => {
      void blob.text().then((t) => bodies.push(t));
      return true;
    },
  });
});
let root: Root | null = null;
let host: HTMLElement | null = null;
function render(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
}
function click(label: string) {
  const el = [...host!.querySelectorAll("summary, a")].find((e) => e.textContent?.trim() === label) as HTMLElement | undefined;
  if (!el) throw new Error(`no ${label}`);
  // Keep the test page in place: cancel the navigation, not the React handler.
  const stop = (e: Event) => e.preventDefault();
  document.addEventListener("click", stop, { once: true });
  act(() => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
}
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.unstubAllGlobals();
});

async function sentCalendarEvents() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 2_000));
  });
  return bodies
    .flatMap((b) => (JSON.parse(b) as { events: Record<string, unknown>[] }).events)
    .filter((e) => e["event_name"] === "calendar_reminder");
}

describe("P42 P3 replay (browser half): Thursday reminder button to the wire", () => {
  it("sends open, Google and calendar-file taps from the homepage", async () => {
    const thursday = Date.parse("2027-01-07T15:00:00Z");
    render(<AddToCalendarButton readingDate="2027-01-09" now={thursday} />);
    click("Add Thursday reminder to calendar");
    click("Google Calendar");
    click("Apple, Outlook and others");
    const sent = await sentCalendarEvents();
    // Each tap leaves the browser at once, with ids the server requires.
    for (const e of sent) {
      expect(e["event_id"]).toEqual(expect.any(String));
      expect(e["visitor_id"]).toEqual(expect.any(String));
      expect(e["session_id"]).toEqual(expect.any(String));
    }
    // Exactly the wire shape the server test below stores (-events.p42-calendar.test.ts).
    expect(sent.map((e) => e["metadata"])).toEqual(
      P42_CALENDAR_WIRE.slice(0, 3).map((e) => expect.objectContaining(e.metadata)),
    );
  });
});
