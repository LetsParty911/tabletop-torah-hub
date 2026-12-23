import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { buildVideoEngagementReport, type VideoEventRow } from "@/lib/video-engagement";

const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => mocks.load }));
vi.mock("@/lib/video-engagement.functions", () => ({ adminVideoEngagement: {} }));
import VideoEngagementSection from "./VideoEngagementSection";

let n = 0;
const row = (session: string, action: string, extra: Partial<VideoEventRow> = {}): VideoEventRow => ({
  event_id: `e${n++}`, occurred_at: "2026-12-23T12:00:00Z", visitor_id: `browser-${session}`, session_id: session,
  action, placement: "homepage", device_type: "mobile", watched_seconds: null, ...extra,
});
const rows = [
  // one public reader watched it all on a phone
  ...["impression", "click", "start", "progress_25", "progress_50", "progress_75", "complete"].map((a) => row("reader", a, { traffic_class: "public", play_id: "p1" })),
  row("reader", "watch_time", { traffic_class: "public", play_id: "p1", watched_seconds: 90 }),
  // builder test: opened and "started", nothing watched
  row("qa", "click", { traffic_class: "automated_qa", placement: "about", device_type: "desktop" }),
  row("qa", "start", { traffic_class: "automated_qa", placement: "about", device_type: "desktop" }),
  // historical records with no stored class
  row("old-1", "start"), row("old-2", "start"), row("old-2", "complete"),
];
const result = { report: buildVideoEngagementReport(rows), truncated: false, earlierRecords: 0, earlierError: null, evidenceError: null, classificationStored: true };
const card = (label: string) => screen.getAllByText(label).find((el) => el.tagName === "DIV")?.parentElement?.textContent ?? "";
afterEach(() => { cleanup(); mocks.load.mockReset(); });

describe("Introductory Video Analytics section", () => {
  it("shows public readers by default and keeps test and legacy activity out of their figures", async () => {
    mocks.load.mockResolvedValue(result);
    render(<VideoEngagementSection accessToken="admin-token-one" />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Introductory Video Analytics" })).toBeTruthy());
    await waitFor(() => expect(screen.getByRole("button", { name: "Public readers" }).getAttribute("aria-pressed")).toBe("true"));
    expect(card("Sessions that played")).toContain("1");
    expect(card("Completion rate (watched 100%)")).toContain("100%");
    expect(card("Average time watched")).toContain("1m 30s");

    const classes = within(screen.getByTestId("video-traffic-classes"));
    expect(classes.getByText("Unknown / Legacy").closest("tr")?.textContent).toBe("Unknown / Legacy223");
    expect(classes.getByText("Builder QA and automated checks").closest("tr")?.textContent).toBe("Builder QA and automated checks112");

    fireEvent.click(screen.getByRole("button", { name: "Unknown / Legacy" }));
    expect(card("Sessions that played")).toContain("2");
    expect(card("Completion rate (watched 100%)")).toContain("50%");
    fireEvent.click(screen.getByRole("button", { name: "All records" }));
    expect(card("Sessions that played")).toContain("4");
    expect(screen.getByText("About page")).toBeTruthy();
  });

  it("reloads for a new date range and never loads without an admin session", async () => {
    mocks.load.mockResolvedValue(result);
    const { rerender } = render(<VideoEngagementSection accessToken={null} />);
    expect(mocks.load).not.toHaveBeenCalled();
    rerender(<VideoEngagementSection accessToken="admin-token-one" />);
    await waitFor(() => expect(mocks.load).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Last 7 days" }));
    await waitFor(() => expect(mocks.load).toHaveBeenCalledTimes(2));
    const [first, second] = mocks.load.mock.calls.map((c) => (c[0] as { data: { start: string; end: string; accessToken: string } }).data);
    expect(second?.accessToken).toBe("admin-token-one");
    expect(Date.parse(second?.end ?? "") - Date.parse(second?.start ?? "")).toBeLessThan(Date.parse(first?.end ?? "") - Date.parse(first?.start ?? ""));
  });
});
