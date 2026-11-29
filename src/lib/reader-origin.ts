import type { MouseEvent } from "react";
import type { ResolvedArchiveSearch } from "@/lib/archive-search";
import type { ChooserKey } from "@/lib/table-chooser";

type ListFilters = Pick<ResolvedArchiveSearch, "audience" | "length" | "type">;
export type ReaderListState =
  | (ListFilters & { kind: "home"; edition: string; publication: string; filtersOpen: boolean; showAllResources: boolean; showRecommendationChooser: boolean; selectedChooser: ChooserKey | null })
  | (ListFilters & { kind: "collection" })
  | { kind: "archive" };

export type ReaderOrigin = {
  readerId: string;
  href: string;
  sourceKey: string;
  sourceIndex: number;
  scrollY: number;
  list: ReaderListState;
};

type EntryState = { __TSR_key?: string; key?: string; __TSR_index?: number; tfttReaderOrigin?: string };
type StorageReader = Pick<Storage, "getItem">;
export const READER_ORIGIN_STORAGE_KEY = "tftt:reader-origin:v1";

function entryKey(state: EntryState | null | undefined) {
  return state?.__TSR_key ?? state?.key;
}

/** Only public catalogue paths are permitted; never accept an external return URL. */
export function safeReaderOriginHref(href: string): string | null {
  if (!href.startsWith("/") || href.startsWith("//") || /[\\\x00-\x20]/.test(href)) return null;
  try {
    const url = new URL(href, "https://torahforthetable.com");
    if (url.origin !== "https://torahforthetable.com") return null;
    if (!/^(?:\/|\/archive\/?|\/(?:parsha|yom-tov)\/[a-z0-9-]+\/\d{4}\/?$)$/.test(url.pathname)) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

function isListState(value: unknown): value is ReaderListState {
  if (!value || typeof value !== "object") return false;
  const list = value as Record<string, unknown>;
  if (list.kind === "archive") return true;
  if (list.kind !== "home" && list.kind !== "collection") return false;
  if (!["All", "Children", "Families", "Adults"].includes(String(list.audience))) return false;
  if (!["All", "short", "medium", "long", "study"].includes(String(list.length))) return false;
  if (typeof list.type !== "string") return false;
  if (list.kind === "collection") return true;
  return typeof list.edition === "string" && typeof list.publication === "string"
    && typeof list.filtersOpen === "boolean" && typeof list.showAllResources === "boolean"
    && typeof list.showRecommendationChooser === "boolean"
    && (list.selectedChooser === null || ["quick", "kids", "family", "story", "deeper"].includes(String(list.selectedChooser)));
}

function listMatchesHref(list: ReaderListState, href: string) {
  const path = href.split(/[?#]/, 1)[0];
  return list.kind === "home" ? path === "/" : list.kind === "archive"
    ? /^\/archive\/?$/.test(path)
    : /^\/(?:parsha|yom-tov)\//.test(path);
}

export function makeReaderOrigin(id: string, href: string, state: EntryState | null, scrollY: number, list: ReaderListState): ReaderOrigin | null {
  const safeHref = safeReaderOriginHref(href);
  const key = entryKey(state);
  const index = state?.__TSR_index;
  if (!id || !safeHref || !key || typeof index !== "number" || !Number.isInteger(index) || index < 0
    || !Number.isFinite(scrollY) || scrollY < 0 || !isListState(list) || !listMatchesHref(list, safeHref)) return null;
  return { readerId: id, href: safeHref, sourceKey: key, sourceIndex: index, scrollY, list };
}

export function parseReaderOrigin(raw: string | null): ReaderOrigin | null {
  try {
    if (!raw) return null;
    const record = JSON.parse(raw) as ReaderOrigin;
    if (!record || typeof record.readerId !== "string" || typeof record.href !== "string"
      || typeof record.sourceKey !== "string" || !isListState(record.list)) return null;
    return makeReaderOrigin(record.readerId, record.href, { __TSR_key: record.sourceKey, __TSR_index: record.sourceIndex }, record.scrollY, record.list);
  } catch {
    return null;
  }
}

function readOrigin(storage: StorageReader): ReaderOrigin | null {
  try { return parseReaderOrigin(storage.getItem(READER_ORIGIN_STORAGE_KEY)); } catch { return null; }
}

/** The reader marker must belong to a genuine, immediately preceding list entry. */
export function originForReader(id: string, state: EntryState | null, storage: StorageReader): ReaderOrigin | null {
  const origin = readOrigin(storage);
  if (!origin || state?.tfttReaderOrigin !== id || origin.readerId !== id
    || state.__TSR_index !== origin.sourceIndex + 1 || !entryKey(state) || entryKey(state) === origin.sourceKey) return null;
  return origin;
}

/** A filter snapshot is restored only on its original history entry, not on a fresh visit. */
export function originForList(href: string, state: EntryState | null, storage: StorageReader, kind: ReaderListState["kind"], edition?: string): ReaderOrigin | null {
  const origin = readOrigin(storage);
  if (!origin || origin.list.kind !== kind || origin.href !== safeReaderOriginHref(href)
    || entryKey(state) !== origin.sourceKey || state?.__TSR_index !== origin.sourceIndex) return null;
  if (origin.list.kind === "home" && origin.list.edition !== edition) return null;
  return origin;
}

export function isOrdinaryReaderClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey
    && !event.shiftKey && !event.altKey && (!event.currentTarget.target || event.currentTarget.target === "_self");
}

function browserHref() { return window.location.pathname + window.location.search + window.location.hash; }

export function rememberReaderOrigin(id: string, list: ReaderListState, event: MouseEvent<HTMLAnchorElement>): void {
  if (!isOrdinaryReaderClick(event)) return;
  try {
    const origin = makeReaderOrigin(id, browserHref(), window.history.state, window.scrollY, list);
    if (origin) window.sessionStorage.setItem(READER_ORIGIN_STORAGE_KEY, JSON.stringify(origin));
  } catch { /* Storage is optional. The normal edition back link remains available. */ }
}

export function currentReaderOrigin(id: string, state: EntryState | null): ReaderOrigin | null {
  if (typeof window === "undefined") return null;
  try { return originForReader(id, state, window.sessionStorage); } catch { return null; }
}

export function currentListOrigin(kind: ReaderListState["kind"], edition?: string): ReaderOrigin | null {
  if (typeof window === "undefined") return null;
  try { return originForList(browserHref(), window.history.state, window.sessionStorage, kind, edition); } catch { return null; }
}
