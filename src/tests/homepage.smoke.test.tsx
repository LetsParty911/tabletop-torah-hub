import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

// Real homepage component, with only the data and nested services replaced.
// No network calls, real subscriber email, database credentials, or maintenance bypass.
const state = vi.hoisted(() => ({
  loader: null as any,
  invalidate: vi.fn(async () => {}),
  countdown: vi.fn(),
  location: { href: "/", hash: "", state: {} as any },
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
    useRouterState: ({ select }: any) => select({ location: state.location }),
    Link: ({ to, params, children, state: _state, ...props }: any) =>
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
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn(), trackCtaClick: vi.fn(), getSessionId: vi.fn(() => null) }));

import { Route } from "../routes/index";
import { requestPersonalView } from "@/lib/weekly-navigation";
import { getThursdayProgress, listHomepageWeek } from "@/integrations/supabase/api.functions";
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
  state.location = { href: "/", hash: "", state: {} };
  window.localStorage.removeItem(FAVORITE_SERIES_STORAGE_KEY);
  window.localStorage.removeItem("tftt.weekly-preferences.v1");
  // My Shabbos Table keeps every week, so both storage records must be reset.
  window.localStorage.removeItem("tftt.shabbos-table.v1");
  window.localStorage.removeItem("tftt.shabbos-table.v2");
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
  it("P28 keeps a single Browse route and tracks the compact WhatsApp share with the existing campaign", () => {
    setHomepage(false);
    render(<Homepage />);
    expect(document.querySelector("[data-phone-collection-jump]")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Browse this week's \d+ publications?$/ })).toHaveLength(1);
    const share = screen.getByRole("link", { name: "Share on WhatsApp from the homepage" });
    const message = new URL(share.getAttribute("href") ?? "").searchParams.get("text") ?? "";
    expect(message).toContain("utm_content=home-top");
    fireEvent.click(share);
    expect(trackFp).toHaveBeenCalledWith("share_click", { metadata: { placement: "homepage_top", share_method: "whatsapp" } });
    expect(document.getElementById("weekly-live-search")).toBeTruthy();
  });
  it("keeps Noach PDFs available while countdown represents unpublished Lech-Lecha", () => {
    setHomepage(true);
    render(<Homepage />);
    expect(state.countdown).toHaveBeenLastCalledWith(expect.objectContaining({ contentLive: false, availableCount: 0, liveParshaLabel: "Parshas Lech-Lecha", readingDate: "2026-10-24", collectionComplete: false }));
    expect(screen.getByText("Release countdown")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Parshas Noach — Weekly Divrei Torah" })).toBeTruthy();
    const latestButton = screen.getByRole("button", { name: "Browse Latest Collection: Parshas Noach" });
    const upcoming = screen.getByText(/Coming next: Parshas Lech-Lecha/);
    expect(latestButton.compareDocumentPosition(upcoming) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Latest Available Collection — Parshas Noach" })).toBeTruthy();
    expect(screen.getByText(/These 4 selections are from Parshas Noach, not Parshas Lech-Lecha/)).toBeTruthy();
    expect(screen.getByText(/Divrei Torah are being prepared and will appear as they are published/)).toBeTruthy();
    expect(screen.getByText("Latest Available Collection")).toBeTruthy();
    expect(screen.getByText(/Upcoming reading: Shabbos/)).toBeTruthy();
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
    const promotion = screen.getByRole("region", { name: "Our Originals by Series" });
    expect(screen.queryByRole("region", { name: "Choose Your Shabbos Bundle" })).toBeNull();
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
    const browse = screen.getByRole("button", { name: /^Browse this week's \d+ publications?$/ });
    expect(browse.compareDocumentPosition(reminder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(reminder.compareDocumentPosition(collection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.getElementById("homepage-weekly-reminders")?.contains(screen.getByRole("form", { name: /Weekly Torah signup/i }))).toBe(true);
    expect(screen.queryByRole("link", { name: "Our Seven Original Series" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Our Originals" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "More Divrei Torah for Your Table" })).toBeTruthy();
    expect(screen.queryByText("Introducing Three New Weekly Series")).toBeNull();
    expect(screen.getByRole("link", { name: "Explore Our Originals" }).getAttribute("href")).toBe("/originals");
  });

  it("does not render bundle or promotional artwork when no original issues are available", () => {
    setHomepage(false);
    state.loader.resources = [example(1, "Lech-Lecha")];
    render(<Homepage />);
    expect(screen.queryByRole("region", { name: "Choose Your Shabbos Bundle" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Our Originals by Series" })).toBeNull();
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
    const titles = within(weekly.getByRole("heading", { name: "Our Originals" }).parentElement!).getAllByRole("heading", { level: 4 }).map(h => h.textContent?.trim());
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
      expect(cover.className).toContain("h-[112px] w-[88px] sm:h-[150px] sm:w-[120px]");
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
    const reading = within(screen.getByRole("group", { name: "Quick content and reading choices" }));
    expect(quick.queryByRole("button", { name: "Brief Insights" })).toBeNull();
    // P22 add-on: audience, length and publication each appear once; no count-explanation lines.
    expect(screen.queryByText(/Some selections suit more than one audience/)).toBeNull();
    expect(screen.queryByText(/Counts reflect your other filters/)).toBeNull();
    expect(screen.queryByRole("button", { name: "One or Two Pages" })).toBeNull();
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
    fireEvent.click(quick.getByRole("button", { name: "All" }));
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
    expect(screen.getByText(/4 selections available for Parshas Noach/)).toBeTruthy();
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
    expect(screen.getByText(/4 selections available for Parshas/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Browse this week's \d+ publications?$/ }));
    expect(screen.queryByTestId("table-chooser")).toBeNull();
  });

  it("stops labeling a live Lech-Lecha collection as an upcoming fallback", () => {
    setHomepage(false);
    render(<Homepage />);
    expect(screen.queryByText("Release countdown")).toBeNull();
    expect(screen.queryByText(/Coming next: Parshas Lech-Lecha/)).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: /Parshas Lech-Lecha.*Weekly Divrei Torah/ })).toBeTruthy();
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
  expect(screen.getByRole("heading", { level: 1, name: "Parshas Vayishlach 5787 — Weekly Divrei Torah" })).toBeTruthy();
  expect(screen.getByText(/Coming next: Parshas Vayeishev/)).toBeTruthy();
  expect(screen.getByText("Upcoming reading: Shabbos, December 5, 2026")).toBeTruthy();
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
  expect(screen.getByRole("heading", {level:1,name:"Parshas Mikeitz — Weekly Divrei Torah"})).toBeTruthy();
  expect(screen.getByText(/Coming next: Parshas Vayigash/)).toBeTruthy();
  expect(screen.queryByRole("region", { name: "TABLE TALK" })).toBeNull();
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
    "Family Favorite Parsha Questions & Answers — open PDF",
    "Solve Together Parsha Puzzles — open PDF",
    "A Story to Share Stories for the Shabbos Table — open PDF",
    "This Week's Hidden Gem Insights from the Chizkuni — open PDF",
  ]);
  expect(links.map(link => link.getAttribute("href"))).toEqual([
    "/view/example-1/pdf", "/view/example-2/pdf", "/view/example-3/pdf", "/view/example-4/pdf", "/view/example-8/pdf",
  ]);
  const originals = screen.getByRole("region", { name: "Our Originals by Series" });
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
  const browseButton = screen.getByRole("button", {
    name: /^Browse this week's \d+ publications?$/,
  });
  expect(browseButton).toBeTruthy();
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
  const clock = vi.spyOn(Date, "now");
  const now = Date.now();
  clock.mockReturnValue(now);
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
    clock.mockReturnValue(now + 60_000);
    await act(async () => { for (const poll of polls) await poll(); });
    expect(listHomepageWeek).toHaveBeenCalledTimes(1);
    expect(state.invalidate).toHaveBeenCalledTimes(1);
  } finally {
    interval.mockRestore();
    clock.mockRestore();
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
  expect(screen.getByRole("status", { name: "Upcoming Divrei Torah" })).toBeTruthy();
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
  // P27: a Q&A plus a story make a weekly selection, so Start Here becomes "Ready in Minutes".
  const ready = screen.getByRole("region", { name: "Your Shabbos Table, Ready in Minutes" });
  expect(within(ready).getByRole("list", { name: "This week's selection" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Not Sure Where to Start?" })).toBeNull();
  expect(screen.getByText("Filter by audience — Children")).toBeTruthy();
  expect(within(document.getElementById("weekly-publication-list")!).getByRole("link", { name: "Stories for the Shabbos Table" })).toBeTruthy();
  expect(within(guide).queryByRole("button", { name: "Guide: Quick Vort" })).toBeNull();
  // No Children selection is a Brief Insight here, so that choice is unavailable.
  expect((within(guide).getByRole("button", { name: "Brief Insights" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(within(quick).getByRole("button", { name: "All" }));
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
  const short = screen.getByRole("button", { name: "Filter by length: 1–2 Pages" });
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

it("combines an audience with a reading length instead of replacing it", () => {
  setHomepage(false);
  state.loader.resources = [1,2,3,4,5,6].map(n => example(n, "Lech-Lecha"));
  state.loader.resources[1] = { ...state.loader.resources[1], audience: "Adults" };
  render(<Homepage />);
  const quick = within(screen.getByRole("group", { name: "Quick filters" }));
  const children = quick.getByRole("button", { name: "Children" });
  const short = screen.getByRole("button", { name: "Filter by length: 1–2 Pages" });
  fireEvent.click(children);
  fireEvent.click(short);
  expect(children.getAttribute("aria-pressed")).toBe("true");
  expect(short.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getAllByRole("link", { name: "Open PDF" }).map(a => a.getAttribute("href"))).toEqual(["/view/example-1/pdf"]);
  fireEvent.click(children);
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(2);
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
  fireEvent.click(screen.getByRole("button", { name: "Filter by length: 1–2 Pages" }));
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
  expect(screen.getByRole("status", { name: "Weekly collection status" })).toBeTruthy();
  expect(screen.queryByText("1 more publication expected.")).toBeNull();
  expect(screen.queryByRole("region", { name: "Coming this week" })).toBeNull();
});

it("keeps My Shabbos Table in selection order across filters and scopes it to the edition", () => {
  window.localStorage.removeItem("tftt.shabbos-table.v1");
  setHomepage(false);
  const view = render(<Homepage />);
  const pick = (n: number) => screen.getByRole("button", { name: "Add to My Shabbos Table: Sample Torah Sheet " + n });
  fireEvent.click(pick(2));
  fireEvent.click(pick(1));
  fireEvent.click(within(screen.getByRole("group", { name: "Quick filters" })).getByRole("button", { name: "Children" }));
  fireEvent.click(screen.getByRole("button", { name: /Review my table.*2 selected.*3 pages/ }));
  const list = within(screen.getByRole("dialog"));
  const packet = () => within(list.getByRole("list", { name: "Packet order" })).getAllByRole("link");
  expect(packet().map(el => el.textContent)).toEqual(["Sample Torah Sheet 2", "Sample Torah Sheet 1"]);
  fireEvent.click(list.getByRole("button", { name: "Remove Sample Torah Sheet 2" }));
  expect(packet()).toHaveLength(1);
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
  fireEvent.click(button("Add to My Shabbos Table: Parsha Puzzles"));
  fireEvent.click(button(/^Ready-made Shabbos selections/));
  const sets = within(screen.getByRole("region", { name: "Ready-made Shabbos selections" }));
  expect(sets.getAllByRole("listitem")).toHaveLength(5);
  expect(sets.getByText("4 PDFs · 8 pages")).toBeTruthy();
  fireEvent.click(button("Add set: A Quick Shabbos Table"));
  const list = () => within(within(screen.getByRole("dialog")).getByRole("list", { name: "Packet order" })).getAllByRole("link").map(el => el.textContent);
  expect(list()).toEqual(["Parsha Puzzles", "The Illustrated Parsha", "Parsha Questions & Answers"]);
  fireEvent.click(button("Continue browsing"));
  expect(screen.getAllByText(/^Still to add: /).length).toBeGreaterThan(0);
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

 it("offers immediate audience choices and preserves the actual collection list", () => {
  setHomepage(false);
  render(<Homepage />);
  const audience = screen.getByRole("group", { name: "Choose an audience" });
  fireEvent.click(within(audience).getByRole("button", { name: "Browse Children selections" }));
  expect(within(screen.getByRole("group", { name: "Quick filters" })).getByRole("button", { name: "Children" }).getAttribute("aria-pressed")).toBe("true");
  expect(within(document.getElementById("weekly-publication-list")!).queryByRole("link", { name: "Sample Torah Sheet 2" })).toBeNull();
});

it("reorders My Shabbos Table with the arrow controls and keeps that order", () => {
  window.localStorage.removeItem("tftt.shabbos-table.v1");
  setHomepage(false);
  render(<Homepage />);
  for (const n of [1, 2, 3]) fireEvent.click(screen.getByRole("button", { name: "Add to My Shabbos Table: Sample Torah Sheet " + n }));
  fireEvent.click(screen.getByRole("button", { name: /Review my table/ }));
  const dialog = within(screen.getByRole("dialog"));
  const order = () => within(dialog.getByRole("list", { name: "Packet order" })).getAllByRole("link").map(el => el.textContent);
  fireEvent.click(dialog.getByRole("button", { name: "Move Sample Torah Sheet 3 up" }));
  expect(order()).toEqual(["Sample Torah Sheet 1", "Sample Torah Sheet 3", "Sample Torah Sheet 2"]);
  fireEvent.click(dialog.getByRole("button", { name: "Move Sample Torah Sheet 1 down" }));
  expect(order()).toEqual(["Sample Torah Sheet 3", "Sample Torah Sheet 1", "Sample Torah Sheet 2"]);
  // The first selection cannot move further up.
  fireEvent.click(dialog.getByRole("button", { name: "Move Sample Torah Sheet 3 up" }));
  expect(order()).toEqual(["Sample Torah Sheet 3", "Sample Torah Sheet 1", "Sample Torah Sheet 2"]);
  expect(JSON.parse(window.localStorage.getItem("tftt.shabbos-table.v1")!).ids).toHaveLength(3);
  expect(dialog.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toContain(encodeURIComponent("utm_campaign=shabbos-table-share"));
  window.localStorage.removeItem("tftt.shabbos-table.v1");
});

it("searches the weekly collection as the reader types and offers past editions when nothing matches", () => {
  setHomepage(false);
  render(<Homepage />);
  const all = screen.getAllByRole("link", { name: "Open PDF" }).length;
  const box = screen.getByRole("searchbox", { name: /Search this week.s publications/ });
  fireEvent.change(box, { target: { value: "Sheet 2" } });
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(1);
  fireEvent.change(box, { target: { value: "zzzz nothing" } });
  expect(screen.queryAllByRole("link", { name: "Open PDF" })).toHaveLength(0);
  expect(screen.getByRole("link", { name: "Search past editions" })).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: "Clear search" })[0]!);
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(all);
});

it("remembers the list layout on this device and resets it on request", () => {
  setHomepage(false);
  const first = render(<Homepage />);
  fireEvent.click(screen.getByRole("button", { name: "List view" }));
  expect(document.getElementById("weekly-publication-list")!.dataset["view"]).toBe("list");
  first.unmount();
  render(<Homepage />);
  expect(document.getElementById("weekly-publication-list")!.dataset["view"]).toBe("list");
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect(document.getElementById("weekly-publication-list")!.dataset["view"]).toBe("card");
  expect(window.localStorage.getItem("tftt.weekly-preferences.v1")).toBeNull();
});

it("opens My Shabbos Table and My Favorites from the menu addresses", async () => {
  window.localStorage.removeItem("tftt.shabbos-table.v1");
  setHomepage(false);
  state.location = { href: "/#my-shabbos-table", hash: "my-shabbos-table", state: {} };
  render(<Homepage />);
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Continue browsing" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  // A repeat tap leaves the address unchanged, so it arrives as a request.
  act(() => requestPersonalView("my-shabbos-table"));
  expect(screen.getByRole("dialog")).toBeTruthy();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Continue browsing" }));
  act(() => requestPersonalView("my-favorites"));
  expect(screen.getByText("Showing My Favorites only")).toBeTruthy();
  state.location = { href: "/", hash: "", state: {} };
});

it("starts phones with twelve publications and shows the rest on request or while searching", () => {
  window.sessionStorage.clear();
  setHomepage(false);
  state.loader.resources = Array.from({ length: 15 }, (_, index) => example(index + 1, "Lech-Lecha"));
  render(<Homepage />);
  const list = document.getElementById("weekly-publication-list")!;
  const hidden = () => Array.from(list.querySelectorAll("article")).filter(card => card.className.includes("max-sm:!hidden")).length;
  expect(hidden()).toBe(3);
  fireEvent.change(screen.getByRole("searchbox", { name: /Search this week.s publications/ }), { target: { value: "a" } });
  expect(hidden()).toBe(0);
  fireEvent.change(screen.getByRole("searchbox", { name: /Search this week.s publications/ }), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Show more (3)" }));
  expect(hidden()).toBe(0);
  expect(screen.queryByRole("button", { name: /^Show more/ })).toBeNull();
  window.sessionStorage.clear();
});

describe("Concept A integration with homepage loader and actual welcome", () => {
  const HISTORY="tftt.welcome.catalogue.v2";
  const seed=()=>window.localStorage.setItem(HISTORY,JSON.stringify({week:"2026-10-24",reading:"lech-lecha",ids:["example-1"]}));
  beforeEach(()=>{
    window.localStorage.removeItem(HISTORY);window.localStorage.removeItem(HISTORY+".visited");
    let queue=Promise.resolve();
    Object.defineProperty(navigator,"locks",{configurable:true,value:{request:(_key:string,fn:()=>void)=>{const p=queue.then(fn);queue=p.catch(()=>{});return p;}}});
  });
  afterEach(()=>{delete (navigator as any).locks;vi.restoreAllMocks();});
  it("only counts current-reading IDs; welcome precedes the single H1",async()=>{
    setHomepage(false);state.loader.renderedAt=Date.now();
    state.loader.resources.push(example(99,"Noach"));seed();
    await act(async()=>{render(<Homepage/>);});
    const welcome=screen.getByRole("region",{name:"Welcome"});
    expect(within(welcome).getByText("3 new publications since your last visit.")).toBeTruthy();
    expect(welcome.compareDocumentPosition(screen.getByRole("heading",{level:1})) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole("heading",{level:1})).toHaveLength(1);
  });
  it("counts a combined week keyed both ways and a spelling variant exactly (F-01)",async()=>{
    setHomepage(false);state.loader.renderedAt=Date.now();
    state.loader.label="Parshas Vayakhel-Pekudei";state.loader.parshaKey="Vayakhel-Pekudei";state.loader.readingDate="2027-03-06";
    state.loader.resources=[example(1,"Vayakhel-Pekudei"),example(2,"Vayakhel Pekudei"),example(3,"Parshas Vayakhel - Pekudei"),example(4,"Ki Sisa")];
    window.localStorage.setItem(HISTORY,JSON.stringify({week:"2027-03-06",reading:"vayakhel-pekudei",ids:["example-1"]}));
    await act(async()=>{render(<Homepage/>);});
    expect(within(screen.getByRole("region",{name:"Welcome"})).getByText("2 new publications since your last visit.")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(HISTORY)!).ids.sort()).toEqual(["example-1","example-2","example-3"]);
  });
  it("counts a spelling-variant row as part of this week (F-01)",async()=>{
    setHomepage(false);state.loader.renderedAt=Date.now();
    state.loader.label="Parshas Shemos";state.loader.parshaKey="Shemos";state.loader.readingDate="2027-01-02";
    state.loader.resources=[example(1,"Shemos"),example(2,"Shemot")];
    window.localStorage.setItem(HISTORY,JSON.stringify({week:"2027-01-02",reading:"shemos",ids:["example-1"]}));
    await act(async()=>{render(<Homepage/>);});
    expect(within(screen.getByRole("region",{name:"Welcome"})).getByText("1 new publication since your last visit.")).toBeTruthy();
  });
  it("does not announce or persist additions from explicitly failed route data",async()=>{
    setHomepage(false);state.loader.renderedAt=Date.now();state.loader.refreshFailed={failure:"timeout",attempts:2};seed();
    await act(async()=>{render(<Homepage/>);});
    expect(screen.getByRole("region",{name:"Welcome"}).textContent).not.toContain("new publications since");
    expect(JSON.parse(localStorage.getItem(HISTORY)!).ids).toEqual(["example-1"]);
  });
  it("does not announce or persist unvalidated cached SSR data while refresh is unavailable",async()=>{
    const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
    try{
      setHomepage(false);state.loader.renderedAt=Date.now()-60*60_000;seed();
      await act(async()=>{render(<Homepage/>);});
      expect(screen.getByRole("region",{name:"Welcome"}).textContent).not.toContain("new publications since");
      expect(JSON.parse(localStorage.getItem(HISTORY)!).ids).toEqual(["example-1"]);
    }finally{visibility.mockRestore();}
  });
  it("keeps old SSR neutral until the existing refresh confirms the exact updated catalogue",async()=>{
    const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
    try{
      setHomepage(false);state.loader.renderedAt=Date.now()-60*60_000;seed();
      let complete!:(value:any)=>void;
      vi.mocked(listHomepageWeek).mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
      await act(async()=>{render(<Homepage/>);});
      expect(screen.getByRole("region",{name:"Welcome"}).textContent).not.toContain("new publications since");
      expect(JSON.parse(localStorage.getItem(HISTORY)!).ids).toEqual(["example-1"]);
      expect(complete).toBeTypeOf("function");
      await act(async()=>{complete({resources:[example(1,"Lech-Lecha"),example(2,"Lech-Lecha")],missingPublications:[],isFallback:false,fallbackParshaKey:null});});
      expect(within(screen.getByRole("region",{name:"Welcome"})).getByText("1 new publication since your last visit.")).toBeTruthy();
      expect(JSON.parse(localStorage.getItem(HISTORY)!).ids).toEqual(["example-1","example-2"]);
    }finally{visibility.mockRestore();}
  });
  it.each([undefined,Date.now()+60*60_000])("suppresses counts for an absent or implausibly future render timestamp (%s)",async(timestamp)=>{
    const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
    try{
      setHomepage(false);state.loader.renderedAt=timestamp;seed();
      await act(async()=>{render(<Homepage/>);});
      expect(screen.getByRole("region",{name:"Welcome"}).textContent).not.toContain("new publications since");
      expect(JSON.parse(localStorage.getItem(HISTORY)!).ids).toEqual(["example-1"]);
    }finally{visibility.mockRestore();}
  });
  it("preserves fallback PDFs but never counts them as new this week",async()=>{
    setHomepage(true);state.loader.renderedAt=Date.now();seed();
    await act(async()=>{render(<Homepage/>);});
    expect(screen.getByRole("region",{name:"Welcome"}).textContent).not.toContain("new publications since");
    expect(screen.getByRole("heading",{level:1}).textContent).toContain("Noach");
    expect(screen.getAllByRole("link",{name:"Open PDF"}).length).toBeGreaterThan(0);
    expect(JSON.parse(localStorage.getItem(HISTORY)!).ids).toEqual(["example-1"]);
  });
});

// Captured by rendering these exact cases with main (ccff9cbb) homepage code, 30 Dec 2026.
const MAIN_STATUS_COPY: Record<string, Record<string, string | null>> = {
  "before release": {
    "eyebrow": "This Week's Parsha",
    "h1": "Parshas Lech-Lecha — Weekly Divrei Torah",
    "fallback": null,
    "upcoming": "Most selections are targeted for Thursday, October 22 at 8 PM ET.",
    "complete": null
  },
  "after release": {
    "eyebrow": "This Week's Parsha",
    "h1": "Parshas Lech-Lecha — Weekly Divrei Torah",
    "fallback": null,
    "upcoming": "1 more publication expected. Updated throughout the week. Additional selections will appear as they become available.",
    "complete": null
  },
  "fallback": {
    "eyebrow": "Latest Available Collection",
    "h1": "Parshas Noach — Weekly Divrei Torah",
    "fallback": "Coming next: Parshas Lech-Lecha. Divrei Torah are being prepared and will appear as they are published. Full collection targeted for Thursday, October 22 at 8 PM ET.",
    "upcoming": null,
    "complete": null
  },
  "Yom Tov fallback": {
    "eyebrow": "Latest Available Collection",
    "h1": "Parshas Ha'azinu — Weekly Divrei Torah",
    "fallback": "Coming next: Sukkos. Divrei Torah are being prepared and will appear as they are published. Full collection targeted for Thursday, September 24 at 8 PM ET.",
    "upcoming": null,
    "complete": null
  },
  "complete": {
    "eyebrow": "This Week's Parsha",
    "h1": "Parshas Lech-Lecha — Weekly Divrei Torah",
    "fallback": null,
    "upcoming": null,
    "complete": "This week's collection is complete."
  }
};
describe("existing homepage status copy is unchanged by the welcome (F-02 copy snapshots)", () => {
  const at = (iso: string) => Date.parse(iso);
  const copy = () => {
    const h1 = screen.getByRole("heading", { level: 1 });
    const section = h1.closest("section")!;
    // P17: the status line moved from the hero into the small row below the start tiles.
    const pick = (label: string) => document.querySelector(`[aria-label="${label}"]`)?.textContent ?? null;
    return {
      eyebrow: h1.previousElementSibling?.textContent ?? null,
      h1: h1.textContent,
      fallback: [...section.querySelectorAll("p")].find(p => p.textContent?.startsWith("Coming next:"))?.textContent ?? null,
      upcoming: pick("Upcoming Divrei Torah"),
      complete: pick("Weekly collection status"),
    };
  };
  let visibility: { mockRestore: () => void } | null = null;
  beforeEach(() => { visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden"); });
  afterEach(() => { visibility?.mockRestore(); });
  const cases: Array<[string, () => void]> = [
    ["before release", () => { setHomepage(false); state.loader.progressFillStep = null; state.loader.renderedAt = at("2026-10-20T12:00:00-04:00"); }],
    ["after release", () => { setHomepage(false); state.loader.progressFillStep = null; state.loader.missingPublications = ["Toras Avigdor"]; state.loader.renderedAt = at("2026-10-23T10:00:00-04:00"); }],
    ["fallback", () => { setHomepage(true); state.loader.progressFillStep = null; state.loader.renderedAt = at("2026-10-20T12:00:00-04:00"); }],
    ["Yom Tov fallback", () => {
      setHomepage(true); state.loader.progressFillStep = null;
      Object.assign(state.loader, { label: "Sukkos", parshaKey: "Sukkos", readingDate: "2026-09-26", fallbackParshaLabel: "Parshas Ha'azinu", fallbackParshaKey: "Ha'azinu", resources: [1, 2].map(n => example(n, "Ha'azinu")), renderedAt: at("2026-09-22T12:00:00-04:00") });
    }],
    ["complete", () => {
      setHomepage(false); state.loader.progressFillStep = 100; state.loader.progressEta = "2026-10-22T20:00:00-04:00"; state.loader.renderedAt = at("2026-10-23T10:00:00-04:00");
      vi.mocked(getThursdayProgress).mockResolvedValueOnce({ fillStep: 100, eta: "2026-10-22T20:00:00-04:00" } as any);
    }],
  ];
  it.each(cases)("%s", async (name, arrange) => {
    arrange();
    await act(async () => { render(<Homepage />); });
    expect(copy()).toEqual(MAIN_STATUS_COPY[name]);
  });
});

it("shows Clear filters only after a choice and lists each length once", () => {
  setHomepage(false);
  state.loader.resources = [1,2,3,4,5,6].map(n => example(n, "Lech-Lecha"));
  render(<Homepage />);
  expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  const lengths = within(screen.getByRole("group", { name: "Filter by length" }));
  expect(lengths.getAllByRole("button", { name: "Filter by length: 1–2 Pages" })).toHaveLength(1);
  expect(screen.getAllByRole("button", { name: /1–2 Pages|One or Two Pages/ })).toHaveLength(1);
  fireEvent.click(lengths.getByRole("button", { name: "Filter by length: 1–2 Pages" }));
  expect(screen.getByRole("button", { name: "Clear filters" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  expect(screen.getAllByRole("link", { name: "Open PDF" })).toHaveLength(6);
});
