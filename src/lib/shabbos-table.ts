export type TableIssue = { id: string; title: string; page_count: number | null };

export const TABLE_SHARE_PARAM = "table";
export const TABLE_SHARE_MAX = 40;
const SHARED_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Swap one selection with its neighbour; out-of-range moves change nothing. */
export function moveTableItem(ids: readonly string[], index: number, direction: -1 | 1): string[] {
  const target = index + direction;
  const moved = ids[index];
  const swapped = ids[target];
  if (moved === undefined || swapped === undefined) return [...ids];
  const next = [...ids];
  next[index] = swapped;
  next[target] = moved;
  return next;
}

/** Where each selection falls in the combined PDF; unknown once a page count is missing. */
export function packetPageRanges(items: readonly TableIssue[]): Array<string | null> {
  let next: number | null = 1;
  return items.map((item) => {
    if (next === null || !item.page_count || item.page_count < 1) {
      next = null;
      return null;
    }
    const first: number = next;
    const last = first + item.page_count - 1;
    next = last + 1;
    return first === last ? `page ${first}` : `pages ${first}–${last}`;
  });
}

/** Reads `?table=<id>.<id>` keeping the sender's order; anything malformed is dropped. */
export function parseSharedTableParam(raw: string | null): { ids: string[]; invalid: boolean } {
  if (raw === null) return { ids: [], invalid: false };
  if (!raw.trim() || raw.length > 2000) return { ids: [], invalid: true };
  const ids: string[] = [];
  let invalid = false;
  for (const part of raw.split(".")) {
    const id = part.trim().toLowerCase();
    if (!SHARED_ID.test(id)) invalid = true;
    else if (!ids.includes(id) && ids.length < TABLE_SHARE_MAX) ids.push(id);
  }
  return { ids, invalid: invalid || !ids.length };
}

/** Keeps only publications in the collection on screen, in the shared order. */
export function resolveSharedTable(shared: { ids: readonly string[]; invalid: boolean }, available: readonly TableIssue[]) {
  const byId = new Map(available.map((item) => [item.id.toLowerCase(), item]));
  const items = shared.ids.flatMap((id) => byId.get(id) ?? []);
  return { items, unavailable: shared.ids.length - items.length, invalid: shared.invalid };
}

export function buildSharedTableUrl(origin: string, ids: readonly string[], source: "whatsapp" | "copy-link"): string {
  const url = new URL("/", origin);
  url.searchParams.set(TABLE_SHARE_PARAM, ids.slice(0, TABLE_SHARE_MAX).join("."));
  url.searchParams.set("utm_source", source);
  url.searchParams.set("utm_medium", "share");
  url.searchParams.set("utm_campaign", "shabbos-table-share");
  url.hash = "this-weeks-collection";
  return url.toString();
}

export function sharedTableWhatsAppHref(edition: string, items: readonly TableIssue[], url: string): string {
  const text = `My Shabbos Table for ${edition} — ${items.length} ${items.length === 1 ? "publication" : "publications"} from Torah For The Table, ready to print: ${url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function pageSummary(items: TableIssue[]) {
  const count = items.reduce((n, r) => n + (r.page_count && r.page_count > 0 ? r.page_count : 0), 0);
  if (items.some(r => !r.page_count || r.page_count < 1)) return count ? count + "+ pages" : "Page count pending";
  return count + (count === 1 ? " page" : " pages");
}

// Do not synthesize Open PDF clicks or reuse the retired bundle metrics.
// A fresh public route request checks availability for each issue.
export async function prepareTable(items: TableIssue[], edition: string, signal: AbortSignal,
  progress: (message: string) => void) {
  if (!items.length) throw new Error("Choose a publication first.");
  const { PDFDocument } = await import("pdf-lib");
  const output = await PDFDocument.create();
  for (const [i, item] of items.entries()) {
    signal.throwIfAborted();
    progress(`Preparing ${i + 1} of ${items.length} · ${item.title}`);
    const request = new AbortController();
    const stop = () => request.abort();
    signal.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(stop, 45000);
    try {
      const response = await fetch("/view/" + encodeURIComponent(item.id) + "/pdf", {
        credentials: "same-origin", cache: "no-store", signal: request.signal,
      });
      if (!response.ok) throw new Error();
      const bytes = await response.arrayBuffer();
      signal.throwIfAborted();
      const source = await PDFDocument.load(bytes);
      if (!source.getPageCount()) throw new Error();
      const pages = await output.copyPages(source, source.getPageIndices());
      pages.forEach(page => output.addPage(page));
    } catch {
      signal.throwIfAborted();
      throw new Error(`Couldn’t prepare “${item.title}”. Try again, open it individually, or remove it from your list.`);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
  }
  signal.throwIfAborted();
  progress("Finishing your print copy…");
  output.setTitle("My Shabbos Table — " + edition);
  const bytes = new Uint8Array(await output.save());
  signal.throwIfAborted();
  return { blob: new Blob([bytes.buffer], { type: "application/pdf" }), pages: output.getPageCount() };
}
