import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Link2, MessageCircle, Plus, Printer, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { SITE_URL } from "@/lib/site-url";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { buildSharedTableUrl, moveTableItem, packetPageRanges, pageSummary, parseSharedTableParam, prepareTable, resolveSharedTable, sharedTableWhatsAppHref, TABLE_SHARE_PARAM, type TableIssue } from "@/lib/shabbos-table";
import { trackFp } from "@/lib/first-party-analytics";
import { tablePdfFailureReason, type MyTablePdfAction } from "@/lib/feature-adoption";

const storageKey = "tftt.shabbos-table.v1";

export function useShabbosTable(week: string, issues: TableIssue[]) {
  const [saved, setSaved] = useState<{ week: string; ids: string[] }>({ week: "", ids: [] });
  const [persistent, setPersistent] = useState(true);
  const [open, setOpen] = useState(false);
  const [reviewDismissed, setReviewDismissed] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  // A list someone sent: read once from the address, never applied without a tap.
  const [sharedParam, setSharedParam] = useState<string | null>(null);
  const [sharedDismissed, setSharedDismissed] = useState(false);
  useEffect(() => {
    try { setSharedParam(new URLSearchParams(window.location.search).get(TABLE_SHARE_PARAM)); } catch { /* no shared list */ }
  }, []);
  useEffect(() => {
    setOpen(false);
    setReviewDismissed(false);
    try {
      const data = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (data?.week === week && Array.isArray(data.ids)) {
        setSaved({ week, ids: Array.from(new Set<string>(data.ids.filter((id: unknown) => typeof id === "string"))) });
        return;
      }
    } catch { setPersistent(false); }
    setSaved({ week, ids: [] });
  }, [week]);

  const byId = new Map(issues.map(r => [r.id, r]));
  const items = (saved.week === week ? saved.ids : []).flatMap(id => byId.get(id) ?? []);
  const ids = items.map(r => r.id);
  function save(next: string[]) {
    const value = { week, ids: next };
    setSaved(value);
    try {
      if (next.length) localStorage.setItem(storageKey, JSON.stringify(value));
      else localStorage.removeItem(storageKey);
      setPersistent(true);
    } catch { setPersistent(false); }
  }
  function toggle(id: string) {
    const removing = ids.includes(id);
    if (!removing) setReviewDismissed(false);
    save(removing ? ids.filter(i => i !== id) : [...ids, id]);
    trackFp(removing ? "my_table_remove" : "my_table_add", { metadata: { feature: "shabbos_table", issue_id: id } });
  }
  function openTable(nextOpen: boolean, placement: "collection_nav" | "ready_made_selection" | "shared_link" | "sticky_review" | "menu" = "collection_nav", count = ids.length) {
    if (nextOpen && !open) trackFp("my_table_open", { metadata: { feature: "shabbos_table", count, placement } });
    else if (!nextOpen && open) trackFp("my_table_close", { metadata: { feature: "shabbos_table", count: ids.length } });
    setOpen(nextOpen);
  }
  function addSelection(selection: TableIssue[]) {
    const next = [...new Set([...ids, ...selection.map(item => item.id)])];
    if (next.length !== ids.length) {
      setReviewDismissed(false);
      save(next);
      for (const id of next.filter(id => !ids.includes(id))) {
        trackFp("my_table_add", { metadata: { feature: "shabbos_table", issue_id: id, placement: "ready_made_selection" } });
      }
    }
    openTable(true, "ready_made_selection", next.length);
  }
  function move(index: number, direction: -1 | 1) {
    const next = moveTableItem(ids, index, direction);
    const title = items[index]?.title;
    if (!title || next.join() === ids.join()) return;
    save(next);
    setAnnouncement(`${title} moved to position ${index + direction + 1} of ${ids.length}.`);
    trackFp("my_table_reorder", { metadata: { feature: "shabbos_table", direction: direction < 0 ? "up" : "down", count: ids.length } });
  }
  const sharedList = sharedParam === null ? null : resolveSharedTable(parseSharedTableParam(sharedParam), issues);
  const shared = sharedList && !sharedDismissed && !(sharedList.items.length > 0 && sharedList.items.map(item => item.id).join() === ids.join())
    ? sharedList : null;
  function applyShared() {
    if (!sharedList?.items.length) return;
    const next = sharedList.items.map(item => item.id);
    save(next);
    setSharedDismissed(true);
    setReviewDismissed(false);
    for (const id of next.filter(id => !ids.includes(id))) {
      trackFp("my_table_add", { metadata: { feature: "shabbos_table", issue_id: id, placement: "shared_link" } });
    }
    openTable(true, "shared_link", next.length);
  }
  function clear() {
    save([]);
    if (ids.length) trackFp("my_table_remove", { metadata: { feature: "shabbos_table", count: ids.length, action: "clear" } });
  }
  return { ready: saved.week === week, items, ids, addSelection, toggle, move, announcement, shared, applyShared, dismissShared: () => setSharedDismissed(true), clear, open, setOpen: openTable, persistent, reviewDismissed, dismissReview: () => setReviewDismissed(true) };
}
export type Table = ReturnType<typeof useShabbosTable>;

export function TableChoice({ table, id, title, className = "" }: { table: Table; id: string; title: string; className?: string }) {
  const selected = table.ids.includes(id);
  const Icon = selected ? Check : Plus;
  return (
    <button type="button" aria-pressed={selected} aria-label={`My Shabbos Table: ${title}`}
      title={selected ? "Remove from My Shabbos Table" : "Add to My Shabbos Table"}
      onClick={() => table.toggle(id)}
      className={`flex min-h-11 items-center justify-center gap-1 rounded-full border px-3 text-sm font-semibold leading-tight ${selected ? "border-primary bg-primary text-primary-foreground" : "border-accent/45 bg-background text-primary hover:bg-accent/10"} ${className}`}>
      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
      Shabbos Table
    </button>
  );
}

function PrintCopy({ items, edition }: { items: TableIssue[]; edition: string }) {
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState<{ url: string; pages: number } | null>(null);
  const task = useRef<AbortController | null>(null);
  const url = useRef("");
  // One id per preparation ties its attempt, outcome, open and save together.
  const attempt = useRef("");
  const track = (action: MyTablePdfAction, extra: Record<string, unknown> = {}) =>
    trackFp("my_table_pdf", { metadata: { feature: "shabbos_table", action, attempt_id: attempt.current, count: items.length, ...extra } });
  useEffect(() => () => {
    task.current?.abort();
    if (url.current) URL.revokeObjectURL(url.current);
  }, []);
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
      <button type="button" className={primary} disabled={!!progress} onClick={prepare}><Printer aria-hidden="true" className="h-4 w-4" />{progress ? "Preparing…" : "Prepare PDF to print"}</button>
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
      <div className="mt-1 flex gap-2">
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

/** Shown when the page was opened from a shared My Shabbos Table link. */
export function SharedTableNotice({ table }: { table: Table }) {
  const shared = table.shared;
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
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Link to="/archive" className={`inline-flex items-center ${quiet}`}>Search past editions</Link>
            <button type="button" onClick={table.dismissShared} className={quiet}>Dismiss</button>
          </div>
        </>
      )}
    </section>
  );
}

export function ShabbosTable({ table, edition, showNew = false }: { table: Table; edition: string; showNew?: boolean }) {
  const { items, ids, open, setOpen } = table;
  const count = items.length;
  const summary = `${count} ${count === 1 ? "selection" : "selections"} · ${pageSummary(items)}`;
  const ranges = packetPageRanges(items);
  const arrow = "grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-muted aria-disabled:opacity-35 aria-disabled:hover:bg-transparent";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-accent/50 bg-card px-3 text-sm font-semibold text-primary">
          <Printer className="h-4 w-4" aria-hidden="true" />My Shabbos Table{count > 0 && ` (${count})`}
          {showNew && <span aria-hidden="true" className="rounded-full bg-gold-decorative px-1.5 py-0.5 text-[11px] font-bold uppercase leading-none text-primary">New</span>}
        </button>
      </DialogTrigger>
      <DialogContent className="z-[80] max-h-[90dvh] w-[calc(100%-1.5rem)] gap-3 overflow-y-auto rounded-xl p-5 text-left">
        <DialogTitle className="pr-7 font-serif text-2xl text-primary">My Shabbos Table</DialogTitle>
        <DialogDescription>{edition} · {count ? summary : "Choose what to print together."}</DialogDescription>
        {!count ? <p>Tap “Shabbos Table” on any publication below. Come back here to review your list and print it together.</p> : (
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
                  <div className="col-span-2 flex justify-end sm:col-span-1">
                    <button type="button" aria-label={`Move ${item.title} up`} aria-disabled={index === 0} className={arrow} onClick={() => table.move(index, -1)}><ArrowUp aria-hidden="true" className="h-4 w-4" /></button>
                    <button type="button" aria-label={`Move ${item.title} down`} aria-disabled={index === count - 1} className={arrow} onClick={() => table.move(index, 1)}><ArrowDown aria-hidden="true" className="h-4 w-4" /></button>
                    <button type="button" aria-label={`Remove ${item.title}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-muted" onClick={() => table.toggle(item.id)}><X aria-hidden="true" className="h-4 w-4" /></button>
                  </div>
                </li>
              ))}
            </ol>
            <p aria-live="polite" className="sr-only">{table.announcement}</p>
            <p className="text-sm text-muted-foreground">{table.persistent ? "This list is saved on this device for this collection." : "Storage is unavailable. This list lasts until you leave the page."} Your print copy is prepared on this device.</p>
            {open && <PrintCopy key={JSON.stringify(ids)} items={items} edition={edition} />}
            <ShareTable items={items} edition={edition} />
          </>
        )}
        <div className="flex items-center justify-between gap-3 text-sm">
          <button type="button" className="min-h-11 font-semibold text-primary underline" onClick={() => setOpen(false)}>Continue browsing</button>
          {count > 0 && <button type="button" className="min-h-11 text-muted-foreground underline" onClick={table.clear}>Clear my table</button>}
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
          className="flex min-h-12 min-w-0 flex-wrap items-center justify-center gap-x-2 rounded-l-2xl px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px]">
          <span>Review my table</span>
          <span aria-live="polite" className="text-xs tabular-nums">{table.items.length} selected · {pageSummary(table.items)}</span>
        </button>
        <button type="button" aria-label="Hide review button; keep my selections" title="Hide review button" onClick={table.dismissReview}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-r-2xl border-l border-primary-foreground/30 hover:bg-primary-foreground/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px]">
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
