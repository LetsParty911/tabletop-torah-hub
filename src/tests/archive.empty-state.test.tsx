import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const state = vi.hoisted(() => ({
  search: { q: "zzzxq", audience: "Children", year: 5787 },
  navigate: vi.fn(),
  paginated: false,
}));

vi.mock("@tanstack/react-router", async () => {
  const { createElement } = await import("react");
  return {
    createFileRoute: () => (options: Record<string, unknown>) => ({
      ...options,
      fullPath: "/archive",
      useLoaderData: () => ({
        years: state.paginated ? [{ year: 5787, parshiyos: [{ parshaKey: "Vayishlach", pdfs: [{ id: "test-pdf", title: "Sample issue" }] }] }] : [], yearOptions: [5787], allParshiyos: ["Vayishlach"],
        typeOptions: ["Stories"], publicationOptions: ["Sample"],
        audienceCounts: { All: 0, Children: 0, Families: 0, Adults: 0 },
        totalPdfs: state.paginated ? 49 : 0, totalPages: state.paginated ? 2 : 1, safePage: 1, archiveTotal: 491,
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
vi.mock("@/components/SharePublicationButton", () => ({ SharePublicationButton: () => null }));
vi.mock("@/components/BackToTop", () => ({ BackToTop: () => null }));
vi.mock("@/components/SiteFooter", () => ({ SiteFooter: () => null }));

import { Route } from "../routes/archive";
const Archive = (Route as any).component as React.ComponentType;

beforeEach(() => { state.navigate.mockClear(); state.paginated = false; });
afterEach(() => cleanup());

describe("archive empty result recovery", () => {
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

it("provides equivalent pagination above and below a multi-page archive", () => {
  state.paginated = true;
  render(<Archive />);
  for (const position of ["top", "bottom"]) {
    const nav = screen.getByRole("navigation", { name: `Archive pages (${position})` });
    expect(within(nav).getByText(/Page 1 of 2/)).toBeTruthy();
    expect(within(nav).getByRole("combobox", { name: `Go to archive page (${position})` })).toBeTruthy();
    fireEvent.click(within(nav).getByRole("button", { name: /Next/ }));
    const next = state.navigate.mock.lastCall?.[0];
    expect(next.search({ q: "zzzxq", audience: "Children", year: 5787 })).toMatchObject({ page: 2, q: "zzzxq", audience: "Children" });
  }
});
