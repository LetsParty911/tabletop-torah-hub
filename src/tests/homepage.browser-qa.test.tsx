import React from "react";
import { page } from "vitest/browser";
import "../styles.css";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";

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
    useRouterState: ({ select }: any) => select({ location: { href: "/", hash: "", pathname: "/" } }),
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
// Keep real card click handling in the smoke tests; only passive impressions
// are disabled, so a details click can be distinguished from a PDF action.
vi.mock("@/hooks/use-publication-impression", async () => {
  const { useRef } = await import("react");
  return { usePublicationImpression: () => useRef(null) };
});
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
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn(), getSessionId: vi.fn(() => null), getVisitorId: vi.fn(() => null), isNewVisitor: vi.fn(() => true) }));
vi.mock("@/lib/hidden-gems.functions", () => ({ getCurrentHiddenGem: vi.fn(async () => null) }));

import { Route } from "../routes/index";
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
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.removeItem("tftt.shabbos-table.v1"); });


/* Non-production fixture: actual homepage/cards/actions/CSS, synthetic cover art.
   Never opens external links, calls real APIs, or uses live subscriber data. */
function seed() {
  setHomepage(false);
  window.localStorage.removeItem("tftt.shabbos-table.v1");
  state.loader.renderedAt = Date.now();
  state.loader.resources = ORIGINAL_PROMOTION_SERIES.map((series, index) => ({
    ...example(index + 1, "Lech-Lecha"),
    title: series.title, publication_id: series.publicationId,
    publication: series.title, jewish_year: 5787,
    publisher: "Torah For The Table", page_count: 2,
    thumb_url: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="400"><rect width="320" height="400" fill="#09213c"/><text x="160" y="200" font-size="32" fill="white" text-anchor="middle">QA fixture ' + (index + 1) + '</text></svg>'),
  }));
}
function cards() {
  return Array.from(document.querySelectorAll<HTMLElement>("#weekly-publication-list > article"));
}
async function ready(width: number, height: number) {
  await page.viewport(width, height);
  seed();
  // Fixture rendering should never need a backend.
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Network blocked by QA fixture"); }));
  render(<Homepage />);
  await waitFor(() => expect(cards()).toHaveLength(9));
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}
describe("credential-free homepage browser layout", () => {
  it.each([[390, 844], [1440, 900]])("keeps every card and action within the %ipx viewport", async (width, height) => {
    await ready(width, height);
    const list = document.getElementById("weekly-publication-list")!;
    const grid = getComputedStyle(list);
    expect(grid.display).toBe("grid");
    expect(grid.gridTemplateColumns.trim().split(/\s+/)).toHaveLength(width >= 640 ? 2 : 1);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth + 1);
    const all = cards();
    for (const card of all) {
      const area = card.getBoundingClientRect();
      expect(area.left).toBeGreaterThanOrEqual(-1);
      expect(area.right).toBeLessThanOrEqual(window.innerWidth + 1);
      const w = within(card);
      for (const action of [w.getByRole("link", { name: /^Open PDF in a new tab/ }), w.getByRole("button", { name: /^Favorite series:/ }), w.getByRole("button", { name: /^Share / }), w.getByRole("button", { name: /^My Shabbos Table:/ })]) {
        const box = action.getBoundingClientRect();
        expect(box.left).toBeGreaterThanOrEqual(area.left - 1);
        expect(box.right).toBeLessThanOrEqual(area.right + 1);
        expect(box.width).toBeGreaterThan(0);
        expect(box.height).toBeGreaterThan(0);
      }
    }
    if (width >= 640) {
      const last = all.at(-1)!.getBoundingClientRect(), parent = list.getBoundingClientRect();
      expect(Math.abs((last.left + last.right) / 2 - (parent.left + parent.right) / 2)).toBeLessThanOrEqual(2);
    }
    const images = [...list.querySelectorAll("img")];
    expect(images).toHaveLength(9);
    expect(images.filter(img => img.loading === "eager")).toHaveLength(1);
    console.info("QA_LAYOUT", JSON.stringify({ width: window.innerWidth, scrollWidth: document.documentElement.scrollWidth, columns: grid.gridTemplateColumns, cards: all.length, eager: images.filter(img => img.loading === "eager").length }));
  });
  it("preserves Favorites and My Shabbos Table in a real phone-width browser", async () => {
    await ready(390, 844);
    const favorite = screen.getByRole("button", { name: "Favorite series: The Illustrated Parsha" });
    fireEvent.click(favorite);
    expect(favorite.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "My Favorites (1)" }));
    await waitFor(() => expect(cards()).toHaveLength(1));
    const table = screen.getByRole("button", { name: "My Shabbos Table: The Illustrated Parsha" });
    fireEvent.click(table);
    expect(table.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /Review my table.*1 selected.*2 pages/ }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("link", { name: "The Illustrated Parsha" })).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Continue browsing" }));
    expect(JSON.parse(window.localStorage.getItem(FAVORITE_SERIES_STORAGE_KEY) || "[]")).toHaveLength(1);
  });
});
