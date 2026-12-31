import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const pdf = (n: number) => ({
  id: `pdf-${n}`, title: `Edition ${n}`, publisher: null, publication: null, subtitle: null, description: null,
  audience: null, format_type: null, content_type: null, page_count: 2, badge: null, thumb_url: null,
});

const state = vi.hoisted(() => ({
  search: { q: "Vayehi" } as Record<string, unknown>,
  data: {} as Record<string, unknown>,
  navigate: vi.fn(),
}));

const loader = (count: number) => ({
  years: count ? [{ year: 5787, parshiyos: [{ parshaKey: "Vayechi", pdfs: Array.from({ length: count }, (_, i) => pdf(i + 1)) }] }] : [],
  yearOptions: [5787], allParshiyos: ["Vayechi"], typeOptions: [], publicationOptions: [],
  audienceCounts: { All: count, Children: 0, Families: 0, Adults: 0 },
  totalPdfs: count, totalPages: 1, safePage: 1, archiveTotal: 491,
});

vi.mock("@tanstack/react-router", async () => {
  const { createElement } = await import("react");
  return {
    createFileRoute: () => (options: Record<string, unknown>) => ({
      ...options, fullPath: "/archive", useLoaderData: () => state.data, useSearch: () => state.search,
    }),
    stripSearchParams: () => ({}),
    useNavigate: () => state.navigate,
    useRouter: () => ({ invalidate: vi.fn() }),
    useRouterState: ({ select }: any) => select({ status: "idle", location: { pathname: "/archive", search: state.search } }),
    Link: ({ children, to }: any) => createElement("a", { href: to }, children),
  };
});
vi.mock("@/integrations/supabase/archive-all.functions", () => ({ listArchiveAll: vi.fn() }));
vi.mock("@/lib/site-analytics", () => ({ trackSearch: vi.fn() }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn(), trackCtaClick: vi.fn() }));
vi.mock("@/hooks/use-prewarm-downloads", () => ({ usePrewarmDownloads: () => undefined }));
vi.mock("@/components/PdfCoverThumbnail", () => ({ PdfCoverThumbnail: () => null }));
vi.mock("@/components/DownloadAndPrintButtons", () => ({ DownloadAndPrintButtons: () => null }));
vi.mock("@/components/PublicationCardTracker", async () => {
  const { createElement } = await import("react");
  return { PublicationCardTracker: ({ children, className, publication_id }: any) => createElement("article", { className, "data-card": publication_id }, children) };
});
vi.mock("@/components/PdfContentSearch", async () => {
  const { createElement } = await import("react");
  return { PdfContentSearch: () => createElement("section", { "data-testid": "content-search" }) };
});
vi.mock("@/components/SharePublicationButton", () => ({ SharePublicationButton: () => null }));
vi.mock("@/components/BackToTop", () => ({ BackToTop: () => null }));
vi.mock("@/components/SiteFooter", () => ({ SiteFooter: () => null }));

import { Route } from "../routes/archive";
const Archive = (Route as any).component as React.ComponentType;

afterEach(() => { cleanup(); state.navigate.mockClear(); });

describe("archive P22 add-ons", () => {
  it("names the site's spelling when a reader types another one", () => {
    state.search = { q: "Vayehi" };
    state.data = loader(3);
    render(<Archive />);
    expect(screen.getByText(/Showing results for/).textContent).toContain("Vayechi");
  });

  it("offers a close reading name when nothing matched", () => {
    state.search = { q: "Vayechhi" };
    state.data = loader(0);
    render(<Archive />);
    const suggestion = screen.getByRole("button", { name: "Vayechi" });
    expect(suggestion.parentElement?.textContent).toMatch(/Did you mean\s*Vayechi\s*\?/);
    fireEvent.click(suggestion);
    expect(state.navigate).toHaveBeenCalled();
  });

  it("shows the first 20 cards on phones, then the rest on request, with the pilot search after the results", () => {
    state.search = {};
    state.data = loader(25);
    const { container } = render(<Archive />);
    const cards = [...container.querySelectorAll("[data-card]")];
    expect(cards).toHaveLength(25);
    expect(cards.slice(0, 20).every((card) => !card.className.includes("max-sm:hidden"))).toBe(true);
    expect(cards.slice(20).every((card) => card.className.includes("max-sm:hidden"))).toBe(true);
    const results = container.querySelector("#archive-results")!;
    const pilot = screen.getByTestId("content-search");
    expect(results.compareDocumentPosition(pilot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show 5 more on this page" }));
    expect([...container.querySelectorAll("[data-card]")].some((card) => card.className.includes("max-sm:hidden"))).toBe(false);
    expect(screen.queryByRole("button", { name: /more on this page/ })).toBeNull();
  });
});
