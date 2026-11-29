import { LENGTH_OPTIONS, matchesPageLength, type LengthFilter } from "@/lib/length-filter";
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ReaderOriginLink } from "@/components/ReaderOriginLink";
import { useReaderListRestore } from "@/hooks/use-reader-list-restore";
import type { ReaderListState } from "@/lib/reader-origin";
import { ArrowLeft } from "lucide-react";
import { PdfCoverThumbnail } from "@/components/PdfCoverThumbnail";
import { publicFilterTone } from "@/lib/public-filter-styles";
import type {
  ReadingCollectionSummary,
  ReadingResource,
} from "@/integrations/supabase/reading-pages.functions";
import { normalizeAudiences, audienceDisplay, audienceLabel } from "@/lib/audience";
import { formatTypeLabel } from "@/lib/format-labels";
import { leadWithPublicationTitle } from "@/lib/publication-description";
import { PublicationQuickFacts } from "@/components/PublicationQuickFacts";
import { DownloadAndPrintButtons } from "@/components/DownloadAndPrintButtons";
import { SharePublicationButton } from "@/components/SharePublicationButton";
import { SiteFooter } from "@/components/SiteFooter";

export function ReadingCollectionView({
  collection,
  resources,
}: {
  collection: ReadingCollectionSummary;
  resources: ReadingResource[];
}) {
  const [audience, setAudience] = useState<"All" | "Children" | "Families" | "Adults">("All");
  const [length, setLength] = useState<LengthFilter>("All");
  const [type, setType] = useState("All");
  useReaderListRestore("collection", (list) => { setAudience(list.audience); setLength(list.length); setType(list.type); });
  const readerList: ReaderListState = { kind: "collection", audience, length, type };

  const resourceType = (r: ReadingResource) =>
    r.content_type === "Questions & Answers"
      ? "Questions & Answers"
      : formatTypeLabel(r.format_type) ?? formatTypeLabel(r.content_type) ?? null;

  const types = useMemo(
    () => [...new Set(resources.map(resourceType).filter((v): v is string => Boolean(v)))].sort(),
    [resources],
  );

  const filtered = resources.filter((r) => {
    const audienceMatch =
      audience === "All" || normalizeAudiences(r.audience, r.title, r.publication_id).includes(audience);
    const lengthMatch = matchesPageLength(r.page_count, length);
    const typeMatch = type === "All" || resourceType(r) === type;
    return audienceMatch && lengthMatch && typeMatch;
  });

  const quickKids = resources.find(
    (r) => normalizeAudiences(r.audience, r.title, r.publication_id).includes("Children"),
  );
  const quickFamily = resources.find(
    (r) => normalizeAudiences(r.audience, r.title, r.publication_id).includes("Families"),
  );
  const quickShort = [...resources]
    .filter((r) => typeof r.page_count === "number")
    .sort((a, b) => (a.page_count ?? 9999) - (b.page_count ?? 9999))[0];
  const quickPicks = [
    quickKids && { label: "For Kids", resource: quickKids },
    quickFamily && quickFamily.id !== quickKids?.id
      ? { label: "For the Family", resource: quickFamily }
      : null,
    quickShort && quickShort.id !== quickKids?.id && quickShort.id !== quickFamily?.id
      ? {
          label:
            quickShort.content_type === "Questions & Answers"
              ? "Questions & Answers"
              : `${quickShort.page_count === 1 ? "1-Page Short Vort" : "Short Vorts"}`,
          resource: quickShort,
        }
      : null,
  ].filter(Boolean) as Array<{ label: string; resource: ReadingResource }>;

  const hasLengthChoice = LENGTH_OPTIONS.filter((option) => option.key !== "All" &&
    resources.some((r) => matchesPageLength(r.page_count, option.key))).length > 1;

  const resourceLengthLabel = (r: ReadingResource) => {
    const pages = r.page_count;
    if (typeof pages !== "number" || !Number.isFinite(pages) || pages <= 0) return null;
    return pages >= 20 ? `Long Study · ${pages} pages` : `${pages} ${pages === 1 ? "page" : "pages"}`;
  };

  const filterClass = (active: boolean) =>
    `inline-flex min-h-11 items-center rounded-full border px-3 py-1.5 text-xs font-semibold uppercase tracking-wide transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:min-h-0 ${publicFilterTone(active)}`;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
        <Link
          to="/archive"
          className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Archive
        </Link>

        <section className="parchment-frame mt-5">
          <div className="parchment-panel text-center">
            <p className="font-sans text-[11px] font-bold uppercase tracking-[0.2em] text-accent-readable">
              {collection.kind === "yom-tov" ? "Yom Tov Collection" : "Parsha Collection"}
            </p>
            <h1 className="mt-2 font-serif text-3xl sm:text-4xl md:text-5xl font-bold text-primary">
              {collection.label}
            </h1>
            <p className="mt-1 font-sans text-sm font-semibold text-muted-foreground">
              {collection.jewish_year}
            </p>
            <p className="mx-auto mt-4 max-w-2xl font-serif text-base sm:text-lg leading-relaxed text-primary/85">
              {collection.count} carefully selected {collection.count === 1 ? "Dvar Torah" : "Divrei Torah"} for children, families, and deeper learning.
            </p>
          </div>
        </section>

        {quickPicks.length > 0 && (
          <section className="mt-6 rounded-2xl border border-accent/30 bg-accent/5 px-4 py-5 sm:px-5">
            <p className="text-center font-sans text-[11px] font-bold uppercase tracking-[0.18em] text-accent-readable">
              Tonight's Table
            </p>
            <p className="mt-1 text-center text-sm text-muted-foreground">
              Three easy places to start if you want to print quickly.
            </p>
            <div className="mx-auto mt-3 grid max-w-3xl gap-3 sm:grid-cols-3">
              {quickPicks.map(({ label, resource }) => (
                <ReaderOriginLink
                  key={`${label}-${resource.id}`}
                  id={resource.id}
                  list={readerList}
                  className="rounded-xl border border-accent/30 bg-background/70 p-3 text-center transition-colors hover:border-accent/70 hover:bg-background"
                >
                  <p className="font-sans text-[11px] font-semibold uppercase tracking-[0.14em] text-accent-readable">
                    {label}
                  </p>
                  <p className="mt-1 font-serif font-bold leading-snug text-primary">
                    {resource.publication_name || resource.title}
                  </p>
                </ReaderOriginLink>
              ))}
            </div>
          </section>
        )}

        <section className="mt-7 rounded-xl border border-accent/25 bg-card/25 p-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Audience</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {(["All", "Children", "Families", "Adults"] as const).map((value) => {
                  const available =
                    value === "All" ||
                    resources.some((r) => normalizeAudiences(r.audience, r.title, r.publication_id).includes(value));
                  if (!available) return null;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={audience === value}
                      onClick={() => setAudience(value)}
                      className={filterClass(audience === value)}
                    >
                      {audienceLabel(value)}
                    </button>
                  );
                })}
              </div>
            </div>

            {hasLengthChoice && (
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Length</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {LENGTH_OPTIONS.map(({ key: value, label }) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={length === value}
                      onClick={() => setLength(value)}
                      className={filterClass(length === value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {types.length > 1 && (
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Content type</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {["All", ...types].map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={type === value}
                      onClick={() => setType(value)}
                      className={filterClass(type === value)}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        <p className="mt-5 text-sm text-muted-foreground">
          Showing {filtered.length} of {resources.length} selections
        </p>

        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {filtered.map((resource) => {
            const description = resource.summary_quick || resource.description || resource.subtitle;
            const lengthLabel = resourceLengthLabel(resource);
            return (
              <article
                key={resource.id}
                className="flex h-full flex-col rounded-xl border border-accent/35 bg-background/60 p-4 sm:p-5"
              >
                <div className="flex items-start gap-3">
                  <PdfCoverThumbnail pdfId={resource.id} seriesPublicationId={resource.publication_id} thumbnailUrl={resource.thumb_url} title={resource.title} publicationName={resource.publication_name} publisher={resource.publisher} parsha={resource.parsha_key} jewishYear={resource.jewish_year} />
                  <div className="min-w-0 flex-1">
                    <h2 className="font-serif text-lg font-bold leading-snug text-primary">
                      <ReaderOriginLink id={resource.id} list={readerList} className="hover:text-accent hover:underline">
                        {resource.title}
                      </ReaderOriginLink>
                    </h2>
                    {resource.publication_name && resource.publication_slug && resource.publication_name !== resource.title && (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        From{" "}
                        <Link to="/publication/$slug" params={{ slug: resource.publication_slug }} className="hover:text-accent hover:underline">
                          {resource.publication_name}
                        </Link>
                      </p>
                    )}
                    {resource.publisher && (
                      <p className="mt-0.5 text-xs text-muted-foreground">Published by {resource.publisher}</p>
                    )}
                    <PublicationQuickFacts
                      audience={audienceDisplay(resource.audience, resource.title, resource.publication_id)}
                      format={resourceType(resource)}
                      length={lengthLabel}
                    />
                    {description && (
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {leadWithPublicationTitle(resource.title, description)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-auto pt-4">
                  <div>
                    <DownloadAndPrintButtons
                      href={`/view/${resource.id}/pdf`}
                      publicationId={resource.id}
                      publicationName={resource.publication_name || resource.title}
                      publicationTitle={resource.title}
                      publisher={resource.publisher}
                      publicationSeries={resource.publication_name}
                      parsha={resource.parsha_key}
                      jewishYear={resource.jewish_year}
                      className="w-full px-4 py-2.5"
                    />
                  </div>
                  <div className="mt-2 flex justify-center">
                    <SharePublicationButton
                      pdfId={resource.id}
                      title={resource.publication_name || resource.title}
                      parsha={resource.parsha_key}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {filtered.length === 0 && (
          <p className="mt-8 text-center text-muted-foreground">
            No selections match these filters. Try clearing one.
          </p>
        )}
      </div>
      <SiteFooter />
    </div>
  );
}
