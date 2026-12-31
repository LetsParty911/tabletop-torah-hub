import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InstallAppButton, InstallAppProvider } from "./InstallAppButton";
import { AddToCalendarButton } from "./AddToCalendarButton";

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: false })),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderInstall(children: React.ReactNode) {
  return render(<InstallAppProvider enabled>{children}</InstallAppProvider>);
}

function fakePrompt(outcome: "accepted" | "dismissed") {
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: vi.fn(async () => {}),
    userChoice: Promise.resolve({ outcome }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

describe("coordinated Option A install action", () => {
  it("keeps the header action label, decorative icon, white/navy treatment and preferred target", () => {
    renderInstall(<InstallAppButton compact />);
    const button = screen.getByRole("button", { name: "Install App" });
    expect(button.className).toContain("bg-white");
    expect(button.className).toContain("text-[#14243B]");
    expect(button.className).toContain("border-[#14243B]");
    expect(button.className).toContain("min-h-11");
    expect(button.className).toContain("focus-visible:outline-3");
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("preserves the existing signup label and style", () => {
    renderInstall(<InstallAppButton />);
    const button = screen.getByRole("button", { name: "Add to Home Screen" });
    expect(button.className).toContain("bg-[#1A365D]");
  });

  it("offers iOS manual steps without a native prompt and closes with keyboard focus restored", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone)");
    renderInstall(<InstallAppButton compact />);
    const button = screen.getByRole("button", { name: "Install App" });
    fireEvent.click(button);
    expect(screen.getByRole("status").textContent).toContain("Add to Home Screen");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(button.getAttribute("aria-controls")!)).toBeTruthy();
    const done = screen.getByRole("button", { name: "Done" });
    done.focus();
    fireEvent.keyDown(done, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

  it("offers Android browser-menu steps without a native prompt", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Android 15)");
    renderInstall(<InstallAppButton compact />);
    fireEvent.click(screen.getByRole("button", { name: "Install App" }));
    expect(screen.getByRole("status").textContent).toContain("Add to Home screen");
  });

  it("offers a desktop bookmark fallback in an unsupported browser", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (X11; Linux)");
    renderInstall(<InstallAppButton compact />);
    fireEvent.click(screen.getByRole("button", { name: "Install App" }));
    expect(screen.getByRole("status").textContent).toContain("bookmark this page");
  });

  it("does not render when already running standalone", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    renderInstall(<InstallAppButton compact />);
    expect(screen.queryByRole("button", { name: "Install App" })).toBeNull();
  });

  it("invokes the simulated native prompt only on click and remains available after dismissal", async () => {
    renderInstall(<InstallAppButton compact />);
    const prompt = fakePrompt("dismissed");
    expect(prompt.prompt).not.toHaveBeenCalled();
    expect(prompt.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Install App" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Install App" }).getAttribute("aria-expanded")).toBe("true"));
    expect(screen.getByRole("status").textContent).toContain("bookmark");
    expect(prompt.prompt).toHaveBeenCalledTimes(1);
  });

  it("shares the consumed native prompt across both placements", async () => {
    renderInstall(<><InstallAppButton compact /><InstallAppButton /></>);
    const prompt = fakePrompt("dismissed");
    fireEvent.click(screen.getByRole("button", { name: "Install App" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add to Home Screen" }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Add to Home Screen" }));
    expect(prompt.prompt).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Add to Home Screen" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("suppresses installation controls when provider is disabled", () => {
    render(<InstallAppProvider enabled={false}><InstallAppButton compact /></InstallAppProvider>);
    expect(screen.queryByRole("button", { name: "Install App" })).toBeNull();
    const prompt = fakePrompt("dismissed");
    expect(prompt.defaultPrevented).toBe(false);
  });

  it("retains native acceptance and confirmed appinstalled behavior", async () => {
    renderInstall(<><InstallAppButton compact /><InstallAppButton /></>);
    const prompt = fakePrompt("accepted");
    fireEvent.click(screen.getByRole("button", { name: "Install App" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Install App" })).toBeNull());
    expect(prompt.prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Add to Home Screen" })).toBeNull();
    act(() => { window.dispatchEvent(new Event("appinstalled")); });
    expect(screen.queryByRole("button", { name: "Add to Home Screen" })).toBeNull();
  });
});

describe("coordinated Option A Thursday reminder", () => {
  const now = Date.parse("2026-12-29T18:00:00Z");
  it("retains a native disclosure, green/white label, decorative icon and calendar destinations", () => {
    const { container } = render(<AddToCalendarButton readingDate="2027-01-02" now={now} />);
    const details = container.querySelector("details")!;
    const summary = details.querySelector("summary")!;
    expect(details.open).toBe(false);
    expect(summary.textContent).toBe("Add Thursday reminder to calendar");
    expect(summary.className).toContain("bg-primary"); // P17: navy is the primary action colour
    expect(summary.className).toContain("text-primary-foreground");
    expect(summary.className).toContain("min-h-11");
    expect(summary.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    // jsdom does not validate native keyboard activation; inspect the actual destinations.
    details.open = true;
    const google = details.querySelector<HTMLAnchorElement>(
      "a[href^='https://calendar.google.com/']",
    )!;
    const href = new URL(google.href);
    expect(href.searchParams.get("dates")).toBe("20261231T203000/20261231T204500");
    expect(href.searchParams.get("ctz")).toBe("America/New_York");
    expect(href.searchParams.get("recur")).toBe("RRULE:FREQ=WEEKLY;BYDAY=TH");
    expect(google.target).toBe("_blank");
    expect(google.rel).toContain("noopener");
    const ics = details.querySelector<HTMLAnchorElement>("a[download]")!;
    expect(ics.download).toBe("tftt-weekly-collection.ics");
    expect(decodeURIComponent(ics.href)).toContain("DTSTART;TZID=America/New_York:20261231T203000");
    expect(decodeURIComponent(ics.href)).toContain("RRULE:FREQ=WEEKLY;BYDAY=TH");
    expect(container.querySelector("form")).toBeNull();
    expect(details.textContent).toContain("every Thursday at 8:30 PM Eastern, after the weekly release");
  });

  it("keeps invalid or missing reading dates suppressed", () => {
    const { container } = render(<AddToCalendarButton readingDate={null} now={now} />);
    expect(container.querySelector("details")).toBeNull();
  });
});
