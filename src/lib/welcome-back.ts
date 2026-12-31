/**
 * P27 part 4: "Your table last week". Uses only what the reader's own browser already
 * keeps (My Shabbos Table lists, this device only). No identifier, no new request
 * beyond the public publication lookup the Earlier weeks list already makes.
 */
import { PARSHIYOS, YOM_TOV_KEYS } from "./parshiyos";
import { toParshaComparableKey } from "./parsha-normalize";
import type { SavedList } from "./shabbos-table-store";

/** Which series each publication on the reader's table belongs to: id -> series id, on this device only. */
export const SERIES_KEY = "tftt.table-series.v1";
export const WELCOME_BACK_DISMISSED_KEY = "tftt.welcome-back.dismissed.v1";
const MAX_SERIES = 400;
/** "Last week" means a list saved in the last 16 days: a reader away for a month gets no stale card. */
export const LAST_WEEK_MS = 16 * 24 * 60 * 60 * 1000;

type Store = Pick<Storage, "getItem" | "setItem">;
const validId = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id);

export function readSeries(storage: Store): Record<string, string> {
  try {
    const raw = JSON.parse(storage.getItem(SERIES_KEY) ?? "null");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([id, series]) => validId(id) && validId(series))) as Record<string, string>;
  } catch { return {}; }
}

/** Remember the series of publications on this week's table. Writes only when something is new; keeps the newest entries. */
export function rememberSeries(storage: Store, pairs: ReadonlyArray<readonly [string, string | null | undefined]>): void {
  try {
    const known = readSeries(storage);
    const fresh = pairs.filter((pair): pair is readonly [string, string] => validId(pair[0]) && validId(pair[1]) && known[pair[0]] !== pair[1]);
    if (!fresh.length) return;
    for (const [id] of fresh) delete known[id];
    const entries = [...Object.entries(known), ...fresh.map(([id, series]) => [id, series] as const)].slice(-MAX_SERIES);
    storage.setItem(SERIES_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* storage unavailable: the card falls back to titles */ }
}

/** The most recent earlier list, if it was saved recently enough to call it "last week". */
export function lastWeekList(earlier: readonly SavedList[], now: number): SavedList | null {
  const list = earlier[0];
  if (!list || !list.items.length || !Number.isFinite(list.updatedAt) || now - list.updatedAt > LAST_WEEK_MS || list.updatedAt > now + 60_000) return null;
  return list;
}

const READINGS = new Set([...PARSHIYOS, ...YOM_TOV_KEYS].flatMap(key => key.split(/\s*-\s*/)).map(toParshaComparableKey).filter(Boolean));
/** A title without its parsha name, year or "Parshas": "Parsha Pearls from the Ramban – Shemos 5787" -> "parsha pearls from the ramban". */
export function seriesTitleKey(title: string): string {
  const words = title.toLowerCase().replace(/[’'`]/g, "").split(/[^a-z0-9&]+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const one = words[i]!, two = i + 1 < words.length ? one + words[i + 1] : "";
    if (/^5\d{3}$/.test(one) || one === "parshas" || one === "parashat" || one === "parshat") continue;
    if (two && READINGS.has(toParshaComparableKey(two))) { i++; continue; }
    if (READINGS.has(toParshaComparableKey(one))) continue;
    out.push(one);
  }
  return out.join(" ");
}

export type ThisWeek = { id: string; title: string; publication_id?: string | null; page_count?: number | null };
export type LastWeekRow = { lastId: string; lastTitle: string; match: ThisWeek | null };

/** For each publication on last week's table, this week's issue of the same series (by series id, else by title). */
export function matchLastWeek(
  list: SavedList,
  titles: Readonly<Record<string, string>>,
  series: Readonly<Record<string, string>>,
  thisWeek: readonly ThisWeek[],
): LastWeekRow[] {
  const used = new Set<string>();
  return list.items.map((item, index) => {
    const lastTitle = item.title ?? titles[item.id] ?? `Saved publication ${index + 1}`;
    const already = thisWeek.find(r => r.id === item.id);
    const bySeries = series[item.id] ? thisWeek.find(r => !used.has(r.id) && r.publication_id === series[item.id]) : undefined;
    const key = item.title ?? titles[item.id] ? seriesTitleKey(lastTitle) : "";
    const byTitle = !bySeries && key.length >= 4 ? thisWeek.find(r => !used.has(r.id) && seriesTitleKey(r.title) === key) : undefined;
    const match = already ?? bySeries ?? byTitle ?? null;
    if (match) used.add(match.id);
    return { lastId: item.id, lastTitle, match };
  });
}

export function welcomeBackDismissed(storage: Store, week: string): boolean {
  try { return storage.getItem(WELCOME_BACK_DISMISSED_KEY) === week; } catch { return false; }
}
export function dismissWelcomeBack(storage: Store, week: string): void {
  try { storage.setItem(WELCOME_BACK_DISMISSED_KEY, week); } catch { /* unavailable */ }
}
