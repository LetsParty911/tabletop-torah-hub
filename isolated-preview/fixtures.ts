import { TFTT_ORIGINAL_EDITION_SERIES } from "@/lib/tftt-originals";
export type Scenario = "pending" | "live";
export const scenario: Scenario = (new URLSearchParams(window.location.search).get("scenario") === "live" || /^\/view\/b0000000-/.test(window.location.pathname)) ? "live" : "pending";
export const readingDate = "2026-12-26";
export const label = "Parshas Vayechi";
export const parshaKey = "Vayechi";
const fallback = scenario === "pending";
export const fixtureId = (i: number, edition: Scenario = scenario) => `${edition === "pending" ? "a" : "b"}0000000-0000-4000-8000-${String(i).padStart(12,"0")}`;
const sample = (i: number) => {
  const series = TFTT_ORIGINAL_EDITION_SERIES[i - 1];
  const title = series?.title ?? (i === 10 ? "Keep Smiling by" : i === 11 ? "Reb Nosson Tzvis Legendary Phrase R Yehuda Zev Klein" : i === 12 ? "Sample Brief Insights" : `Sample Torah Sheet ${i}`);
  const audience = i % 3 === 1 ? "Children" : i % 3 === 2 ? "Families" : "Adults";
  const format = i === 12 ? "Brief Insights" : i === 2 ? "Questions & Answers" : i === 4 ? "Stories" : i % 3 === 0 ? "Insights" : "Stories";
  return { id: fixtureId(i), title, parsha_key: fallback ? "Vayigash" : "Vayechi", jewish_year: 5787,
    publication: series?.title ?? "Synthetic test series " + i, publication_id: series?.id ?? `c0000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    publisher: series ? "Torah For The Table" : i === 10 ? "Nissi Merenstein" : i === 11 ? "R' Yehuda Zev Klein" : "Synthetic sample publisher",
    subtitle: null, url: "/view/" + fixtureId(i) + "/pdf", summary_quick: null, summary_full: null, content_type: format,
    summary_audio_path: null, primary_category: null, tags: [], description: "Synthetic sample for testing layout and print flow; no actual Torah text.",
    audience, format_type: format, page_count: i % 4 + 1, badge: null, featured_slot: null, thumb_url: "/test-covers/" + fixtureId(i) + ".svg",
    small_thumb_url: null, weekOf: fallback ? "2026-12-19" : readingDate, createdAt: "2026-12-18", updatedAt: "2026-12-20" };
};
export const resources = Array.from({ length: fallback ? 37 : 12 }, (_, i) => sample(i + 1));
export const announcement = { enabled: true, text: "Isolated fixture — no actual publications or subscriptions", linkUrl: null, linkLabel: null };
export const progress = { fillStep: fallback ? 0 : 100, eta: "2026-12-24T20:00:00-05:00" };
export const week = { resources, missingPublications: [], isFallback: fallback, fallbackParshaKey: fallback ? "Vayigash" : null };
export const home = { ...week, label, parshaKey, fallbackParshaLabel: fallback ? "Parshas Vayigash" : null,
  subscriberCount: null, readingDate, upcomingAfterYomTovKey: null, nextReadingDate: null, announcement,
  progressFillStep: progress.fillStep, progressEta: progress.eta, hiddenGem: null, renderedAt: Date.parse("2026-12-20T18:00:00-05:00") };
export const getReader = (id: string) => {
  const pdf = resources.find(r => r.id === id);
  if (!pdf) return null;
  return { pdf, isCurrentWeek: !fallback, currentJewishYear: 5787, currentReadingDate: readingDate,
    publicationContext: { publication: { id: pdf.publication_id, name: pdf.publication, publisher: pdf.publisher }, related: [] },
    relatedParsha: [], originalHtml: null };
};
export const brief = { label, parshaKey, current: [], publishedPdfs: fallback ? [] : resources.filter(r=>r.content_type === "Brief Insights").map(r => ({ ...r, publication_name:r.publication })) };