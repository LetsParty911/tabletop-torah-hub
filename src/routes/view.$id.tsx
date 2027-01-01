import { standardizeCopy } from "@/lib/standardize-copy";
import { PageShabbosTable } from "@/components/PageShabbosTable";
import { leadWithPublicationTitle } from "@/lib/publication-description";
import { viewDescription } from "@/lib/view-description";
import { publicationShareImages, publicationShareImageMeta } from "@/lib/publication-share-image";
import { fitPageTitle } from "@/lib/page-title";
import { createFileRoute, Link, notFound, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { getPdfById, getParshaOverride } from "@/integrations/supabase/api.functions";
import { getItemPublicationContext, getOriginalHtmlContent, getRelatedParshaItems } from "@/integrations/supabase/item-page.functions";
import { resolveHebcalParsha } from "@/lib/hebcal";
import { toParshaComparableKey } from "@/lib/parsha-normalize";
import { trackEvent } from "@/lib/analytics";
import { trackFp } from "@/lib/first-party-analytics";
import { frameShowsErrorPage } from "@/lib/pdf-preview-frame";
import { audienceDisplay } from "@/lib/audience";
import { formatTypeLabel } from "@/lib/format-labels";
import { formatReadingLabel } from "@/lib/parshiyos";
import { isYomTovReading, readingSlug } from "@/lib/reading-page";
import { DownloadToPrintButton } from "@/components/DownloadToPrintButton";
import { SharePublicationButton } from "@/components/SharePublicationButton";
import { WeeklyEmailSignup } from "@/components/WeeklyEmailSignup";
import { SiteFooter } from "@/components/SiteFooter";
import { usePrewarmDownloads } from "@/hooks/use-prewarm-downloads";
import { tfttOriginalSeriesById } from "@/lib/tftt-originals";
import { hebrewYearOf, readerBackLink, type ReaderBackLink } from "@/lib/reader-back-link";
import { matchingReaderOrigin, type ReaderListOrigin } from "@/lib/reading-collection-navigation";
import { WeeklyEngagementReminder } from "@/components/WeeklyEngagementReminder";

/** For a same-tab arrival from a list, pop its actual history entry so the router
 * restores scroll as well as URL filters. Direct/shared reader links keep canonical fallbacks. */
function ReaderBack({ link, origin, className, children }: { link: ReaderBackLink; origin?: ReaderListOrigin; className: string; children: React.ReactNode }) {
  const onClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!origin || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || window.history.length <= 1) return;
    event.preventDefault();
    window.history.back();
  };
  if (origin?.kind === "home") return <Link to="/" hash="this-weeks-collection" state={{ tfttHomeReturn: origin.home }} className={className}>{children}</Link>;
  if (origin?.kind === "archive") return <Link to="/archive" search={origin.search} onClick={onClick} className={className}>{children}</Link>;
  if (origin?.kind === "parsha") return <Link to="/parsha/$slug/$year" params={{ slug: origin.slug, year: origin.year }} search={origin.search} onClick={onClick} className={className}>{children}</Link>;
  if (origin?.kind === "yom-tov") return <Link to="/yom-tov/$slug/$year" params={{ slug: origin.slug, year: origin.year }} search={origin.search} onClick={onClick} className={className}>{children}</Link>;
  if (link.kind === "current") return <Link to="/" hash="this-weeks-collection" className={className}>{children}</Link>;
  if (link.kind === "parsha") return <Link to="/parsha/$slug/$year" params={{ slug: link.slug, year: link.year }} className={className}>{children}</Link>;
  if (link.kind === "yom-tov") return <Link to="/yom-tov/$slug/$year" params={{ slug: link.slug, year: link.year }} className={className}>{children}</Link>;
  return <Link to="/archive" className={className}>{children}</Link>;
}

export const Route = createFileRoute("/view/$id")({
  pendingMs: 0,
  pendingMinMs: 0,
  pendingComponent: () => (
    <div className="mx-auto min-h-[60vh] max-w-5xl px-4 py-10 text-center" role="status" aria-live="polite" aria-busy="true">
      <p className="font-serif text-xl font-semibold text-primary">Opening publication…</p>
      <p className="mt-2 text-sm text-muted-foreground">Preparing the requested Divrei Torah.</p>
    </div>
  ),
  loader: async ({ params }) => {
    const [r, publicationContext, relatedParsha, originalHtml] = await Promise.all([
      getPdfById({ data: { id: params.id } }),
      getItemPublicationContext({ data: { id: params.id } }),
      getRelatedParshaItems({ data: { id: params.id } }),
      getOriginalHtmlContent({ data: { id: params.id } }),
    ]);
    if (!r.pdf) throw notFound();

    let isCurrentWeek = false;
    let currentJewishYear: number | null = null;
    let liveReadingDate: string | null = null;
    try {
      let liveKey: string | null = null;
      const o = await getParshaOverride();
      if (o.override && o.isActive) liveKey = o.override;
      if (!liveKey) {
        const resolved = await resolveHebcalParsha();
        liveKey = resolved.parshaKey;
        liveReadingDate = resolved.readingDate;
      }
      currentJewishYear = hebrewYearOf(liveReadingDate ?? new Date());
      const pdfKey = (r.pdf.parsha_key ?? "").trim();
      if (liveKey && pdfKey) {
        isCurrentWeek = toParshaComparableKey(liveKey) === toParshaComparableKey(pdfKey);
      }
    } catch {
      // ignore — default to archived-style link, which is always accurate
    }

    return { pdf: r.pdf, isCurrentWeek, currentJewishYear, currentReadingDate: liveReadingDate, publicationContext, relatedParsha, originalHtml };
  },
  head: ({ loaderData, params }) => {
    const title = loaderData?.pdf?.title ?? "View PDF";
    const subtitle = loaderData?.pdf?.subtitle;

    const rawParsha = (loaderData?.pdf?.parsha_key ?? "").trim();
    const parshaLabel = rawParsha
      ? formatReadingLabel(rawParsha.replace(/^(parshas|parashat)\s+/i, "").trim())
      : null;

    const shareTitle = parshaLabel ? `${title} — ${parshaLabel}` : title;
    // Lead search titles with the reading name so long series names cannot hide it.
    const readingName = parshaLabel?.replace(/^Parshas\s+/i, "") ?? null;
    const seoTitle =
      readingName && !title.toLowerCase().includes(readingName.toLowerCase())
        ? `${readingName}: ${title}`
        : title;
    const pageTitle = fitPageTitle(seoTitle);

    const description = viewDescription(title,
      loaderData?.pdf?.description?.trim() || subtitle?.trim(),
      parshaLabel, loaderData?.pdf?.jewish_year ?? null);

    const url = `https://torahforthetable.com/view/${params.id}`;
    const shareImages = publicationShareImages({
      publicationId: loaderData?.publicationContext?.publication?.id,
      title: loaderData?.pdf?.title,
      readingLabel: parshaLabel,
      jewishYear: loaderData?.pdf?.jewish_year,
      editionThumbUrl: loaderData?.pdf?.thumb_url,
    });
    const image = shareImages[0].url;

    const toIso = (v: string | null | undefined): string | null => {
      if (!v) return null;
      const d = new Date(v);
      return isNaN(d.getTime()) ? null : d.toISOString();
    };
    const datePublished = toIso(loaderData?.pdf?.weekOf) ?? toIso(loaderData?.pdf?.createdAt);
    const dateModified = toIso(loaderData?.pdf?.updatedAt);

    const jsonLd: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "DigitalDocument",
      headline: parshaLabel ? `${title} — ${parshaLabel}` : title,
      name: title,
      description,
      url,
      image,
      encodingFormat: "application/pdf",
      isAccessibleForFree: true,
      isPartOf: "https://torahforthetable.com",
      publisher: {
        "@type": "Organization",
        name: "Torah For The Table",
        url: "https://torahforthetable.com",
        logo: "https://torahforthetable.com/favicon.png",
      },
    };
    if (parshaLabel) jsonLd.about = { "@type": "Thing", name: parshaLabel };
    const canonicalPublisher = tfttOriginalSeriesById(loaderData?.publicationContext?.publication?.id)
      ? "Torah For The Table"
      : loaderData?.publicationContext?.publication?.publisher || loaderData?.pdf?.publisher;
    if (canonicalPublisher) {
      jsonLd.author = { "@type": "Organization", name: canonicalPublisher };
    }
    if (datePublished) jsonLd.datePublished = datePublished;
    if (dateModified) jsonLd.dateModified = dateModified;

    return {
      meta: [
        { title: pageTitle },
        { name: "description", content: description },
        { property: "og:type", content: "article" },
        { property: "og:title", content: shareTitle },
        { property: "og:description", content: description },
        { property: "og:url", content: url },
        { property: "og:site_name", content: "Torah For The Table" },
        ...publicationShareImageMeta(shareImages, shareTitle),
        { name: "twitter:card", content: shareImages[0].mime === "image/webp" ? "summary" : "summary_large_image" },
        { name: "twitter:title", content: shareTitle },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
        { name: "twitter:image:alt", content: shareTitle },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify(jsonLd),
        },
      ],
    };
  },
  notFoundComponent: () => (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="font-serif text-3xl text-primary">Resource Not Found</h1>
      <p className="text-muted-foreground">This PDF is unavailable or unpublished.</p>
      <Link to="/" className="text-accent underline">
        Back to Home
      </Link>
    </div>
  ),
  component: ViewPdf,
});

function ViewPdf() {
  const { pdf, isCurrentWeek, currentJewishYear, currentReadingDate, publicationContext, relatedParsha, originalHtml } = Route.useLoaderData();
  const backLink = readerBackLink({ isCurrentWeek, parshaKey: pdf.parsha_key, jewishYear: pdf.jewish_year, currentJewishYear });
  const canonicalCollection = readerBackLink({ isCurrentWeek: false, parshaKey: pdf.parsha_key, jewishYear: pdf.jewish_year, currentJewishYear });
  const historyOrigin = useRouterState({ select: (s) => s.location.state.tfttReaderOrigin });
  const publication = publicationContext.publication;
  const isOriginal = Boolean(tfttOriginalSeriesById(publication?.id));
  const displayPublicationName = tfttOriginalSeriesById(publication?.id)?.title ?? publication?.name ?? pdf.publication ?? pdf.title;
  const related = publicationContext.related;
  // Show the permanent series cover on the mobile PDF detail preview too.
  const isTorahWellsprings =
    publication?.id === "0ba2f4bb-cd60-409b-b268-47ac4aae8c4f" ||
    displayPublicationName.trim().toLowerCase() === "torah wellsprings" ||
    pdf.title.trim().toLowerCase() === "torah wellsprings";
  const isMiKaamcha = publication?.id === "bd544c49-a810-478d-bf5c-38b94a81bc31" ||
    displayPublicationName.trim().toLowerCase() === "mi ka'amcha yisroel" ||
    pdf.publication?.trim().toLowerCase() === "mikaamcha";
  const detailThumbnailUrl = isTorahWellsprings
    ? "/publication-covers/torah-wellsprings-plaque-v2.jpg"
    : isMiKaamcha ? "/publication-covers/mi-kaamcha-yisroel-logo-v1.webp" : pdf.thumb_url;
  // Fit the available page width for reading instead of shrinking an entire page to the viewport height.
  // Keep the native viewer, CDN redirects and original printable PDF bytes unchanged.
  const viewerSrc = `/view/${pdf.id}/pdf#toolbar=1&navpanes=0&view=FitH`;
  const isMobile = useIsMobile();
  const [mounted, setMounted] = useState(false);
  // History state is client-only; keep SSR and first hydration render consistent.
  const origin = mounted ? matchingReaderOrigin(historyOrigin, pdf.id, canonicalCollection) : undefined;
  const backLabel = origin?.kind === "home" ? "Back to Homepage Results" : origin?.kind === "archive" ? "Back to Archive Results" : origin ? canonicalCollection.label : backLink.label;
  const [thumbFailed, setThumbFailed] = useState(false);
  const pdfOpenTrackedRef = useRef<string | null>(null);
  const pdfFocusTrackedRef = useRef<string | null>(null);
  useEffect(() => setMounted(true), []);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  // Related links reuse this page; reset per-PDF state so the next PDF's preview is shown.
  const [previewFailed, setPreviewFailed] = useState(false);
  useEffect(() => { setIframeLoaded(false); setThumbFailed(false); setPreviewFailed(false); }, [pdf.id]);
  const canEmbed = mounted && !isMobile;

  usePrewarmDownloads([pdf.id]);

  useEffect(() => {
    trackEvent("pdf_view", {
      file_id: pdf.id,
      file_title: pdf.title,
      source_name: pdf.title,
    });
  }, [pdf.id, pdf.title]);

  const trackCanonicalPdfOpen = () => {
    if (pdfOpenTrackedRef.current === pdf.id) return;
    pdfOpenTrackedRef.current = pdf.id;
    trackFp("pdf_open", {
      publication_id: pdf.id,
      publication_title: pdf.title,
      publication_series: publication?.name ?? pdf.publication ?? null,
      publisher: publication?.publisher ?? pdf.publisher ?? null,
      parsha: pdf.parsha_key ?? null,
      jewish_year: pdf.jewish_year ?? null,
      // The frame finished loading a redirect to the file. That is not proof
      // that the pages rendered or were read.
      metadata: { viewer_kind: "embedded_iframe", evidence: "iframe_load" },
    });
  };

  const trackPreviewFailure = () => {
    trackFp("error", {
      publication_id: pdf.id,
      publication_title: pdf.title,
      parsha: pdf.parsha_key ?? null,
      metadata: { kind: "pdf_preview_failed", viewer_kind: "embedded_iframe" },
    });
  };

  const norm = (v: string | null | undefined) => (v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const chosenSummary = (pdf.summary_full?.trim() || pdf.summary_quick?.trim() || "") as string;
  const showSummary = chosenSummary.length > 0 && norm(chosenSummary) !== norm(pdf.description);

  // Show the date only when the publication has an explicit week_of value.
  const shabbosDate = (() => {
    const week = pdf.weekOf?.slice(0, 10);
    if (!week || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return null;
    const date = new Date(`${week}T12:00:00Z`);
    if (!Number.isFinite(date.getTime())) return null;
    date.setUTCDate(date.getUTCDate() + ((6 - date.getUTCDay() + 7) % 7));
    return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(date);
  })();

  const metaLine = [
    audienceDisplay(pdf.audience, pdf.title, publication?.id),
    pdf.content_type === "Questions & Answers"
      ? "Questions & Answers"
      : formatTypeLabel(pdf.format_type),
    typeof pdf.page_count === "number"
      ? pdf.page_count >= 20
        ? `Long Study · ${pdf.page_count} pages`
        : `${pdf.page_count} ${pdf.page_count === 1 ? "page" : "pages"}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const reminderReadingDate = (() => {
    const week = pdf.weekOf?.slice(0, 10);
    if (!week || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return null;
    const date = new Date(`${week}T12:00:00Z`);
    if (!Number.isFinite(date.getTime())) return null;
    date.setUTCDate(date.getUTCDate() + ((6 - date.getUTCDay() + 7) % 7));
    return date.toISOString().slice(0, 10);
  })();
  const reminderWeekKey = pdf.parsha_key && typeof pdf.jewish_year === "number"
    ? `${pdf.parsha_key.toLowerCase()}-${pdf.jewish_year}`
    : null;
  const reminderReadingDateWithCurrent = reminderReadingDate ?? (isCurrentWeek ? currentReadingDate : null);

  // Separate conversion event: an article reader deliberately opens the current
  // weekly collection. This is never counted as a PDF open or download.
  const trackExploreCollection = () => {
    trackFp("weekly_collection_cta_click", {
      publication_id: pdf.id,
      publication_title: pdf.title,
      publication_series: publication?.name ?? pdf.publication ?? null,
      publisher: publication?.publisher ?? pdf.publisher ?? null,
      parsha: pdf.parsha_key ?? null,
      jewish_year: pdf.jewish_year ?? null,
      metadata: {
        placement: "article_top",
        destination: "/#this-weeks-collection",
      },
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <div className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-6 sm:py-10">
        <ReaderBack
          link={backLink}
           origin={origin}
          className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {backLabel}
        </ReaderBack>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            {(pdf.parsha_key || shabbosDate) && (
              <p className="mb-2 text-sm font-semibold text-accent-readable">
                {[pdf.parsha_key ? formatReadingLabel(pdf.parsha_key) : null, shabbosDate ? `Shabbos, ${shabbosDate}` : null].filter(Boolean).join(" · ")}
              </p>
            )}
            <div className="flex flex-wrap items-start gap-2">
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-primary leading-snug">
                {pdf.title}
              </h1>
              {pdf.badge && !(isOriginal && /^tftt original$/i.test(pdf.badge.trim())) && (
                <span className="mt-1 shrink-0 rounded-full border border-accent bg-accent/20 px-2 py-0.5 text-[13px] sm:text-xs font-semibold uppercase tracking-wide text-primary">
                  {pdf.badge}
                </span>
              )}
            </div>
            {isOriginal ? (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-accent/50 bg-accent/10 px-2 py-0.5 text-[13px] font-semibold uppercase tracking-wide text-primary">TFTT Original</span>
                <p className="text-sm font-normal text-muted-foreground">By Torah For The Table</p>
              </div>
            ) : (publication?.publisher || pdf.publisher) && (
              <p className="mt-1 text-sm font-normal text-muted-foreground">
                Published by {publication?.publisher || pdf.publisher}
              </p>
            )}
            {pdf.subtitle && (
              <p className="mt-1 text-sm text-muted-foreground">{standardizeCopy(pdf.subtitle)}</p>
            )}
            {metaLine && (
              <p className="mt-3 text-sm font-medium text-muted-foreground">
                {metaLine}
              </p>
            )}
            {publication && (
              <p className="mt-3 text-sm text-muted-foreground">
                Part of{" "}
                <Link
                  to="/publication/$slug"
                  params={{ slug: publication.slug }}
                  className="inline-flex min-h-11 items-center font-medium text-accent underline hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {displayPublicationName}
                </Link>
              </p>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-start gap-3">
          <DownloadToPrintButton
            href={`/view/${pdf.id}/pdf`}
            publicationId={pdf.id}
            showDownload
            publicationName={publication?.name ?? pdf.publication ?? pdf.title}
            publicationTitle={pdf.title}
            parsha={pdf.parsha_key}
            publisher={publication?.publisher ?? pdf.publisher}
            publicationSeries={publication?.name ?? pdf.publication}
            labelYear={pdf.jewish_year}
            className="max-w-lg"
          />
          <SharePublicationButton
            pdfId={pdf.id}
            title={pdf.title}
            parsha={pdf.parsha_key}
            jewishYear={pdf.jewish_year ?? null}
            variant="inline"
            placement="pdf_viewer"
          />
        </div>
        <PageShabbosTable key={pdf.id} pdfId={pdf.id} />

        <div className="mt-6">
          {canEmbed ? (
            <>
              <h2 className="font-serif text-lg sm:text-xl font-semibold text-primary mb-3">
                Preview
              </h2>
              <p className="mb-3 text-sm text-muted-foreground">Use the viewer’s zoom controls to adjust text size. To save a copy with a descriptive filename, use Download PDF above.</p>
              {previewFailed && (
                <div role="alert" className="rounded-md border border-destructive/40 bg-background px-3 py-3 text-sm text-primary">
                  <p>The preview didn’t load. Try again, or use Download PDF above.</p>
                  <button type="button" className="mt-1 inline-flex min-h-11 items-center font-semibold underline underline-offset-2"
                    onClick={() => { setPreviewFailed(false); setIframeLoaded(false); }}>
                    Try the preview again
                  </button>
                </div>
              )}
              {!iframeLoaded && !previewFailed && (
                <p role="status" className="mb-3 flex items-center gap-2 rounded-md border border-accent/30 bg-accent/10 px-3 py-2 text-sm text-primary">
                  <span aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent" />
                  Loading PDF preview… You can also use Download PDF above.
                </p>
              )}
              {/* Keyed per PDF: changing an existing iframe's src adds a hidden history
                  entry, so browser Back would only rewind the iframe and leave this page. */}
              {!previewFailed && <iframe
                key={pdf.id}
                src={viewerSrc}
                title={`Embedded PDF viewer: ${pdf.title}`}
                className="w-full border-0 bg-muted h-[70vh] max-h-[860px] rounded-lg"
                ref={iframeRef}
                onLoad={() => {
                  setIframeLoaded(true);
                  if (frameShowsErrorPage(iframeRef.current)) {
                    setPreviewFailed(true);
                    trackPreviewFailure();
                    return;
                  }
                  trackCanonicalPdfOpen();
                }}
                onFocus={() => {
                  if (pdfFocusTrackedRef.current === pdf.id) return;
                  pdfFocusTrackedRef.current = pdf.id;
                  trackFp("pdf_preview_focus", {
                    publication_id: pdf.id,
                    publication_title: pdf.title,
                    publication_series: publication?.name ?? pdf.publication ?? null,
                    parsha: pdf.parsha_key ?? null,
                  });
                }}
              />}
            </>
          ) : (
            <div className="rounded-lg border border-accent/40 bg-accent/10 p-6 text-center">
              <h2 className="font-serif text-lg sm:text-xl font-semibold text-primary mb-3">
                Preview
              </h2>
              {typeof pdf.page_count === "number" && (
                <p className="text-sm text-muted-foreground">
                  {pdf.page_count} {pdf.page_count === 1 ? "page" : "pages"} · PDF
                </p>
              )}
              {detailThumbnailUrl && !thumbFailed ? (
                <img
                  src={detailThumbnailUrl}
                  alt={isTorahWellsprings ? "Torah Wellsprings permanent cover" : isMiKaamcha ? "Mi Ka'amcha Yisroel permanent cover" : `First page preview of ${pdf.title}`}
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                  width={384}
                  height={497}
                  onError={() => setThumbFailed(true)}
                  className="mx-auto mt-3 h-auto w-full max-w-sm rounded-md border border-accent/40 bg-background shadow-sm"
                />
              ) : (
                <p className="mt-3 text-sm text-foreground/80">
                  Tap Open PDF above to read in your browser, or Download PDF to save a copy. You can also print from your PDF viewer.
                </p>
              )}
            </div>
          )}
        </div>

        {pdf.description && (
          <section className="mt-5 rounded-xl border border-accent/30 bg-accent/5 p-4 sm:p-5">
            <p className="font-sans text-[13px] font-bold uppercase tracking-[0.18em] text-accent-readable">
              What you'll find
            </p>
            <p className="mt-2 font-serif text-base leading-relaxed text-primary/85">
              {leadWithPublicationTitle(pdf.title, pdf.description)}
            </p>
          </section>
        )}

        {showSummary && (
          <section aria-labelledby="pdf-summary-heading" className="mt-5 rounded-xl border border-accent/30 bg-background p-4 sm:p-5">
            <h2
              id="pdf-summary-heading"
              className="font-sans text-[13px] font-bold uppercase tracking-[0.18em] text-accent-readable"
            >
              Summary
            </h2>
            <p className="mt-2 font-serif text-base leading-relaxed text-primary/85 whitespace-pre-line">
              {leadWithPublicationTitle(pdf.title, chosenSummary)}
            </p>
          </section>
        )}

        {originalHtml?.text && (
          <section aria-labelledby="original-text-heading" className="mt-5 rounded-xl border border-accent/30 bg-background p-4 sm:p-5">
            <p className="font-sans text-[13px] font-bold uppercase tracking-[0.18em] text-accent-readable">
              Torah For The Table Original
            </p>
            <h2 id="original-text-heading" className="mt-2 font-serif text-xl font-bold text-primary">
              Read the Torah online
            </h2>
            <div className="mt-3 whitespace-pre-line font-serif text-base leading-7 text-foreground">
              {originalHtml.text}
            </div>
          </section>
        )}

        <Link
          to="/"
          hash="this-weeks-collection"
          onClick={trackExploreCollection}
          className="group mt-5 flex min-h-16 w-full items-center justify-between gap-3 rounded-xl border border-accent/70 bg-primary px-4 py-3 text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 sm:px-5"
        >
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-base font-semibold leading-snug sm:text-lg">
              {backLink.kind === "current" ? "Explore All This Week’s Divrei Torah" : "Explore This Week’s Latest Divrei Torah"}
            </span>
            <span className="text-xs leading-snug text-primary-foreground/85 sm:text-sm">
              {backLink.kind === "current" ? "Discover more Torah for your Shabbos table" : "Visit the current weekly collection"}
            </span>
          </span>
          <ArrowRight className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>

        {relatedParsha.length === 0 && pdf.parsha_key && !isYomTovReading(pdf.parsha_key) && (
          <section className="mt-5 rounded-xl border border-accent/30 bg-background p-4 sm:p-5">
            <p className="font-sans text-[13px] font-bold uppercase tracking-[0.18em] text-accent-readable">
              More on this parsha
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Browse more Divrei Torah, short vorts, stories and printable material for{" "}
              <Link
                to="/parsha/$slug"
                params={{ slug: readingSlug(pdf.parsha_key) }}
                className="font-semibold text-primary underline decoration-accent/60 underline-offset-4 hover:text-accent"
              >
                {formatReadingLabel(pdf.parsha_key)}
              </Link>
              .
            </p>
          </section>
        )}

        {relatedParsha.length > 0 && (
          <section className="mt-9 border-t border-accent/25 pt-7">
            <p className="font-sans text-[13px] font-bold uppercase tracking-[0.18em] text-accent-readable">
              More Torah for this parsha
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {relatedParsha.map((item) => {
                const itemMeta = [
                  audienceDisplay(item.audience, item.title, item.publication_id),
                  item.content_type === "Questions & Answers"
                    ? "Questions & Answers"
                    : formatTypeLabel(item.format_type),
                  typeof item.page_count === "number"
                    ? `${item.page_count} ${item.page_count === 1 ? "page" : "pages"}`
                    : null,
                ].filter(Boolean).join(" · ");
                return (
                  <Link
                    key={item.id}
                    to="/view/$id"
                    params={{ id: item.id }}
                    className="rounded-xl border border-accent/30 bg-background/65 p-4 transition-colors hover:border-accent/60 hover:bg-accent/5 sm:[&:last-child:nth-child(odd)]:col-span-2"
                  >
                    <p className="font-serif text-lg font-semibold text-primary">{item.title}</p>
                    {itemMeta && <p className="mt-2 text-sm text-muted-foreground">{itemMeta}</p>}
                    {item.description && (
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {leadWithPublicationTitle(item.title, item.description)}
                      </p>
                    )}
                  </Link>
                );
              })}
            </div>
            {pdf.parsha_key && !isYomTovReading(pdf.parsha_key) && (
              <Link
                to="/parsha/$slug"
                params={{ slug: readingSlug(pdf.parsha_key) }}
                className="mt-4 inline-block text-sm font-medium text-accent underline hover:text-primary"
              >
                View all {formatReadingLabel(pdf.parsha_key)} Divrei Torah
              </Link>
            )}
          </section>
        )}

        {publication && related.length > 0 && (
          <section className="mt-9 border-t border-accent/25 pt-7">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-serif text-xl font-bold text-primary">More from this publication</h2>
              </div>
              <Link
                to="/publication/$slug"
                params={{ slug: publication.slug }}
                className="text-sm font-medium text-accent underline hover:text-primary"
              >
                View all editions
              </Link>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {related.map((edition) => {
                const reading = formatReadingLabel(edition.parsha_key);
                const label = edition.jewish_year ? `${reading} ${edition.jewish_year}` : reading;
                const relatedMeta = [
                  edition.audience
                    ? audienceDisplay(edition.audience, edition.title, publication?.id)
                    : null,
                  edition.content_type === "Questions & Answers"
                    ? "Questions & Answers"
                    : formatTypeLabel(edition.format_type),
                  typeof edition.page_count === "number"
                    ? `${edition.page_count} ${edition.page_count === 1 ? "page" : "pages"}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <Link
                    key={edition.id}
                    to="/view/$id"
                    params={{ id: edition.id }}
                    className="rounded-xl border border-accent/30 bg-background/65 p-4 transition-colors hover:border-accent/60 hover:bg-accent/5 sm:[&:last-child:nth-child(odd)]:col-span-2"
                  >
                    <p className="text-xs font-semibold uppercase tracking-wide text-accent-readable">{label}</p>
                    <p className="mt-1 font-serif text-lg font-semibold text-primary">{edition.title}</p>
                    {relatedMeta && <p className="mt-2 text-sm text-muted-foreground">{relatedMeta}</p>}
                    {edition.description && (
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {leadWithPublicationTitle(edition.title, edition.description)}
                      </p>
                    )}
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        <div className="mt-7 flex flex-wrap items-center gap-4">
          <ReaderBack
            link={backLink}
           origin={origin}
            className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />{" "}
            {backLabel}
          </ReaderBack>
        </div>

        <div className="mt-10">
          <WeeklyEmailSignup sourceId="view" />
        </div>
        <WeeklyEngagementReminder weekKey={reminderWeekKey} readingDate={reminderReadingDateWithCurrent} />
      </div>
      <SiteFooter />
    </div>
  );
}
