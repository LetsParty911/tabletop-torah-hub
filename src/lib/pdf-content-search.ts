// Deliberately limited to the nine owner-approved Miketz 5787 editions.
// The database also validates exact source identity, published status and review.
export const CONTENT_SEARCH_PILOT = {
  "0f80d083-0969-4f2d-8cc2-0900ba92c0fd": { title: "In the Margins", pages: 3 },
  "1c883acf-6c34-43ad-a523-ea5f19ac1d0e": { title: "Insights from the Chizkuni", pages: 1 },
  "f0d80133-77d6-4ff4-9c50-6947b7d819cf": { title: "Parsha Pearls from the Ramban", pages: 1 },
  "0e0c63b5-9bae-4aa7-a19f-d3d09573c215": { title: "Parsha Puzzles", pages: 2 },
  "72aadf1b-6637-49ce-988c-809448f5bb1d": { title: "Parsha Questions & Answers", pages: 2 },
  "bdea09c2-2c1d-437f-a4f4-d9c919e8dde1": { title: "Questions Beneath the Surface", pages: 4 },
  "008ec33a-e7c0-4826-b60c-e26dd9d1ab0c": { title: "Stories for the Shabbos Table", pages: 3 },
  "f5037cf3-a24a-47f6-9cee-6c999f15c066": { title: "The Illustrated Parsha", pages: 1 },
  "ed9d38ec-56b6-432d-95ff-9a9a39db49ee": { title: "Treasures from the Medrash", pages: 1 },
} as const;
export const CONTENT_SEARCH_MAX_LENGTH = 200;
export const CONTENT_SEARCH_MAX_RESULTS = 9;
export type PdfContentHit = { id: string; title: string; pageNumbers: number[] };
export type PdfContentSearchResult =
  | { status: "ok"; hits: PdfContentHit[] }
  | { status: "unavailable" | "invalid" | "unsupported"; hits: [] };
const VARIANTS: Readonly<Record<string, string>> = {
  miketz: "mikeitz", mikketz: "mikeitz", mikaitz: "mikeitz", vayeitzei: "vayetzei",
  bereshit: "bereishis", shabbat: "shabbos", midrash: "medrash", joseph: "yosef",
  moses: "moshe", jacob: "yaakov", yaakov: "yaakov", pharaoh: "paroh", paro: "paroh",
  dreams: "dream", dreamed: "dream", brothers: "brother", goblets: "goblet",
  storehouses: "storehouse", candles: "candle", lamps: "lamp", lights: "light",
  mitzvot: "mitzvah", mitzvos: "mitzvah", mitzvahs: "mitzvah",
  hanukkah: "chanukah", hanukah: "chanukah", chanukkah: "chanukah",
};
export type QueryResult = { status: "ok"; tokens: string[] } | { status: "invalid" | "unsupported" };
export function normalizePdfContentQuery(query: string): QueryResult {
  if (query.length > CONTENT_SEARCH_MAX_LENGTH) return { status: "invalid" };
  const normalized = query.normalize("NFKD").toLowerCase().replace(/ß/g, "ss").replace(/[\p{M}\p{Cf}]/gu, "");
  // Do not silently drop Hebrew or other non-Latin letters from mixed queries.
  if (/[\u0590-\u05ff]/u.test(query) || [...normalized].some((c) => /[\p{L}\p{N}]/u.test(c) && !/[a-z0-9]/.test(c))) {
    return { status: "unsupported" };
  }
  const words = normalized.match(/[a-z0-9]+/g) ?? [];
  const tokens = [...new Set(words.map((word) => Object.hasOwn(VARIANTS, word) ? VARIANTS[word] : word))].sort();
  if (tokens.length < 1 || tokens.length > 8 || tokens.some((word) => word.length > 100)) return { status: "invalid" };
  return { status: "ok", tokens };
}
export function publicPdfContentHits(rows: unknown): PdfContentHit[] {
  if (!Array.isArray(rows) || rows.length > CONTENT_SEARCH_MAX_RESULTS) throw new Error("Invalid search response");
  const seen = new Set<string>();
  return rows.map((row: unknown) => {
    if (!row || typeof row !== "object") throw new Error("Invalid search row");
    const r = row as Record<string, unknown>;
    const id = r.pdf_id;
    if (typeof id !== "string" || !Object.hasOwn(CONTENT_SEARCH_PILOT, id) || seen.has(id)) throw new Error("Unexpected search edition");
    seen.add(id);
    const meta = CONTENT_SEARCH_PILOT[id as keyof typeof CONTENT_SEARCH_PILOT];
    const numbers = r.page_numbers;
    if (!Array.isArray(numbers) || !numbers.length || numbers.length > meta.pages ||
      numbers.some((n, index) => typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > meta.pages ||
        (index > 0 && n <= numbers[index - 1])) || r.matching_pages !== numbers.length) {
      throw new Error("Invalid search pages");
    }
    // Never forward raw database fields, search tokens, snippets or internal metadata.
    return { id, title: meta.title, pageNumbers: numbers as number[] };
  });
}

/** Count only unique, currently eligible, allowlisted editions with matching
 * page counts. Unknown/malformed coverage is not equivalent to zero. */
export function verifiedPdfSearchCoverage(rows: unknown): number | null {
  if (!Array.isArray(rows) || rows.length > CONTENT_SEARCH_MAX_RESULTS) return null;
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object") return null;
    const { pdf_id: id, page_count: pages } = row as Record<string, unknown>;
    if (typeof id !== "string" || !Object.hasOwn(CONTENT_SEARCH_PILOT, id) || seen.has(id)) return null;
    if (pages !== CONTENT_SEARCH_PILOT[id as keyof typeof CONTENT_SEARCH_PILOT].pages) return null;
    seen.add(id);
  }
  return seen.size;
}
