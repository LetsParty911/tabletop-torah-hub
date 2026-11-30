import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteFooter } from "@/components/SiteFooter";
import { SmallPdfImage } from "@/components/SmallPdfImage";
import { fitPageTitle } from "@/lib/page-title";
import { useState } from "react";
import { BookOpen } from "lucide-react";
import { listOriginalEditions } from "@/integrations/supabase/api.functions";
import { recordPdfAction } from "@/components/DownloadToPrintButton";
import { pdfActionHrefs } from "@/lib/collection-status";
import {
  type OriginalEditionCard,
  type OriginalEditionGroup,
} from "@/lib/original-editions";
import { ORIGINAL_PROMOTION_SERIES, originalsPromotionDescription, promotionSeriesById, latestPromotionEdition, resolveListingCover } from "@/lib/originals-promotion";

export const Route = createFileRoute("/originals")({
  component: ResourcesPage,
  loader: () => listOriginalEditions(),
  head: () => {
    const title = fitPageTitle("Our Originals", " — In-House Torah Learning Resources");
    const description = originalsPromotionDescription();
    const url = "https://torahforthetable.com/originals";
    const image = "https://torahforthetable.com/brand/f3-v2/social-share.jpg";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        { property: "og:site_name", content: "Torah For The Table" },
        { property: "og:image", content: image },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
});

type SeriesCard = {
  title: string;
  description: string;
  sample: string;
  linkTo: string;
  linkSearch?: Record<string, string>;
  cta: string;
};

function OriginalSeriesGrid({ groups, activeSeriesIds }: { groups: OriginalEditionGroup[]; activeSeriesIds: readonly string[] }) {
  return (
    <div className="mx-auto mt-5 flex max-w-6xl flex-wrap justify-center gap-3">
      {ORIGINAL_PROMOTION_SERIES.map((series) => {
        const selected = latestPromotionEdition(series, groups);
        const latest = selected?.edition;
        const latestGroup = selected?.group;
        const hasPublished = series.publicationId !== null && activeSeriesIds.includes(series.publicationId);
        return (
          <article key={series.key} id={`series-${series.key}`} className="scroll-mt-24 flex w-full min-w-0 flex-col overflow-hidden rounded-xl border border-accent/40 bg-card shadow-sm sm:w-[calc(50%-0.375rem)] xl:w-[calc(25%-0.5625rem)]">
            <div className="flex flex-1 gap-3 p-3 sm:flex-col sm:gap-2 sm:p-4">
              <div className="w-[27%] max-w-[112px] shrink-0 sm:mx-auto sm:w-[72%] sm:max-w-[148px]">
                {latest && latestGroup ? <EditionCover edition={latest} group={latestGroup} /> : (
                  <div role="img" aria-label={`No published cover for ${series.title}`} className="flex aspect-[17/22] w-full items-center justify-center rounded-md border border-accent/40 bg-card text-muted-foreground">
                    <BookOpen className="h-6 w-6" aria-hidden="true" />
                  </div>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-[10px] font-bold uppercase tracking-wider text-accent">TFTT Original</span>
                <h3 className="mt-0.5 font-serif text-lg font-bold leading-tight text-primary">{series.title}</h3>
                <p className="mt-1 font-serif text-sm font-semibold italic text-primary">{series.tagline}</p>
                <p className="mt-1.5 text-sm leading-snug text-foreground">{series.description}</p>
                <p className="mt-2 w-fit rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 text-xs font-semibold text-primary">{series.audience}</p>
                {latestGroup && <p className="mt-1 text-xs text-muted-foreground">Latest: {latestGroup.label}</p>}
                <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-2">
                  {latest && latestGroup && (
                    <a
                      href={pdfActionHrefs(latest.id).open}
                      target="_blank"
                      rel="nofollow noopener noreferrer"
                      onClick={(event) => trackOpen(event, latest, latestGroup, "button")}
                      className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:bg-accent hover:text-accent-foreground"
                      aria-label={`Open latest PDF: ${series.title}, ${latestGroup.label}`}
                    >Open Latest PDF</a>
                  )}
                  {hasPublished && series.archiveQuery && (
                    <Link to="/archive" search={{ q: series.archiveQuery }} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline decoration-accent/60 underline-offset-4 hover:text-accent">Browse Archive</Link>
                  )}
                  {!hasPublished && !latest && <span className="text-sm font-medium text-muted-foreground">Coming Soon</span>}
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

const FEATURED_SERIES: SeriesCard[] = [
  {
    title: "Mi Ka'amcha Yisroel",
    description:
      "An independent weekly series, shared here with our collection. Each installment uses the parsha to discuss communication and positive speech — how the words we choose shape our homes and relationships.",
    sample: "Not written by Torah For The Table. Shared as part of our weekly collection.",
    linkTo: "/archive",
    linkSearch: { q: "Mi Ka'amcha Yisroel" },
    cta: "Browse Mi Ka'amcha Yisroel →",
  },
];

function SeriesGrid({ items }: { items: SeriesCard[] }) {
  return (
    <div className={`mt-6 grid grid-cols-1 ${items.length === 4 ? "sm:grid-cols-2" : "sm:grid-cols-3"} gap-5 max-w-2xl mx-auto`}>
      {items.map((s) => (
        <article key={s.title} className="flex flex-col rounded-xl border border-accent/30 bg-card/40 p-5">
          <h3 className="font-serif text-xl font-bold text-primary">{s.title}</h3>
          <p className="mt-2 font-serif text-sm sm:text-base leading-relaxed text-foreground">{s.description}</p>
          <p className="mt-3 flex-1 rounded-lg border border-accent/20 bg-background/50 px-3 py-2 text-xs sm:text-sm text-muted-foreground">
            {s.sample}
          </p>
          <p className="mt-4 text-sm sm:text-base">
            <Link to={s.linkTo} search={s.linkSearch} className="text-accent underline hover:text-primary">
              {s.cta}
            </Link>
          </p>
        </article>
      ))}
    </div>
  );
}

const RECENT_GROUP_COUNT = 2;

function trackOpen(
  event: React.MouseEvent<HTMLAnchorElement>,
  edition: OriginalEditionCard,
  group: OriginalEditionGroup,
  entryPoint: "button" | "thumbnail",
) {
  recordPdfAction(event, "open_pdf", pdfActionHrefs(edition.id).open, {
    publicationId: edition.id,
    publicationName: edition.seriesTitle,
    publicationTitle: edition.seriesTitle,
    publicationSeries: edition.seriesTitle,
    publisher: "Torah For The Table",
    parsha: group.parshaKey,
    jewishYear: group.jewishYear,
  }, entryPoint);
}

function EditionCover({ edition, group, historical = false }: { edition: OriginalEditionCard; group: OriginalEditionGroup; historical?: boolean }) {
  const seriesTitle = promotionSeriesById(edition.seriesId)?.title ?? edition.seriesTitle;
  const cover = resolveListingCover(edition.seriesId, edition.thumbUrl, null, historical ? "archive" : "listing");
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = !!cover.src && failedUrl !== cover.src;
  return (
    <a
      href={pdfActionHrefs(edition.id).open}
      target="_blank"
      rel="nofollow noopener noreferrer"
      onClick={(event) => trackOpen(event, edition, group, "thumbnail")}
      aria-label={`Open PDF in a new tab: ${seriesTitle}, ${group.label}`}
      className="group block rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <div className="aspect-[17/22] w-full overflow-hidden rounded-md border border-accent/40 bg-card shadow-sm transition-colors group-hover:border-accent">
        {showImage && cover.src ? (
          <SmallPdfImage
            key={cover.src}
            src={cover.src}
            alt={`First page of ${seriesTitle}, ${group.label}`}
            width={340}
            height={440}
            loading={historical ? "lazy" : "eager"}
            decoding={historical ? "async" : "auto"}
            onUnavailable={() => setFailedUrl(cover.src)}
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-card to-background px-3 text-center">
            <BookOpen className="h-6 w-6 text-accent" aria-hidden="true" />
            <span className="font-serif text-sm font-bold leading-snug text-primary">{seriesTitle}</span>
            <span className="text-[11px] text-muted-foreground">{group.label}</span>
          </div>
        )}
      </div>
    </a>
  );
}

function EditionGroup({ group, historical = false }: { group: OriginalEditionGroup; historical?: boolean }) {
  const headingId = `editions-${group.key.replace(/[^a-z0-9]+/gi, "-")}`;
  return (
    <section aria-labelledby={headingId} className="mt-6">
      <h3 id={headingId} className="font-serif text-lg sm:text-xl font-bold text-primary border-b border-accent/30 pb-1">
        {group.label}
      </h3>
      <ul className={`mt-4 grid grid-cols-2 gap-4 ${group.editions.length >= 4 ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
        {group.editions.map((edition) => (
          <li key={edition.id} className="flex min-w-0 flex-col rounded-xl border border-accent/30 bg-background/60 p-3">
            <EditionCover edition={edition} group={group} historical={historical} />
            <p className="mt-3 font-serif text-sm sm:text-base font-bold leading-snug text-primary">{promotionSeriesById(edition.seriesId)?.title ?? edition.seriesTitle}</p>
            <p className="mt-0.5 flex-1 text-xs text-muted-foreground">{group.label}</p>
            <a
              href={pdfActionHrefs(edition.id).open}
              target="_blank"
              rel="nofollow noopener noreferrer"
              onClick={(event) => trackOpen(event, edition, group, "button")}
              aria-label={`Open PDF in a new tab: ${promotionSeriesById(edition.seriesId)?.title ?? edition.seriesTitle}, ${group.label}`}
              className="mt-3 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Open PDF</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function OriginalEditions({ groups }: { groups: OriginalEditionGroup[] }) {
  const [showEarlier, setShowEarlier] = useState(false);
  // Series cards already link to their latest issue; list only other editions here.
  const featuredIds = new Set(ORIGINAL_PROMOTION_SERIES.flatMap(series => {
    const edition = latestPromotionEdition(series, groups)?.edition;
    return edition ? [edition.id] : [];
  }));
  const archiveGroups = groups.map(group => ({
    ...group,
    editions: group.editions.filter(edition => !featuredIds.has(edition.id)),
  })).filter(group => group.editions.length > 0);
  if (archiveGroups.length === 0) return null;
  const recent = archiveGroups.slice(0, RECENT_GROUP_COUNT);
  const earlier = archiveGroups.slice(RECENT_GROUP_COUNT);
  return (
    <div className="mt-8 max-w-2xl mx-auto">
      <h2 className="text-center font-serif text-2xl font-bold text-primary">Earlier Original Editions</h2>
      <p className="mt-2 text-center font-serif text-sm sm:text-base text-muted-foreground">
        Previous published editions of our original weekly series, ready to read or print.
      </p>
      {recent.map((group) => <EditionGroup key={group.key} group={group} />)}
      {earlier.length > 0 && (
        <div className="mt-6 text-center">
          <h2 className="font-serif text-xl font-bold text-primary">Browse earlier editions</h2>
          {showEarlier && earlier.map((group) => <EditionGroup key={group.key} group={group} historical />)}
          <button
            type="button"
            onClick={() => setShowEarlier((v) => !v)}
            aria-expanded={showEarlier}
            className="mt-4 inline-flex min-h-11 items-center rounded-full border border-accent/50 bg-background px-4 py-2 text-sm font-semibold text-primary hover:bg-accent/10"
          >
            {showEarlier ? "Hide earlier issues" : `Show earlier issues (${earlier.length} more weeks)`}
          </button>
        </div>
      )}
    </div>
  );
}

function ResourcesPage() {
  const { groups, activeSeriesIds } = Route.useLoaderData();
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-3 py-5 sm:px-4 sm:py-8 md:px-8 md:py-14 space-y-6 sm:space-y-8">
        <section className="parchment-frame">
          <div className="parchment-panel">
            <div className="text-center">
              <Link
                to="/"
                className="inline-block text-sm text-accent hover:text-primary transition-colors"
              >
                ← Back to Home
              </Link>
              <h1 className="mt-4 font-serif text-3xl sm:text-4xl md:text-5xl font-bold text-primary">
                Torah For The Table Originals
              </h1>
              <p className="mt-3 font-serif italic text-base sm:text-lg text-accent">
                Original Weekly Torah Publications. One Mission.
              </p>
            </div>

            <div className="mt-4 max-w-2xl mx-auto text-center font-serif text-sm sm:text-base text-foreground leading-relaxed">
              <p>
                Seven original weekly series for children, families, and deeper learning. Discover questions, stories, and insights from our classical Meforshim (Torah commentators).
              </p>
            </div>

            <h2 className="mt-6 text-center font-serif text-2xl font-bold text-primary">Our Original Weekly Series</h2>
            <p className="mt-2 text-center text-sm text-muted-foreground">New selections added throughout the week. Full collection available by Thursday at 8 PM ET.</p>
            <OriginalSeriesGrid groups={groups} activeSeriesIds={activeSeriesIds ?? []} />
            <OriginalEditions groups={groups} />

            <h2 className="mt-10 text-center font-serif text-2xl font-bold text-primary">Featured Independent Series</h2>
            <p className="mx-auto mt-2 max-w-2xl text-center font-serif text-sm sm:text-base text-muted-foreground">
              Series by other authors that we're glad to share. They are not written by Torah For The Table.
            </p>
            <SeriesGrid items={FEATURED_SERIES} />

            <p className="mt-8 max-w-2xl mx-auto text-center font-serif text-base sm:text-lg text-foreground">
              Looking for the full weekly collection?{" "}
              <Link to="/archive" className="text-accent underline hover:text-primary">
                Browse the archive of past weeks →
              </Link>
            </p>
          </div>
        </section>
      </div>
      <SiteFooter />
    </div>
  );
}
