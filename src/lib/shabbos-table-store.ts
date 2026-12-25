// Where My Shabbos Table selections are kept on the reader's own device.
//
// v1 held one `{ week, ids }` record, so the first tap in a new week replaced
// last week's list. v2 keeps one list per collection and never removes a list
// the reader did not clear.
//
// The v1 record is still written for the list in use. A tab opened before this
// change, or a rolled-back release, keeps working from it.

import { toParshaComparableKeys } from "./parsha-normalize";

export const TABLE_KEY_V1 = "tftt.shabbos-table.v1";
export const TABLE_KEY_V2 = "tftt.shabbos-table.v2";
export const TABLE_DAMAGED_KEY = "tftt.shabbos-table.damaged";
/** Menu links that open the saved list or the Favorites view on the homepage. */
export const TABLE_HASH = "my-shabbos-table";
export const FAVORITES_HASH = "my-favorites";

export type SavedItem = { id: string; title?: string; pages?: number | null };
export type SavedList = {
  week: string;
  label: string;
  updatedAt: number;
  items: SavedItem[];
  /** The reader's own list, kept when a shared list replaced it: what it held, and
   * which ids the shared list brought. Undefined keeps what is stored; null drops it. */
  replaced?: Replaced | null;
};
export type Replaced = { items: SavedItem[]; by: string[] };

/** `damaged`: something unreadable was found and set aside. `unavailable`: the browser refuses storage. */
export type StoreStatus = "ok" | "damaged" | "unavailable";
export type TableSnapshot = { lists: SavedList[]; status: StoreStatus };

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function cleanItems(raw: unknown): SavedItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((entry): SavedItem[] => {
    const record: Record<string, unknown> = isRecord(entry) ? entry : { id: entry };
    const id = record["id"];
    if (typeof id !== "string" || !id || seen.has(id)) return [];
    seen.add(id);
    const item: SavedItem = { id };
    if (typeof record["title"] === "string") item.title = record["title"];
    if (typeof record["pages"] === "number") item.pages = record["pages"];
    return [item];
  });
}

function cleanReplaced(raw: unknown): Replaced | undefined {
  if (!isRecord(raw)) return undefined;
  const items = cleanItems(raw["items"]);
  return items.length ? { items, by: cleanItems(raw["by"]).map((item) => item.id) } : undefined;
}

/** The reader's own list again, plus anything added since that the shared list did not bring. */
export function restoreReplaced(current: readonly SavedItem[], replaced: Replaced): SavedItem[] {
  const own = new Set(replaced.items.map((item) => item.id));
  const brought = new Set(replaced.by);
  return [...replaced.items, ...current.filter((item) => !own.has(item.id) && !brought.has(item.id))];
}

// The homepage shows one Sukkos-season collection under three reading names.
const SUKKOS_SEASON = ["Sukkos", "Shemini Atzeres", "Simchas Torah"].flatMap(toParshaComparableKeys);

/** The collection a list belongs to. Unchanged from the earlier format, except that
 * the Sukkos season shares one list instead of starting over at each name. */
export function tableWeekKey(parshaKey: string, jewishYear: number): string {
  const season = toParshaComparableKeys(parshaKey).some((key) => SUKKOS_SEASON.includes(key));
  return `${season ? "sukkos" : parshaKey.toLowerCase()}-${jewishYear}`;
}

/** undefined: nothing stored. null: stored but unreadable. */
function parse(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) ?? null;
  } catch {
    return null;
  }
}

type V2 = { lists: SavedList[]; damaged: boolean; ownV1: unknown[] };

function parseV2(value: unknown): V2 {
  if (value === undefined) return { lists: [], damaged: false, ownV1: [] };
  if (!isRecord(value) || !Array.isArray(value["lists"]))
    return { lists: [], damaged: true, ownV1: [] };
  // What the v1 record held before and after our last save (see writeTableList).
  const ownV1 = [value["v1"], value["v1Before"]].filter((raw) => raw !== undefined);
  let damaged = false;
  const lists = new Map<string, SavedList>();
  for (const entry of value["lists"]) {
    const items = isRecord(entry) ? cleanItems(entry["items"]) : [];
    if (!isRecord(entry) || typeof entry["week"] !== "string" || !entry["week"] || !items.length) {
      damaged = true;
      continue;
    }
    const replaced = cleanReplaced(entry["replaced"]);
    lists.set(entry["week"], {
      week: entry["week"],
      label: typeof entry["label"] === "string" ? entry["label"] : "",
      updatedAt: typeof entry["updatedAt"] === "number" ? entry["updatedAt"] : 0,
      items,
      ...(replaced ? { replaced } : {}),
    });
  }
  return { lists: [...lists.values()], damaged, ownV1 };
}

function keepCopy(storage: Store, raw: string) {
  try {
    storage.setItem(TABLE_DAMAGED_KEY, raw.slice(0, 20000));
  } catch {
    /* nothing more can be done; the original stays until the next save */
  }
}

export function readTable(storage: Store): TableSnapshot {
  let raw2: string | null;
  let raw1: string | null;
  try {
    raw2 = storage.getItem(TABLE_KEY_V2);
    raw1 = storage.getItem(TABLE_KEY_V1);
  } catch {
    return { lists: [], status: "unavailable" };
  }
  const v2 = parseV2(parse(raw2));
  let damaged = v2.damaged;
  if (v2.damaged && raw2 !== null) keepCopy(storage, raw2);

  const lists = v2.lists;
  // A v1 value we wrote (or saw before writing) is already reflected in v2.
  // Anything else came from a tab running the earlier code, so it is newer.
  const old = v2.ownV1.includes(raw1) ? undefined : parse(raw1);
  if (old !== undefined) {
    if (isRecord(old) && typeof old["week"] === "string" && Array.isArray(old["ids"])) {
      const items = cleanItems(old["ids"]);
      const index = lists.findIndex((list) => list.week === old["week"]);
      const current = lists[index];
      if (!current && items.length) {
        lists.push({ week: old["week"], label: "", updatedAt: 0, items });
      } else if (
        current &&
        items.length &&
        items.map((i) => i.id).join() !== current.items.map((i) => i.id).join()
      ) {
        const known = new Map(current.items.map((item) => [item.id, item]));
        lists[index] = { ...current, items: items.map((item) => known.get(item.id) ?? item) };
      }
    } else {
      damaged = true;
      if (raw1 !== null) keepCopy(storage, raw1);
    }
  }
  return { lists, status: damaged ? "damaged" : "ok" };
}

/**
 * Replace one collection's list. An empty list is the reader clearing it.
 * Other collections are re-read first so another tab's work is not lost.
 * Returns false when the browser would not store it.
 */
export function writeTableList(storage: Store, list: SavedList): boolean {
  const snapshot = readTable(storage);
  if (snapshot.status === "unavailable") return false;
  const others = snapshot.lists.filter((entry) => entry.week !== list.week);
  const existing = snapshot.lists.find((entry) => entry.week === list.week);
  const { replaced: change, ...rest } = list;
  const replaced = change === undefined ? existing?.replaced : change;
  const lists = list.items.length ? [...others, replaced ? { ...rest, replaced } : rest] : others;
  try {
    const v1Before = storage.getItem(TABLE_KEY_V1);
    const old = parse(v1Before);
    const v1 = list.items.length
      ? JSON.stringify({ week: list.week, ids: list.items.map((item) => item.id) })
      : isRecord(old) && old["week"] === list.week
        ? null
        : v1Before;
    // v2 first: it then holds every list even if the v1 write fails.
    storage.setItem(TABLE_KEY_V2, JSON.stringify({ version: 2, lists, v1, v1Before }));
    if (v1 === null) storage.removeItem(TABLE_KEY_V1);
    else if (v1 !== v1Before) storage.setItem(TABLE_KEY_V1, v1);
    return true;
  } catch {
    return false;
  }
}

/** Every saved list except the one on screen, newest first. */
export function earlierLists(lists: readonly SavedList[], week: string): SavedList[] {
  return lists
    .filter((list) => list.week !== week && list.items.length > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Move one visible selection by a place. Saved publications that are not on
 * screen keep their positions, so reordering can never drop them.
 */
export function reorderVisible(
  saved: readonly SavedItem[],
  visibleIds: readonly string[],
  index: number,
  direction: -1 | 1,
): SavedItem[] {
  const target = index + direction;
  const moved = visibleIds[index];
  const swapped = visibleIds[target];
  if (moved === undefined || swapped === undefined) return [...saved];
  const a = saved.findIndex((item) => item.id === moved);
  const b = saved.findIndex((item) => item.id === swapped);
  if (a < 0 || b < 0) return [...saved];
  const next = [...saved];
  next[a] = saved[b]!;
  next[b] = saved[a]!;
  return next;
}
