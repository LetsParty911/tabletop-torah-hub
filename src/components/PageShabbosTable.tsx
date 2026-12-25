import { useEffect, useState } from "react";
import { ShabbosTable, TableChoice, TableReview, useShabbosTable } from "@/components/ShabbosTable";
import { getParshaOverride, listHomepageWeek } from "@/integrations/supabase/api.functions";
import { resolveHebcalParsha } from "@/lib/hebcal";
import { activeSeasonalTopics, keepSeasonalHomepageResource } from "@/lib/seasonal-homepage";
import { tfttOriginalSeriesById } from "@/lib/tftt-originals";
import { collectionDisplayTitle } from "@/lib/collection-title";
import { formatReadingLabel } from "@/lib/parshiyos";
import type { TableIssue } from "@/lib/shabbos-table";

type Collection = { week: string; edition: string; issues: TableIssue[] };

// Must produce the same week key and list as the homepage, or a saved table
// would look empty here and be overwritten by the next tap.
async function loadCollection(): Promise<Collection | null> {
  const [override, resolved] = await Promise.all([getParshaOverride().catch(() => null), resolveHebcalParsha()]);
  const overridden = override?.override && override.isActive ? override.override : null;
  const currentKey = overridden ?? resolved.parshaKey;
  if (!currentKey) return null;
  const week = await listHomepageWeek({ data: { parshaKey: currentKey } });
  const topics = activeSeasonalTopics(new Date(), resolved.readingDate);
  const resources = (week.resources as Array<(typeof week.resources)[number] & { jewish_year?: number | null }>).filter(r => keepSeasonalHomepageResource(r, topics, !!tfttOriginalSeriesById(r.publication_id)));
  if (!resources.length) return null;
  const fallbackKey = week.isFallback ? week.fallbackParshaKey : null;
  const displayedKey = fallbackKey || currentKey;
  const year = resources[0]?.jewish_year;
  const label = fallbackKey ? formatReadingLabel(fallbackKey) : overridden ? formatReadingLabel(overridden) : resolved.label;
  const normalized = currentKey.replace(/^Parshas\s+/i, "").trim().toLowerCase();
  return {
    week: typeof year === "number" ? `${displayedKey.toLowerCase()}-${year}` : `${displayedKey}-${resolved.readingDate}`,
    edition: fallbackKey && typeof year === "number" ? `${label} ${year}` : label,
    issues: resources.map(r => ({ id: r.id, title: collectionDisplayTitle(r, week.resources, normalized), page_count: r.page_count })),
  };
}

function Controls({ collection, pdfId }: { collection: Collection; pdfId: string }) {
  const table = useShabbosTable(collection.week, collection.issues, collection.edition);
  const issue = collection.issues.find(i => i.id === pdfId)!;
  // Never offer a tap before the saved list is read, or it would be replaced.
  if (!table.ready) return null;
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <TableChoice table={table} id={issue.id} title={issue.title} />
        <ShabbosTable table={table} edition={collection.edition} />
      </div>
      <TableReview table={table} />
    </>
  );
}

/** Add this issue to My Shabbos Table. Renders nothing for issues outside this week's collection. */
export function PageShabbosTable({ pdfId }: { pdfId: string }) {
  const [collection, setCollection] = useState<Collection | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadCollection().then(value => { if (!cancelled) setCollection(value); })
      .catch(error => console.error("Failed to load My Shabbos Table", error));
    return () => { cancelled = true; };
  }, []);
  if (!collection?.issues.some(i => i.id === pdfId)) return null;
  return <Controls collection={collection} pdfId={pdfId} />;
}
