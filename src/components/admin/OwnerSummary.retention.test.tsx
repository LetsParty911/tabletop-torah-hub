import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import OwnerSummary from "./OwnerSummary";

const mocks = vi.hoisted(() => ({ retention: vi.fn() }));
vi.mock("@/integrations/supabase/admin-analytics-canonical", () => ({ adminRetentionCohorts: mocks.retention }));
vi.mock("@/components/admin/CountedPdfOpens", () => ({ default: () => null }));
vi.mock("@/components/admin/SevenWeekAudience", () => ({ default: () => null }));
vi.mock("@/components/admin/OpenPdfClicksPanel", () => ({ default: () => null, scrollToOpenPdfPublications: vi.fn() }));
vi.mock("@/components/admin/CampaignLinkBuilder", () => ({ default: () => null }));
vi.mock("@/components/admin/InternalDeviceControl", () => ({ default: () => null }));
vi.mock("@/components/admin/TrafficQualityPanel", () => ({ default: () => null }));

const data = {
  rangeLabel: "Today",
  report: {
    metrics: {},
    confidence: { counts: { high_confidence_human: 0, likely_human: 0, uncertain: 0, suspected_automation: 0, internal_test: 0 }, labels: {}, explanations: {}, markedInternalSessions: 0, internalOrigins: { owner_device: 0, owner_confirmed_qa: 0, qa_automation: 0, preview: 0 }, internalOriginLabels: {} },
    sources: [], utmSources: [], campaigns: [], publications: [],
    geoInsights: { quality: {}, networkTypes: [], providers: [], topCities: [], reviewCities: [] },
    recentStories: [], locations: [],
  },
} as unknown as React.ComponentProps<typeof OwnerSummary>["data"];
const result = {
  eventRowsLoaded: 1200, trafficQuality: { suspected_automation: 0, uncertain: 0, internal_test: 0 },
  cohorts: [], loyalty: { twoPlusWeeks: 2, fourPlusWeeks: 1, visitorsConsidered: 4 },
  lookbackDays: 120, leftCensoredVisitors: 0,
  weeklyReaders: { twoPlusWeeks: 2, threePlusWeeks: 1, observedReaderIds: 4, weeks: [], note: "Test weekly readers" },
};
const props = { data, accessToken: "admin-token-one", openDetail: vi.fn() };
afterEach(() => { cleanup(); mocks.retention.mockReset(); });

describe("on-demand historical retention", () => {
  it("never requests history on mount or routine report updates; both panels share one explicitly requested result", async () => {
    let resolve!: (value: typeof result) => void;
    mocks.retention.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const { rerender } = render(<OwnerSummary {...props} />);
    rerender(<OwnerSummary {...props} data={{ ...data, rangeLabel: "Yesterday" }} />);
    expect(mocks.retention).not.toHaveBeenCalled();
    const buttons = screen.getAllByRole("button", { name: "Load retention report" });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]!);
    expect(mocks.retention).toHaveBeenCalledTimes(1);
    expect(mocks.retention).toHaveBeenCalledWith({ data: { accessToken: props.accessToken } });
    expect(screen.getAllByRole("button", { name: "Loading history…" }).every(b => (b as HTMLButtonElement).disabled)).toBe(true);
    await act(async () => { resolve(result); });
    expect(screen.getByText(/1,200 events loaded before classification/)).toBeTruthy();
    expect(screen.getByText("Test weekly readers")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Refresh retention report" })).toHaveLength(2);
    rerender(<OwnerSummary {...props} />);
    expect(mocks.retention).toHaveBeenCalledTimes(1);
  });
  it("permits retry after failure without automatic requests", async () => {
    mocks.retention.mockRejectedValueOnce(new Error("Temporary error")).mockResolvedValueOnce(result);
    render(<OwnerSummary {...props} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Load retention report" })[1]!);
    await waitFor(() => expect(screen.getAllByRole("alert").some(a => a.textContent === "Temporary error")).toBe(true));
    fireEvent.click(screen.getAllByRole("button", { name: "Load retention report" })[0]!);
    await waitFor(() => expect(screen.getByText("Test weekly readers")).toBeTruthy());
    expect(mocks.retention).toHaveBeenCalledTimes(2);
  });
  it("does not expose an old authorization's pending report after a token change", async () => {
    let resolve!: (value: typeof result) => void;
    mocks.retention.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const { rerender } = render(<OwnerSummary {...props} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Load retention report" })[0]!);
    rerender(<OwnerSummary {...props} accessToken="admin-token-two" />);
    await act(async () => { resolve(result); });
    expect(screen.queryByText("Test weekly readers")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Load retention report" })).toHaveLength(2);
    expect(mocks.retention).toHaveBeenCalledTimes(1);
  });
});
