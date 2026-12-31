import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/install-calendar-analytics", () => ({
  adminInstallCalendarAnalytics: vi.fn(),
}));
import { InstallCalendarView } from "./InstallCalendarPanel";
import { buildInstallCalendarReport } from "@/lib/install-calendar-report";

afterEach(cleanup);
const NOW = Date.parse("2026-12-31T16:00:00Z");

describe("P23 install and calendar admin view", () => {
  it("shows the tracking start dates and never claims a save or an install", () => {
    const onRange = vi.fn();
    render(
      <InstallCalendarView
        report={buildInstallCalendarReport([], [], NOW)}
        rangeKey="week"
        onRange={onRange}
      />,
    );
    expect(screen.getByText(/Google Calendar taps: since Dec 25, 12:43 PM ET/)).toBeTruthy();
    expect(
      screen.getByText(/Install App taps and steps: starts when this update goes live/),
    ).toBeTruthy();
    expect(screen.getByText(/accepted is not proof of installed/)).toBeTruthy();
    expect(screen.getByText(/cannot see whether the event was saved/)).toBeTruthy();
    expect(screen.getByText(/Showing Dec 27, 12:00 AM ET/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Last week" }));
    expect(onRange).toHaveBeenCalledWith("previousWeek");
    for (const label of ["Today", "Yesterday", "This week", "Last week", "All time"])
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
  });
});
