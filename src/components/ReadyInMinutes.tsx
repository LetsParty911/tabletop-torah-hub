import { Link } from "@tanstack/react-router";
import { FileText } from "lucide-react";
import { PrintCopy } from "@/components/ShabbosTable";
import { ROLE_LABEL, ROLE_LINE, totalPages, type SelectionCandidate, type SelectionPick } from "@/lib/weekly-selection";

type Pickable = SelectionCandidate & { small_thumb_url?: string | null };

/** P27 part 1: three picks for one table and one button that prints them as one PDF
 * (the My Shabbos Table packet engine, tracked with source "selection"). */
export function ReadyInMinutes<T extends Pickable>({ picks, edition, titleOf }: {
  picks: SelectionPick<T>[];
  edition: string;
  titleOf: (resource: T) => string;
}) {
  const pages = totalPages(picks);
  const items = picks.map(({ resource }) => ({ id: resource.id, title: titleOf(resource), page_count: resource.page_count }));
  return (
    <div data-ready-in-minutes="">
      <p className="mt-1 text-center text-sm text-muted-foreground sm:text-base">
        Three picks for one table: something to discuss, a story, and one deeper idea.{pages > 0 ? ` ${pages} pages in all.` : ""}
      </p>
      <ul aria-label="This week's selection" className="mt-2 grid gap-2 sm:grid-cols-3">
        {picks.map(({ role, resource }) => (
          <li key={resource.id} className="flex min-w-0 gap-3 rounded-lg border border-accent/30 bg-background px-3 py-2 text-left sm:flex-col">
            {resource.small_thumb_url ? (
              <img src={resource.small_thumb_url} alt="" loading="lazy" width={56} height={72}
                className="h-[72px] w-14 shrink-0 rounded border border-accent/20 bg-white object-cover object-top sm:h-28 sm:w-full" />
            ) : (
              <span className="flex h-[72px] w-14 shrink-0 items-center justify-center rounded bg-accent/10 sm:h-28 sm:w-full" aria-hidden="true">
                <FileText className="h-6 w-6 text-accent-readable" />
              </span>
            )}
            <div className="min-w-0">
              <p className="text-[13px] font-bold uppercase tracking-wide text-accent-readable">{ROLE_LABEL[role]}</p>
              <h3 className="font-serif text-base font-bold leading-snug text-primary">
                <Link to="/view/$id" params={{ id: resource.id }} className="hover:text-accent hover:underline">{titleOf(resource)}</Link>
              </h3>
              <p className="text-sm leading-snug text-muted-foreground">
                {ROLE_LINE[role]}{resource.page_count ? ` ${resource.page_count} ${resource.page_count === 1 ? "page" : "pages"}.` : ""}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <div className="mx-auto mt-3 max-w-md">
        <PrintCopy items={items} edition={edition} source="selection"
          prepareLabel={`Print this week's selection${pages > 0 ? ` (${pages} pages)` : ""}`} />
        <p className="mt-1 text-center text-[13px] text-muted-foreground">One PDF, ready to print. Free, no account.</p>
      </div>
    </div>
  );
}
