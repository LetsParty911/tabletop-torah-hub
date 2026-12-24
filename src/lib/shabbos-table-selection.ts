const PREFIX = "my-shabbos-table=";
const MAX_IDS = 50;
const MAX_LINK_LENGTH = 5000;
const validId = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id);

export function moveTableIssue(ids: string[], id: string, direction: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ids.length) return ids;
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export type SharedTable = { week: string; ids: string[] };
export function tableShareLink(origin: string, week: string, ids: string[]): string | null {
  if (!week || week.length > 100 || !ids.length || ids.length > MAX_IDS || !ids.every(validId)) return null;
  const url = new URL("/", origin);
  url.hash = PREFIX + encodeURIComponent(JSON.stringify({ week, ids: [...new Set(ids)] }));
  return url.href.length <= MAX_LINK_LENGTH ? url.href : null;
}

export function hasTableShareHash(hash: string): boolean {
  return hash.replace(/^#/, "").startsWith(PREFIX);
}

export function parseTableShareLink(value: string, origin: string): SharedTable | null {
  if (!value || value.length > MAX_LINK_LENGTH) return null;
  try {
    const url = new URL(value.trim(), origin);
    if (url.origin !== origin || url.pathname !== "/" || !hasTableShareHash(url.hash)) return null;
    const data: unknown = JSON.parse(decodeURIComponent(url.hash.slice(PREFIX.length + 1)));
    if (!data || typeof data !== "object") return null;
    const { week, ids } = data as Partial<SharedTable>;
    if (typeof week !== "string" || !week || week.length > 100 || !Array.isArray(ids) ||
        !ids.length || ids.length > MAX_IDS || !ids.every(validId)) return null;
    return { week, ids: [...new Set(ids)] };
  } catch { return null; }
}

export function availableSharedIds(shared: SharedTable, week: string, available: readonly string[]): string[] {
  if (shared.week !== week) return [];
  const allowed = new Set(available);
  return shared.ids.filter(id => allowed.has(id));
}
