export const WEEKLY_SEARCH_LIMIT = 120;
export type WeeklyView = "cards" | "list";
export const WEEKLY_VIEW_KEY = "tftt.weekly-view.v1";

function normalize(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/['’‘״׳]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function matchesWeeklySearch(query: string, fields: readonly (string | null | undefined)[]): boolean {
  const terms = normalize(query.slice(0, WEEKLY_SEARCH_LIMIT)).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const searchable = normalize(fields.filter(Boolean).join(" "));
  return terms.every(term => searchable.includes(term));
}

export function parseWeeklyView(value: string | null): WeeklyView {
  return value === "list" ? "list" : "cards";
}
