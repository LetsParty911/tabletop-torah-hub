import React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { WeeklyEngagementReminder } from "./WeeklyEngagementReminder";
import { PACKET_READY_EVENT, WEEKLY_REMINDER_DISMISSED_KEY, WEEKLY_REMINDER_SHOWN_KEY, WEEKLY_SUBSCRIBER_KNOWN_KEY } from "@/lib/weekly-reminder";

const ID = "16c4aa36-b60c-4801-9edb-49eece0cfcb0";

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(cleanup);

function renderWithPdf() {
  render(
    <>
      <a href={`/view/${ID}/pdf`}>Open PDF</a>
      <WeeklyEngagementReminder weekKey="vayeishev-5787" readingDate="2026-12-05" />
    </>,
  );
}

describe("weekly engagement reminder", () => {
  it("stays hidden before positive engagement", () => {
    renderWithPdf();
    expect(screen.queryByRole("complementary", { name: "Weekly Torah reminder" })).toBeNull();
  });

  it("appears after one deliberate PDF click and stays suppressed that week", () => {
    renderWithPdf();
    const pdf = screen.getByRole("link", { name: "Open PDF" });
    pdf.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(pdf);
    expect(screen.getByRole("complementary", { name: "Weekly Torah reminder" })).toBeTruthy();
    expect(window.localStorage.getItem(WEEKLY_REMINDER_SHOWN_KEY)).toBe("vayeishev-5787");
    cleanup();
    renderWithPdf();
    expect(screen.queryByRole("complementary", { name: "Weekly Torah reminder" })).toBeNull();
  });

  it("does not appear for ordinary navigation", () => {
    render(
      <>
        <a href="/archive">Archive</a>
        <WeeklyEngagementReminder weekKey="vayeishev-5787" readingDate="2026-12-05" />
      </>,
    );
    const archive = screen.getByRole("link", { name: "Archive" });
    archive.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(archive);
    expect(screen.queryByRole("complementary", { name: "Weekly Torah reminder" })).toBeNull();
  });

  it("links to the one existing signup and offers a downloadable calendar without subscribing", () => {
    window.localStorage.clear();
    renderWithPdf();
    const pdf = screen.getByRole("link", { name: "Open PDF" });
    pdf.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(pdf);
    expect(screen.getByRole("link", { name: "Email me weekly" }).getAttribute("href")).toBe(
      "#weekly-email-signup",
    );
    const calendar = screen.getByRole("link", { name: "Add a Thursday 8:30 PM reminder" });
    expect(calendar.getAttribute("download")).toBe("tftt-weekly-collection.ics");
    expect(decodeURIComponent(calendar.getAttribute("href") ?? "")).toContain("BEGIN:VCALENDAR");
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("respects a confirmed subscriber marker and supports accessible dismissal", () => {
    window.localStorage.setItem(WEEKLY_SUBSCRIBER_KNOWN_KEY, "confirmed");
    renderWithPdf();
    const subscribedPdf = screen.getByRole("link", { name: "Open PDF" });
    subscribedPdf.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(subscribedPdf);
    expect(screen.queryByRole("complementary", { name: "Weekly Torah reminder" })).toBeNull();
    cleanup();
    window.localStorage.clear();
    renderWithPdf();
    const pdf = screen.getByRole("link", { name: "Open PDF" });
    pdf.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(pdf);
    const dismiss = screen.getByRole("button", { name: "Dismiss weekly reminder" });
    expect(dismiss.className).toContain("h-11");
    expect(dismiss.className).toContain("w-11");
    fireEvent.click(dismiss);
    expect(screen.queryByRole("complementary", { name: "Weekly Torah reminder" })).toBeNull();
  });

  it("says when the collection comes out and when the reminder rings", () => {
    renderWithPdf();
    const pdf = screen.getByRole("link", { name: "Open PDF" });
    pdf.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(pdf);
    const card = screen.getByRole("complementary", { name: "Weekly Torah reminder" });
    expect(card.textContent).toContain("Get this every week");
    expect(card.textContent).toContain("every Thursday at 8 PM Eastern. We'll remind you at 8:30 PM");
  });

  it("appears when a print copy is ready and after printing, once a week", () => {
    renderWithPdf();
    fireEvent(window, new Event(PACKET_READY_EVENT));
    expect(screen.getByRole("complementary", { name: "Weekly Torah reminder" })).toBeTruthy();
    cleanup();
    window.localStorage.clear();
    renderWithPdf();
    fireEvent(window, new Event("afterprint"));
    expect(screen.getByRole("complementary", { name: "Weekly Torah reminder" })).toBeTruthy();
    cleanup();
    renderWithPdf();
    fireEvent(window, new Event("afterprint"));
    expect(screen.queryByRole("complementary", { name: "Weekly Torah reminder" })).toBeNull();
  });

  it("stays hidden for four weeks after ×", () => {
    renderWithPdf();
    fireEvent(window, new Event(PACKET_READY_EVENT));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss weekly reminder" }));
    const until = Number(window.localStorage.getItem(WEEKLY_REMINDER_DISMISSED_KEY));
    expect(until - Date.now()).toBeGreaterThan(27 * 24 * 60 * 60 * 1000);
    cleanup();
    window.localStorage.removeItem("tftt:weekly-reminder-shown:v1");
    render(<WeeklyEngagementReminder weekKey="vaeira-5787" readingDate="2027-01-09" />);
    fireEvent(window, new Event(PACKET_READY_EVENT));
    expect(screen.queryByRole("complementary", { name: "Weekly Torah reminder" })).toBeNull();
  });
});
