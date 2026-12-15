import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

// Real homepage component, with only the data and nested services replaced.
// No network calls, real subscriber email, database credentials, or maintenance bypass.
const state = vi.hoisted(() => ({
  loader: null as any,
  invalidate: vi.fn(async () => {}),
  countdown: vi.fn(),
}));

vi.mock("@tanstack/react-router", async () => {
  const { createElement } = await import("react");
  // The real router instance is stable across renders. A fresh mock object
  // restarts effects on each state update and creates an artificial polling loop.
  const router = { invalidate: state.invalidate };
  return {
    createFileRoute: () => (options: Record<string, unknown>) => ({
      ...options,
      useLoaderData: () => state.loader,
    }),
    useRouter: () => router,
    useRouterState: ({ select }: any) => select({ location: { href: "/", hash: "" } }),
    Link: ({ to, params, children, ...props }: any) =>
      createElement(
        "a",
        {
          ...props,
          href: String(to).replace("$id", params?.id ?? "").replace("$slug", params?.slug ?? ""),
        },
        children,
      ),
  };
});

vi.mock("@/integrations/supabase/api.functions", () => ({
  listOriginalEditions: vi.fn(async () => ({ groups: [], activeSeriesIds: [], promotionCovers: [] })),
  getParshaOverride: vi.fn(async () => ({ override: null, isActive: false })),
  getActiveSubscriberCount: vi.fn(async () => ({ count: 0 })),
  getAnnouncementBanner: vi.fn(async () => ({ enabled: false })),
  getThursdayProgress: vi.fn(async () => ({ fillStep: null })),
  listHomepageWeek: vi.fn(async () => ({
    resources: state.loader.resources,
    missingPublications: state.loader.missingPublications ?? [],
    isFallback: state.loader.isFallback,
    fallbackParshaKey: state.loader.fallbackParshaKey,
  })),
}));
vi.mock("@/lib/hebcal", () => ({
  resolveHebcalParsha: vi.fn(async () => ({ parshaKey: state.loader.parshaKey })),
  resolveReadingForDate: vi.fn(async () => null),
  nextParshaAfter: vi.fn(() => null),
  isPastReading: vi.fn(() => false),
}));

vi.mock("@/components/AnnouncementBanner", () => ({ AnnouncementBanner: () => null }));
vi.mock("@/components/UpdateCountdown", () => ({ UpdateCountdown: (props: unknown) => { state.countdown(props); return <div>Release countdown</div>; } }));
vi.mock("@/components/ThursdayProgressMeter", () => ({ ThursdayProgressMeter: () => null }));
vi.mock("@/components/DownloadAndPrintButtons", () => ({
  DownloadAndPrintButtons: ({ href }: { href: string }) => <a href={href}>Open PDF</a>,
}));
// Keep real card click handling in the smoke tests; only passive impressions
// are disabled, so a details click can be distinguished from a PDF action.
vi.mock("@/hooks/use-publication-impression", async () => {
  const { useRef } = await import("react");
  return { usePublicationImpression: () => useRef(null) };
});
vi.mock("@/components/SharePublicationButton", () => ({ SharePublicationButton: () => null }));
vi.mock("@/components/TableChooser", () => ({ TableChooser: () => <div data-testid="table-chooser" /> }));
vi.mock("@/components/MobileCollectionControlsBar", () => ({ MobileCollectionControlsBar: () => null }));
vi.mock("@/components/WeeklyEmailSignup", () => ({
  WeeklyEmailSignup: () => <form aria-label="Weekly Torah signup — homepage"><input aria-label="Email address" /></form>,
}));
vi.mock("@/components/WeeklyEngagementReminder", () => ({ WeeklyEngagementReminder: () => null }));
vi.mock("@/components/SiteFooter", () => ({ SiteFooter: () => null }));
vi.mock("@/components/BackToTop", () => ({ BackToTop: () => null }));
vi.mock("@/components/FeaturedAudioBookCard", () => ({
  FeaturedAudioBookCard: ({ book }: { book: { title: string } }) => <section aria-label="Featured Parsha Audio Book">{book.title}</section>,
}));
vi.mock("@/hooks/use-prewarm-downloads", () => ({ usePrewarmDownloads: () => undefined }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn(), getSessionId: vi.fn(() => null) }));

import { Route } from "../routes/index";
import { Route as BriefRoute } from "../routes/brief-insights";
import { listHomepageWeek } from "@/integrations/supabase/api.functions";
import { TFTT_ORIGINAL_SERIES } from "@/lib/tftt-originals";
import { ORIGINAL_PROMOTION_SERIES } from "@/lib/originals-promotion";
import { trackFp } from "@/lib/first-party-analytics";
import { FAVORITE_SERIES_STORAGE_KEY, currentDiscussionQuestion, followingShabbosDate, isOneOrTwoPages, parseFavoriteSeries } from "@/lib/weekly-reader-tools";

const example = (index: number, parshaKey: string) => ({
  id: `example-${index}`,
  parsha_key: parshaKey,
  title: `Sample Torah Sheet ${index}`,
  publisher: "Sample publisher",
  subtitle: "A short sample",
  url: `https://example.test/sample-${index}.pdf`,
  summary_quick: null,
  content_type: "Stories",
  summary_audio_path: null,
  primary_category: null,
  publication: "Sample series",
  publication_id: null,
  tags: [],
  description: null,
  audience: index % 2 ? "Children" : "Families",
  format_type: "Stories",
  page_count: index,
  badge: null,
  featured_slot: null,
});

function setHomepage(isFallback: boolean) {
  const selectedParsha = isFallback ? "Noach" : "Lech-Lecha";
  state.loader = {
    label: "Parshas Lech-Lecha",
    parshaKey: "Lech-Lecha",
    resources: [1, 2, 3, 4].map((n) => example(n, selectedParsha)),
    missingPublications: [],
    isFallback,
    fallbackParshaLabel: isFallback ? "Parshas Noach" : null,
    fallbackParshaKey: isFallback ? "Noach" : null,
    subscriberCount: null,
    readingDate: "2026-10-24",
    upcomingAfterYomTovKey: null,
    announcement: { enabled: false, text: null, linkUrl: null, linkLabel: null },
    progressFillStep: 100,
    progressEta: "2026-10-15T20:00:00-04:00",
  };
}

const Homepage = (Route as any).component as React.ComponentType;

beforeEach(() => {
  window.localStorage.removeItem(FAVORITE_SERIES_STORAGE_KEY);
  state.invalidate.mockClear();
  // A failed polling test must not leak its queued response into another test.
  vi.mocked(listHomepageWeek).mockReset().mockImplementation(async () => ({
    resources: state.loader.resources,
    missingPublications: state.loader.missingPublications ?? [],
    isFallback: state.loader.isFallback,
    fallbackParshaKey: state.loader.fallbackParshaKey,
  }));
});
afterEach(() => cleanup());

describe("homepage publication and discovery smoke test with isolated data", () => {
  it("keeps Noach PDFs available while countdown represents unpublished Lech-Lecha", () => {
    setHomepage(true);
    render(<Homepage />);
    expect(state.countdown).toHaveBeenLastCalledWith(expect.objectContaining({ contentLive: false, availableCount: 0, liveParshaLabel: "Parshas Lech-Lecha", readingDate: "2026-10-24", collectionComplete: false }));
    expect(screen.getByText("Release countdown")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Parshas Lech-Lecha — Weekly Divrei Torah" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Latest Available Collection — Parshas Noach" })).toBeTruthy();
    expect(screen.getByText(/These 4 selections are from Parshas Noach, not Parshas Lech-Lecha/)).toBeTruthy();
    expect(screen.getByText(/This week's Divrei Torah are being prepared/)).toBeTruthy();
    expect(screen.getByText("This Week's Parsha")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Choose Your Shabbos Bundle" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Get notification/i })).toBeNull();
    expect(screen.getAllByRole("form", { name: /Weekly Torah signup/i })).toHaveLength(1);

    const share = screen.getByRole("link", { name: "Share on WhatsApp" });
    const message = new URL(share.getAttribute("href") ?? "").searchParams.get("text") ?? "";
    expect(message).toContain("utm_campaign=weekly-share");
    expect(message).not.toContain("Parshas Lech-Lecha");
  });

  it("lists this week's PDFs exactly once, originals included, with a compact link to the originals page", () => {
    setHomepage(false);
    state.loader.resources = [
      ...TFTT_ORIGINAL_SERIES.map((series, index) => ({
        ...example(index + 1, "Lech-Lecha"),
        title: series.title,
        publication_id: series.id,
      })),
      { ...example(5, "Lech-Lecha"), featured_slot: "children" },
      { ...example(6, "Lech-Lecha"), featured_slot: "family" },
    ];
    render(<Homepage />);
    const openHrefs = screen.getAllByRole("link", { name: "Open PDF" }).map((link) => link.getAttribute("href"));
    expect(openHrefs).toHaveLength(6);
    expect(new Set(openHrefs).size).toBe(6);
    for (const series of TFTT_ORIGINAL_SERIES) {
      expect(screen.getAllByRole("link", { name: series.title })).toHaveLength(1);
    }
    expect(document.querySelectorAll("#this-weeks-collection")).toHaveLength(1);
    expect(screen.queryByText(/Also Available This Week/)).toBeNull();
    expect(screen.queryByText(/Recommended Picks/)).toBeNull();
    const promotion = screen.getByRole("region", { name: "Our Original Series" });
    expect(screen.queryByRole("region", { name: "Choose Your Shabbos Bundle" })).toBeNull();
    expect(within(promotion).queryByRole("heading")).toBeNull();
    expect(document.querySelectorAll("#our-originals")).toHaveLength(1);
    const collection = document.getElementById("this-weeks-collection");
    if (!collection) throw new Error("Missing weekly collection");
    expect(collection.compareDocumentPosition(promotion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(collection.compareDocumentPosition(screen.getByRole("form", { name: /Weekly Torah signup/i })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const reminder = screen.getByRole("link", { name: "Get Weekly Reminders" });
    expect(reminder.getAttribute("href")).toBe("#homepage-weekly-reminders");
    expect(reminder.classList.contains("min-h-11")).toBe(true);
    expect(reminder.classList.contains("rounded-full")).toBe(true);
    expect(screen.getAllByRole("link", { name: "Get Weekly Reminders" })).toHaveLength(1);
    const browse = screen.getByRole("button", { name: "Browse This Week's Printables" });
    expect(browse.compareDocumentPosition(reminder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(reminder.compareDocumentPosition(collection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.getElementById("homepage-weekly-reminders")?.contains(screen.getByRole("form", { name: /Weekly Torah signup/i }))).toBe(true);
    expect(screen.getByText("Never miss a new weekly collection.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Our Seven Original Series" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Our Original Publications" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "More Divrei Torah for Your Table" })).toBeTruthy();
    expect(screen.queryByText("Introducing Three New Weekly Series")).toBeNull();
    expect(screen.getByRole("link", { name: "Explore Our Original Series" }).getAttribute("href")).toBe("/originals");
  });

  it("does not render bundle or promotional artwork when no original issues are available", () => {
    setHomepage(false);
    state.loader.resources = [example(1, "Lech-Lecha")];
    render(<Homepage />);
    expect(screen.queryByRole("region", { name: "Choose Your Shabbos Bundle" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Our Original Series" })).toBeNull();
    expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(1);
  });

  it("uses each actual issue cover for all nine original weekly listings", () => {
    setHomepage(false);
    state.loader.resources = [
      ...ORIGINAL_PROMOTION_SERIES.map((series, index) => ({
        ...example(index + 1, "Lech-Lecha"),
        title: series.title,
        publication_id: series.publicationId,
        thumb_url: `/weekly-issue-${index}.png`,
        publisher: "Torah For The Table",
      })),
      { ...example(101, "Lech-Lecha"), thumb_url: "/external.png", publisher: "External Publisher" },
    ];
    render(<Homepage />);
    const weekly = within(document.getElementById("this-weeks-collection")!);
    for (const [index, series] of ORIGINAL_PROMOTION_SERIES.entries()) {
      const image = weekly.getByRole("img", { name: `Cover for ${series.title} for Lech-Lecha` });
      expect(image.getAttribute("src")).toBe(`/weekly-issue-${index}.png`);
      expect(image.getAttribute("height")).toBe("145");
      expect(image.getAttribute("loading")).toBe("eager");
    }
    const external = weekly.getByRole("img", { name: /Cover for Sample Torah Sheet 101/ });
    expect(external.getAttribute("src")).toBe("/external.png");
    expect(external.getAttribute("loading")).toBe("lazy");
    expect(weekly.queryByText("By Torah For The Table")).toBeNull();
    expect(weekly.getByText("By External Publisher")).toBeTruthy();
    expect(ORIGINAL_PROMOTION_SERIES).toHaveLength(9);
    const finalOriginal = weekly.getByRole("heading", { name: "In the Margins" }).closest("article");
    // Nine cards center the final original on the two-column grid.
    expect(finalOriginal?.className).toContain("sm:justify-self-center");
    const titles = within(weekly.getByRole("heading", { name: "Our Original Publications" }).parentElement!).getAllByRole("heading", { level: 4 }).map(h => h.textContent?.trim());
    expect(titles.slice(0, 4)).toEqual(["The Illustrated Parsha", "Parsha Questions & Answers", "Parsha Puzzles", "Stories for the Shabbos Table"]);
    expect(screen.queryByRole("region", { name: "Choose Your Shabbos Bundle" })).toBeNull();
  });

  it("uses issue-specific original copy and one cover frame without rewriting third-party descriptions", () => {
    setHomepage(false);
    state.loader.resources = [
      ...ORIGINAL_PROMOTION_SERIES.map((series, index) => ({
        ...example(index + 1, "Lech-Lecha"),
        title: series.title,
        publication_id: series.publicationId,
        summary_quick: "Long edition-specific description.",
        thumb_url: `/original-issue-${index}.png`,
      })),
      { ...example(101, "Lech-Lecha"), thumb_url: "/external.png", summary_quick: "Publisher's own description remains unchanged." },
      { ...example(102, "Lech-Lecha"), summary_quick: "  ", subtitle: "Publisher subtitle." },
    ];
    render(<Homepage />);
    const weekly = within(document.getElementById("this-weeks-collection")!);
    const originalCover = weekly.getByRole("img", { name: /Cover for Parsha Pearls from the Ramban/ });
    const externalCover = weekly.getByRole("img", { name: /Cover for Sample Torah Sheet 101/ });
    for (const cover of [originalCover, externalCover]) {
      expect(cover.className).toContain("h-[124px] w-24");
      expect(cover.className).toContain("object-contain");
    }
    expect(weekly.getAllByText("Long edition-specific description.")).toHaveLength(9);
    expect(weekly.getByText("Publisher's own description remains unchanged.")).toBeTruthy();
    expect(weekly.getByText("Publisher subtitle.")).toBeTruthy();
    expect(weekly.getAllByRole("link", { name: "Open PDF" })).toHaveLength(11);
  });

  it("opens a weekly PDF without displaying an audiobook promotion", () => {
    setHomepage(false);
    state.loader.featuredAudioBook = { id: "book-1", title: "Sample Parsha Audio Book" };
    render(<Homepage />);
    const firstOpen = screen.getAllByRole("link", { name: "Open PDF" })[0];
    expect(firstOpen.getAttribute("href")).toBe("/view/example-1/pdf");
    expect(document.getElementById("this-weeks-collection")!.contains(firstOpen)).toBe(true);
    expect(screen.queryByRole("region", { name: "Featured Parsha Audio Book" })).toBeNull();
    expect(screen.queryByText("Sample Parsha Audio Book")).toBeNull();
  });

  it("opens PDFs from the primary action and details from the cover or title without a redundant button", () => {
    setHomepage(false);
    state.loader.resources[0].thumb_url = "/example-cover.png";
    render(<Homepage />);
    const collection = within(document.getElementById("this-weeks-collection")!);
    const openLinks = collection.getAllByRole("link", { name: "Open PDF" });
    const detailLink = collection.getByRole("link", { name: "Sample Torah Sheet 1" });
    const coverLink = collection.getByRole("link", { name: "View publication: Sample Torah Sheet 1" });
    expect(openLinks).toHaveLength(4);
    expect(collection.queryByText("View Details")).toBeNull();
    expect(openLinks[0]!.getAttribute("href")).toBe("/view/example-1/pdf");
    expect(detailLink.getAttribute("href")).toBe("/view/example-1");
    expect(coverLink.getAttribute("href")).toBe("/view/example-1");
    vi.mocked(trackFp).mockClear();
    coverLink.addEventListener("click", event => event.preventDefault());
    fireEvent.click(coverLink);
    const detailClicks = vi.mocked(trackFp).mock.calls.filter(call => call[0] === "publication_click");
    expect(detailClicks).toHaveLength(1);
    expect(detailClicks[0]?.[1]).toMatchObject({ publication_id: "example-1" });
    expect(detailClicks[0]?.[1]?.metadata?.action).not.toBe("open_pdf");
  });

  it("shows one current Brief Insights notice until a published item exists", () => {
    const BriefPage = (BriefRoute as any).component as React.ComponentType;
    state.loader = { label: "Parshas Vayigash", parshaKey: "Vayigash", current: [], publishedPdfs: [] };
    const view = render(<BriefPage />);
    expect(screen.getByText("Brief Insights for Parshas Vayigash will appear here when published.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /This Week/ })).toBeNull();
    state.loader.publishedPdfs = [{ ...example(1, "Vayigash"), title: "Test insight" }];
    view.rerender(<BriefPage />);
    expect(screen.queryByText(/will appear here when published/)).toBeNull();
    expect(screen.getByRole("link", { name: "Test insight" })).toBeTruthy();
  });

  it("shows every PDF and one stable collection anchor for small weekly releases", () => {
    setHomepage(false);
    state.loader.resources = [1, 2].map((n) => example(n, "Lech-Lecha"));
    render(<Homepage />);
    expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(2);
    expect(document.querySelectorAll("#this-weeks-collection")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /See all 2 selections/ })).toBeNull();
    expect(screen.queryByTestId("table-chooser")).toBeNull();
    expect(screen.getByRole("link", { name: "Share on WhatsApp" })).toBeTruthy();
  });

  it("shows every selection of a larger collection once, with no extra expand step", () => {
    setHomepage(false);
    state.loader.resources = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => example(n, "Lech-Lecha"));
    render(<Homepage />);
    expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(8);
    expect(screen.queryByRole("button", { name: /View all 8/ })).toBeNull();
  });

  it("uses one compact mobile filter surface and filters actual published selections", () => {
    setHomepage(false);
    state.loader.resources = [1, 2, 3, 4, 5, 6].map((n) => example(n, "Lech-Lecha"));
    state.loader.resources[4] = { ...state.loader.resources[4], audience: "Adults" };
    state.loader.resources[5] = { ...state.loader.resources[5], format_type: "Short Vorts", content_type: "Brief Insights" };
    render(<Homepage />);
    const filters = document.getElementById("filters")!;
    const quick = within(screen.getByRole("group", { name: "Quick filters" }));
    expect(quick.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
    expect(quick.getByRole("button", { name: "Children" })).toBeTruthy();
    expect(quick.getByRole("button", { name: "Families" })).toBeTruthy();
    expect(quick.getByRole("button", { name: "Deeper Learning" })).toBeTruthy();
    for (const name of ["Children", "Families", "Deeper Learning", "All"]) {
      const button = quick.getByRole("button", { name });
      const advertised = Number(button.textContent?.match(/\((\d+)\)/)?.[1]);
      fireEvent.click(button);
      expect(within(document.getElementById("weekly-publication-list")!).getAllByRole("link", { name: "Open PDF" })).toHaveLength(advertised);
    }
    const reading = within(screen.getByRole("group", { name: "Quick content and reading choices" }));
    expect(quick.queryByRole("button", { name: "Brief Insights" })).toBeNull();
    expect(screen.getByText(/Some selections suit more than one audience/)).toBeTruthy();
    expect(reading.getByRole("button", { name: "Brief Insights" })).toBeTruthy();
    const firstRow = quick.getByRole("button", { name: "All" }).parentElement!;
    const secondRow = quick.getByRole("button", { name: "Deeper Learning" }).parentElement!;
    expect(firstRow.className).toContain("grid-cols-3");
    expect(secondRow.className).toContain("grid-cols-1");
    expect(within(firstRow).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["All", "Children", "Families"]);
    expect(quick.getByRole("button", { name: "All" }).textContent).toContain("(6)");
    expect(reading.getByRole("button", { name: "Brief Insights" }).textContent).toContain("(1)");
    expect(within(secondRow).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["Deeper Learning"]);
    fireEvent.click(quick.getByRole("button", { name: "Children" }));
    expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(2);
    fireEvent.click(reading.getByRole("button", { name: "Brief Insights" }));
    expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(1);
    fireEvent.click(quick.getByRole("button", { name: "All" }));
    expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(6);
    expect(within(filters).getByRole("button", { name: "More filters" })).toBeTruthy();
    expect(filters.className).not.toContain("sticky");
    expect(document.querySelectorAll("#filters")).toHaveLength(1);
    expect(document.querySelectorAll("#weekly-filter-options")).toHaveLength(1);
    expect(screen.queryByText("Divrei Torah in Hebrew — Coming Soon")).toBeNull();
    expect(screen.queryByRole("link", { name: /Browse all available Divrei Torah/i })).toBeNull();
  });

  it("does not leave empty mobile filter columns when categories are unavailable", () => {
    setHomepage(false);
    state.loader.resources = [1, 2, 3, 4, 5, 6].map((n) => ({ ...example(n, "Lech-Lecha"), audience: "Children" }));
    render(<Homepage />);
    const quick = within(screen.getByRole("group", { name: "Quick filters" }));
    expect(quick.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["All", "Children"]);
    expect(quick.getByRole("button", { name: "Children" }).textContent).toContain("(6)");
    expect(quick.getByRole("button", { name: "All" }).parentElement!.className).toContain("grid-cols-2");
  });

  it("reveals the complete PDF selection on explicit request", () => {
    setHomepage(true);
    render(<Homepage />);
    expect(screen.queryByRole("link", { name: "Subscribe for the weekly email" })).toBeNull();
    expect(screen.queryByTestId("table-chooser")).toBeNull();
    expect(screen.getByText("Parshas Noach: 4 selections available from the previous collection")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Browse Latest Collection: Parshas Noach" }));
    expect(screen.queryByTestId("table-chooser")).toBeNull();
    expect(screen.getAllByRole("link", { name: "Sample Torah Sheet 4" }).length).toBeGreaterThan(0);
    const openLinks = screen.getAllByRole("link", { name: "Open PDF" });
    expect(openLinks.length).toBeGreaterThanOrEqual(4);
    expect(openLinks.some((link) => link.getAttribute("href") === "/view/example-1/pdf")).toBe(true);
  });

  it("shows the full small collection without extra filtering", () => {
    setHomepage(false);
    render(<Homepage />);
    expect(screen.queryByTestId("table-chooser")).toBeNull();
    expect(screen.getByText("Parshas Lech-Lecha: 4 selections available this week")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Browse This Week's Printables" }));
    expect(screen.queryByTestId("table-chooser")).toBeNull();
  });

  it("stops labeling a live Lech-Lecha collection as an upcoming fallback", () => {
    setHomepage(false);
    render(<Homepage />);
    expect(screen.queryByText("Release countdown")).toBeNull();
    expect(screen.queryByText(/Coming next: Parshas Lech-Lecha/)).toBeNull();
    expect(screen.getAllByRole("form", { name: /Weekly Torah signup/i })).toHaveLength(1);
    const share = screen.getByRole("link", { name: "Share on WhatsApp" });
    const message = new URL(share.getAttribute("href") ?? "").searchParams.get("text") ?? "";
    expect(message).toContain("utm_campaign=weekly-share");
    expect(message).not.toContain("Parshas Noach");
  });
});

it("keeps advanced options available when another filter leaves zero matches", () => {
  setHomepage(false);
  state.loader.resources = [1, 2, 3, 4, 5, 6].map((n) => example(n, "Lech-Lecha"));
  state.loader.resources[5] = { ...state.loader.resources[5], content_type: "Brief Insights", format_type: "Short Vorts", audience: "Adults" };
  render(<Homepage />);
  fireEvent.click(screen.getByRole("button", { name: "More filters" }));
  const advanced = document.getElementById("weekly-filter-options");
  if (!advanced) throw new Error("Missing advanced options");
  const brief = within(advanced).getByRole("button", { name: "Filter by content type: Brief Insights" });
  expect((brief as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(within(screen.getByRole("group", { name: "Quick filters" })).getByRole("button", { name: "Children" }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(3);
  expect(within(advanced).getByRole("button", { name: "Filter by content type: Brief Insights" })).toBe(brief);
  expect((brief as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: /Fewer filters/ }));
  expect(advanced.hidden).toBe(true);
});

it("keeps individual audience filtering after removing all public bundles", () => {
  setHomepage(false);
  state.loader.parshaKey = "Vayishlach";
  state.loader.label = "Parshas Vayishlach";
  state.loader.readingDate = "2026-11-28";
  state.loader.resources = ORIGINAL_PROMOTION_SERIES.map((series, index) => ({
    ...example(index + 1, "Vayishlach"),
    title: series.title,
    publication_id: series.publicationId,
    // The Illustrated Parsha is stored as Families and also belongs in Children.
    audience: series.key === "pictures" ? "Families" : example(index + 1, "Vayishlach").audience,
  }));
  render(<Homepage />);
  expect(screen.queryByRole("region", { name: "Choose Your Shabbos Bundle" })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Combine (Both|All Three) Publications into One PDF:/ })).toBeNull();
  fireEvent.click(within(screen.getByRole("group", { name: "Quick filters" })).getByRole("button", { name: "Children" }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(4);
  expect(within(document.getElementById("weekly-publication-list")!).getByRole("heading", { name: "The Illustrated Parsha" })).toBeTruthy();
  expect(within(document.getElementById("weekly-publication-list")!).getByRole("heading", { name: "Parsha Puzzles" })).toBeTruthy();
  expect(screen.getAllByText("For Children and Families")).toHaveLength(4);
  fireEvent.click(within(screen.getByRole("group", { name: "Quick filters" })).getByRole("button", { name: "Families" }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(6);
  expect(within(document.getElementById("weekly-publication-list")!).getByRole("heading", { name: "Parsha Puzzles" })).toBeTruthy();
  fireEvent.click(within(screen.getByRole("group", { name: "Quick filters" })).getByRole("button", { name: "Deeper Learning" }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(5);
  expect(screen.queryByRole("region", { name: "Choose Your Shabbos Bundle" })).toBeNull();
});

it("keeps the available earlier edition and next release separate without bundles", () => {
  setHomepage(true);
  state.loader.label = "Parshas Vayeishev";
  state.loader.parshaKey = "Vayeishev";
  state.loader.fallbackParshaKey = "Vayishlach";
  state.loader.fallbackParshaLabel = "Parshas Vayishlach";
  state.loader.readingDate = "2026-12-05";
  state.loader.resources = ORIGINAL_PROMOTION_SERIES.map((series, index) => ({
    ...example(index + 1, "Vayishlach"),
    title: series.title,
    jewish_year: 5787,
    publication_id: series.publicationId,
  }));
  render(<Homepage />);
  expect(screen.getByRole("heading", { level: 1, name: "Parshas Vayeishev — Weekly Divrei Torah" })).toBeTruthy();
  expect(screen.getByText("Shabbos, December 5, 2026")).toBeTruthy();
  expect(state.countdown).toHaveBeenLastCalledWith(expect.objectContaining({ contentLive: false, availableCount: 0, liveParshaLabel: "Parshas Vayeishev" }));
  expect(screen.queryByRole("region", { name: "Choose Your Shabbos Bundle" })).toBeNull();
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(9);
});

it("retires expired Chanukah pieces from the Miketz fallback without hiding regular weekly issues", () => {
  setHomepage(true);
  state.loader.label = "Parshas Vayigash";
  state.loader.parshaKey = "Vayigash";
  state.loader.fallbackParshaKey = "Mikeitz";
  state.loader.fallbackParshaLabel = "Parshas Mikeitz";
  state.loader.readingDate = "2026-12-19";
  state.loader.renderedAt = Date.parse("2026-12-13T02:59:00Z");
  state.loader.resources = [
    {...example(1, "Mikeitz"), title:"A Chanukah Miracle in Alabama"},
    {...example(2, "Mikeitz"), title:"Why Was Rubashkin Liberated on Zos Chanukah?"},
    {...example(3, "Mikeitz"), title:"Sweeter Than Honey", publication_id:"0a9786e9-79ef-49a6-93e9-63fb2c52f781", description:"Chanukah stories and Torah lessons"},
    {...example(4, "Mikeitz"), title:"The Illustrated Parsha", publication_id:ORIGINAL_PROMOTION_SERIES[0]!.publicationId, description:"A Zos Chanukah connection"},
    {...example(5, "Mikeitz"), title:"Ordinary Weekly Sheet"},
  ];
  render(<Homepage />);
  expect(screen.getByRole("heading", {level:1,name:"Parshas Vayigash — Weekly Divrei Torah"})).toBeTruthy();
  const thought = within(screen.getByRole("region", { name: "TABLE TALK" }));
  expect(thought.getByText(/A THOUGHT FOR YOUR SHABBOS TABLE · Parshas Vayigash/i)).toBeTruthy();
  expect(thought.getByText(/choose reconciliation over resentment/)).toBeTruthy();
  expect(thought.getByText("על פי בראשית מ״ה, ד׳–ה׳")).toBeTruthy();
  expect(thought.queryByText(/he gave the credit to Hashem/)).toBeNull();
  expect(screen.getAllByRole("region", { name: "TABLE TALK" })).toHaveLength(1);
  const browse = screen.getByRole("button", { name: /Browse Latest Collection/ });
  const collection = screen.getByRole("heading", { name: /Latest Available Collection/ });
  expect(browse.compareDocumentPosition(thought.getByText(/choose reconciliation over resentment/)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole("region", { name: "TABLE TALK" }).compareDocumentPosition(collection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole("heading",{name:"Special Chanukah Selections"})).toBeNull();
  expect(screen.queryByRole("link",{name:"Chanukah selections"})).toBeNull();
  const hrefs = screen.getAllByRole("link",{name:"Open PDF"}).map(a=>a.getAttribute("href"));
  expect(hrefs).toEqual(["/view/example-4/pdf","/view/example-5/pdf"]);
});

it("lists only existing individual issues in an earlier edition", () => {
  setHomepage(true);
  state.loader.resources = ORIGINAL_PROMOTION_SERIES.filter(series => series.key !== "qa").map((series, index) => ({
    ...example(index + 1, "Noach"),
    title: series.title,
    publication_id: series.publicationId,
  }));
  render(<Homepage />);
  expect(screen.queryByRole("region", { name: "Choose Your Shabbos Bundle" })).toBeNull();
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(8);
  expect(screen.queryByRole("heading", { name: "Parsha Questions & Answers" })).toBeNull();
});

it("places edition-specific Start Here links before signup and tracks deliberate PDF opens", () => {
  setHomepage(false);
  state.loader.resources = ORIGINAL_PROMOTION_SERIES.map((series, index) => ({
    ...example(index + 1, "Lech-Lecha"),
    title: series.title,
    publication_id: series.publicationId,
    jewish_year: 5787,
  }));
  vi.mocked(trackFp).mockClear();
  render(<Homepage />);
  const region = screen.getByRole("region", { name: "Not Sure Where to Start?" });
  const links = within(region).getAllByRole("link");
  expect(links.map(link => link.getAttribute("aria-label"))).toEqual([
    "Read this week’s pick: The Illustrated Parsha",
    "Open PDF: Family Favorite — Parsha Questions & Answers",
    "Open PDF: Solve Together — Parsha Puzzles",
    "Open PDF: A Story to Share — Stories for the Shabbos Table",
    "Open PDF: This Week's Hidden Gem — Insights from the Chizkuni",
  ]);
  expect(links.map(link => link.getAttribute("href"))).toEqual([
    "/view/example-1/pdf", "/view/example-2/pdf", "/view/example-3/pdf", "/view/example-4/pdf", "/view/example-8/pdf",
  ]);
  const originals = screen.getByRole("region", { name: "Our Original Series" });
  const signup = screen.getByRole("form", { name: /Weekly Torah signup/i });
  expect(region.compareDocumentPosition(originals) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(region.compareDocumentPosition(document.getElementById("this-weeks-collection")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(region.compareDocumentPosition(document.getElementById("weekly-publication-list")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(region).getByRole("list", { name: "More easy places to start" }).className).toContain("min-[360px]:grid-cols-2");
  expect(within(region).getByRole("article", { name: "This week's one-page pick" }).querySelector("img")).toBeNull();
  expect(within(document.getElementById("weekly-publication-list")!).getAllByRole("link", { name: "Open PDF" })).toHaveLength(9);
  expect(screen.getByText("Free to read and print. No account required.")).toBeTruthy();
  expect(region.compareDocumentPosition(signup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(vi.mocked(trackFp).mock.calls.filter(call => call[0] === "publication_click")).toHaveLength(0);
  links[3]!.addEventListener("click", event => event.preventDefault());
  fireEvent.click(links[3]!);
  expect(trackFp).toHaveBeenCalledWith("publication_click", expect.objectContaining({
    publication_id: "example-4",
    parsha: "Lech-Lecha",
    jewish_year: 5787,
    metadata: expect.objectContaining({ action: "open_pdf" }),
  }));
  expect(vi.mocked(trackFp).mock.calls.filter(call => call[0] === "publication_click")).toHaveLength(1);
});

it("never labels an available previous-week one-page PDF as this week's pick", () => {
  setHomepage(true);
  state.loader.resources = [{ ...example(1, "Noach"), title: "Older story issue", publication_id: TFTT_ORIGINAL_SERIES[1].id, jewish_year: 5787 }];
  render(<Homepage />);
  const region = within(screen.getByRole("region", { name: "Not Sure Where to Start?" }));
  expect(region.queryByRole("article", { name: "This week's one-page pick" })).toBeNull();
  expect(region.getByRole("link", { name: /A Story to Share/ })).toBeTruthy();
});

it("only recommends available originals in a labeled fallback edition", () => {
  setHomepage(true);
  state.loader.resources = [
    { ...example(1, "Noach"), title: "Older story issue", publication_id: TFTT_ORIGINAL_SERIES[1].id, jewish_year: 5787 },
    { ...example(2, "Noach"), title: "Questions Beneath the Surface", publication_id: null },
  ];
  render(<Homepage />);
  const region = within(screen.getByRole("region", { name: "Not Sure Where to Start?" }));
  expect(region.getByText(/Handpicked from Parshas Noach 5787/)).toBeTruthy();
  expect(region.getAllByRole("link")).toHaveLength(1);
  expect(region.getByRole("link", { name: /A Story to Share/ }).getAttribute("href")).toBe("/view/example-1/pdf");
});

it("offers one dynamic one-page pick even when no original shortcut is available", () => {
  setHomepage(false);
  render(<Homepage />);
  const region = screen.getByRole("region", { name: "Not Sure Where to Start?" });
  expect(within(region).getAllByRole("article")).toHaveLength(1);
  expect(within(region).getByRole("link", { name: "Read this week’s pick: Sample Torah Sheet 1" }).getAttribute("href")).toBe("/view/example-1/pdf");
  // The hero owns the collection action; the quick pick does not duplicate it.
  expect(within(region).queryByRole("button", { name: "See all selections" })).toBeNull();
  expect(screen.getByRole("button", { name: "Browse This Week's Printables" })).toBeTruthy();
  expect(within(region).getByRole("article", { name: "This week's one-page pick" }).querySelector("img")).toBeNull();
  expect(within(region).queryByRole("list", { name: "More easy places to start" })).toBeNull();
});

it("omits the featured pick and Start Here safely for an empty collection", () => {
  setHomepage(false);
  state.loader.resources = [];
  render(<Homepage />);
  const reminder = screen.getByRole("link", { name: "Get Weekly Reminders" });
  expect(reminder.getAttribute("href")).toBe("#homepage-weekly-reminders");
  expect(screen.getAllByRole("link", { name: "Get Weekly Reminders" })).toHaveLength(1);
  expect(screen.queryByRole("region", { name: "Not Sure Where to Start?" })).toBeNull();
  expect(screen.queryByRole("article", { name: "This week's one-page pick" })).toBeNull();
});

it("polls actual publications and invalidates when the first current PDF goes live", async () => {
  // Invoke the real polling callback without waiting a minute or faking
  // React's scheduler timers (which can hang asynchronous act()).
  const interval = vi.spyOn(window, "setInterval");
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  try {
    setHomepage(true);
    await act(async () => { render(<Homepage />); });
    state.invalidate.mockClear();
    // Child components (including HiddenGemTeaser) also schedule 60-second
    // timers. Invoke all matching callbacks rather than assuming the first
    // timer belongs to the catalogue. Verify the real catalogue RPC ran.
    const polls = interval.mock.calls.filter(call => call[1] === 60_000).map(call => call[0]).filter((cb): cb is () => Promise<void> => typeof cb === "function");
    expect(polls.length).toBeGreaterThan(0);
    vi.mocked(listHomepageWeek).mockClear();
    vi.mocked(listHomepageWeek).mockResolvedValueOnce({ resources: [example(1, "Lech-Lecha")], missingPublications: [], isFallback: false, fallbackParshaKey: null });
    await act(async () => { for (const poll of polls) await poll(); });
    expect(listHomepageWeek).toHaveBeenCalledTimes(1);
    expect(state.invalidate).toHaveBeenCalledTimes(1);
  } finally {
    interval.mockRestore();
    visibility.mockRestore();
  }
});


it("lists expected weekly publications separately from available PDFs", async () => {
  setHomepage(false);
  state.loader.missingPublications = ["Toras Avigdor", "Torah Wellsprings"];
  state.loader.progressFillStep = null;
  await act(async () => { render(<Homepage />); });
  const upcoming = screen.getByRole("region", { name: "Coming this week" });
  expect(screen.getByText("2 more publications expected.")).toBeTruthy();
  expect(within(upcoming).getByText("Toras Avigdor")).toBeTruthy();
  expect(within(upcoming).getByText("Torah Wellsprings")).toBeTruthy();
  expect(within(upcoming).queryByRole("link", { name: "Open PDF" })).toBeNull();
});


it("provides a single audience filter and keeps distinct content shortcuts synchronized", () => {
  setHomepage(false);
  state.loader.resources = [1,2,3,4,5,6].map(n => ({ ...example(n, "Lech-Lecha"), audience: "Families" }));
  state.loader.resources[0] = { ...state.loader.resources[0], title: "Parsha Questions & Answers", publication_id: TFTT_ORIGINAL_SERIES[0].id };
  state.loader.resources[1] = { ...state.loader.resources[1], title: "Stories for the Shabbos Table", publication_id: TFTT_ORIGINAL_SERIES[1].id };
  state.loader.resources[2] = { ...state.loader.resources[2], content_type: "Brief Insights", format_type: "Short Vorts" };
  render(<Homepage />);
  const guide = screen.getByRole("group", { name: "Quick content and reading choices" });
  const quick = screen.getByRole("group", { name: "Quick filters" });
  expect(within(guide).queryByRole("button", { name: "Guide: For the Kids" })).toBeNull();
  const kids = within(quick).getByRole("button", { name: "Children" });
  expect(kids.textContent).toContain("(2)");
  fireEvent.click(kids);
  expect(within(quick).getByRole("button", { name: "Children" }).getAttribute("aria-pressed")).toBe("true");
  expect(within(quick).getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("false");
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(2);
  expect(screen.getByText("2 of 6 selections")).toBeTruthy();
  expect(screen.getByRole("region", { name: "Not Sure Where to Start?" })).toBeTruthy();
  expect(screen.getByText("Filter by audience — Children")).toBeTruthy();
  expect(within(document.getElementById("weekly-publication-list")!).getByRole("link", { name: "Stories for the Shabbos Table" })).toBeTruthy();
  expect(within(guide).queryByRole("button", { name: "Guide: Quick Vort" })).toBeNull();
  fireEvent.click(within(guide).getByRole("button", { name: "Brief Insights" }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(1);
  expect(within(quick).getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(within(quick).getByRole("button", { name: "All" }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(6);
  expect(kids.getAttribute("aria-pressed")).toBe("false");
});


it("groups explicitly seasonal issues exactly once and prioritizes proven third-party publications without changing original order", () => {
  setHomepage(false);
  state.loader.renderedAt = Date.parse("2026-12-08T15:00:00Z");
  state.loader.readingDate = "2026-12-12";
  state.loader.resources = [
    ...ORIGINAL_PROMOTION_SERIES.slice(0, 4).map((series, index) => ({
      ...example(index + 1, "Lech-Lecha"), title: series.title, publication_id: series.publicationId,
    })),
    { ...example(11, "Lech-Lecha"), title: "Ordinary Weekly Sheet", description: "Torah ideas for Chanukah and the whole year" },
    { ...example(12, "Lech-Lecha"), title: "Mi Ka'amcha Yisroel", publication_id: "bd544c49-a810-478d-bf5c-38b94a81bc31" },
    { ...example(13, "Lech-Lecha"), title: "A Chanukah Miracle in Alabama" },
    { ...example(14, "Lech-Lecha"), title: "Aderaba", publication_id: "5e411a1f-b08b-424d-8fc5-c6222f256f32" },
    { ...example(15, "Lech-Lecha"), title: "Sweeter Than Honey", publication_id: "0a9786e9-79ef-49a6-93e9-63fb2c52f781", description: "Inspiring Chanukah stories and meaningful Torah lessons." },
  ];
  render(<Homepage />);
  const list = within(document.getElementById("weekly-publication-list")!);
  const titles = list.getAllByRole("heading", { level: 4 }).map(h => h.textContent?.trim());
  expect(titles).toEqual(["The Illustrated Parsha", "Parsha Questions & Answers", "Parsha Puzzles", "Stories for the Shabbos Table", "A Chanukah Miracle in Alabama", "Sweeter Than Honey", "Aderaba", "Mi Ka'amcha Yisroel", "Ordinary Weekly Sheet"]);
  expect(list.getByRole("heading", { name: "Special Chanukah Selections" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Chanukah selections" }).getAttribute("href")).toBe("#weekly-seasonal-selections");
  const hrefs = list.getAllByRole("link", { name: "Open PDF" }).map(a => a.getAttribute("href"));
  expect(hrefs).toHaveLength(9);
  expect(new Set(hrefs).size).toBe(9);
  fireEvent.click(within(screen.getByRole("group", { name: "Quick filters" })).getByRole("button", { name: "Children" }));
  expect(list.getAllByRole("link", { name: "Open PDF" }).length).toBeLessThan(9);
  fireEvent.click(within(screen.getByRole("group", { name: "Quick filters" })).getByRole("button", { name: "All" }));
  expect(list.getAllByRole("link", { name: "Open PDF" })).toHaveLength(9);
});


it("filters exactly one- or two-page issues and restores the complete list", () => {
  setHomepage(false);
  state.loader.resources = [1,2,3,4,5,6].map(n => example(n, "Lech-Lecha"));
  state.loader.resources[5].page_count = null;
  render(<Homepage />);
  const short = screen.getByRole("button", { name: "One or Two Pages" });
  expect(short.textContent).toContain("(2)");
  fireEvent.click(short);
  expect(short.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getAllByRole("link", { name: "Open PDF" }).map(a => a.getAttribute("href"))).toEqual(["/view/example-1/pdf", "/view/example-2/pdf"]);
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(6);
  expect(isOneOrTwoPages(null)).toBe(false);
  expect(isOneOrTwoPages(0)).toBe(false);
  expect(isOneOrTwoPages(1.5)).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "More filters" }));
  const medium = screen.getByRole("button", { name: "Filter by length: 3–4 Pages" });
  expect(medium.textContent).toContain("(2)");
  fireEvent.click(medium);
  expect(screen.getAllByRole("link", { name: "Open PDF" }).map(a => a.getAttribute("href"))).toEqual(["/view/example-3/pdf", "/view/example-4/pdf"]);
});

it("stores explicit favorite series locally and finds their next edition", () => {
  setHomepage(false);
  const series = TFTT_ORIGINAL_SERIES[0];
  state.loader.resources[0] = { ...state.loader.resources[0], title: series.title, publication_id: series.id };
  const mounted = render(<Homepage />);
  const heart = screen.getByRole("button", { name: `Favorite series: ${series.title}` });
  fireEvent.click(heart);
  expect(heart.getAttribute("aria-pressed")).toBe("true");
  expect(JSON.parse(window.localStorage.getItem(FAVORITE_SERIES_STORAGE_KEY)!)).toEqual([series.id]);
  fireEvent.click(screen.getByRole("button", { name: /My Favorites/ }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(1);
  expect(screen.getAllByRole("link", { name: "Open PDF" })[0]!.getAttribute("href")).toBe("/view/example-1/pdf");
  mounted.unmount();
  setHomepage(false);
  state.loader.resources[0] = { ...state.loader.resources[0], id: "next-edition", title: series.title, publication_id: series.id };
  render(<Homepage />);
  expect(screen.getByRole("button", { name: `Favorite series: ${series.title}` }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: /My Favorites/ }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })[0]!.getAttribute("href")).toBe("/view/next-edition/pdf");
  fireEvent.click(screen.getByRole("button", { name: `Favorite series: ${series.title}` }));
  expect(JSON.parse(window.localStorage.getItem(FAVORITE_SERIES_STORAGE_KEY)!)).toEqual([]);
  expect(screen.getByText(/No favorite series saved yet/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(4);
});

it("clears active filters before navigating to a publication group", () => {
  setHomepage(false);
  state.loader.resources = [
    { ...example(1, "Lech-Lecha"), title: "The Illustrated Parsha", publication_id: ORIGINAL_PROMOTION_SERIES[0]!.publicationId },
    ...[3,4,5,6].map(n => example(n, "Lech-Lecha")),
  ];
  render(<Homepage />);
  fireEvent.click(screen.getByRole("button", { name: "One or Two Pages" }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(1);
  const nav = screen.getByRole("navigation", { name: "Explore this collection" });
  expect(within(nav).getByRole("link", { name: "Other publications" }).getAttribute("href")).toBe("#weekly-additional-publications");
  fireEvent.click(within(nav).getByRole("link", { name: "Other publications" }));
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(5);
  expect(document.activeElement?.id).toBe("weekly-additional-publications");
});

it("shows a calendar-confirmed next reading without pretending its issues are published", () => {
  setHomepage(false);
  state.loader.upcomingAfterYomTovKey = "Vayera";
  state.loader.nextReadingDate = "2026-10-31";
  render(<Homepage />);
  const preview = screen.getByRole("complementary", { name: "Coming Next Week" });
  expect(within(preview).getByText("Parshas Vayeira")).toBeTruthy();
  expect(within(preview).queryByRole("link", { name: "Open PDF" })).toBeNull();
  expect(followingShabbosDate("2026-12-12")).toBe("2026-12-19");
  expect(followingShabbosDate("2026-02-30")).toBeNull();
  expect(parseFavoriteSeries("{broken")).toEqual([]);
  expect(parseFavoriteSeries(JSON.stringify(["not-a-series", TFTT_ORIGINAL_SERIES[0].id, TFTT_ORIGINAL_SERIES[0].id]))).toEqual([TFTT_ORIGINAL_SERIES[0].id]);
});


it("shows the discussion question only for its exact current published edition", () => {
  setHomepage(false);
  state.loader.parshaKey = "Mikeitz";
  state.loader.label = "Parshas Mikeitz";
  const issue = { ...example(1, "Mikeitz"), id: "f5037cf3-a24a-47f6-9cee-6c999f15c066", title: "The Illustrated Parsha", jewish_year: 5787, publication_id: ORIGINAL_PROMOTION_SERIES[0]!.publicationId };
  state.loader.resources = [issue];
  render(<Homepage />);
  const question = screen.getByRole("complementary", { name: "A Question for Your Shabbos Table" });
  expect(within(question).getByText("Yosef trusted Hashem and prepared for famine. How can we do both in our own lives?")).toBeTruthy();
  expect(within(question).getByRole("link", { name: "From The Illustrated Parsha" }).getAttribute("href")).toBe("/view/" + issue.id);
  const pick = screen.getByRole("article", { name: "This week's one-page pick" });
  expect(pick.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(currentDiscussionQuestion([issue], "Mikeitz", true)).toBeNull();
  expect(currentDiscussionQuestion([{ ...issue, jewish_year: 5788 }], "Mikeitz", false)).toBeNull();
  expect(currentDiscussionQuestion([], "Mikeitz", false)).toBeNull();
});

it("shows completion only for current-reading editorial progress", async () => {
  setHomepage(false);
  state.loader.progressFillStep = 100;
  state.loader.progressEta = "2026-10-22T20:00:00-04:00";
  state.loader.missingPublications = ["Optional publication"];
  render(<Homepage />);
  expect(screen.getByText("This week's collection is complete.")).toBeTruthy();
  expect(screen.queryByText("1 more publication expected.")).toBeNull();
  expect(screen.queryByRole("region", { name: "Coming this week" })).toBeNull();
});

it("keeps My Shabbos Table in selection order across filters and scopes it to the edition", () => {
  window.localStorage.removeItem("tftt.shabbos-table.v1");
  setHomepage(false);
  const view = render(<Homepage />);
  const pick = (n: number) => screen.getByRole("button", { name: "My Shabbos Table: Sample Torah Sheet " + n });
  fireEvent.click(pick(2));
  fireEvent.click(pick(1));
  fireEvent.click(within(screen.getByRole("group", { name: "Quick filters" })).getByRole("button", { name: "Children" }));
  fireEvent.click(screen.getByRole("button", { name: /Review my table.*2 selected.*3 pages/ }));
  const list = within(screen.getByRole("dialog"));
  expect(list.getAllByRole("link").map(el => el.textContent)).toEqual(["Sample Torah Sheet 2", "Sample Torah Sheet 1"]);
  fireEvent.click(list.getByRole("button", { name: "Remove Sample Torah Sheet 2" }));
  expect(list.getAllByRole("link")).toHaveLength(1);
  fireEvent.click(list.getByRole("button", { name: "Continue browsing" }));
  view.unmount();
  const next = render(<Homepage />);
  expect(pick(1).getAttribute("aria-pressed")).toBe("true");
  next.unmount();
  setHomepage(true);
  render(<Homepage />);
  expect(pick(1).getAttribute("aria-pressed")).toBe("false");
  window.localStorage.removeItem("tftt.shabbos-table.v1");
});

it("adds complete weekly sets once, preserving the reader's own choices and page totals", () => {
  window.localStorage.removeItem("tftt.shabbos-table.v1");
  setHomepage(false);
  state.loader.resources = ORIGINAL_PROMOTION_SERIES.map((series, i) => ({
    ...example(i + 1, "Lech-Lecha"), publication_id: series.publicationId, title: series.title,
    jewish_year: 5787, page_count: series.key === "pictures" ? 1 : series.key === "stories" ? 3 : 2,
  }));
  render(<Homepage />);
  const button = (name: string | RegExp) => screen.getByRole("button", { name });
  fireEvent.click(button("My Shabbos Table: Parsha Puzzles"));
  fireEvent.click(button(/^Ready-made Shabbos selections/));
  const sets = within(screen.getByRole("region", { name: "Ready-made Shabbos selections" }));
  expect(sets.getAllByRole("listitem")).toHaveLength(5);
  expect(sets.getByText("4 PDFs · 8 pages")).toBeTruthy();
  fireEvent.click(button("Add set: A Quick Shabbos Table"));
  const list = () => within(screen.getByRole("dialog")).getAllByRole("link").map(el => el.textContent);
  expect(list()).toEqual(["Parsha Puzzles", "The Illustrated Parsha", "Parsha Questions & Answers"]);
  fireEvent.click(button("Continue browsing"));
  fireEvent.click(button("Add 1 more: Complete Family Collection"));
  expect(list()).toHaveLength(4);
  fireEvent.click(button("Continue browsing"));
  fireEvent.click(button("Review my table: Family Shabbos Table"));
  expect(list()).toHaveLength(4);
  fireEvent.click(button("Clear my table"));
  fireEvent.click(button("Continue browsing"));
  window.localStorage.removeItem("tftt.shabbos-table.v1");
});

it("excludes missing issues, title lookalikes and other editions from ready-made sets", () => {
  setHomepage(true);
  const issue = (key: string, n: number) => ({
    ...example(n, "Noach"), jewish_year: 5787,
    publication_id: ORIGINAL_PROMOTION_SERIES.find(s => s.key === key)!.publicationId,
  });
  state.loader.resources = [
    issue("pictures", 1), { ...issue("qa", 2), jewish_year: 5786 },
    { ...issue("qa", 3), parsha_key: "Lech-Lecha" },
    { ...issue("qa", 4), publication_id: null, title: "Parsha Questions & Answers" },
  ];
  const view = render(<Homepage />);
  expect(screen.queryByRole("region", { name: "Ready-made Shabbos selections" })).toBeNull();
  view.unmount();
  state.loader.resources.push(issue("qa", 5));
  render(<Homepage />);
  fireEvent.click(screen.getByRole("button", { name: /^Ready-made Shabbos selections.*Noach/ }));
  expect(within(screen.getByRole("region", { name: "Ready-made Shabbos selections" })).getAllByRole("listitem")).toHaveLength(1);
});

// One-off visual geometry check using only synthetic data on the hosted runner.
it("checks the weekly layout in Chrome at mobile and desktop widths", async () => {
  const {execFileSync} = await import("node:child_process");
  const {mkdtempSync, writeFileSync, rmSync} = await import("node:fs");
  const {tmpdir} = await import("node:os");
  const dir=mkdtempSync(tmpdir()+"/tftt-layout-");
  try {
    setHomepage(true);
    state.loader.resources=ORIGINAL_PROMOTION_SERIES.map((s,i)=>({...example(i+1,"Noach"),title:s.title,publication_id:s.publicationId,thumb_url:"/sample.png",publisher:"Torah For The Table"}));
    const {container}=render(<Homepage/>);
    const css=execFileSync("node",["--input-type=module","-e",`
      import {build} from 'vite';
      import tw from '@tailwindcss/vite';
      const result=await build({configFile:false,logLevel:"silent",plugins:[tw()],build:{write:false,rollupOptions:{input:"src/styles.css"}}});
      process.stdout.write(result.output.find(f=>f.fileName.endsWith('.css')).source);
    `],{encoding:"utf8",timeout:30000});
    expect(css).toContain("--site-header-height");
    const header="<header class=\"sticky top-0 z-40 border-b border-accent/20 bg-background sm:bg-background/95 sm:backdrop-blur-sm\"><nav class=\"mx-auto max-w-5xl px-4 sm:px-6\"><div class=\"flex items-center justify-between gap-3 py-1.5 md:py-2.5\"><a class=\"shrink-0\"><img width=\"610\" height=\"208\" class=\"block h-auto w-[160px] max-w-full object-contain sm:w-[185px] md:w-[205px] max-sm:!w-[min(44vw,190px)]\" src=\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='610' height='208'%3E%3C/svg%3E\"></a><div class=\"hidden items-center gap-5 md:flex\"><a class=\"font-serif whitespace-nowrap text-base\">This Week</a><a class=\"font-serif whitespace-nowrap text-base\">Explore</a><a class=\"font-serif whitespace-nowrap text-base\">Brief Insights</a><a class=\"font-serif whitespace-nowrap text-base\">Our Originals</a><button class=\"h-11 w-11\">⌕</button></div><button class=\"inline-flex h-11 shrink-0 items-center justify-center gap-1 px-1 text-primary md:hidden\"><span class=\"inline-flex h-9 w-9\">☰</span>Menu</button></div></nav></header>";
    const sample=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>${css}*{scroll-behavior:auto!important}</style>${header}<main id="main-content">${container.innerHTML}<div style="height:1500px"></div></main>`;
    const widths=[320,360,375,390,412,430,768,1024,1366,1440];
    const probe=`<!doctype html><body>${widths.map(w=>'<iframe width="'+w+'" height="850" srcdoc="'+sample.replaceAll('&','&amp;').replaceAll('"','&quot;')+'"></iframe>').join("")}
      <script>window.onload=()=>{
        let rows=[];
        for(const frame of document.querySelectorAll('iframe')){
          const d=frame.contentDocument, root=d.documentElement, h=d.querySelector("header");
          const box=e=>e.getBoundingClientRect();
          root.style.setProperty('--site-header-height',Math.ceil(box(h).height)+'px');
          let rest=box(d.querySelector("h1")).top-box(h).bottom;
          const targets=[...d.querySelectorAll('#this-weeks-collection,#filters,#weekly-original-publications,#homepage-weekly-reminders,#weekly-publication-list h4,#weekly-publication-list h4 a')];
          const gaps=targets.map(t=>{t.scrollIntoView({block:"start",behavior:"instant"});return box(t).top-box(h).bottom});
          rows.push([root.clientWidth,rest,root.scrollWidth-root.clientWidth,gaps.length,Math.min(...gaps),Math.max(...gaps)]);
        }
        document.body.textContent='GEOMETRY'+JSON.stringify(rows)+'END';
      }</script>`;
    writeFileSync(dir+"/probe.html",probe);
    const dom=execFileSync("google-chrome",["--headless","--hide-scrollbars","--disable-gpu","--disable-background-networking","--no-first-run","--user-data-dir="+dir+"/profile","--dump-dom","file://"+dir+"/probe.html"],{encoding:"utf8",timeout:30000,stdio:["ignore","pipe","pipe"]});
    const rows=JSON.parse(dom.match(/GEOMETRY(\[\[.*?\]\])END/)![1]);
    console.log("TFTT layout measurements",JSON.stringify(rows));
    expect(rows.map((r:number[])=>r[0])).toEqual(widths);
    for (const [,rest,overflow,count,min,max] of rows) {
      expect(rest).toBeGreaterThanOrEqual(0);
      expect(overflow).toBe(0);
      expect(count).toBeGreaterThanOrEqual(20);
      expect(min).toBeGreaterThan(9);
      expect(max).toBeLessThan(16);
    }
  } finally {rmSync(dir,{recursive:true,force:true});}
},80000);
