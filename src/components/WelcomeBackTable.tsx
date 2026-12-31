import { useEffect, useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import { getPdfById } from "@/integrations/supabase/api.functions";
import { weekName, type Table } from "@/components/ShabbosTable";
import { dismissWelcomeBack, lastWeekList, matchLastWeek, readSeries, welcomeBackDismissed, type ThisWeek } from "@/lib/welcome-back";

const device = {
  getItem: (key: string) => window.localStorage.getItem(key),
  setItem: (key: string, value: string) => window.localStorage.setItem(key, value),
};

/** P27 part 4: a returning reader's table from last week, with this week's issues of the same series one tap away.
 * Built only from lists kept on this device. Hidden on a first visit (no earlier list), on Yom Tov (the caller) and after ×. */
export function WelcomeBackTable({ table, week, thisWeek }: { table: Table; week: string; thisWeek: ThisWeek[] }) {
  const [mounted, setMounted] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [series, setSeries] = useState<Record<string, string>>({});
  const [titles, setTitles] = useState<Record<string, string>>({});
  useEffect(() => {
    setMounted(true);
    setDismissed(welcomeBackDismissed(device, week));
    setSeries(readSeries(device));
  }, [week]);
  const list = mounted ? lastWeekList(table.earlier, Date.now()) : null;
  // Lists saved by the earlier format hold ids only: look the titles up once (the same public lookup "Earlier weeks" uses).
  const missing = list ? list.items.filter(item => !item.title).map(item => item.id).join() : "";
  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    void Promise.all(missing.split(",").map(async id => {
      try { const { pdf } = await getPdfById({ data: { id } }); return pdf ? [id, pdf.title] as const : null; } catch { return null; }
    })).then(rows => { if (!cancelled) setTitles(Object.fromEntries(rows.flatMap(row => (row ? [row] : [])))); });
    return () => { cancelled = true; };
  }, [missing]);
  const rows = useMemo(() => (list ? matchLastWeek(list, titles, series, thisWeek) : []), [list, titles, series, thisWeek]);
  if (!list || dismissed || !table.ready) return null;
  const matches = rows.flatMap(row => (row.match ? [row.match] : []));
  const toAdd = matches.filter(match => !table.ids.includes(match.id));
  const name = list.label || weekName(list.week);
  const count = list.items.length;
  return (
    <section aria-labelledby="welcome-back-heading" data-welcome-back="" className="relative rounded-xl border border-accent/45 bg-background/80 px-3 py-3 text-left sm:px-5">
      <button type="button" aria-label="Hide your table from last week" onClick={() => { dismissWelcomeBack(device, week); setDismissed(true); }}
        className="absolute right-1 top-1 grid h-11 w-11 place-items-center rounded-full text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
        <X aria-hidden="true" className="h-4 w-4" />
      </button>
      <p className="pr-10 text-[13px] font-bold uppercase tracking-wide text-accent-readable">Your table last week ({name})</p>
      <h2 id="welcome-back-heading" className="pr-10 font-serif text-lg font-bold text-primary">You saved {count} {count === 1 ? "publication" : "publications"}</h2>
      <ul className="mt-1 divide-y divide-accent/25">
        {rows.map(row => (
          <li key={row.lastId} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5 text-sm">
            <span className="min-w-0 break-words text-foreground">{row.lastTitle}</span>
            <span className={`ml-auto shrink-0 ${row.match ? "text-primary" : "text-muted-foreground"}`}>
              {row.match ? (table.ids.includes(row.match.id) ? "on this week's table ✓" : "new issue ✓") : "no new issue yet"}
            </span>
          </li>
        ))}
      </ul>
      {toAdd.length > 0 ? (
        <button type="button" onClick={() => table.addSelection(toAdd.map(m => ({ id: m.id, title: m.title, page_count: m.page_count ?? null })), "last_week_series")}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:w-auto">
          {toAdd.length === 1 ? "Add this week's issue of the same series" : `Add this week's issues of the same ${toAdd.length}`}
        </button>
      ) : matches.length > 0 ? (
        <p className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary"><Check aria-hidden="true" className="h-4 w-4" /> This week's issues are on your table.</p>
      ) : null}
    </section>
  );
}
