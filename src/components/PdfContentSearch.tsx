import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { getPdfContentSearchConfig, searchPdfContent } from "@/lib/pdf-content-search.functions";
import { CONTENT_SEARCH_MAX_RESULTS, CONTENT_SEARCH_MAX_LENGTH, normalizePdfContentQuery, type PdfContentHit } from "@/lib/pdf-content-search";
import { type ArchiveSearch } from "@/lib/archive-search";
import { PublicationCardTracker } from "./PublicationCardTracker";
import { trackFp } from "@/lib/first-party-analytics";

type Status = "idle" | "loading" | "ok" | "invalid" | "unsupported" | "unavailable";

export function PdfContentSearch({ archiveSearch }: { archiveSearch: ArchiveSearch }) {
  const [enabled, setEnabled] = useState(false);
  const [searchableCount, setSearchableCount] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [hits, setHits] = useState<PdfContentHit[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const inFlight = useRef(false);
  useEffect(() => {
    let active = true;
    void getPdfContentSearchConfig().then((config) => {
      if (active) {
        setEnabled(config.enabled === true);
        setSearchableCount(typeof config.searchableCount === "number" ? config.searchableCount : null);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!enabled) return null;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current) return;
    setHits([]);
    const value = query.trim();
    const normalized = normalizePdfContentQuery(value);
    if (normalized.status !== "ok") {
      setStatus(normalized.status);
      return;
    }
    setStatus("loading");
    setSubmittedQuery(value);
    inFlight.current = true;
    try {
      const response = await searchPdfContent({ data: { query: value } });
      if (response.status === "ok") {
        setHits(response.hits);
        setStatus("ok");
        trackFp("search", { metadata: { query: value, result_count: response.hits.length, search_mode: "pdf_content_pilot" } });
      } else {
        setStatus(response.status);
      }
    } catch {
      setStatus("unavailable");
    } finally {
      inFlight.current = false;
    }
  };
  return (
    <section className="rounded-xl border border-accent/30 bg-card/40 p-4 sm:p-5" aria-labelledby="pdf-content-search-heading">
      <h2 id="pdf-content-search-heading" className="font-serif text-lg font-semibold text-primary">Search the words inside PDFs</h2>
      <p className="mt-1 text-sm text-muted-foreground">A separate tool from the title search above: this one reads the English text inside Torah For The Table Originals for Mikeitz 5787. Search by topic, name, or a few words; all words must appear on the same page.</p>
      <p className="mt-2 text-sm text-muted-foreground">
        {searchableCount === null
          ? "Replaced or withdrawn editions may be temporarily excluded from content search."
          : `${searchableCount} of ${CONTENT_SEARCH_MAX_RESULTS} editions searchable now.`}
        {searchableCount !== null && searchableCount < CONTENT_SEARCH_MAX_RESULTS && " The rest are in the archive below."}
      </p>
      <form className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={submit}>
        <label className="flex-1 text-sm font-medium text-primary">
          Words to find inside PDFs
          <input type="search" className="mt-1 block min-h-11 w-full rounded-md border border-accent/40 bg-background px-3 py-2 text-foreground placeholder:text-muted-foreground" value={query} maxLength={CONTENT_SEARCH_MAX_LENGTH}
            placeholder="e.g. grain famine" disabled={status === "loading"} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button className="min-h-11 rounded-md border border-accent bg-accent/15 px-4 font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:text-[#4f5a64]" type="submit" disabled={status === "loading" || !query.trim()}>
          {status === "loading" ? "Searching…" : "Search PDF text"}
        </button>
      </form>
      <div aria-live="polite" aria-atomic="true" className="mt-2 text-sm text-muted-foreground">
        {status === "loading" && "Searching the approved publications…"}
        {status === "unsupported" && "Content search covers English text only. Please use the title search above for Hebrew titles."}
        {status === "invalid" && "Enter between one and eight search terms (up to 200 characters)."}
        {status === "unavailable" && "Content search is temporarily unavailable. Please try again later or use the title search above."}
        {status === "ok" && (hits.length === 0 ? <>No content matches for “{submittedQuery}” in the searchable editions.</> :
          <>{hits.length} {hits.length === 1 ? "publication" : "publications"} matching “{submittedQuery}”</>)}
      </div>
      {status === "ok" && hits.length > 0 && (
        <div className="mt-3 space-y-2">
          {hits.map((hit) => (
            <PublicationCardTracker key={hit.id} publication_id={hit.id} publication_title={hit.title} publication_series={hit.title} publisher="Torah For The Table" parsha="Mikeitz" jewish_year={5787}
              className="rounded-md border border-accent/25 bg-background/60 px-3 py-2">
              <Link to="/view/$id" params={{ id: hit.id }} state={{ tfttReaderOrigin: { kind: "archive", resourceId: hit.id, search: archiveSearch } }}
                className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline">{hit.title}</Link>
              <p className="text-sm text-muted-foreground">Matching {hit.pageNumbers.length === 1 ? "page" : "pages"}: {hit.pageNumbers.join(", ")}</p>
            </PublicationCardTracker>
          ))}
        </div>
      )}
    </section>
  );
}
