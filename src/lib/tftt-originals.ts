/**
 * Canonical CURRENT Torah For The Table weekly series.
 * IDs are real public.publications primary keys. Never identify ownership
 * by publication title alone: stored titles and historic editions can differ.
 */
export type TfttOriginalSeries = {
  id: string;
  title: string;
  shortDescription: string;
  expectation: string;
  /** One short scannable line for the compact homepage originals intro. */
  brief?: string;
};

export const TFTT_ORIGINAL_SERIES = [
  {
    id: "0fa3db5f-c153-4311-a007-415c3c022143",
    title: "Parsha Questions & Answers",
    brief: "20 Rashi-based questions and answers",
    shortDescription: "Twenty parsha questions with answers sourced from Rashi, for participation around the Shabbos table.",
    expectation: "Twenty Rashi-based questions and answers for the whole table.",
  },
  {
    id: "88719788-42fb-4e0b-a34b-3ea1868e750d",
    title: "Stories for the Shabbos Table",
    brief: "Three source-based stories, each with a question",
    shortDescription: "Three source-based stories from Chazal and Tanach, each with a question for the Shabbos table.",
    expectation: "Three Torah-source stories, each ending with a question to discuss.",
  },
  {
    id: "86d9b1b2-cebf-42e5-b623-dfc1b5c5b411",
    title: "In the Margins",
    brief: "Three insights from classical mefarshim",
    shortDescription: "Three classic commentaries on the parsha, with a thought and question for the table.",
    expectation: "Three insights from classical mefarshim and a question for the table.",
  },
  {
    id: "81b9fadd-3f96-43a2-b21d-6619567e8b1b",
    title: "Parsha Pearls from the Ramban",
    brief: "One Ramban explained in depth",
    shortDescription: "One Ramban fully unpacked, with one meaningful question for the Shabbos table.",
    expectation: "One Ramban, fully unpacked, and one question for the table.",
  },
] as const satisfies readonly TfttOriginalSeries[];

/** Short homepage line for a series; falls back to its expectation copy. */
export function seriesBrief(series: TfttOriginalSeries): string {
  return series.brief ?? series.expectation;
}

/**
 * Registration point for the three new Originals. The canonical IDs below
 * were verified against the external production publication catalog.
 * No title-based ownership guessing and no synthetic publication IDs.
 */
export const PARSHA_IN_PICTURES_PUBLICATION_ID = "19ad2855-de08-47b2-a327-c3191a6e67b9";

export const PARSHA_PUZZLES_PUBLICATION_ID = "acb756a2-fceb-4380-a678-40853c58340d";

export const FORTHCOMING_TFTT_ORIGINALS: Record<"chizkuni" | "medrash" | "questions" | "pictures" | "puzzles", Omit<TfttOriginalSeries, "id"> & { id: string | null }> = {
  chizkuni: {
    id: "a247e4ef-b79f-4967-b2a8-8000c8278ecb",
    title: "Insights from the Chizkuni",
    brief: "Distinctive explanations of familiar pesukim",
    shortDescription: "Explore the Chizkuni's distinctive readings of the Torah and the textual difficulties his explanations address.",
    expectation: "Focused insights from the Chizkuni's commentary.",
  },
  medrash: {
    id: "40e5fe38-3ca5-4f29-8d97-6542b3bd7899",
    title: "Treasures from the Medrash",
    brief: "Discover the teachings behind the Parsha",
    shortDescription: "Discover teachings from the Medrash that illuminate the people, events, and meaning of the weekly Parsha.",
    expectation: "Source-based teachings from Chazal.",
  },
  questions: {
    id: "805a1953-841e-4e12-a9fd-cc17a7ad3200",
    title: "Questions Beneath the Surface",
    brief: "Difficult questions and source-based answers",
    shortDescription: "Explore challenging Parsha questions through carefully researched Torah sources and clear reasoning.",
    expectation: "In-depth questions, analysis, and answers.",
  },
  puzzles: {
    id: PARSHA_PUZZLES_PUBLICATION_ID,
    title: "Parsha Puzzles",
    brief: "Six no-writing puzzles for the Shabbos table",
    shortDescription: "Six Shabbos-friendly parsha puzzles featuring visual challenges, logical reasoning and Torah discovery. No writing required. Answers and optional bonus challenges included.",
    expectation: "Six puzzles, optional bonus challenges and a reverse-side answer key.",
  },
  pictures: {
    id: PARSHA_IN_PICTURES_PUBLICATION_ID,
    title: "The Illustrated Parsha",
    brief: "An illustrated journey through the Parsha and Rashi",
    shortDescription: "An illustrated journey through the weekly Parsha and Rashi for the whole family.",
    expectation: "A one-page illustrated guide to the Parsha and Rashi.",
  },
};

/**
 * Fixed default editorial order of the active originals (owner-reviewed,
 * 2026-12-01: The Illustrated Parsha first, then least- to most-clicked).
 * Stable by design; change only on deliberate review. IDs, never titles.
 */
export const TFTT_ORIGINAL_EDITORIAL_ORDER: readonly string[] = [
  PARSHA_IN_PICTURES_PUBLICATION_ID,
  PARSHA_PUZZLES_PUBLICATION_ID,
  "a247e4ef-b79f-4967-b2a8-8000c8278ecb", // Insights from the Chizkuni
  "81b9fadd-3f96-43a2-b21d-6619567e8b1b", // Parsha Pearls from the Ramban
  "40e5fe38-3ca5-4f29-8d97-6542b3bd7899", // Treasures from the Medrash
  "805a1953-841e-4e12-a9fd-cc17a7ad3200", // Questions Beneath the Surface
  "86d9b1b2-cebf-42e5-b623-dfc1b5c5b411", // In the Margins
  "88719788-42fb-4e0b-a34b-3ea1868e750d", // Stories for the Shabbos Table
  "0fa3db5f-c153-4311-a007-415c3c022143", // Parsha Questions & Answers
];

/** 0-based editorial rank of an active original, or -1 for anything else. */
export function originalEditorialRank(publicationId: string | null | undefined): number {
  return publicationId ? TFTT_ORIGINAL_EDITORIAL_ORDER.indexOf(publicationId) : -1;
}

/**
 * Sort value that pins active originals first, in editorial order, and leaves
 * every other row at its existing value (third-party order unchanged).
 * `title` is a fallback only for title-only lists whose titles are already the
 * canonical original names; it never decides ownership.
 */
export function editorialSortValue(
  publicationId: string | null | undefined,
  fallback: number,
  title?: string | null,
): number {
  let rank = originalEditorialRank(publicationId);
  if (rank < 0 && !publicationId && title) {
    const key = title.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const series = TFTT_ORIGINAL_SERIES_ALL.find((s) => s.title.toLowerCase().replace(/[^a-z0-9]+/g, "") === key);
    rank = series ? originalEditorialRank(series.id) : -1;
  }
  return rank >= 0 ? -1000 + rank : fallback;
}

/** Only verified registered publication IDs are eligible to supply editions. */
const TFTT_ORIGINAL_SERIES_ALL: readonly TfttOriginalSeries[] = [
  ...TFTT_ORIGINAL_SERIES,
  ...Object.values(FORTHCOMING_TFTT_ORIGINALS).flatMap((s) =>
    s.id ? [{ ...s, id: s.id }] : [],
  ),
];

/** Registered originals, listed in the fixed editorial order. */
export const TFTT_ORIGINAL_EDITION_SERIES: readonly TfttOriginalSeries[] = [...TFTT_ORIGINAL_SERIES_ALL].sort(
  (a, b) => originalEditorialRank(a.id) - originalEditorialRank(b.id),
);

/**
 * Legacy detective editions remain in the archive and may appear in a
 * last-week fallback collection. They are no longer part of the active four.
 * Never delete/rewrite historic publication IDs or analytics.
 */
export const PARSHA_DETECTIVE_PUBLICATION_ID = "20900013-b70f-4091-8026-d5a05131ded8";
export const PARSHA_DETECTIVE_SERIES_COPY = {
  title: "The Parsha Detective",
  shortDescription: "Illustrated Torah mysteries from earlier editions.",
  expectation: "Illustrated Torah mysteries for children and families.",
} as const;

/**
 * Reader-facing legacy text normalization: the former series name becomes
 * "Parsha Questions & Answers" and the older "Vayeitzei" spelling becomes the
 * site's "Vayetzei". Display only — stored PDFs, file paths, IDs and analytics
 * stay untouched.
 */
export function renameLegacySeriesText<T extends string | null | undefined>(value: T): T {
  return (typeof value === "string"
    ? value
        .replace(/\bParsha Challenge\b/gi, TFTT_ORIGINAL_SERIES[0].title)
        .replace(/\bChizkuni Insights\b/gi, FORTHCOMING_TFTT_ORIGINALS.chizkuni.title)
        .replace(/\b(?:The\s+)?Parsha\s+in\s+Pictures\b/gi, FORTHCOMING_TFTT_ORIGINALS.pictures.title)
        .replace(/\bVayeitzei\b/g, "Vayetzei")
        .replace(/\bVAYEITZEI\b/g, "VAYETZEI")
    : value) as T;
}

/** Ownership label lookup includes archived Detective only for historical attribution. */
export function tfttOriginalSeriesById(publicationId: string | null | undefined): TfttOriginalSeries | null {
  if (!publicationId) return null;
  const current = TFTT_ORIGINAL_EDITION_SERIES.find((series) => series.id === publicationId);
  if (current) return current;
  return publicationId === PARSHA_DETECTIVE_PUBLICATION_ID
    ? { id: PARSHA_DETECTIVE_PUBLICATION_ID, ...PARSHA_DETECTIVE_SERIES_COPY }
    : null;
}

/** Use approved series copy only when the edition has no description of its own. */
export function originalDescriptionFallback(publicationId: string | null | undefined, description: string | null | undefined): string | null {
  return description?.trim() ? description : tfttOriginalSeriesById(publicationId)?.shortDescription ?? null;
}
