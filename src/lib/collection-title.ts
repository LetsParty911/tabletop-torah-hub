import { homepageDisplayHeading } from "@/lib/publication-description";
import { promotionSeriesById } from "@/lib/originals-promotion";
import { renameLegacySeriesText } from "@/lib/tftt-originals";

type Titled = { title: string; publication_id?: string | null; publisher?: string | null; parsha_key?: string | null };

/** The title a weekly selection carries on the homepage and in My Shabbos Table. */
export function collectionDisplayTitle(r: Titled, all: readonly Titled[], currentKey: string) {
  const series = promotionSeriesById(r.publication_id);
  const base = series?.key === "ramban"
    ? r.title.replace(/^Parsha Pearls(?:\s+(?:from|on)\s+the\s+Ramban)?\b/i, series.title)
    : series?.key === "qa"
      ? r.title.replace(/^Parsha Challenge/i, series.title)
      : currentKey === "ha'azinu" && r.title === "Parsha Questions & Answers" ? "Parsha Questions & Answers – Haazinu" : r.title;
  let qualifier: string | null | undefined = null;
  if (["sukkos", "shemini atzeres", "simchas torah"].includes(currentKey) && all.filter(o => o.title === r.title).length > 1) {
    const key = (r.parsha_key ?? "").toLowerCase();
    qualifier = key === "sukkos" ? "Sukkos"
      : key === "shemini atzeres" || key === "simchas torah" ? "Shmini Atzeres & Simchas Torah" : r.parsha_key;
  }
  const heading = homepageDisplayHeading(renameLegacySeriesText(base), r.publisher ?? null).title;
  return qualifier ? `${heading} — ${qualifier}` : heading;
}
