import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const state = vi.hoisted(() => ({
  search: { q: "zzzxq", audience: "Children", year: 5787 } as Record<string, unknown>,
  navigate: vi.fn(),
  multiPage: false,
}));

vi.mock("@tanstack/react-router", async () => {
  const { createElement } = await import("react");
  return {
    createFileRoute: () => (options: Record<string, unknown>) => ({
      ...options,
      fullPath: "/archive",
      useLoaderData: () => ({
        years: state.multiPage ? [{ year: 5787, parshiyos: [] }] : [], yearOptions: [5787], allParshiyos: ["Vayishlach", "Vayeishev"],
        typeOptions: ["Stories"], publicationOptions: ["Sample"],
        audienceCounts: { All: 0, Children: 0, Families: 0, Adults: 0 },
        totalPdfs: state.multiPage ? 513 : 0, totalPages: state.multiPage ? 11 : 1, safePage: 1, archiveTotal: 513,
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

beforeEach(() => {
  state.navigate.mockClear();
  state.search = { q: "zzzxq", audience: "Children", year: 5787 };
  state.multiPage = false;
});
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

describe("Pally archive usability", () => {
  it("shows and removes individual collapsed filters without clearing other selections", () => {
    state.search = { year: 5787, parsha: "Vayeishev", audience: "Families", page: 3 };
    render(<Archive />);
    expect(screen.getByRole("button", { name: "Show Filters" }).getAttribute("aria-expanded")).toBe("false");
    const chips = screen.getByRole("list", { name: "Selected archive filters" });
    expect(within(chips).getByRole("button", { name: "Remove filter: Year: 5787" })).toBeTruthy();
    expect(within(chips).getByRole("button", { name: /Remove filter: Vayeishev/i })).toBeTruthy();
    fireEvent.click(within(chips).getByRole("button", { name: "Remove filter: Families" }));
    const nav = state.navigate.mock.calls.at(-1)?.[0];
    expect(nav.search(state.search)).toEqual({ year: 5787, parsha: "Vayeishev" });
    fireEvent.click(screen.getByRole("button", { name: "Show Filters" }));
    expect(screen.queryByRole("list", { name: "Selected archive filters" })).toBeNull();
  });

  it("uses full-opacity foreground placeholders in both search inputs", () => {
    render(<Archive />);
    for (const input of screen.getAllByRole("searchbox")) {
      expect(input.className).toContain("placeholder:text-foreground");
      expect(input.className).toContain("placeholder:opacity-100");
    }
  });

  it("provides page selection above and below results while retaining filters", () => {
    state.multiPage = true;
    state.search = { year: 5787 };
    render(<Archive />);
    const top = screen.getByRole("navigation", { name: "Archive pages (top)" });
    const bottom = screen.getByRole("navigation", { name: "Archive pages", exact: true });
    expect(top.compareDocumentPosition(bottom) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(within(top).getByRole("combobox", { name: "Go to archive page (top)" }), { target: { value: "4" } });
    const nav = state.navigate.mock.calls.at(-1)?.[0];
    expect(nav.search(state.search)).toEqual({ year: 5787, page: 4 });
  });
});
