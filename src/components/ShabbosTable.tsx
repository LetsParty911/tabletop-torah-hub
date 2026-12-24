import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Plus, Printer, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { pageSummary, prepareTable, type TableIssue } from "@/lib/shabbos-table";
import { trackFp } from "@/lib/first-party-analytics";
import { tablePdfFailureReason, type MyTablePdfAction } from "@/lib/feature-adoption";

import { availableSharedIds, hasTableShareHash, moveTableIssue, parseTableShareLink, tableShareLink, type SharedTable } from "@/lib/shabbos-table-selection";

const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const storageKey = "tftt.shabbos-table.v1";

export function useShabbosTable(week: string, issues: TableIssue[], locationHref = "") {
  const [saved, setSaved] = useState<{ week: string; ids: string[] }>({ week: "", ids: [] });
  const [persistent, setPersistent] = useState(true);
  const [open, setOpen] = useState(false);
  const [reviewDismissed, setReviewDismissed] = useState(false);
  const [incomingLink, setIncomingLink] = useState("");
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

  useEffect(() => {
    if (hasTableShareHash(window.location.hash)) {
      setIncomingLink(window.location.href);
      setOpen(true);
    } else setIncomingLink("");
  }, [locationHref, week]);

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
  function openTable(nextOpen: boolean) {
    if (nextOpen && !open) trackFp("my_table_open", { metadata: { feature: "shabbos_table", count: ids.length } });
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
    openTable(true);
  }
  function move(id: string, direction: -1 | 1) {
    const next = moveTableIssue(ids, id, direction);
    if (next !== ids) save(next);
  }
  function importSelection(shared: SharedTable, replace: boolean) {
    const incoming = availableSharedIds(shared, week, issues.map(item => item.id));
    if (!incoming.length) return;
    const next = replace ? incoming : [...new Set([...ids, ...incoming])];
    save(next);
    setReviewDismissed(false);
    // Import is an explicit selection action, not an individual PDF open.
    for (const id of next.filter(id => !ids.includes(id))) {
      trackFp("my_table_add", { metadata: { feature: "shabbos_table", issue_id: id, placement: "shared_table" } });
    }
    for (const id of ids.filter(id => !next.includes(id))) {
      trackFp("my_table_remove", { metadata: { feature: "shabbos_table", issue_id: id, placement: "shared_table" } });
    }
  }
  function clear() {
    save([]);
    if (ids.length) trackFp("my_table_remove", { metadata: { feature: "shabbos_table", count: ids.length, action: "clear" } });
  }
  return { week, issues, incomingLink, items, ids, addSelection, toggle, move, importSelection, clear, open, setOpen: openTable, persistent, reviewDismissed, dismissReview: () => setReviewDismissed(true) };
}
export type Table = ReturnType<typeof useShabbosTable>;

export function TableChoice({ table, id, title }: { table: Table; id: string; title: string }) {
  const selected = table.ids.includes(id);
  const Icon = selected ? Check : Plus;
  return (
    <button type="button" aria-pressed={selected} aria-label={`My Shabbos Table: ${title}`}
      onClick={() => table.toggle(id)}
      className={`${focusRing} mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border px-2 text-sm font-semibold ${selected ? "border-primary bg-primary/10 text-primary" : "border-accent/40 text-primary hover:bg-accent/10"}`}>
      <Icon aria-hidden="true" className="h-4 w-4" />
      {selected ? "Added to My Shabbos Table" : "Add to My Shabbos Table"}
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
    try {
      const result = await prepareTable(items, edition, controller.signal, setProgress);
      if (controller.signal.aborted) return;
      url.current = URL.createObjectURL(result.blob);
      setReady({ url: url.current, pages: result.pages });
      track("ready", { pages: result.pages });
    } catch (e) {
      if (!controller.signal.aborted) track("failed", { reason: tablePdfFailureReason(e) });
      if (!controller.signal.aborted) setError(e instanceof Error && e.message.startsWith("Couldn’t prepare") ? e.message : "Couldn’t create the print copy. Try fewer selections or open them individually.");
    } finally {
      task.current = null;
      if (!controller.signal.aborted) setProgress("");
    }
  }
  const primary = `${focusRing} flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground`;
  return ready ? (
    <div className="space-y-2 text-center">
      <a className={primary} href={ready.url} target="_blank" rel="noopener noreferrer" onClick={() => track("open", { pages: ready.pages })}><Printer aria-hidden="true" className="h-4 w-4" />Open print copy ({ready.pages} {ready.pages === 1 ? "page" : "pages"})</a>
      <p role="status" className="text-sm">Choose Print in the PDF viewer. On iPhone or iPad, tap Share, then Print.</p>
      <a className={`${focusRing} inline-flex min-h-11 items-center font-semibold text-primary underline`} href={ready.url} download={`My Shabbos Table - ${edition}.pdf`} onClick={() => track("save", { pages: ready.pages })}>Save PDF</a>
    </div>
  ) : (
    <div className="space-y-2">
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      {progress && <p role="status" className="break-words text-sm">{progress}</p>}
      <button type="button" className={primary} disabled={!!progress} onClick={prepare}><Printer aria-hidden="true" className="h-4 w-4" />{progress ? "Preparing…" : "Prepare PDF to print"}</button>
    </div>
  );
}

export function ShabbosTable({ table, edition, showNew = false }: { table: Table; edition: string; showNew?: boolean }) {
  const { items, ids, open, setOpen } = table;
  const count = items.length;
  const [link, setLink] = useState("");
  const [showShare, setShowShare] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [importStatus, setImportStatus] = useState("");
  const [moveStatus, setMoveStatus] = useState("");
  useEffect(() => {
    setLink(table.incomingLink);
    setImportStatus("");
    setShowShare(Boolean(table.incomingLink));
  }, [table.incomingLink, table.week]);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const share = origin ? tableShareLink(origin, table.week, ids) : null;
  useEffect(() => setCopyStatus(""), [share]);
  const shared = origin && link.trim() ? parseTableShareLink(link, origin) : null;
  const incoming = shared ? availableSharedIds(shared, table.week, table.issues.map(item => item.id)) : [];
  function adopt(replace: boolean) {
    if (!shared || !incoming.length) return;
    table.importSelection(shared, replace);
    setLink("");
    setImportStatus(`Imported ${incoming.length} ${incoming.length === 1 ? "selection" : "selections"}.`);
  }
  async function copy() {
    if (!share) return;
    try { await navigator.clipboard.writeText(share); setCopyStatus("Link copied."); }
    catch { setCopyStatus("Select and copy the link below."); }
  }
  const summary = `${count} ${count === 1 ? "selection" : "selections"} · ${pageSummary(items)}`;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" className={`${focusRing} inline-flex min-h-11 items-center gap-2 rounded-lg border border-accent/50 bg-card px-3 text-sm font-semibold text-primary`}>
          <Printer className="h-4 w-4" aria-hidden="true" />My Shabbos Table{count > 0 && ` (${count})`}
          {showNew && <span aria-hidden="true" className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none text-accent-foreground">New</span>}
        </button>
      </DialogTrigger>
      <DialogContent className="z-[80] max-h-[90dvh] w-[calc(100%-1.5rem)] gap-3 overflow-y-auto rounded-xl p-5 text-left [&>button:last-child]:grid [&>button:last-child]:h-11 [&>button:last-child]:w-11 [&>button:last-child]:place-items-center [&>button:last-child]:right-2 [&>button:last-child]:top-2">
        <DialogTitle className="pr-10 font-serif text-2xl text-primary">My Shabbos Table</DialogTitle>
        <DialogDescription>{edition} · {count ? summary : "Choose what to print together."}</DialogDescription>
        <button type="button" aria-expanded={showShare} aria-controls="table-sharing" className={`${focusRing} min-h-11 text-left text-sm font-semibold text-primary underline`} onClick={() => setShowShare(value => !value)}>Share or import a table</button>
        {showShare && <div id="table-sharing" className="min-w-0 space-y-2 rounded-lg border border-accent/40 p-3 text-sm">
          {count > 0 && !link.trim() && (share ? <>
            <label htmlFor="table-share-link" className="font-semibold">Your shareable link</label>
            <input id="table-share-link" readOnly value={share} onFocus={event => event.target.select()} className={`${focusRing} min-h-11 w-full rounded-md border bg-background px-2`} />
            <button type="button" onClick={copy} className={`${focusRing} min-h-11 rounded-md border border-accent px-3 font-semibold text-primary`}>Copy link</button>
            <p role="status">{copyStatus}</p>
            <p className="text-muted-foreground">The link contains this edition and your selected publications in order, not personal information.</p>
          </> : <p>Share links support up to 50 selections. Remove some to create a link.</p>)}
          <label htmlFor="table-import-link" className="block font-semibold">Import a shared table</label>
          <input id="table-import-link" type="text" value={link} maxLength={5000} placeholder="Paste a Torah For The Table link" onChange={event => { setLink(event.target.value); setImportStatus(""); }} className={`${focusRing} min-h-11 w-full rounded-md border bg-background px-2`} />
          {link.trim() && (!shared ? <p role="status">This is not a valid table link.</p> : shared.week !== table.week ? <p role="status">This shared table is for a different edition. Your current table has not changed.</p> : !incoming.length ? <p role="status">None of the shared selections are currently available.</p> : <>
            <p role="status">{incoming.length} available {incoming.length === 1 ? "selection" : "selections"}{incoming.length !== shared.ids.length && ` · ${shared.ids.length - incoming.length} unavailable`}. Choose how to import them.</p>
            <ol className="max-h-32 list-decimal overflow-y-auto break-words pl-5">{incoming.map(id => <li key={id}>{table.issues.find(item => item.id === id)?.title}</li>)}</ol>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`${focusRing} min-h-11 rounded-md border border-accent px-3 font-semibold text-primary`} onClick={() => adopt(false)}>{count ? "Add to my table" : "Import table"}</button>
              {count > 0 && <button type="button" className={`${focusRing} min-h-11 rounded-md border border-accent px-3 font-semibold text-primary`} onClick={() => adopt(true)}>Replace my table</button>}
            </div>
          </>)}
          <p role="status">{importStatus}</p>
        </div>}
        {!count ? <p>Tap “Add to My Shabbos Table” on any publication below. Come back here to review your list and print it together.</p> : (
          <>
            <p className="text-sm text-muted-foreground">Use the arrows to set your print order.</p>
            <p role="status" className="sr-only">{moveStatus}</p>
            <ol className="max-h-[35dvh] divide-y overflow-y-auto border-y">
              {items.map((item, index) => (
                <li key={item.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2">
                  <span className="text-sm tabular-nums text-muted-foreground">{index + 1}.</span>
                  <div className="min-w-0 flex-1 max-[359px]:basis-[calc(100%-2rem)]">
                    <a className={`${focusRing} break-words font-semibold text-primary underline underline-offset-2`} href={`/view/${item.id}`} target="_blank" rel="noopener noreferrer">{item.title}</a>
                    <p className="text-xs text-muted-foreground">{pageSummary([item])}</p>
                  </div>
                  <div className="ml-auto flex shrink-0 items-center max-[359px]:basis-full max-[359px]:justify-end">
                    {([-1, 1] as const).map(direction => {
                      const Icon = direction === -1 ? ArrowUp : ArrowDown;
                      return <button key={direction} type="button" aria-label={`Move ${item.title} ${direction === -1 ? "up" : "down"}`}
                        disabled={direction === -1 ? index === 0 : index === count - 1}
                        className={`${focusRing} grid h-11 w-11 place-items-center rounded-full hover:bg-muted disabled:opacity-30`}
                        onClick={() => { table.move(item.id, direction); setMoveStatus(`${item.title} moved to position ${index + direction + 1} of ${count}.`); }}>
                        <Icon aria-hidden="true" className="h-4 w-4" />
                      </button>;
                    })}
                    <button type="button" aria-label={`Remove ${item.title}`} className={`${focusRing} grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-muted`} onClick={() => table.toggle(item.id)}><X aria-hidden="true" className="h-4 w-4" /></button>
                  </div>
                </li>
              ))}
            </ol>
            <p className="text-sm text-muted-foreground">{table.persistent ? "This list is saved on this device for this collection." : "Storage is unavailable. This list lasts until you leave the page."} Your print copy is prepared on this device.</p>
            {open && <PrintCopy key={JSON.stringify(ids)} items={items} edition={edition} />}
          </>
        )}
        <div className="flex items-center justify-between gap-3 text-sm">
          <button type="button" className={`${focusRing} min-h-11 font-semibold text-primary underline`} onClick={() => setOpen(false)}>Continue browsing</button>
          {count > 0 && <button type="button" className={`${focusRing} min-h-11 text-muted-foreground underline`} onClick={table.clear}>Clear my table</button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function TableReview({ table }: { table: Table }) {
  if (!table.items.length || table.reviewDismissed) return null;
  return (
    <div className="pointer-events-none sticky bottom-3 z-30 mx-auto mt-4 flex justify-center px-3">
      <div className="pointer-events-auto flex max-w-full items-center rounded-2xl border border-accent bg-primary text-primary-foreground shadow-lg">
        <button type="button" aria-haspopup="dialog" onClick={() => table.setOpen(true)}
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
