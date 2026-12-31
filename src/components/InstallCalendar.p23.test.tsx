import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ track: vi.fn(), session: "s-1" }));
vi.mock("@/lib/first-party-analytics", () => ({
  trackFp: (...args: unknown[]) => mocks.track(...args),
  peekActiveSessionId: () => mocks.session,
}));
import { AddToCalendarButton } from "./AddToCalendarButton";
import { InstallAppButton, InstallAppProvider } from "./InstallAppButton";
import { WeeklyEngagementReminder } from "./WeeklyEngagementReminder";

type Entry = { target: Element; isIntersecting: boolean; intersectionRatio: number };
const observers: Array<{ cb: (entries: Entry[]) => void; el: Element | null }> = [];
class FakeObserver {
  el: Element | null = null;
  constructor(public cb: (entries: Entry[]) => void) {
    observers.push(this);
  }
  observe(el: Element) {
    this.el = el;
  }
  disconnect() {
    this.el = null;
  }
  unobserve() {}
  takeRecords() {
    return [];
  }
}
const show = (ratio = 0.6) =>
  act(() => {
    for (const o of [...observers])
      if (o.el) o.cb([{ target: o.el, isIntersecting: ratio > 0, intersectionRatio: ratio }]);
  });
const impressions = () =>
  mocks.track.mock.calls.filter((c) => c[0] === "cta_impression").map((c) => c[1]);
let standalone = false;

beforeEach(() => {
  observers.length = 0;
  mocks.track.mockReset();
  mocks.session = `s-${Math.random()}`;
  standalone = false;
  sessionStorage.clear();
  localStorage.clear();
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  window.matchMedia = ((q: string) => ({
    matches: standalone && q.includes("standalone"),
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const NOW = Date.parse("2026-12-31T16:00:00Z");

describe("P23 calendar button", () => {
  it("records one impression after half the button is visible for one second", () => {
    render(<AddToCalendarButton readingDate="2027-01-02" now={NOW} />);
    show(0.3);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(impressions()).toHaveLength(0);
    show(0.6);
    act(() => {
      vi.advanceTimersByTime(999);
    });
    expect(impressions()).toHaveLength(0);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    show(0.6);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(impressions()).toEqual([
      {
        metadata: { feature: "calendar_reminder", placement: "homepage", tracking_version: 1 },
        pageViewTime: true,
      },
    ]);
  });

  it("keeps the Google and calendar-file taps and tags the event link", () => {
    render(<AddToCalendarButton readingDate="2027-01-02" now={NOW} />);
    const google = screen.getByRole("link", { name: "Google Calendar" });
    expect(decodeURIComponent(google.getAttribute("href") ?? "")).toContain(
      "utm_source=calendar&utm_medium=reminder&utm_campaign=thursday_reminder",
    );
    google.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(google);
    const file = screen.getByRole("link", { name: "Apple, Outlook and others" });
    file.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(file);
    const calendar = mocks.track.mock.calls
      .filter((c) => c[0] === "calendar_reminder")
      .map((c) => (c[1] as { metadata: unknown }).metadata);
    expect(calendar).toEqual([
      { action: "provider_click", placement: "homepage", provider: "google" },
      { action: "provider_click", placement: "homepage", provider: "ics" },
    ]);
  });
});

describe("P23 Install App button", () => {
  it("records a header impression once and still opens the steps when analytics fails", async () => {
    render(
      <InstallAppProvider enabled>
        <InstallAppButton compact />
      </InstallAppProvider>,
    );
    show(0.6);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(impressions()).toEqual([
      {
        metadata: { feature: "install_app", placement: "header", tracking_version: 1 },
        pageViewTime: true,
      },
    ]);
    mocks.track.mockImplementation(() => {
      throw new Error("offline");
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Install App/ }));
    });
    expect(screen.getByRole("status").textContent).toMatch(/Install|Home Screen|bookmark/i);
  });

  it("counts a home-screen launch once per visit, not once per page load", () => {
    standalone = true;
    const launches = () =>
      mocks.track.mock.calls.filter(
        (c) =>
          c[0] === "app_install" &&
          (c[1] as { metadata: { action: string } }).metadata.action === "opened_from_app",
      ).length;
    const first = render(
      <InstallAppProvider enabled>
        <InstallAppButton compact />
      </InstallAppProvider>,
    );
    expect(launches()).toBe(1);
    first.unmount();
    render(
      <InstallAppProvider enabled>
        <InstallAppButton compact />
      </InstallAppProvider>,
    );
    expect(launches()).toBe(1);
    expect(impressions()).toHaveLength(0); // hidden inside the installed app
  });
});

describe("P23 launch that starts the visit", () => {
  it("claims the launch for the visit it started, so the next page load skips it", () => {
    standalone = true;
    const sid = `s-${Math.random()}`;
    mocks.session = null as unknown as string;
    mocks.track.mockImplementation(() => {
      mocks.session = sid;
    });
    const launches = () =>
      mocks.track.mock.calls.filter(
        (c) =>
          c[0] === "app_install" &&
          (c[1] as { metadata: { action: string } }).metadata.action === "opened_from_app",
      ).length;
    const first = render(
      <InstallAppProvider enabled>
        <InstallAppButton compact />
      </InstallAppProvider>,
    );
    expect(launches()).toBe(1);
    first.unmount();
    render(
      <InstallAppProvider enabled>
        <InstallAppButton compact />
      </InstallAppProvider>,
    );
    expect(launches()).toBe(1);
    mocks.track.mockImplementation(() => undefined);
  });
});

describe("P23 reminder bar after a PDF", () => {
  it("records a calendar impression for the bar's calendar link", () => {
    render(
      <>
        <a href="/view/16c4aa36-b60c-4801-9edb-49eece0cfcb0/pdf">Open PDF</a>
        <WeeklyEngagementReminder weekKey="vayechi-5787" readingDate="2027-01-02" />
      </>,
    );
    const pdf = screen.getByRole("link", { name: "Open PDF" });
    pdf.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(pdf);
    show(0.6);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(impressions()).toEqual([
      {
        metadata: { feature: "calendar_reminder", placement: "pdf_return", tracking_version: 1 },
        pageViewTime: true,
      },
    ]);
  });
});
