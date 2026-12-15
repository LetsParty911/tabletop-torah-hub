import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const state = vi.hoisted(() => ({
  search: { q: "zzzxq", audience: "Children", year: 5787, parsha: "all" },
  navigate: vi.fn(),
  readings: ["Vayishlach"],
}));

vi.mock("@tanstack/react-router", async () => {
  const { createElement } = await import("react");
  return {
    createFileRoute: () => (options: Record<string, unknown>) => ({
      ...options,
      fullPath: "/archive",
      useLoaderData: () => ({
        years: [], yearOptions: [5787], allParshiyos: state.readings,
        typeOptions: ["Stories"], publicationOptions: ["Sample"],
        audienceCounts: { All: 0, Children: 0, Families: 0, Adults: 0 },
        totalPdfs: 0, totalPages: 1, safePage: 1, archiveTotal: 491,
      }),
      useSearch: () => state.search,
    }),
    stripSearchParams: () => ({}),
    useNavigate: () => state.navigate,
    useRouterState: ({ select }: any) =>
      select({ status: "idle", location: { pathname: "/archive", search: state.search } }),
    Link: ({ children, to, ...props }: any) => createElement("a", { href: to }, children),
  };
});
vi.mock("@/integrations/supabase/archive-all.functions", () => ({ listArchiveAll: vi.fn() }));
vi.mock("@/lib/site-analytics", () => ({ trackSearch: vi.fn() }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn() }));
vi.mock("@/hooks/use-prewarm-downloads", () => ({ usePrewarmDownloads: () => undefined }));
vi.mock("@/components/PdfCoverThumbnail", () => ({ PdfCoverThumbnail: () => null }));
vi.mock("@/components/DownloadAndPrintButtons", () => ({ DownloadAndPrintButtons: () => null }));
vi.mock("@/components/PublicationCardTracker", () => ({ PublicationCardTracker: () => null }));
vi.mock("@/components/PdfContentSearch", () => ({ PdfContentSearch: () => null }));
vi.mock("@/components/SharePublicationButton", () => ({ SharePublicationButton: () => null }));
vi.mock("@/components/BackToTop", () => ({ BackToTop: () => null }));
vi.mock("@/components/SiteFooter", () => ({ SiteFooter: () => null }));

import { Route } from "../routes/archive";
const Archive = (Route as any).component as React.ComponentType;

beforeEach(() => { state.navigate.mockClear(); state.readings = ["Vayishlach"]; state.search.parsha = "all"; });
afterEach(() => cleanup());

describe("archive empty result recovery", () => {
  it("shows the holiday heading only with a usable filter", () => {
    const view = render(<Archive />);
    expect(screen.queryByText("Yamim Noraim")).toBeNull();
    state.readings = ["Vayishlach", "Yom Kippur"];
    view.rerender(<Archive />);
    expect(screen.getByText("Yamim Noraim")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yom Kippur" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Rosh Hashanah" })).toBeNull();
  });

  it("keeps an unavailable URL-selected holiday visible and individually clearable", () => {
    state.search.parsha = "Yom Kippur";
    render(<Archive />);
    const select = screen.getByRole("combobox", { name: "Parshas" }) as HTMLSelectElement;
    expect(select.value).toBe("Yom Kippur");
    expect(screen.getByRole("option", { name: "Yom Kippur (unavailable)" })).toBeTruthy();
    expect(screen.queryByText("Yamim Noraim")).toBeNull();
    fireEvent.change(select, { target: { value: "all" } });
    expect(state.navigate).toHaveBeenCalled();
  });

  it("keeps the query and all audience options available at zero results", () => {
    render(<Archive />);
    expect(screen.getByText("No matches for these filters.")).toBeTruthy();
    expect(screen.getAllByRole("searchbox").every((input) => (input as HTMLInputElement).value === "zzzxq")).toBe(true);
    const children = screen.getByRole("button", { name: "Filter by audience: Children, 0 selections" });
    expect(children.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Filter by audience: Families, 0 selections" })).toBeTruthy();
  });
  it("lets users clear the empty state without leaving the archive", () => {
    render(<Archive />);
    const panel = screen.getByText("No matches for these filters.").closest("section");
    if (!panel) throw new Error("Missing empty state");
    fireEvent.click(within(panel).getByRole("button", { name: "Clear all filters" }));
    expect(state.navigate).toHaveBeenLastCalledWith({ search: {}, resetScroll: false });
  });
});
