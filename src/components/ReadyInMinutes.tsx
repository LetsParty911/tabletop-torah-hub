import { Link } from "@tanstack/react-router";
import { FileText } from "lucide-react";
import { PrintCopy } from "@/components/ShabbosTable";
import { ROLE_LABEL, ROLE_LINE, totalPages, type SelectionCandidate, type SelectionPick } from "@/lib/weekly-selection";

type Pickable = SelectionCandidate & {
  small_thumb_url?: string | null;
  medium_thumb_url?: string | null;
  thumb_url?: string | null;
};

// P34: on wider screens the pick image fills a ~280 px wide box, far beyond the
// 160 px small copy. Offer the confirmed 360 px copy and the original page image.
function pickSrcSet(resource: Pickable): string | undefined {
  if (!resource.small_thumb_url || !resource.medium_thumb_url) return undefined;
  const parts = [`${resource.small_thumb_url} 160w`, `${resource.medium_thumb_url} 360w`];
  if (
    resource.thumb_url &&
    /^https:\/\/[^/]+\/storage\/v1\/object\/public\/pdf-thumbs\/[a-f0-9-]{36}\.png(\?v=[a-f0-9]{32})?$/.test(
      resource.thumb_url,
    )
  ) {
    parts.push(`${resource.thumb_url} 618w`);
  }
  return parts.join(", ");
}

// Compact aliases for the approved original series; other titles may wrap.
const SHORT_PICK_TITLE: Record<string, string> = {
  "Parsha Questions & Answers": "Parsha Q&A",
  "Stories for the Shabbos Table": "Stories for the Table",
  "Parsha Pearls from the Ramban": "Ramban Pearls",
};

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
      <p className="mt-1 hidden text-center text-sm text-muted-foreground sm:block sm:text-base">
        Three picks for one table: something to discuss, a story, and one deeper idea.{pages > 0 ? ` ${pages} pages in all.` : ""}
      </p>
      <ul aria-label="This week's selection" className="mt-1 grid gap-1 sm:mt-2 sm:grid-cols-3 sm:gap-2">
        {picks.map(({ role, resource }) => (
          <li key={resource.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-accent/30 bg-background px-2 text-left sm:flex-col sm:items-stretch sm:gap-3 sm:px-3 sm:py-2">
            {resource.small_thumb_url ? (
              <img
                sizes={pickSrcSet(resource) ? "(min-width: 640px) 280px, 24px" : undefined}
                srcSet={pickSrcSet(resource)}
                src={resource.small_thumb_url}
                alt=""
                loading="lazy"
                width={56}
                height={72}
                className="h-8 w-6 shrink-0 rounded border border-accent/20 bg-white object-cover object-top sm:h-28 sm:w-full" />
            ) : (
              <span className="flex h-8 w-6 shrink-0 items-center justify-center rounded bg-accent/10 sm:h-28 sm:w-full" aria-hidden="true">
                <FileText className="h-6 w-6 text-accent-readable" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <h3 className="font-serif text-sm font-bold leading-snug text-primary sm:text-base">
                <Link to="/view/$id" params={{ id: resource.id }} aria-label={`${ROLE_LABEL[role]}: ${SHORT_PICK_TITLE[titleOf(resource)] ? `${SHORT_PICK_TITLE[titleOf(resource)]} — ` : ""}${titleOf(resource)}${resource.page_count ? `, ${resource.page_count} ${resource.page_count === 1 ? "page" : "pages"}` : ""}`} className="flex min-h-11 items-center gap-1 hover:text-accent hover:underline sm:block sm:min-h-0">
                  <span className="shrink-0 font-sans text-xs font-bold text-accent-readable sm:block sm:text-[13px] sm:uppercase sm:leading-[1.7] sm:tracking-wide">{ROLE_LABEL[role]}<span aria-hidden="true" className="after:ml-1 after:content-['·'] sm:hidden" /></span>
                  <span className="min-w-0 flex-1 break-words">{SHORT_PICK_TITLE[titleOf(resource)] ? <><span className="sm:hidden">{SHORT_PICK_TITLE[titleOf(resource)]}</span><span className="hidden sm:inline">{titleOf(resource)}</span></> : titleOf(resource)}</span>
                  {resource.page_count ? <span className="shrink-0 font-sans text-xs font-normal text-muted-foreground sm:hidden">{resource.page_count}p</span> : null}
                </Link>
              </h3>
              <p className="hidden text-sm leading-snug text-muted-foreground sm:block">
                {ROLE_LINE[role]}{resource.page_count ? ` ${resource.page_count} ${resource.page_count === 1 ? "page" : "pages"}.` : ""}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <div className="mx-auto mt-2 max-w-md sm:mt-3">
        <PrintCopy items={items} edition={edition} source="selection"
          prepareLabel={`Print this week's selection${pages > 0 ? ` (${pages} pages)` : ""}`} />
        <p className="mt-1 hidden text-center text-[13px] text-muted-foreground sm:block">One PDF, ready to print. Free, no account.</p>
      </div>
    </div>
  );
}
