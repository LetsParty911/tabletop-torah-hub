// Guided homepage chooser: "What would you like for your Shabbos table?"
//
// Pure selection + copy helpers so the homepage stays presentational and the
// logic stays testable. Chooser categories derive from resource metadata; the
// homepage starter row uses the canonical TFTT original publication IDs.

import { normalizeAudiences, audienceDisplay } from "@/lib/audience";
import { formatTypeLabel } from "@/lib/format-labels";
import { displayContentType } from "@/lib/collection-status";
import { TFTT_ORIGINAL_EDITION_SERIES, TFTT_ORIGINAL_SERIES, FORTHCOMING_TFTT_ORIGINALS, PARSHA_PUZZLES_PUBLICATION_ID, type TfttOriginalSeries } from "@/lib/tftt-originals";
import { readingChronoIndex } from "@/lib/parshiyos";

export type ChooserResource = {
  id: string;
  title: string;
  publisher: string | null;
  subtitle: string | null;
  summary_quick: string | null;
  content_type: string | null;
  primary_category: string | null;
  publication: string | null;
  publication_id?: string | null;
  tags: string[];
  description: string | null;
  audience: string | null;
  format_type: string | null;
  page_count: number | null;
  jewish_year?: number | null;
  featured_slot: string | null;
};

export type ChooserKey = "quick" | "kids" | "family" | "story" | "deeper";

export const CHOOSERS: ReadonlyArray<{
  key: ChooserKey;
  label: string;
  blurb: string;
  /** featured_slot value preferred for this chooser, when curated. */
  featuredSlot: string | null;
}> = [
  { key: "quick", label: "Quick Vort", blurb: "Something I can read and share in a few minutes.", featuredSlot: "quickest" },
  { key: "kids", label: "For the Kids", blurb: "Questions, stories and Torah children can participate in.", featuredSlot: "children" },
  { key: "family", label: "Family Table", blurb: "Something everyone around the table can enjoy.", featuredSlot: "family" },
  { key: "story", label: "A Good Story", blurb: "A memorable story to share at the meal.", featuredSlot: null },
  { key: "deeper", label: "Deeper Learning", blurb: "A more substantial insight to learn and discuss.", featuredSlot: "deeper" },
];

function haystack(r: ChooserResource): string {
  return [
    r.title,
    r.subtitle,
    r.description,
    r.summary_quick,
    r.content_type,
    r.format_type,
    r.primary_category,
    r.publication,
    ...(r.tags ?? []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function score(r: ChooserResource, key: ChooserKey): number {
  const text = haystack(r);
  const audiences = normalizeAudiences(r.audience, r.title, r.publication_id);
  const pages = typeof r.page_count === "number" ? r.page_count : null;
  const slot = (r.featured_slot ?? "").trim().toLowerCase();
  const chooser = CHOOSERS.find((c) => c.key === key);
  let s = 0;

  if (chooser?.featuredSlot && slot === chooser.featuredSlot) s += 60;

  switch (key) {
    case "quick":
      if (pages !== null) s += pages <= 2 ? 40 : pages <= 4 ? 28 : pages <= 8 ? 10 : 0;
      if (/vort|short|brief insight|quick/.test(text)) s += 25;
      if (/long study|in depth|in-depth/.test(text)) s -= 20;
      break;
    case "kids":
      if (audiences.includes("Children")) s += 45;
      if (/child|kid|question|quiz|game|story/.test(text)) s += 20;
      if (audiences.includes("Adults")) s -= 25;
      break;
    case "family":
      if (audiences.includes("Families")) s += 45;
      if (/family|table|all ages|everyone/.test(text)) s += 18;
      break;
    case "story":
      if (/stor(y|ies)|mashal|maaseh|tale/.test(text)) s += 45;
      if (audiences.includes("Families") || audiences.includes("Children")) s += 10;
      break;
    case "deeper":
      if (audiences.includes("Adults")) s += 35;
      if (/depth|iyun|analysis|essay|shiur|halach|machshav|study/.test(text)) s += 22;
      if (pages !== null && pages >= 8) s += 18;
      if (pages !== null && pages <= 2) s -= 15;
      break;
  }
  return s;
}

const norm = (v: string | null | undefined) =>
  (v ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");

/** Structured metadata only: format/content type, category and tags. */
function structuredTerms(r: ChooserResource): string[] {
  const qa = r.content_type === "Questions & Answers";
  return [qa ? null : formatTypeLabel(r.format_type), formatTypeLabel(r.content_type), r.primary_category, ...(r.tags ?? [])]
    .map(norm)
    .filter(Boolean);
}

const STORY = /^(stories|story|good_story|maaseh|maasei|maasim|mashal|meshalim|tale|tales)$/;
const QUICK = /^(brief_insights|short_vorts?|quick_vorts?|quick|vorts?|brief|quickest)$/;

/**
 * Exhaustive category membership from explicit structured metadata.
 * Page count and prose never force an item into a category.
 */
function qualifies(r: ChooserResource, key: ChooserKey): boolean {
  const terms = structuredTerms(r);
  const audiences = normalizeAudiences(r.audience, r.title, r.publication_id);
  const slot = norm(r.featured_slot);
  const has = (re: RegExp) => terms.some((t) => re.test(t));
  switch (key) {
    case "quick":
      return slot === "quickest" || has(QUICK);
    case "kids":
      return audiences.includes("Children");
    case "family":
      return audiences.includes("Families");
    case "story":
      return has(STORY);
    case "deeper":
      return audiences.includes("Adults");
  }
}

/** Every current-week resource in the chosen category, strongest explicit matches first. */
export function pickRecommendations<T extends ChooserResource>(
  resources: readonly T[],
  key: ChooserKey,
  limit = Infinity,
): T[] {
  return resources
    .filter((r) => qualifies(r, key))
    .map((r, index) => ({
      r,
      index,
      s: score(r, key) + (key === "story" && norm(formatTypeLabel(r.format_type)) === "stories" ? 50 : 0),
    }))
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.r);
}

/**
 * Homepage "Start here" showcase: the configured TFTT-owned weekly original
 * series, in fixed order. Ownership is decided strictly by the canonical
 * `publication_id` (see TFTT_ORIGINAL_EDITION_SERIES), never by title, so renamed
 * issues (e.g. "Parsha Questions & Answers") still match and look-alike
 * third-party titles never do.
 *
 * Callers must pass only the current week's published PDFs. An absent series
 * simply leaves its slot out — no third-party or older-week substitute — and
 * reappears automatically once that week's issue is published.
 */
export type StarterSelection<T extends ChooserResource> = {
  key: ChooserKey;
  label: string;
  resource: T;
};

const STARTER_SERIES_META: Record<string, { key: ChooserKey; label: string }> = {
  [FORTHCOMING_TFTT_ORIGINALS.pictures.id!]: { key: "family", label: "The Illustrated Parsha" },
  [TFTT_ORIGINAL_SERIES[0].id]: { key: "kids", label: "Parsha Questions & Answers" },
  [PARSHA_PUZZLES_PUBLICATION_ID]: { key: "kids", label: "Parsha Puzzles" },
  [TFTT_ORIGINAL_SERIES[1].id]: { key: "story", label: "Shabbos Stories" },
  [TFTT_ORIGINAL_SERIES[2].id]: { key: "deeper", label: "In the Margins" },
  [TFTT_ORIGINAL_SERIES[3].id]: { key: "deeper", label: "Parsha Pearls from the Ramban" },
};

export function pickStarterSelections<T extends ChooserResource & { publication_id?: string | null }>(
  resources: readonly T[],
): StarterSelection<T>[] {
  const picks: StarterSelection<T>[] = [];
  for (const series of TFTT_ORIGINAL_EDITION_SERIES) {
    const resource = resources.find((r) => r.publication_id === series.id);
    if (!resource) continue;
    const meta = STARTER_SERIES_META[series.id];
    if (!meta) continue;
    picks.push({ key: meta.key, label: meta.label, resource });
  }
  return picks;
}

/**
 * Editorial shortcuts for the homepage's displayed, published edition.
 * The caller supplies the server-selected collection (live or explicitly
 * labeled fallback). Never use title matching or reach into another edition.
 */
export function pickStartHereSelections<T extends ChooserResource & { publication_id?: string | null; parsha_key?: string | null; jewish_year?: number | null }>(
  resources: readonly T[],
) {
  const gem = pickWeeklyHiddenGem(resources);
  const definitions = [
    { key: "pictures", label: "Start Here", series: FORTHCOMING_TFTT_ORIGINALS.pictures },
    { key: "favorite", label: "Family Favorite", series: TFTT_ORIGINAL_SERIES[0] },
    { key: "puzzles", label: "Solve Together", series: FORTHCOMING_TFTT_ORIGINALS.puzzles },
    { key: "story", label: "A Story to Share", series: TFTT_ORIGINAL_SERIES[1] },
    { key: "gem", label: "This Week's Hidden Gem", series: gem ?? { id: null, title: "" } },
  ] as const;

  // Four family-friendly flagships first, followed by one rotating deeper-learning gem.
  return definitions.flatMap(({ key, label, series }) => {
    const resource = series.id ? resources.find(row => row.publication_id === series.id) : undefined;
    return resource ? [{ key, label, seriesTitle: series.title, resource }] : [];
  }).slice(0, 5);
}

/**
 * Hidden Gem candidates: the underexposed originals, excluding the flagship
 * and the two favorites that keep their own shortcuts. Fixed editorial
 * rotation order (stable within a Parsha week, next candidate the next week).
 */
// Preserve the existing deeper-learning rotation independently of list ordering.
export const HIDDEN_GEM_ROTATION: readonly string[] = [
  FORTHCOMING_TFTT_ORIGINALS.chizkuni.id!,
  TFTT_ORIGINAL_SERIES[3].id,
  FORTHCOMING_TFTT_ORIGINALS.medrash.id!,
  FORTHCOMING_TFTT_ORIGINALS.questions.id!,
  TFTT_ORIGINAL_SERIES[2].id,
];

/** Stable week number from the edition's own parsha + year (no clock, no click data). */
export function hiddenGemWeekIndex(parshaKey: string | null | undefined, jewishYear: number | null | undefined): number | null {
  if (!parshaKey || typeof jewishYear !== "number") return null;
  const chrono = readingChronoIndex(parshaKey);
  return chrono < 0 ? null : jewishYear * 100 + chrono;
}

/**
 * One available Hidden Gem for the displayed week. Editorial fallback rotation
 * (no impression data at render): consecutive weeks start on consecutive
 * candidates, so a week only repeats last week's gem when nothing else is
 * published. Returns null when no candidate edition is available.
 */
export function pickWeeklyHiddenGem<T extends { publication_id?: string | null; parsha_key?: string | null; jewish_year?: number | null }>(
  resources: readonly T[],
): TfttOriginalSeries | null {
  const first = resources.find((r) => r.parsha_key && typeof r.jewish_year === "number");
  const week = hiddenGemWeekIndex(first?.parsha_key, first?.jewish_year);
  if (week === null) return null;
  const n = HIDDEN_GEM_ROTATION.length;
  for (let step = 0; step < n; step += 1) {
    const id = HIDDEN_GEM_ROTATION[(week + step) % n]!;
    if (resources.some((r) => r.publication_id === id)) return TFTT_ORIGINAL_EDITION_SERIES.find((s) => s.id === id) ?? null;
  }
  return null;
}

/**
 * One concise, user-facing sentence explaining why this piece might suit the
 * table. Prefers real editorial copy before any generic fallback.
 */
export function chooseReason(r: ChooserResource): string {
  const quick = r.summary_quick?.trim();
  if (quick) return quick;
  const description = r.description?.trim();
  if (description) return description;

  const text = haystack(r);
  const audiences = normalizeAudiences(r.audience, r.title, r.publication_id);
  const pages = typeof r.page_count === "number" ? r.page_count : null;

  if (audiences.includes("Children") || /question|child|kid/.test(text))
    return "Questions that make it easy to get children participating at the table.";
  if (/stor(y|ies)|maaseh|mashal/.test(text))
    return "A memorable story to share around the family table.";
  if ((pages !== null && pages <= 2) || /vort|short|brief insight/.test(text))
    return "A short piece you can read and share in just a few minutes.";
  if (audiences.includes("Adults") || (pages !== null && pages >= 8))
    return "A more substantial piece for deeper Shabbos learning.";
  return "A handpicked Dvar Torah for this week's Shabbos table.";
}

/** Compact "Children · Brief Insights · 3 pages" style meta line. */
export function chooserMetaLine(r: ChooserResource): string | null {
  const parts = [
    audienceDisplay(r.audience, r.title, r.publication_id),
    displayContentType(r.content_type, r.format_type, formatTypeLabel),
    typeof r.page_count === "number" ? `${r.page_count} ${r.page_count === 1 ? "page" : "pages"}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}
