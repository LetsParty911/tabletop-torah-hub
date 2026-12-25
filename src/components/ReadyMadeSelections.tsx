import { useEffect, useRef, useState } from "react";
import { ChevronDown, BookOpen } from "lucide-react";
import { promotionSeriesById } from "@/lib/originals-promotion";
import { toParshaComparableKey } from "@/lib/parsha-normalize";
import { pageSummary, type TableIssue } from "@/lib/shabbos-table";
import type { Table } from "./ShabbosTable";

const selections = [
  { name: "A Quick Shabbos Table", keys: ["pictures", "qa"] },
  { name: "Keep the Children Involved", keys: ["qa", "puzzles"] },
  { name: "Family Shabbos Table", keys: ["pictures", "stories", "qa"] },
  { name: "Complete Family Collection", keys: ["pictures", "qa", "puzzles", "stories"] },
  { name: "Deeper Learning", keys: ["ramban", "chizkuni", "medrash"] },
];

type Issue = TableIssue & {
  publication_id?: string | null;
  parsha_key: string | null;
  jewish_year?: number | null;
};

const READY_MADE_REQUEST = "tftt:ready-made";
export const requestReadyMade = () => document.dispatchEvent(new Event(READY_MADE_REQUEST));

export function readyMadeGroups(resources: Issue[], parsha: string | null | undefined) {
  const year = resources[0]?.jewish_year;
  if (!parsha || !year) return [];
  const reading = toParshaComparableKey(parsha);
  const available = new Map<string, Issue>();
  for (const issue of resources) {
    if (!issue.parsha_key || issue.jewish_year !== year || toParshaComparableKey(issue.parsha_key) !== reading) continue;
    const key = promotionSeriesById(issue.publication_id)?.key;
    if (key && !available.has(key)) available.set(key, issue);
  }
  return selections.flatMap(({ name, keys }) => {
    const items = keys.flatMap(key => available.get(key) ?? []);
    return new Set(items.map(item => item.id)).size === keys.length ? [{ name, items }] : [];
  });
}

export function ReadyMadeSelections({ resources, parsha, edition, table }: {
  resources: Issue[];
  parsha: string | null | undefined;
  edition: string;
  table: Table;
}) {
  const [expanded, setExpanded] = useState(false);
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    const open = () => {
      setExpanded(true);
      section.current?.scrollIntoView?.({ block: "start" });
    };
    document.addEventListener(READY_MADE_REQUEST, open);
    return () => document.removeEventListener(READY_MADE_REQUEST, open);
  }, []);
  const groups = readyMadeGroups(resources, parsha);
  if (!groups.length) return null;

  return (
    <section ref={section} aria-label="Ready-made Shabbos selections" className="scroll-mt-24 rounded-xl border border-accent/50 bg-card text-left">
      <h2>
        <button type="button" aria-expanded={expanded} aria-controls="ready-made-choices"
          className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-primary hover:bg-accent/10"
          onClick={() => setExpanded(open => !open)}>
          <BookOpen aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span className="flex-1">
            <span className="block font-serif text-lg font-bold">Ready-made Shabbos selections</span>
            <span className="block text-sm text-muted-foreground">Choose a set for {edition} to print together.</span>
          </span>
          <ChevronDown aria-hidden="true" className={expanded ? "h-5 w-5 rotate-180" : "h-5 w-5"} />
        </button>
      </h2>
      <div id="ready-made-choices" hidden={!expanded}>
        {expanded && <div className="px-4 pb-2">
          <p className="pb-3 text-sm text-muted-foreground">Your own picks stay on My Shabbos Table. Each PDF appears once. Review the list before printing.</p>
          <ul className="divide-y border-t">
            {groups.map(({ name, items }) => {
              const missing = items.filter(item => !table.ids.includes(item.id)).length;
              const action = !missing ? "Review my table" : missing === items.length ? "Add set" : `Add ${missing} more`;
              return (
                <li key={name} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-5">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-primary">{name}</h3>
                    <p className="mt-0.5 text-sm leading-relaxed">{items.map(item => item.title).join(" · ")}</p>
                    <p className="mt-1 text-xs font-semibold text-muted-foreground">{items.length} PDFs · {pageSummary(items)}{!missing && " · Already added"}</p>
                  </div>
                  <button type="button" aria-haspopup="dialog" aria-label={`${action}: ${name}`}
                    onClick={() => table.addSelection(items)}
                    className="min-h-11 shrink-0 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 sm:min-w-36">
                    {action}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>}
      </div>
    </section>
  );
}
