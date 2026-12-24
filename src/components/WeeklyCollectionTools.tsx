import { Grid2X2, Headphones, List, Search, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { WEEKLY_SEARCH_LIMIT, type WeeklyView } from "@/lib/weekly-collection-search";

const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
export function WeeklyCollectionTools({ query, setQuery, view, setView, count, total }: {
  query: string; setQuery: (query: string) => void; view: WeeklyView; setView: (view: WeeklyView) => void; count: number; total: number;
}) {
  return (
    <div className="mt-4 space-y-2 rounded-xl border border-accent/40 bg-card p-3 sm:p-4">
      <label htmlFor="weekly-search" className="block text-sm font-semibold text-primary">Search this collection</label>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-full sm:basis-56">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <input id="weekly-search" type="search" maxLength={WEEKLY_SEARCH_LIMIT} value={query}
            onChange={event => setQuery(event.target.value)} placeholder="Title, author, parsha or topic"
            className={`${focus} min-h-11 w-full rounded-lg border border-accent/60 bg-background py-2 pl-9 pr-12 text-base [&::-webkit-search-cancel-button]:hidden`} />
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}
            className={`${focus} absolute right-0 top-0 grid h-11 w-11 place-items-center rounded-lg text-primary`}><X aria-hidden="true" className="h-4 w-4" /></button>}
        </div>
        <div role="group" aria-label="Collection view" className="flex shrink-0 overflow-visible rounded-lg border border-accent/60">
          {([{ value: "cards", label: "Cards", Icon: Grid2X2 }, { value: "list", label: "List", Icon: List }] as const).map(({ value, label, Icon }) => (
            <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}
              className={`${focus} inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-semibold ${view === value ? "bg-primary text-primary-foreground" : "text-primary hover:bg-accent/10"}`}><Icon aria-hidden="true" className="h-4 w-4" />{label}</button>
          ))}
        </div>
        <Link to="/parsha-audio-book" className={`${focus} inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/60 px-3 text-sm font-semibold text-primary hover:bg-accent/10`}>
          <Headphones aria-hidden="true" className="h-4 w-4" /> Audio books
        </Link>
      </div>
      <p aria-live="polite" aria-atomic="true" className="text-xs text-muted-foreground">{query.trim() ? `${count} of ${total} PDFs match your search and filters.` : `${count} of ${total} PDF selections · Search publication details (not full PDF text).`}</p>
    </div>
  );
}
