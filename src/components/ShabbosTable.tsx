import { PACKET_READY_EVENT } from "@/lib/weekly-reminder";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Link2, MessageCircle, Plus, Printer, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { SITE_URL } from "@/lib/site-url";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { buildSharedTableUrl, moveTableItem, packetPageRanges, pageSummary, parseSharedTableParam, prepareTable, resolveSharedTable, sharedTableWhatsAppHref, TABLE_SHARE_PARAM, type TableIssue } from "@/lib/shabbos-table";
import { trackFp } from "@/lib/first-party-analytics";
import { tablePdfFailureReason, type MyTablePdfAction } from "@/lib/feature-adoption";
import { getPdfById } from "@/integrations/supabase/api.functions";
import { formatReadingLabel, PARSHIYOS, YOM_TOV_KEYS } from "@/lib/parshiyos";
import {
  earlierLists, readTable, reorderVisible, restoreReplaced, TABLE_KEY_V1, TABLE_KEY_V2, writeTableList,
  type Replaced, type SavedItem, type SavedList,
} from "@/lib/shabbos-table-store";

// Each call reaches for localStorage itself: some browsers throw on mere access.
const deviceStorage = {
  getItem: (key: string) => window.localStorage.getItem(key),
  setItem: (key: string, value: string) => window.localStorage.setItem(key, value),
  removeItem: (key: string) => window.localStorage.removeItem(key),
};

type TableOpenPlacement = "collection_nav" | "ready_made_selection" | "last_week_series" | "shared_link" | "sticky_review" | "menu" | "menu_link";

export function useShabbosTable(week: string, issues: TableIssue[], label = "") {
  const [saved, setSaved] = useState<{ week: string; lists: SavedList[] }>({ week: "", lists: [] });
  const [persistent, setPersistent] = useState(true);
  const [damaged, setDamaged] = useState(false);
  // A cleared list can be brought back until the next change in this tab.
  const [cleared, setCleared] = useState<{ items: SavedItem[]; replaced: Replaced | null } | null>(null);
  // The list the browser would not store. It outlives reloads caused by other tabs.
  const unsaved = useRef<SavedList | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  // Set by the Print shortcut on the review bar: the dialog opens and starts the print copy at once.
  const [printIntent, setPrintIntent] = useState(false);
  const [reviewDismissed, setReviewDismissed] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  // A list someone sent: read once from the address, never applied without a tap.
  const [sharedParam, setSharedParam] = useState<string | null>(null);
  const [sharedDismissed, setSharedDismissed] = useState(false);
  useEffect(() => {
    try { setSharedParam(new URLSearchParams(window.location.search).get(TABLE_SHARE_PARAM)); } catch { /* no shared list */ }
  }, []);
  const load = useCallback(() => {
    const snapshot = readTable(deviceStorage);
    const held = unsaved.current;
    setPersistent(snapshot.status !== "unavailable" && held?.week !== week);
    if (snapshot.status === "damaged") setDamaged(true);
    setSaved({
      week,
      lists: held ? [...snapshot.lists.filter(list => list.week !== held.week), ...(held.items.length ? [held] : [])] : snapshot.lists,
    });
  }, [week]);
  useEffect(() => {
    setOpen(false);
    setReviewDismissed(false);
    setCleared(null);
    load();
  }, [load]);
  // Keep two open tabs from overwriting one another.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === TABLE_KEY_V1 || event.key === TABLE_KEY_V2) load();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [load]);

  const byId = new Map(issues.map(r => [r.id, r]));
  const listed = (lists: SavedList[]) => lists.find(list => list.week === week)?.items ?? [];
  const stored = saved.week === week ? listed(saved.lists) : [];
  const replaced = (saved.week === week && saved.lists.find(list => list.week === week)?.replaced) || null;
  const items = stored.flatMap(item => byId.get(item.id) ?? []);
  const ids = items.map(r => r.id);
  // Saved but not on screen: kept, and shown so the reader can decide.
  const unavailable = stored.filter(item => !byId.has(item.id));

  const describe = (item: SavedItem): SavedItem => {
    const issue = byId.get(item.id);
    return issue ? { id: item.id, title: issue.title, pages: issue.page_count } : item;
  };
  /** The freshest copy of this collection's list, including other tabs' changes. */
  function current(): SavedItem[] {
    const snapshot = readTable(deviceStorage);
    return snapshot.status === "unavailable" || !persistent ? stored : listed(snapshot.lists);
  }
  function write(targetWeek: string, targetLabel: string, next: SavedItem[], updatedAt: number, change?: Replaced | null) {
    const list: SavedList = { week: targetWeek, label: targetLabel, updatedAt, items: next, ...(change === undefined ? {} : { replaced: change }) };
    const ok = writeTableList(deviceStorage, list);
    const kept: SavedList = { ...list, replaced: change === undefined ? replaced : change };
    unsaved.current = ok ? null : kept;
    setPersistent(ok);
    setSaved(previous => ({
      week,
      lists: ok ? readTable(deviceStorage).lists
        : [...previous.lists.filter(entry => entry.week !== targetWeek), ...(next.length ? [kept] : [])],
    }));
  }
  const save = (next: SavedItem[], change?: Replaced | null) => write(week, label, next.map(describe), Date.now(), change);

  function toggle(id: string) {
    const base = current();
    const removing = base.some(item => item.id === id);
    if (!removing) setReviewDismissed(false);
    setCleared(null);
    save(removing ? base.filter(item => item.id !== id) : [...base, { id }]);
    trackFp(removing ? "my_table_remove" : "my_table_add", { metadata: { feature: "shabbos_table", issue_id: id } });
  }
  function openTable(nextOpen: boolean, placement: TableOpenPlacement = "collection_nav", count = ids.length) {
    if (nextOpen && !open) {
      // Closing returns to whatever opened the dialog, not always the toolbar button.
      const active = typeof document === "undefined" ? null : document.activeElement;
      returnFocus.current = active instanceof HTMLElement && active !== document.body ? active : null;
      trackFp("my_table_open", { metadata: { feature: "shabbos_table", count, placement } });
    } else if (!nextOpen && open) trackFp("my_table_close", { metadata: { feature: "shabbos_table", count: ids.length } });
    setOpen(nextOpen);
  }
  function addSelection(selection: TableIssue[], placement: "ready_made_selection" | "last_week_series" = "ready_made_selection") {
    const base = current();
    const have = new Set(base.map(item => item.id));
    const added = [...new Set(selection.map(item => item.id))].filter(id => !have.has(id));
    if (added.length) {
      setReviewDismissed(false);
      setCleared(null);
      save([...base, ...added.map(id => ({ id }))]);
      for (const id of added) {
        trackFp("my_table_add", { metadata: { feature: "shabbos_table", issue_id: id, placement } });
      }
    }
    openTable(true, placement, ids.length + added.filter(id => byId.has(id)).length);
  }
  function move(index: number, direction: -1 | 1) {
    const base = current();
    const visible = base.filter(item => byId.has(item.id)).map(item => item.id);
    // Find the publication the reader tapped: another tab may have reordered since.
    const target = items[index];
    const at = target ? visible.indexOf(target.id) : -1;
    const next = reorderVisible(base, visible, at, direction);
    const title = target?.title;
    if (!title || next.map(item => item.id).join() === base.map(item => item.id).join()) return;
    setCleared(null);
    save(next);
    setAnnouncement(`${title} moved to position ${index + direction + 1} of ${ids.length}.`);
    trackFp("my_table_reorder", { metadata: { feature: "shabbos_table", direction: direction < 0 ? "up" : "down", count: ids.length } });
  }
  const sharedList = sharedParam === null ? null : resolveSharedTable(parseSharedTableParam(sharedParam), issues);
  const shared = sharedList && !sharedDismissed && !(sharedList.items.length > 0 && sharedList.items.map(item => item.id).join() === ids.join())
    ? sharedList : null;
  function applyShared() {
    if (!sharedList?.items.length) return;
    const base = current();
    const have = new Set(base.map(item => item.id));
    const next = sharedList.items.map(item => ({ id: item.id }));
    const brought = next.filter(item => !have.has(item.id)).map(item => item.id);
    // Keep the reader's own list on the device, so a reload cannot lose it. A second
    // shared list keeps the first backup: that one is still the reader's own.
    const backup = replaced
      ? { items: replaced.items, by: [...new Set([...replaced.by, ...next.map(item => item.id)])] }
      : base.length ? { items: base, by: next.map(item => item.id) } : null;
    setCleared(null);
    save(next, backup);
    setSharedDismissed(true);
    setReviewDismissed(false);
    for (const id of brought) {
      trackFp("my_table_add", { metadata: { feature: "shabbos_table", issue_id: id, placement: "shared_link" } });
    }
    openTable(true, "shared_link", next.length);
  }
  function clear() {
    const base = current();
    if (!base.length) return;
    setCleared({ items: base, replaced });
    save([], null);
    trackFp("my_table_remove", { metadata: { feature: "shabbos_table", count: base.length, action: "clear" } });
  }
  function undo() {
    const base = current();
    if (cleared) {
      // Keep anything added since, for instance in another tab.
      const have = new Set(cleared.items.map(item => item.id));
      save([...cleared.items, ...base.filter(item => !have.has(item.id))], cleared.replaced);
      setCleared(null);
    } else if (replaced) {
      save(restoreReplaced(base, replaced), null);
    }
  }
  // Opened from a link: wait until this collection's list has been read.
  const [openRequested, setOpenRequested] = useState(false);
  useEffect(() => {
    if (!openRequested || saved.week !== week) return;
    setOpenRequested(false);
    openTable(true, "menu_link");
    // openTable is recreated on every render; only the request and the loaded week matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequested, saved.week, week]);
  const requestOpen = useCallback(() => setOpenRequested(true), []);
  function removeEarlier(list: SavedList, id: string) {
    const fresh = readTable(deviceStorage).lists.find(entry => entry.week === list.week) ?? list;
    write(list.week, list.label, fresh.items.filter(item => item.id !== id), list.updatedAt);
    trackFp("my_table_remove", { metadata: { feature: "shabbos_table", issue_id: id, source: "earlier_week" } });
  }
  return {
    ready: saved.week === week, items, ids, unavailable, earlier: saved.week === week ? earlierLists(saved.lists, week) : [],
    addSelection, toggle, move, announcement, shared, applyShared, dismissShared: () => setSharedDismissed(true),
    sharedIds: sharedParam === null ? [] : parseSharedTableParam(sharedParam).ids,
    clear, undo, undoable: cleared ? "cleared" as const : replaced ? "replaced" as const : null, removeEarlier, damaged, returnFocus,
    open, setOpen: openTable, requestOpen, persistent, reviewDismissed, dismissReview: () => setReviewDismissed(true),
    printIntent, clearPrintIntent: () => setPrintIntent(false),
    openToPrint: () => { setPrintIntent(true); openTable(true, "sticky_review"); },
  };
}
export type Table = ReturnType<typeof useShabbosTable>;

export function TableChoice({ table, id, title, className = "" }: { table: Table; id: string; title: string; className?: string }) {
  const selected = table.ids.includes(id);
  // One wording everywhere: "Add to My Shabbos Table", then "✓ Added" for as long as
  // it stays on the table. The accessible name stays the same (a toggle with aria-pressed).
  const Icon = selected ? Check : Plus;
  return (
    <button type="button" aria-pressed={selected} aria-label={`Add to My Shabbos Table: ${title}`}
      title={selected ? "Remove from My Shabbos Table" : "Add to My Shabbos Table"}
      onClick={() => table.toggle(id)}
      className={`flex min-h-11 items-center justify-center gap-1 rounded-full border px-3 text-sm font-semibold leading-tight ${selected ? "border-primary bg-primary text-primary-foreground" : "border-accent/45 bg-background text-primary hover:bg-accent/10"} ${className}`}>
      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
      {selected ? "Added" : "Add to My Shabbos Table"}
    </button>
  );
}

/** Exported for the weekly "Ready in Minutes" selection (P27): same engine, own source and button label. */
export function PrintCopy({ items, edition, source, autoStart = false, onAutoStart, prepareLabel = "Prepare PDF to print" }: { items: TableIssue[]; edition: string; source?: "earlier_week" | "selection"; autoStart?: boolean; onAutoStart?: () => void; prepareLabel?: string }) {
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState<{ url: string; pages: number } | null>(null);
  const task = useRef<AbortController | null>(null);
  const url = useRef("");
  // One id per preparation ties its attempt, outcome, open and save together.
  const attempt = useRef("");
  const track = (action: MyTablePdfAction, extra: Record<string, unknown> = {}) =>
    trackFp("my_table_pdf", { metadata: { feature: "shabbos_table", action, attempt_id: attempt.current, count: items.length, ...(source ? { source } : {}), ...extra } });
  useEffect(() => () => {
    task.current?.abort();
    if (url.current) URL.revokeObjectURL(url.current);
  }, []);
  useEffect(() => {
    if (!autoStart) return;
    onAutoStart?.();
    void prepare();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);
  async function prepare() {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setError("");
    setProgress("Preparing your PDF…");
    attempt.current = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    track("prepare");
    const started = Date.now();
    try {
      const result = await prepareTable(items, edition, controller.signal, setProgress);
      if (controller.signal.aborted) return;
      url.current = URL.createObjectURL(result.blob);
      setReady({ url: url.current, pages: result.pages });
      track("ready", { pages: result.pages, duration_ms: Date.now() - started });
      // Lets the weekly reminder offer "Get this every week" right after a print copy is ready.
      try { window.dispatchEvent(new Event(PACKET_READY_EVENT)); } catch { /* optional */ }
    } catch (e) {
      if (!controller.signal.aborted) track("failed", { reason: tablePdfFailureReason(e), duration_ms: Date.now() - started });
      if (!controller.signal.aborted) setError(e instanceof Error && e.message.startsWith("Couldn’t prepare") ? e.message : "Couldn’t create the print copy. Try fewer selections or open them individually.");
    } finally {
      task.current = null;
      if (!controller.signal.aborted) setProgress("");
    }
  }
  const primary = "flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground";
  if (ready) {
    const pageLabel = `${ready.pages} ${ready.pages === 1 ? "page" : "pages"}`;
    const filename = `My Shabbos Table - ${edition}.pdf`;
    const quiet = "inline-flex min-h-11 items-center font-semibold text-primary underline";
    const openCopy = () => track("open", { pages: ready.pages });
    const saveCopy = () => track("save", { pages: ready.pages });
    // The print copy exists only in this browser's memory. Android often cannot
    // show it in a new tab (the reader lands on "page not found"), so Android
    // saves the file first. Opening it stays available underneath.
    return /Android/i.test(navigator.userAgent) ? (
      <div className="space-y-2 text-center">
        <a className={primary} href={ready.url} download={filename} onClick={saveCopy}><Printer aria-hidden="true" className="h-4 w-4" />Save PDF to print ({pageLabel})</a>
        <p role="status" className="text-sm">Then open it from your Downloads and choose Print. If nothing saves, open torahforthetable.com in Chrome and prepare it there.</p>
        <a className={quiet} href={ready.url} target="_blank" rel="noopener noreferrer" onClick={openCopy}>Open without saving</a>
      </div>
    ) : (
      <div className="space-y-2 text-center">
        <a className={primary} href={ready.url} target="_blank" rel="noopener noreferrer" onClick={openCopy}><Printer aria-hidden="true" className="h-4 w-4" />Open print copy ({pageLabel})</a>
        <p role="status" className="text-sm">Choose Print in the PDF viewer. On iPhone or iPad, tap Share, then Print.</p>
        <a className={quiet} href={ready.url} download={filename} onClick={saveCopy}>Save PDF</a>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      {progress && <p role="status" className="break-words text-sm">{progress}</p>}
      {/* Not a live region: the status above already announces each step. */}
      {progress && <p data-packet-wait="" className="text-sm text-muted-foreground">Putting your pages together, a few seconds.</p>}
      <button type="button" className={primary} disabled={!!progress} onClick={prepare}><Printer aria-hidden="true" className="h-4 w-4" />{progress ? "Preparing…" : prepareLabel}</button>
    </div>
  );
}

function ShareTable({ items, edition }: { items: TableIssue[]; edition: string }) {
  const [status, setStatus] = useState("");
  const ids = items.map(item => item.id);
  const count = ids.length;
  const outline = "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-accent/50 px-3 text-sm font-semibold text-primary hover:bg-accent/10";
  async function copy() {
    try {
      await navigator.clipboard.writeText(buildSharedTableUrl(SITE_URL, ids, "copy-link"));
      setStatus("Link copied. Anyone who opens it sees this list in this order.");
      trackFp("share_click", { metadata: { placement: "my_shabbos_table", share_method: "copy_link", count } });
    } catch { setStatus("Couldn’t copy the link on this device. Try WhatsApp instead."); }
  }
  return (
    <div>
      <p className="text-sm font-semibold text-primary">Share this list</p>
      <div className="mt-1 flex flex-wrap gap-2">
        <a className={outline} target="_blank" rel="noopener noreferrer"
          href={sharedTableWhatsAppHref(edition, items, buildSharedTableUrl(SITE_URL, ids, "whatsapp"))}
          onClick={() => trackFp("share_click", { metadata: { placement: "my_shabbos_table", share_method: "whatsapp", count } })}>
          <MessageCircle aria-hidden="true" className="h-4 w-4" />WhatsApp
        </a>
        <button type="button" className={outline} onClick={copy}><Link2 aria-hidden="true" className="h-4 w-4" />Copy link</button>
      </div>
      <p role="status" className="mt-1 min-h-4 text-xs text-muted-foreground">{status}</p>
    </div>
  );
}

/** "vayigash-5787" → "Parshas Vayigash 5787", for lists saved before a label was kept. */
export function weekName(week: string) {
  const match = /^(.*?)-(5\d{3})$/.exec(week);
  const name = match ? match[1]! : week.replace(/-\d{4}-\d{2}-\d{2}$/, "");
  // Week keys are stored in lower case; use the site's own spelling of the reading.
  const known = [...PARSHIYOS, ...YOM_TOV_KEYS].find(key => key.toLowerCase() === name.toLowerCase());
  return `${known ? formatReadingLabel(known) : "An earlier collection"}${match ? ` ${match[2]}` : ""}`;
}

/** Titles for publications that are only known by id. `ids` is comma separated; "" looks up nothing. */
function useTitles(ids: string) {
  const [found, setFound] = useState<Record<string, { title: string; pages: number | null }>>({});
  useEffect(() => {
    if (!ids) return;
    let cancelled = false;
    void Promise.all(ids.split(",").map(async id => {
      try {
        const { pdf } = await getPdfById({ data: { id } });
        return pdf ? ([id, { title: pdf.title, pages: pdf.page_count }] as const) : null;
      } catch { return null; }
    })).then(rows => {
      if (!cancelled) setFound(Object.fromEntries(rows.flatMap(row => (row ? [row] : []))));
    });
    return () => { cancelled = true; };
  }, [ids]);
  return found;
}

function EarlierTable({ table, list }: { table: Table; list: SavedList }) {
  const [open, setOpen] = useState(false);
  // Lists saved by the earlier format hold ids only: look the titles up once.
  const found = useTitles(open ? list.items.filter(item => !item.title).map(item => item.id).join() : "");
  const items: TableIssue[] = list.items.map((item, index) => ({
    id: item.id,
    title: item.title ?? found[item.id]?.title ?? `Saved publication ${index + 1}`,
    page_count: item.pages ?? found[item.id]?.pages ?? null,
  }));
  const name = list.label || weekName(list.week);
  return (
    <li className="py-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm font-semibold text-primary">
        <span className="min-w-0 break-words">{name}</span>
        <span className="shrink-0 text-xs font-normal text-muted-foreground">{items.length} saved · {open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div className="space-y-2 pb-1">
          <ol className="space-y-1">
            {items.map(item => (
              <li key={item.id} className="flex items-center gap-2">
                <a className="min-w-0 flex-1 break-words text-sm text-primary underline underline-offset-2" href={`/view/${item.id}`} target="_blank" rel="noopener noreferrer">{item.title}</a>
                <button type="button" aria-label={`Remove ${item.title} from ${name}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-muted" onClick={() => table.removeEarlier(list, item.id)}><X aria-hidden="true" className="h-4 w-4" /></button>
              </li>
            ))}
          </ol>
          <PrintCopy key={items.map(item => item.id).join()} items={items} edition={name} source="earlier_week" />
        </div>
      )}
    </li>
  );
}

function EarlierTables({ table }: { table: Table }) {
  if (!table.earlier.length) return null;
  return (
    <details className="rounded-lg border border-accent/40 px-3">
      <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-primary">Earlier weeks ({table.earlier.length})</summary>
      <ul className="max-h-[40dvh] divide-y overflow-y-auto">
        {table.earlier.map(list => <EarlierTable key={list.week} table={table} list={list} />)}
      </ul>
    </details>
  );
}

/** Shown when the page was opened from a shared My Shabbos Table link. */
export function SharedTableNotice({ table }: { table: Table }) {
  const shared = table.shared;
  // A list from another week: offer the publications themselves, so the link is not a dead end.
  const elsewhere = shared && !shared.items.length ? table.sharedIds.slice(0, 12) : [];
  const titles = useTitles(elsewhere.join());
  if (!shared) return null;
  const count = shared.items.length;
  const quiet = "min-h-11 px-2 text-sm font-semibold text-primary underline underline-offset-2";
  return (
    <section aria-labelledby="shared-table-heading" className="mt-3 rounded-xl border border-accent bg-card px-3 py-3 text-sm sm:px-4">
      <h3 id="shared-table-heading" className="font-serif text-lg font-bold text-primary">A Shabbos Table was shared with you</h3>
      {count > 0 ? (
        <>
          <p className="mt-1 text-muted-foreground">
            {count} {count === 1 ? "publication" : "publications"} · {pageSummary(shared.items)}, in the sender’s order.
            {shared.unavailable > 0 && ` ${shared.unavailable} more ${shared.unavailable === 1 ? "is" : "are"} no longer in this collection and ${shared.unavailable === 1 ? "was" : "were"} left out.`}
          </p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-foreground">
            {shared.items.map(item => <li key={item.id} className="break-words">{item.title}</li>)}
          </ol>
          {table.ids.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Using it replaces the {table.ids.length} {table.ids.length === 1 ? "selection" : "selections"} saved on this device.</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" onClick={table.applyShared} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 font-semibold text-primary-foreground"><Printer aria-hidden="true" className="h-4 w-4" />Use this list</button>
            <button type="button" onClick={table.dismissShared} className={quiet}>Not now</button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-1 text-muted-foreground">The publications in this link are not part of the collection shown here, so nothing was added. Choose from the selections below, or look for earlier editions.</p>
          {elsewhere.some(id => titles[id]) && (
            <ul className="mt-1" aria-label="Publications in the shared link">
              {elsewhere.filter(id => titles[id]).map(id => (
                <li key={id}><a className="inline-flex min-h-11 items-center break-words font-semibold text-primary underline underline-offset-2" href={`/view/${id}`} target="_blank" rel="noopener noreferrer">{titles[id]!.title}</a></li>
              ))}
            </ul>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Link to="/archive" className={`inline-flex items-center ${quiet}`}>Search past editions</Link>
            <button type="button" onClick={table.dismissShared} className={quiet}>Dismiss</button>
          </div>
        </>
      )}
    </section>
  );
}

export function ShabbosTable({ table, edition, showNew = false, compactOnPhone = false }: { table: Table; edition: string; showNew?: boolean; compactOnPhone?: boolean }) {
  const { items, ids, open, setOpen } = table;
  const count = items.length;
  const summary = `${count} ${count === 1 ? "selection" : "selections"} · ${pageSummary(items)}`;
  const ranges = packetPageRanges(items);
  const arrow = "grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-muted aria-disabled:opacity-35 aria-disabled:hover:bg-transparent";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" aria-label={`Open My Shabbos Table${count > 0 ? ` (${count})` : ""}`} className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-primary bg-primary px-3 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 ${compactOnPhone ? "max-sm:w-full max-sm:min-w-0 max-sm:justify-center max-sm:gap-1 max-sm:px-1 max-sm:text-xs max-sm:leading-tight" : ""}`}>
          <Printer className={`h-4 w-4 shrink-0 ${compactOnPhone ? "max-sm:hidden" : ""}`} aria-hidden="true" /><span><span className={compactOnPhone ? "max-sm:sr-only" : undefined}>Open</span>{" "}My Shabbos Table{count > 0 && ` (${count})`}</span>
          {showNew && <span aria-hidden="true" className={`rounded-full bg-gold-decorative px-1.5 py-0.5 text-[13px] font-bold uppercase leading-none text-primary ${compactOnPhone ? "max-sm:hidden" : ""}`}>New</span>}
        </button>
      </DialogTrigger>
      <DialogContent className="z-[80] max-h-[90dvh] w-[calc(100%-1.5rem)] grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto rounded-xl p-5 text-left"
        onCloseAutoFocus={event => {
          const origin = table.returnFocus.current;
          if (!origin?.isConnected) return;
          event.preventDefault();
          origin.focus();
        }}>
        <DialogTitle className="pr-7 font-serif text-2xl text-primary">My Shabbos Table</DialogTitle>
        <DialogDescription>{edition} · {count ? summary : "Choose what to print together."}</DialogDescription>
        {table.damaged && <p role="status" className="text-sm">Part of your saved list couldn’t be read. A copy of it was kept on this device.</p>}
        {!count ? <p>Tap “Add to My Shabbos Table” on any publication below. Come back here to review your list and print it together.</p> : (
          <>
            <p className="text-sm text-muted-foreground">Your packet prints in this order. Use the arrows to rearrange it.</p>
            <ol aria-label="Packet order" className="max-h-[38dvh] divide-y overflow-y-auto border-y">
              {items.map((item, index) => (
                <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 py-1.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                  <span className="text-sm tabular-nums text-muted-foreground">{index + 1}.</span>
                  <div className="min-w-0">
                    <a className="break-words font-semibold text-primary underline underline-offset-2" href={`/view/${item.id}`} target="_blank" rel="noopener noreferrer">{item.title}</a>
                    <p className="text-xs text-muted-foreground">{pageSummary([item])}{ranges[index] ? ` · packet ${ranges[index]}` : ""}</p>
                  </div>
                  <div className="col-span-2 flex flex-wrap justify-end sm:col-span-1">
                    <button type="button" aria-label={`Move ${item.title} up`} aria-disabled={index === 0} className={arrow} onClick={() => table.move(index, -1)}><ArrowUp aria-hidden="true" className="h-4 w-4" /></button>
                    <button type="button" aria-label={`Move ${item.title} down`} aria-disabled={index === count - 1} className={arrow} onClick={() => table.move(index, 1)}><ArrowDown aria-hidden="true" className="h-4 w-4" /></button>
                    <button type="button" aria-label={`Remove ${item.title}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-muted" onClick={() => table.toggle(item.id)}><X aria-hidden="true" className="h-4 w-4" /></button>
                  </div>
                </li>
              ))}
            </ol>
            <p aria-live="polite" className="sr-only">{table.announcement}</p>
            <p className="text-sm text-muted-foreground">{table.persistent ? "This list is saved on this device. Earlier weeks are kept below." : "Storage is unavailable. This list lasts until you leave the page."} Your print copy is prepared on this device.</p>
            {open && <PrintCopy key={JSON.stringify(ids)} items={items} edition={edition} autoStart={table.printIntent} onAutoStart={table.clearPrintIntent} />}
            <ShareTable items={items} edition={edition} />
          </>
        )}
        {table.unavailable.length > 0 && (
          <div className="rounded-lg border border-accent/40 px-3 py-2 text-sm">
            <p>{table.unavailable.length} saved {table.unavailable.length === 1 ? "publication is" : "publications are"} not available right now. {table.unavailable.length === 1 ? "It stays" : "They stay"} in your list and {table.unavailable.length === 1 ? "is" : "are"} left out of the print copy.</p>
            <ul>
              {table.unavailable.map(item => (
                <li key={item.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 break-words">{item.title ?? "Saved publication"}</span>
                  <button type="button" aria-label={`Remove ${item.title ?? "unavailable publication"}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-muted" onClick={() => table.toggle(item.id)}><X aria-hidden="true" className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {table.undoable && (
          <p role="status" className="flex items-center justify-between gap-2 text-sm">
            <span>{table.undoable === "cleared" ? "Your table was cleared." : "Your list was replaced."}</span>
            <button type="button" className="min-h-11 font-semibold text-primary underline" onClick={table.undo}>Undo</button>
          </p>
        )}
        <EarlierTables table={table} />
        <div className="flex items-center justify-between gap-3 text-sm">
          <button type="button" className="min-h-11 font-semibold text-primary underline" onClick={() => setOpen(false)}>Continue browsing</button>
          {(count > 0 || table.unavailable.length > 0) && <button type="button" className="min-h-11 text-muted-foreground underline" onClick={table.clear}>Clear my table</button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function TableReview({ table }: { table: Table }) {
  if (!table.items.length || table.reviewDismissed) return null;
  return (
    <div className="pointer-events-none sticky bottom-3 z-30 mx-auto mt-4 flex justify-center px-3 [body:has([data-weekly-reminder])_&]:hidden">
      <div className="pointer-events-auto flex max-w-full items-center rounded-2xl border border-accent bg-primary text-primary-foreground shadow-lg">
        <button type="button" aria-haspopup="dialog" onClick={() => table.setOpen(true, "sticky_review")}
          className="flex min-h-12 min-w-0 items-center justify-center gap-x-2 whitespace-nowrap rounded-l-2xl px-3 py-2 text-sm font-semibold max-sm:gap-x-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px]">
          <span>Review{" "}<span className="max-sm:sr-only">my table</span></span>
          <span aria-live="polite" className="text-xs tabular-nums">{table.items.length} selected · {pageSummary(table.items)}</span>
        </button>
        <button type="button" onClick={() => {
          // Counted as a press of TFTT's own Print button; printing itself is not observable. Never blocks.
          try { trackFp("print_click", { metadata: { feature: "shabbos_table", placement: "my_table_review_bar", count: table.items.length } }); } catch { /* ignore */ }
          table.openToPrint();
        }} aria-label={`Print my table: ${table.items.length} ${table.items.length === 1 ? "selection" : "selections"} as one PDF`}
          className="flex min-h-12 shrink-0 items-center gap-1.5 border-l border-primary-foreground/30 px-3 text-sm font-semibold hover:bg-primary-foreground/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px]">
          <Printer aria-hidden="true" className="h-4 w-4" /><span className="max-[359px]:sr-only">Print</span>
        </button>
        <button type="button" aria-label="Hide review button; keep my selections" title="Hide review button" onClick={table.dismissReview}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-r-2xl border-l border-primary-foreground/30 hover:bg-primary-foreground/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px]">
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
