import { ParshaIntroCard } from "@/components/ParshaIntroCard";
import { parshaIntroFor } from "@/lib/parsha-intros";
import { ReadyInMinutes } from "@/components/ReadyInMinutes";
import { WelcomeBackTable } from "@/components/WelcomeBackTable";
import { rememberSeries } from "@/lib/welcome-back";
import { pickWeeklySelection } from "@/lib/weekly-selection";
import { optionalRead, failureKind } from "@/lib/weekly-reliability";
import { withNavigationTimeout } from "@/lib/navigation-recovery";
import { ATTEMPT_TIMEOUT_MS, latestWeek, readOverride, readWeek, recallWeek, rememberWeek, shabbosOf, WeeklyLoadError, withClientRetry } from "@/lib/weekly-client-recovery";
import { BUILD_ID } from "@/lib/site-freshness";
import { activeSeasonalTopics, keepSeasonalHomepageResource, seasonalTopic } from "@/lib/seasonal-homepage";
import { collectionDisplayTitle } from "@/lib/collection-title";
import { PersonalWelcome } from "@/components/PersonalWelcome";
import { currentReadingIds } from "@/lib/personal-welcome";
import { ReadyMadeSelections } from "@/components/ReadyMadeSelections";
import { IntroVideoCta } from "@/components/IntroVideoCta";
import { createFileRoute, Link, useRouter, useRouterState } from "@tanstack/react-router";
import { withPdfSize } from "@/lib/pdf-size";
import { ShabbosTable, SharedTableNotice, TableChoice, TableReview, useShabbosTable } from "@/components/ShabbosTable";
import { tableWeekKey } from "@/lib/shabbos-table-store";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_WEEKLY_PREFERENCES, isDefaultWeeklyPreferences, matchesWeeklySearch, parseWeeklyPreferences, tokenizeSearchText, WEEKLY_PREFERENCES_STORAGE_KEY, WEEKLY_SEARCH_MAX_LENGTH, type WeeklyPreferences } from "@/lib/weekly-discovery";
import { isPostShabbosWindow } from "@/lib/post-shabbos";
import { weeklyReleaseAt } from "@/lib/weekly-release";
import { restoreHomepageFilters, type ReaderListOrigin } from "@/lib/reading-collection-navigation";
import { Bell, BookOpen, Check, ChevronDown, ChevronRight, FileText, Heart, LayoutGrid, Lightbulb, List, MessagesSquare, Search, SlidersHorizontal, X } from "lucide-react";
import { ThursdayProgressMeter } from "@/components/ThursdayProgressMeter";
import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { UpdateCountdown } from "@/components/UpdateCountdown";
import { DownloadAndPrintButtons } from "@/components/DownloadAndPrintButtons";
import { recordPdfAction } from "@/components/DownloadToPrintButton";
// Shared handlers retain the draft's middle-click tracking on both starter links
// while also preserving the newer clean-link reset before native link actions.
import { pdfLinkHandlers } from "@/lib/pdf-link-handlers";
import { pdfActionHrefs } from "@/lib/collection-status";
import { PublicationCardTracker } from "@/components/PublicationCardTracker";
import { PublicationQuickFacts } from "@/components/PublicationQuickFacts";
import { trackCtaClick, trackFp } from "@/lib/first-party-analytics";
import { SharePublicationButton } from "@/components/SharePublicationButton";
import { SITE_URL } from "@/lib/site-url";
import { HomepageShare, HomepageTopShare } from "@/components/HomepageShare";

import { BackToTop } from "@/components/BackToTop";
import { SiteFooter } from "@/components/SiteFooter";
import { getCurrentHiddenGem } from "@/lib/hidden-gems.functions";
import type { DatedHiddenGem } from "@/lib/hidden-gems";
import { HiddenGemTeaser } from "@/components/HiddenGem";
import { normalizeAudiences, audienceDisplay, audienceLabel } from "@/lib/audience";
import { formatTypeLabel } from "@/lib/format-labels";
import { displayContentType, hasDisplayedCollectionChanged, isProgressForReading, isCollectionComplete } from "@/lib/collection-status";
import { renameLegacySeriesText, TFTT_ORIGINAL_EDITION_SERIES, tfttOriginalSeriesById } from "@/lib/tftt-originals";
import { canShowOriginalsLaunch, NEW_ORIGINAL_SERIES, resolveListingCover, promotionSeriesById } from "@/lib/originals-promotion";
import { weeklyCardBadges } from "@/lib/weekly-card-badges";
import { homepageCardDescription, homepageDisplayHeading } from "@/lib/publication-description";
import { publicationLabel } from "@/lib/badges";
import { weeklyPublicationFilterName } from "@/lib/publication-filter";
import { Button } from "@/components/ui/button";
import { SmallPdfImage } from "@/components/SmallPdfImage";
import { WEEKLY_LENGTH_OPTIONS, FAVORITE_SERIES_STORAGE_KEY, currentDiscussionQuestion, followingShabbosDate, isOneOrTwoPages, matchesWeeklyLength, parseFavoriteSeries, toggleFavoriteSeries, validFavoriteSeriesId, type WeeklyLengthFilter } from "@/lib/weekly-reader-tools";
import { isWeeklyCollectionHash, scrollToWeeklyCollection, WEEKLY_COLLECTION_REQUEST, MY_TABLE_ANCHOR, PERSONAL_VIEW_REQUEST, personalViewFromHash, type PersonalView } from "@/lib/weekly-navigation";
import { publicFilterTone, PUBLIC_FILTER_FIELD_TONE } from "@/lib/public-filter-styles";
import { PdfCoverThumbnail } from "@/components/PdfCoverThumbnail";
import { trackHomepageJourneyStart, useHomepageSectionImpression } from "@/hooks/use-homepage-section-impression";

import {
  resolveHebcalParsha,
  resolveReadingForDate,
  isPastReading,
} from "@/lib/hebcal";
import { formatReadingLabel } from "@/lib/parshiyos";
import { isYomTovReading, readingSlug } from "@/lib/reading-page";
import {
  listHomepageWeek,
  getParshaOverride,
  getActiveSubscriberCount,
  getAnnouncementBanner,
  getThursdayProgress,
  type AnnouncementBanner as AnnouncementBannerData,
} from "@/integrations/supabase/api.functions";
import { trackEvent } from "@/lib/analytics";
import { WeeklyEmailSignup } from "@/components/WeeklyEmailSignup";
import { AddToCalendarButton } from "@/components/AddToCalendarButton";
import { usePrewarmDownloads } from "@/hooks/use-prewarm-downloads";
import { CHOOSERS, pickRecommendations, pickStartHereSelections, type ChooserKey } from "@/lib/table-chooser";
import { pickWeeklyOnePage } from "@/lib/weekly-featured-pick";
import { WeeklyEngagementReminder } from "@/components/WeeklyEngagementReminder";
import { InstallAppButton } from "@/components/InstallAppButton";

type Resource = {
  id: string;
  parsha_key: string | null;
  jewish_year?: number | null;
  title: string;
  publisher: string | null;
  subtitle: string | null;
  url: string;
  summary_quick: string | null;
  content_type: string | null;
  summary_audio_path: string | null;
  primary_category: string | null;
  publication: string | null;
  publication_name?: string | null;
  publication_id?: string | null;
  tags: string[];
  description: string | null;
  audience: string | null;
  format_type: string | null;
  page_count: number | null;
  file_size?: number | null;
  badge: string | null;
  featured_slot: string | null;
  thumb_url?: string | null;
  small_thumb_url?: string | null;
  medium_thumb_url?: string | null;
};

// Shared frame for permanent artwork, issue previews, and missing-cover placeholders.
const PHONE_LIST_LIMIT = 12;
const PHONE_LIST_EXPANDED_KEY = "tftt:weekly-list-expanded";
const WEEKLY_COVER_FRAME = "h-[112px] w-[88px] sm:h-[150px] sm:w-[120px]";
// Smaller cover for the one-line-per-publication list layout.
const LIST_COVER_FRAME = "h-[84px] w-[66px]";
// Displayed CSS widths of each cover frame, so srcset picks the copy a screen really needs (P34).
const COVER_FRAME_SIZES: Record<string, string> = {
  [WEEKLY_COVER_FRAME]: "(min-width: 640px) 120px, 88px",
  [LIST_COVER_FRAME]: "66px",
  "h-[140px] w-28": "112px",
};

// Stable homepage-only editorial priorities, based on recorded visitor/edition
// engagement reviewed on 2026-12-10. Never change ownership, archive order or IDs.
const ADDITIONAL_PUBLICATION_PRIORITY = [
  "5e411a1f-b08b-424d-8fc5-c6222f256f32", // Aderaba
  "bd544c49-a810-478d-bf5c-38b94a81bc31", // Mi Ka'amcha Yisroel
  "b453c1ad-060d-405b-80d9-4f8eb6aa2c0e", // ArtScroll by the Shabbos Table
  "412ec59e-232c-4a39-8acb-397cb858cfb4", // Torah Sweets
  "ea5d4982-a242-4455-a11a-bf0ddf2ee682", // Parsha Potpourri
  "0e4f3ff6-d0ff-4026-97b5-06a541155d1b", // Pirchei Weekly
  "a6d1362d-2f4e-4c16-9eb6-769216682d44", // Zera Shimshon
  "d02320c2-f958-4b68-841a-271d79fe3c2d", // Torah Tavlin
] as const;
function additionalPriority(r: Resource): number {
  const rank = ADDITIONAL_PUBLICATION_PRIORITY.findIndex(id => id === r.publication_id);
  return rank < 0 ? ADDITIONAL_PUBLICATION_PRIORITY.length : rank;
}

// Listing cover links to publication details; the primary Open PDF button is the deliberate PDF action.
function StarterThumb({
  src,
  smallSrc,
  mediumSrc,
  alt,
  title,
  resourceId,
  compactOnMobile = false,
  seriesCover = false,
  eager = false,
  origin,
  frame,
}: {
  frame?: string | undefined;
  src: string;
  smallSrc?: string | null;
  mediumSrc?: string | null;
  alt: string;
  title: string;
  resourceId: string;
  compactOnMobile?: boolean;
  seriesCover?: boolean;
  eager?: boolean;
  origin?: ReaderListOrigin;
}) {
  const [failed, setFailed] = useState(false);
  const sizeClass = frame ?? (compactOnMobile ? WEEKLY_COVER_FRAME : "h-[140px] w-28");
  if (failed) {
    return (
      <div role="img" aria-label={`Cover unavailable for ${title}`} className={`flex shrink-0 items-center justify-center rounded-lg bg-accent/12 text-primary ${sizeClass}`}>
        <FileText className="h-5 w-5" aria-hidden="true" />
      </div>
    );
  }
  return (
    <Link
      to="/view/$id"
      params={{ id: resourceId }}
      state={{ tfttReaderOrigin: origin }}
      aria-label={`View publication: ${title}`}
      title={`View publication: ${title}`}
      className={`block shrink-0 rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${sizeClass}`}
    >
      <SmallPdfImage
        key={src}
        src={src}
        verifiedSmallSrc={smallSrc}
        verifiedMediumSrc={smallSrc ? mediumSrc : null}
        sizes={COVER_FRAME_SIZES[sizeClass]}
        alt={alt}
        width={112}
        height={seriesCover ? 140 : 145}
        loading={eager ? "eager" : "lazy"}
        decoding={eager ? "auto" : "async"}
        onUnavailable={() => setFailed(true)}
        className={`rounded-sm border border-accent/40 bg-card object-contain shadow-sm hover:border-accent ${sizeClass}`}
      />
    </Link>
  );
}

type LoaderData = {
  label: string;
  parshaKey: string | null;
  resources: Resource[];
  missingPublications?: string[];
  isFallback: boolean;
  fallbackParshaLabel: string | null;
  fallbackParshaKey: string | null;
  subscriberCount: number | null;
  readingDate: string | null;
  upcomingAfterYomTovKey: string | null;
  nextReadingDate?: string | null;
  announcement: AnnouncementBannerData;
  progressFillStep?: number | null;
  progressEta?: string | null;
  renderedAt?: number;
  /** The week came from the admin override rather than the calendar. */
  overridden?: boolean;
  hiddenGem: DatedHiddenGem | null;
  /** Set only when a reload failed and the list already loaded in this tab is shown instead. */
  refreshFailed?: { failure: string; attempts: number };
};

async function loadCurrentWeek(): Promise<LoaderData> {
  const announcementPromise = optionalRead(getAnnouncementBanner(), { enabled: false, text: null, linkUrl: null, linkLabel: null });
  const subscriberCountPromise = optionalRead(getActiveSubscriberCount(), { count: 0 });

  // Start independent public reads together; keep all values fresh per request.
  const progressPromise = optionalRead(getThursdayProgress(), null);
  const [o, resolved] = await Promise.all([
    withClientRetry(async () => readOverride(await getParshaOverride())).catch(() => null),
    resolveHebcalParsha(),
  ]);
  let label = "Parshas Hashavua";
  let parshaKey: string | null = null;
  let readingDate: string | null = null;
  let overridden = false;
  if (o?.override && o.isActive) {
    parshaKey = o.override;
    label = formatReadingLabel(o.override);
    overridden = true;
  }
  readingDate = resolved.readingDate;
  // A failed check is "unknown", never "no override": if this tab already has
  // this Shabbos's list, stay on that week. (Null during server rendering.)
  const previousWeek = latestWeek<LoaderData>();
  if (!parshaKey && previousWeek?.parshaKey && isSameShabbos(shabbosOf(previousWeek), readingDate) &&
      ((!o && previousWeek.overridden) || (!resolved.parshaKey && !(o && previousWeek.overridden)))) {
    parshaKey = previousWeek.parshaKey;
    label = previousWeek.label;
    readingDate = previousWeek.readingDate ?? readingDate;
    overridden = Boolean(previousWeek.overridden);
  }
  if (!parshaKey) {
    parshaKey = resolved.parshaKey;
    label = resolved.label;
  }

  const hiddenGemPromise = optionalRead(getCurrentHiddenGem({ data: { parshaKey, readingDate } }), null);
  // Optional preview, never guess the following reading from a static list:
  // Yom Tov and combined readings can change the order. Run alongside the
  // catalogue request and omit the preview when the calendar is unavailable.
  const nextReadingDate = followingShabbosDate(readingDate);
  const nextReadingPromise = nextReadingDate && !overridden
    ? Promise.race([
        resolveReadingForDate(nextReadingDate).catch(() => null),
        new Promise<null>(resolve => setTimeout(() => resolve(null), 1200)),
      ])
    : Promise.resolve(null);
  let resources: Resource[] = [];
  let missingPublications: string[] = [];
  let isFallback = false;
  let fallbackParshaLabel: string | null = null;
  let fallbackParshaKey: string | null = null;
  try {
    const r = await withClientRetry(async () => readWeek(await listHomepageWeek({ data: { parshaKey } })));
    resources = r.resources;
    missingPublications = r.missingPublications ?? [];
    isFallback = r.isFallback;
    if (r.isFallback && r.fallbackParshaKey) {
      fallbackParshaKey = r.fallbackParshaKey;
      fallbackParshaLabel = formatReadingLabel(r.fallbackParshaKey);
    }
  } catch (e) {
    const failure = e instanceof WeeklyLoadError ? e : new WeeklyLoadError(failureKind(e), 1);
    console.error("Weekly collection load failed", failure.failure);
    // A reader who already has this reading's list keeps it, with a visible notice.
    const previous = recallWeek<LoaderData>(parshaKey);
    if (previous) return { ...previous, refreshFailed: { failure: failure.failure, attempts: failure.attempts } };
    throw failure;
  }

  let subscriberCount: number | null = null;
  const { count } = await subscriberCountPromise;
  if (count >= 25) subscriberCount = count;

  const nextReading = await nextReadingPromise;
  const upcomingAfterYomTovKey = nextReading?.readingDate === nextReadingDate && !nextReading?.isStaticFallback
    ? nextReading?.parshaKey ?? null
    : null;

  const announcement = await announcementPromise;
  const progress = await progressPromise;
  const progressFillStep = progress?.fillStep ?? null;
  const progressEta = progress?.eta ?? null;
  const hiddenGem = await hiddenGemPromise;
  return {
    hiddenGem,
    label,
    parshaKey,
    resources,
    missingPublications,
    isFallback,
    fallbackParshaLabel,
    fallbackParshaKey,
    subscriberCount,
    readingDate,
    upcomingAfterYomTovKey,
    nextReadingDate: upcomingAfterYomTovKey ? nextReadingDate : null,
    announcement,
    progressFillStep,
    progressEta,
    renderedAt: Date.now(),
    overridden,
  };
}

/** True when `current` is unknown and `saved` has not passed, or both name one Shabbos. */
function isSameShabbos(saved: string | null | undefined, current: string | null): boolean {
  if (!saved) return false;
  return current ? saved === current : !isPastReading(saved);
}

export const Route = createFileRoute("/")({
  component: Index,
  loader: () => loadCurrentWeek(),
  errorComponent: function HomeLoadError({ error }) {
    console.error("Home load error", error);
    useEffect(() => {
      const load = error instanceof WeeklyLoadError ? error : null;
      trackFp("error", { metadata: {
        kind: "weekly_collection_failed",
        stage: load ? "route_load" : "server_or_render",
        failure: load?.failure ?? failureKind(error),
        attempts: load?.attempts ?? null,
        online: navigator.onLine,
        build: BUILD_ID,
      } });
    }, [error]);
    // Cold start with no saved list: try again by itself once the connection returns.
    useEffect(() => {
      const retry = () => window.location.reload();
      window.addEventListener("online", retry);
      return () => window.removeEventListener("online", retry);
    }, []);
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4">
        <div className="parchment-frame max-w-md w-full">
          <div className="parchment-panel text-center">
            <h1 className="font-serif text-2xl text-primary">Weekly collection temporarily unavailable</h1>
            <p className="mt-3 text-sm text-muted-foreground">We could not load the selections. Please try again.</p>
            <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-full bg-primary px-5 py-2 text-primary-foreground">Try again</button>
            <Link to="/archive" className="mt-3 block text-primary underline">Browse the archive</Link>
          </div>
        </div>
      </div>
    );
  },
  notFoundComponent: () => (
    <div className="min-h-screen flex items-center justify-center">
      <Link to="/" className="text-primary underline">
        Back to home
      </Link>
    </div>
  ),
  head: () => {
    const title = "Torah For The Table | Printable Weekly Divrei Torah";
    const description =
      "Nine original weekly Torah series and printable Divrei Torah from respected publishers, for children, families and deeper learning at the Shabbos table.";
    const url = "https://torahforthetable.com/";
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
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "Organization",
                "@id": "https://torahforthetable.com/#organization",
                name: "Torah For The Table",
                legalName: "Torah For The Table Inc.",
                alternateName: "torahforthetable.com",
                nonprofitStatus: "https://schema.org/Nonprofit501c3",
                url: "https://torahforthetable.com/",
                logo: {
                  "@type": "ImageObject",
                  url: "https://torahforthetable.com/favicon-180x180.png",
                  width: 180,
                  height: 180,
                },
                image,
                description:
                  "Torah For The Table Inc. is a New Jersey nonprofit organization recognized as a 501(c)(3), offering nine original weekly Torah series and printable Divrei Torah from respected publishers for Shabbos and Yom Tov.",
                disambiguatingDescription: "Independent nonprofit online Torah library operated by Torah For The Table Inc. at torahforthetable.com, distinct from similarly titled books.",
                email: "hello@torahforthetable.com",
              },
              {
                "@type": "WebSite",
                "@id": "https://torahforthetable.com/#website",
                url: "https://torahforthetable.com/",
                name: "Torah For The Table",
                alternateName: "torahforthetable.com",
                publisher: {
                  "@id": "https://torahforthetable.com/#organization",
                },
              },
            ],
          }),
        },
      ],
    };
  },
});

function Index() {
  // Read loader data through a single object binding. An aliased destructure of
  // `resources` was implicated in a production ReferenceError, so the value is
  // read explicitly where it is used instead.
  const loaderData = Route.useLoaderData() as LoaderData;
  const currentLabel = loaderData.label;
  const currentParshaKey = loaderData.parshaKey;
  const isFallback = loaderData.isFallback;
  const fallbackParshaLabel = loaderData.fallbackParshaLabel;
  const fallbackParshaKey = loaderData.fallbackParshaKey;
  const readingDate = loaderData.readingDate;

  const displayedLabel = isFallback && fallbackParshaLabel ? fallbackParshaLabel : currentLabel;
  const displayedParshaKey = isFallback && fallbackParshaKey ? fallbackParshaKey : currentParshaKey;
  const heroDateLine = readingDate
    ? new Date(`${readingDate}T12:00:00Z`)
        .toLocaleDateString("en-US", {
          timeZone: "America/New_York",
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        })
        .replace(/^Saturday,/, "Shabbos,")
    : null;
  // The current reading controls the homepage context even when the PDF list
  // contains an earlier, clearly labeled published collection.
  const normalizedCollectionKey = (currentParshaKey ?? currentLabel)
    .replace(/^Parshas\s+/i, "")
    .trim()
    .toLowerCase();
  const isYomTovCollection = [
    "rosh hashanah",
    "yom kippur",
    "sukkos",
    "shemini atzeres",
    "simchas torah",
    "pesach",
    "shavuos",
  ].includes(normalizedCollectionKey);
  const isCurrentYomKippur = normalizedCollectionKey === "yom kippur";
  const isSukkosSeason = ["sukkos", "shemini atzeres", "simchas torah"].includes(normalizedCollectionKey);
  const sukkosSeasonTitle = "Divrei Torah for Sukkos, Shmini Atzeres & Simchas Torah";

  // Keep the current collection fresh after hydration. The homepage is time-sensitive,
  // and a platform/CDN can occasionally serve older SSR HTML even after the database
  // has newer published PDFs. A client-side server-function refresh ensures readers
  // see the current published collection without requiring a hard refresh.
  const [rawResources, setResources] = useState<Resource[]>(loaderData.resources ?? []);
  const [missingPublications, setMissingPublications] = useState<string[]>(loaderData.missingPublications ?? []);
  const [collectionCheckedAt, setCollectionCheckedAt] = useState(loaderData.renderedAt ?? Date.now());
  const refreshFailureReported = useRef(false);
  const [staleSince, setStaleSince] = useState<number | null>(null);
  const [welcomeRefreshFailed, setWelcomeRefreshFailed] = useState(false);
  // Do not persist or announce additions from an old CDN/SSR response while
  // the existing background refresh has not verified the catalogue.
  const [welcomeCatalogueValidation, setWelcomeCatalogueValidation] = useState<{
    checkedAt: number; readingDate: string | null; readingKey: string | null;
  } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const retryList = () => {
    setRetrying(true);
    // sync: resolve when the reload has finished, not when it has merely started.
    void router.invalidate({ sync: true }).finally(() => setRetrying(false));
  };
  const loaderDataRef = useRef(loaderData);
  loaderDataRef.current = loaderData;
  const resources = useMemo(() => {
    const activeTopics = activeSeasonalTopics(new Date(collectionCheckedAt), readingDate);
    return rawResources.filter(resource => keepSeasonalHomepageResource(resource, activeTopics, !!tfttOriginalSeriesById(resource.publication_id)));
  }, [rawResources, collectionCheckedAt, readingDate]);
  const router = useRouter();
  useEffect(() => {
    let cancelled = false;
    const refreshCurrentCollection = async () => {
      try {
        // Re-resolve the current reading first: if the server-rendered key is
        // stale (e.g. across a Shabbos rollover), reload the whole route.
        let freshKey: string | null = null;
        try {
          const o = readOverride(await withNavigationTimeout(getParshaOverride(), ATTEMPT_TIMEOUT_MS, "Parsha override check"));
          freshKey = o.override && o.isActive ? o.override : (await resolveHebcalParsha()).parshaKey;
        } catch {
          // Cannot tell which week it is (an override may be on): keep the one on screen.
        }
        if (cancelled) return;
        if (freshKey && freshKey !== currentParshaKey) {
          setWelcomeCatalogueValidation(null);
          await router.invalidate();
          return;
        }
        const latest = await withClientRetry(async () => readWeek(await listHomepageWeek({ data: { parshaKey: currentParshaKey } })));
        if (cancelled) return;
        if (hasDisplayedCollectionChanged(
          { isFallback, fallbackParshaKey },
          { isFallback: latest.isFallback, fallbackParshaKey: latest.fallbackParshaKey },
        )) {
          // Keep the heading, share link, and PDFs aligned across publication rollovers.
          setWelcomeCatalogueValidation(null);
          await router.invalidate();
          return;
        }
        setResources(latest.resources as Resource[]);
        setMissingPublications(latest.missingPublications ?? []);
        const checkedAt = Date.now();
        setCollectionCheckedAt(checkedAt);
        setWelcomeCatalogueValidation(freshKey === currentParshaKey && !!freshKey
          ? { checkedAt, readingDate, readingKey: currentParshaKey }
          : null);
        setStaleSince(null);
        setWelcomeRefreshFailed(!freshKey);
        // Keep the Shabbos this list was first loaded for: a refresh must not move it on.
        rememberWeek({ ...loaderDataRef.current, readingDate: shabbosOf(loaderDataRef.current), refreshFailed: undefined, resources: latest.resources as Resource[], missingPublications: latest.missingPublications ?? [], renderedAt: Date.now() });
      } catch (error) {
        if (!cancelled) {
          setWelcomeRefreshFailed(true);
          setWelcomeCatalogueValidation(null);
        }
        console.error("Failed to refresh current collection", failureKind(error));
        // Once per visit: the list on screen stays usable, so this is not repeated every minute.
        if (!refreshFailureReported.current) {
          refreshFailureReported.current = true;
          trackFp("error", { metadata: {
            kind: "weekly_refresh_failed",
            stage: "background_refresh",
            failure: error instanceof WeeklyLoadError ? error.failure : failureKind(error),
            attempts: error instanceof WeeklyLoadError ? error.attempts : 1,
            online: navigator.onLine,
            // "hidden" means the reader had already left: not something they saw.
            visibility: document.visibilityState,
            build: BUILD_ID,
          } });
        }
      }
    };
    // One in-flight refresh per mounted route; fresh SSR need not immediately
    // repeat the catalogue request. Recheck on tab resume and periodic polling.
    let refreshing = false;
    let lastAttempt = loaderData.renderedAt ?? 0;
    const refresh = async () => {
      if (document.visibilityState !== "visible" || refreshing || Date.now() - lastAttempt < 30_000) return;
      refreshing = true;
      lastAttempt = Date.now();
      try { await refreshCurrentCollection(); } finally { refreshing = false; }
    };
    void refresh();
    const interval = window.setInterval(refresh, 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [currentParshaKey, isFallback, fallbackParshaKey, router, loaderData.renderedAt, readingDate]);
  useEffect(() => {
    setResources(loaderData.resources ?? []);
    setMissingPublications(loaderData.missingPublications ?? []);
    setCollectionCheckedAt(loaderData.renderedAt ?? Date.now());
    // Use the same 30-second boundary as the existing initial refresh gate.
    // Missing/old/implausibly future timestamps fail closed for exact counts;
    // the catalogue remains visible and usable.
    const checkedAt = loaderData.renderedAt;
    setWelcomeCatalogueValidation(
      typeof checkedAt === "number" && Number.isFinite(checkedAt) &&
      Math.abs(Date.now() - checkedAt) < 30_000 && !loaderData.refreshFailed
        ? { checkedAt, readingDate, readingKey: currentParshaKey }
        : null,
    );
  }, [loaderData.resources, loaderData.missingPublications, loaderData.renderedAt, loaderData.refreshFailed, readingDate, currentParshaKey]);
  useEffect(() => {
    const failed = loaderData.refreshFailed;
    if (!failed) {
      setStaleSince(null);
      setWelcomeRefreshFailed(false);
      rememberWeek(loaderData);
      return;
    }
    setStaleSince(loaderData.renderedAt ?? Date.now());
    if (!refreshFailureReported.current) {
      refreshFailureReported.current = true;
      trackFp("error", { metadata: {
        kind: "weekly_refresh_failed",
        stage: "route_reload",
        failure: failed.failure,
        attempts: failed.attempts,
        online: navigator.onLine,
        build: BUILD_ID,
      } });
    }
  }, [loaderData]);
  useEffect(() => {
    if (staleSince === null) return;
    const retry = () => void router.invalidate();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [staleSince, router]);

  // Refresh cached server-rendered progress after hydration so a completed
  // collection cannot retain a stale “more coming” status.
  const [progressFillStep, setProgressFillStep] = useState<number | null>(
    loaderData.progressFillStep ?? null,
  );
  const [progressEta, setProgressEta] = useState<string | null>(loaderData.progressEta ?? null);
  useEffect(() => {
    setProgressFillStep(loaderData.progressFillStep ?? null);
    setProgressEta(loaderData.progressEta ?? null);
  }, [loaderData.progressFillStep, loaderData.progressEta]);
  useEffect(() => {
    let cancelled = false;
    void getThursdayProgress()
      .then((progress) => {
        if (!cancelled) { setProgressFillStep(progress.fillStep); setProgressEta(progress.eta); }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [collectionCheckedAt]);
  const progressForCurrentReading = isProgressForReading(progressEta, readingDate);
  const currentPublishedCount = isFallback ? 0 : resources.length;
  const collectionComplete = isCollectionComplete(
    progressForCurrentReading ? progressFillStep : null,
    isFallback,
    resources.length,
  );
  const [postShabbos, setPostShabbos] = useState(false);
  useEffect(() => {
    const showingLastShabbos = isFallback || isPastReading(readingDate);
    setPostShabbos(showingLastShabbos && resources.length > 0 && isPostShabbosWindow());
  }, [isFallback, resources.length, readingDate]);

  const [audienceFilter, setAudienceFilter] = useState<"All" | "Children" | "Families" | "Adults">("All");
  const [lengthFilter, setLengthFilter] = useState<WeeklyLengthFilter>("All");
  const [contentTypeFilter, setContentTypeFilter] = useState<string>("All");
  const [publicationFilter, setPublicationFilter] = useState<string>("All");
  const [collectionFiltersOpen, setCollectionFiltersOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  // Layout and audience choices are kept in this browser only.
  const [preferences, setPreferences] = useState<WeeklyPreferences>(DEFAULT_WEEKLY_PREFERENCES);
  const listView = preferences.view === "list";
  const savePreferences = (next: WeeklyPreferences) => {
    setPreferences(next);
    try {
      if (isDefaultWeeklyPreferences(next)) window.localStorage.removeItem(WEEKLY_PREFERENCES_STORAGE_KEY);
      else window.localStorage.setItem(WEEKLY_PREFERENCES_STORAGE_KEY, JSON.stringify(next));
    } catch { /* the choice still applies for this visit */ }
  };
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showAllResources, setShowAllResources] = useState(false);
  const [collectionScrollRequest, setCollectionScrollRequest] = useState(0);
  // Phones start with a short list; the choice lasts for this tab so Back keeps the reader's place.
  const [phoneListExpanded, setPhoneListExpanded] = useState(false);
  useEffect(() => {
    try { if (window.sessionStorage.getItem(PHONE_LIST_EXPANDED_KEY) === "1") setPhoneListExpanded(true); } catch { /* Optional. */ }
  }, []);
  const expandPhoneList = () => {
    setPhoneListExpanded(true);
    try { window.sessionStorage.setItem(PHONE_LIST_EXPANDED_KEY, "1"); } catch { /* Optional. */ }
  };
  const [sectionScrollRequest, setSectionScrollRequest] = useState<{ id: string } | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [personalizationDismissed, setPersonalizationDismissed] = useState(false);
  const [personalizationNow, setPersonalizationNow] = useState<number | null>(null);
  useEffect(() => {
    const refresh = () => setPersonalizationNow(Date.now());
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    try { setPersonalizationDismissed(window.localStorage.getItem("tftt:personalization-announcement-20261213") === "dismissed"); } catch { /* dismissal still works for this visit */ }
    return () => window.clearInterval(timer);
  }, []);
  const showPersonalizationNew = personalizationNow !== null && personalizationNow >= Date.parse("2026-12-13T00:00:00-05:00") && personalizationNow < Date.parse("2026-12-27T00:00:00-05:00");
  const dismissPersonalization = () => {
    setPersonalizationDismissed(true);
    try { window.localStorage.setItem("tftt:personalization-announcement-20261213", "dismissed"); } catch { /* dismissal still works for this visit */ }
  };
  const [favoritesPersistent, setFavoritesPersistent] = useState(true);
  useEffect(() => {
    try { setFavoriteIds(parseFavoriteSeries(window.localStorage.getItem(FAVORITE_SERIES_STORAGE_KEY))); }
    catch { setFavoritesPersistent(false); }
  }, []);
  const toggleFavorite = (id: string) => {
    const next = toggleFavoriteSeries(favoriteIds, id);
    setFavoriteIds(next);
    trackFp("filter_change", { metadata: { filter: "favorites", action: next.includes(id.toLowerCase()) ? "save_series" : "remove_series", series_id: id } });
    try { window.localStorage.setItem(FAVORITE_SERIES_STORAGE_KEY, JSON.stringify(next)); }
    catch { setFavoritesPersistent(false); }
  };
  const locationHref = useRouterState({ select: (s) => s.location.href });
  const collectionHash = useRouterState({ select: (s) => s.location.hash });
  const homeReturn = useRouterState({ select: (s) => s.location.state?.tfttHomeReturn });
  // Audience shortcuts use the actual audience filter; content-intent shortcuts
  // narrow the same publication list, never rendering a second set of cards.
  const [selectedChooser, setSelectedChooser] = useState<ChooserKey | null>(null);

  const sortedResources = resources;
  // The server returns exactly one published parsha/year group on fallback.
  const hasAvailableFallback = isFallback && !!fallbackParshaKey && !!fallbackParshaLabel && resources.length > 0;
  const fallbackYear = hasAvailableFallback ? resources[0]?.jewish_year : null;
  const availableEditionLabel = hasAvailableFallback && typeof fallbackYear === "number"
    ? `${displayedLabel} ${fallbackYear}`
    : displayedLabel;
  const hasOriginals = !isCurrentYomKippur && sortedResources.some(resource => Boolean(promotionSeriesById(resource.publication_id)));
  const starterSelections = !isCurrentYomKippur && (!isFallback || hasAvailableFallback)
    ? pickStartHereSelections(sortedResources)
    : [];
  // A current-week one-page pick lives inside the existing Start Here section.
  // Never present a previous-week fallback as this week's pick.
  const featuredPick = !isFallback && !isCurrentYomKippur ? pickWeeklyOnePage(sortedResources) : null;
  // P27: the owner-approved parsha intro for this week (static content), shown with the drop.
  const parshaIntro = !isFallback && !isCurrentYomKippur && !isYomTovCollection
    ? parshaIntroFor(currentParshaKey, sortedResources[0]?.jewish_year ?? null)
    : null;
  // P27: the weekly "Ready in Minutes" selection replaces the Start Here picks when it has 2+ picks.
  const readySelection = !isFallback && !isCurrentYomKippur && !isYomTovCollection
    ? pickWeeklySelection(sortedResources, currentParshaKey, sortedResources[0]?.jewish_year ?? null)
    : null;
  const discussionQuestion = currentDiscussionQuestion(sortedResources, currentParshaKey, isFallback);
  const discussionResource = discussionQuestion ? sortedResources.find(r => r.id === discussionQuestion.pdfId) : null;
  const remainingStarterSelections = featuredPick
    ? starterSelections.filter(({ resource }) => resource.id !== featuredPick.id)
    : starterSelections;
  const reminderWeekKey = displayedParshaKey && typeof sortedResources[0]?.jewish_year === "number"
    ? `${displayedParshaKey.toLowerCase()}-${sortedResources[0].jewish_year}`
    : null;
  const readerOrigin = (resourceId: string): ReaderListOrigin | undefined => reminderWeekKey ? {
    kind: "home", resourceId, home: { weekKey: reminderWeekKey, audience: audienceFilter, length: lengthFilter,
      contentType: contentTypeFilter, publication: publicationFilter, guide: selectedChooser, favorites: favoritesOnly },
  } : undefined;
  // Show all this week's publications by default; Browse All is a shortcut, not a gate.
  const showCompleteCollection = resources.length > 0 || isWeeklyCollectionHash(collectionHash) || showAllResources || isCurrentYomKippur;
  // Section views are passive; they do not establish human engagement.
  const originalsRef = useHomepageSectionImpression<HTMLElement>("originals", hasOriginals);
  const weeklyHeadingRef = useHomepageSectionImpression<HTMLHeadingElement>("weekly_collection", resources.length > 0 && showCompleteCollection);
  const myTableRef = useHomepageSectionImpression<HTMLDivElement>("my_shabbos_table", resources.length > 0);
  useEffect(() => {
    if (resources.length > 0) trackHomepageJourneyStart(hasOriginals);
  }, [resources.length > 0, hasOriginals]);

  usePrewarmDownloads(sortedResources.map((r) => r.id));


  const isHaazinuWeek = normalizedCollectionKey === "ha'azinu";
  const haazinuQaTitle = "Parsha Questions & Answers – Haazinu";
  const duplicateTitleCounts = resources.reduce((counts, resource) => {
    counts.set(resource.title, (counts.get(resource.title) ?? 0) + 1);
    return counts;
  }, new Map<string, number>());
  const displayTitle = (r: Resource) => collectionDisplayTitle(r, resources, normalizedCollectionKey);
  const table = useShabbosTable(
    reminderWeekKey ? tableWeekKey(displayedParshaKey!, sortedResources[0]!.jewish_year!) : `${displayedParshaKey}-${readingDate}`,
    sortedResources.map(r => ({ id: r.id, title: displayTitle(r), page_count: r.page_count })),
    availableEditionLabel,
  );
  // P27 part 4: this week's issues with their series, and which series are on this week's table (kept on this device only).
  const welcomeBackWeek = table.ready && !isFallback && !isYomTovCollection && !isCurrentYomKippur && reminderWeekKey ? tableWeekKey(displayedParshaKey!, sortedResources[0]!.jewish_year!) : null;
  const thisWeekSeriesKey = sortedResources.map(r => `${r.id}:${r.publication_id ?? ""}`).join();
  const thisWeekSeries = useMemo(() => sortedResources.map(r => ({ id: r.id, title: displayTitle(r), publication_id: r.publication_id ?? null, page_count: r.page_count ?? null })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [thisWeekSeriesKey]);
  const tableIdsKey = table.ids.join();
  useEffect(() => {
    if (!tableIdsKey) return;
    const byId = new Map(thisWeekSeries.map(r => [r.id, r.publication_id] as const));
    rememberSeries({ getItem: k => window.localStorage.getItem(k), setItem: (k, v) => window.localStorage.setItem(k, v) },
      tableIdsKey.split(",").map(id => [id, byId.get(id)] as const));
  }, [tableIdsKey, thisWeekSeries]);
  const displayPublicationName = (r: Resource) =>
    promotionSeriesById(r.publication_id)?.title ??
      (isHaazinuWeek && r.title === "Parsha Questions & Answers"
        ? haazinuQaTitle
        : publicationLabel(r.publication || r.title) || r.title);

  const matchesAudience = (r: Resource, value = audienceFilter) =>
    value === "All" || normalizeAudiences(r.audience, r.title, r.publication_id).includes(value);
  const matchesLength = (r: Resource, value = lengthFilter) => matchesWeeklyLength(r.page_count, value);
  const isFavorite = (r: Resource) => validFavoriteSeriesId(r.publication_id) && favoriteIds.includes(r.publication_id.toLowerCase());
  const matchesFavorite = (r: Resource) => !favoritesOnly || isFavorite(r);
  const favoriteAvailableCount = sortedResources.filter(isFavorite).length;
  const shortReadingCount = sortedResources.filter(r => isOneOrTwoPages(r.page_count)).length;
  const hasSavableSeries = sortedResources.some(r => validFavoriteSeriesId(r.publication_id));
  const resourceContentType = (r: Resource) =>
    displayContentType(r.content_type, r.format_type, formatTypeLabel);
  const matchesContentType = (r: Resource, value = contentTypeFilter) =>
    value === "All" || resourceContentType(r) === value;
  const weeklyPublicationName = (r: Resource) => weeklyPublicationFilterName({ ...r, title: displayTitle(r) });
  const searchText = searchQuery.trim();
  const matchesSearch = (r: Resource) => !searchText || matchesWeeklySearch([
    displayTitle(r), r.title, r.subtitle, r.publisher, r.publication, r.publication_name, displayPublicationName(r),
    r.parsha_key, displayedLabel, resourceContentType(r), r.primary_category, r.tags.join(" "), seasonalTopic(r),
    r.audience, normalizeAudiences(r.audience, r.title, r.publication_id).join(" "), homepageCardDescription(r),
  ], searchText);
  const matchesPublication = (r: Resource, value = publicationFilter) =>
    value === "All" || weeklyPublicationName(r) === value;
  const publicationOptions = Array.from(new Set(sortedResources.map(weeklyPublicationName).filter((v): v is string => Boolean(v)))).sort((a,b)=>a.localeCompare(b));

  const lengthScoped = sortedResources.filter((r) => matchesAudience(r) && matchesContentType(r) && matchesPublication(r) && matchesFavorite(r));
  const contentTypeScoped = sortedResources.filter((r) => matchesAudience(r) && matchesLength(r) && matchesPublication(r) && matchesFavorite(r));

  const contentTypeOptions = Array.from(
    new Set(sortedResources.map((r) => resourceContentType(r)).filter((v): v is string => !!v)),
  ).sort((a, b) => a.localeCompare(b));

  const activeGuide = selectedChooser;
  const guidedResources = selectedChooser ? pickRecommendations(sortedResources, selectedChooser) : sortedResources;
  const filteredResources = guidedResources.filter(
    (r) => matchesAudience(r) && matchesLength(r) && matchesContentType(r) && matchesPublication(r) && matchesFavorite(r) && matchesSearch(r),
  );
  // One record per settled search, never one per keystroke or repeat.
  const searchResultCount = filteredResources.length;
  const lastTrackedSearch = useRef("");
  useEffect(() => {
    if (searchText.length < 2) return;
    const timer = window.setTimeout(() => {
      const key = tokenizeSearchText(searchText).join(" ");
      if (!key || key === lastTrackedSearch.current) return;
      lastTrackedSearch.current = key;
      trackFp("search", { metadata: { query: searchText.slice(0, WEEKLY_SEARCH_MAX_LENGTH), result_count: searchResultCount, search_mode: "homepage_weekly" } });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [searchText, searchResultCount]);

  const lengthHasChoice = WEEKLY_LENGTH_OPTIONS.filter((option) => option.key !== "All" &&
    sortedResources.some((r) => matchesWeeklyLength(r.page_count, option.key))).length > 1;
  const contentTypeHasChoice = contentTypeOptions.length > 1;

  // Keep filter state valid when the weekly collection refreshes after hydration.
  // A stale selection can otherwise hide every card while its option disappears.
  useEffect(() => {
    if (
      audienceFilter !== "All" &&
      !sortedResources.some((r) => normalizeAudiences(r.audience, r.title, r.publication_id).includes(audienceFilter))
    ) {
      setAudienceFilter("All");
    }

    if (lengthFilter !== "All") {
      const hasSelectedLength = sortedResources.some((r) => matchesWeeklyLength(r.page_count, lengthFilter));
      if (!hasSelectedLength) setLengthFilter("All");
    }

    if (
      contentTypeFilter !== "All" &&
      !contentTypeOptions.includes(contentTypeFilter)
    ) {
      setContentTypeFilter("All");
    }
    if (publicationFilter !== "All" && !publicationOptions.includes(publicationFilter)) {
      setPublicationFilter("All");
    }

  }, [
    sortedResources,
    audienceFilter,
    lengthFilter,
    contentTypeFilter,
    contentTypeOptions,
    publicationFilter,
  ]);

  const activeFilterCount = Number(audienceFilter !== "All") + Number(lengthFilter !== "All") + Number(contentTypeFilter !== "All") + Number(publicationFilter !== "All") + Number(selectedChooser !== null) + Number(favoritesOnly);

  const pageCountLabel = (r: Resource) => {
    if (typeof r.page_count !== "number") return null;
    const pages = `${r.page_count} ${r.page_count === 1 ? "page" : "pages"}`;
    return r.page_count >= 20 ? `Long Study · ${pages}` : pages;
  };

  const isTfttOriginal = (r: Resource) => Boolean(tfttOriginalSeriesById(r.publication_id));
  // Partition the displayed list exactly once. Keep the nine originals in
  // their existing editorial order and preserve intent-based recommendation
  // order when a content guide is active.
  const allOriginalCount = sortedResources.filter(isTfttOriginal).length;
  const allSeasonal = isSukkosSeason || isCurrentYomKippur ? [] : sortedResources.filter(r => !isTfttOriginal(r) && seasonalTopic(r) !== null);
  const allSeasonalTopics = Array.from(new Set(allSeasonal.map(seasonalTopic)));
  const allAdditionalCount = sortedResources.length - allOriginalCount - allSeasonal.length;
  const additionalResources = filteredResources.filter(r => !isTfttOriginal(r));
  const seasonalResources = isSukkosSeason ? [] : additionalResources.filter(r => seasonalTopic(r) !== null);
  const seasonalTopics = Array.from(new Set(seasonalResources.map(seasonalTopic)));
  const regularAdditional = additionalResources.filter(r => isSukkosSeason || seasonalTopic(r) === null);
  if (!selectedChooser && !isSukkosSeason) regularAdditional.sort((a, b) => additionalPriority(a) - additionalPriority(b));
  const weeklyResourceGroups = isCurrentYomKippur
    ? [{ key: "all", heading: null, items: filteredResources }]
    : [
        { key: "originals", heading: "Our Originals", items: filteredResources.filter(isTfttOriginal) },
        { key: "seasonal", heading: seasonalTopics.length === 1 ? `Special ${seasonalTopics[0]} Selections` : "Special Yom Tov Selections", items: seasonalResources },
        { key: "additional", heading: "More Divrei Torah for Your Table", items: regularAdditional },
      ].filter((group) => group.items.length > 0);
  // Hidden with CSS on phones only, and never while the reader is searching or filtering.
  const listedIds = weeklyResourceGroups.flatMap((group) => group.items.map((r) => r.id));
  const collapsedIds = new Set(
    phoneListExpanded || searchText || activeFilterCount > 0 ? [] : listedIds.slice(PHONE_LIST_LIMIT),
  );
  // Use each edition's own first-page preview, including previous-week fallback.
  const originalCover = (r: Resource, compactOnMobile = false) => {
    const cover = resolveListingCover(r.publication_id, r.thumb_url, r.small_thumb_url);
    const isMiKaamcha = r.publication_id === "bd544c49-a810-478d-bf5c-38b94a81bc31";
    const src = isMiKaamcha && cover.src ? "/publication-covers/mi-kaamcha-yisroel-logo-v1.webp" : cover.src;
    if (!src) return null;
    return (
      <StarterThumb
        key={src}
        compactOnMobile={compactOnMobile}
        frame={compactOnMobile && listView ? LIST_COVER_FRAME : undefined}
        eager={isTfttOriginal(r)}
        seriesCover={Boolean(cover.series)}
        smallSrc={isMiKaamcha ? null : cover.smallSrc}
        mediumSrc={isMiKaamcha || !cover.smallSrc ? null : (r.medium_thumb_url ?? null)}
        src={src}
        alt={cover.series ? `${cover.series.title} permanent cover` : isMiKaamcha ? "Mi Ka'amcha Yisroel permanent cover" : `Cover for ${displayTitle(r)} for ${r.parsha_key ?? displayedParshaKey ?? "this week"}`}
        title={displayTitle(r)}
        resourceId={r.id}
        origin={readerOrigin(r.id)}
      />
    );
  };
  const clearFilters = () => {
    setFavoritesOnly(false);
    setSelectedChooser(null);
    setAudienceFilter("All");
    setLengthFilter("All");
    setContentTypeFilter("All");
    setPublicationFilter("All");
  };

  const chooseView = (view: WeeklyPreferences["view"]) => {
    if (view === preferences.view) return;
    savePreferences({ ...preferences, view });
    trackFp("view_mode_change", { metadata: { view, placement: "homepage_weekly" } });
  };
  const resetPreferences = () => {
    savePreferences(DEFAULT_WEEKLY_PREFERENCES);
    setAudienceFilter("All");
  };
  useEffect(() => {
    let saved = DEFAULT_WEEKLY_PREFERENCES;
    try { saved = parseWeeklyPreferences(window.localStorage.getItem(WEEKLY_PREFERENCES_STORAGE_KEY)); } catch { return; }
    setPreferences(saved);
    if (saved.audience !== "All" && !isWeeklyCollectionHash(window.location.hash)) setAudienceFilter(saved.audience);
  }, []);

  const jumpToSection = (id: string) => {
    expandPhoneList();
    clearFilters();
    setShowAllResources(true);
    setSectionScrollRequest({ id });
  };
  const browseFavorites = () => {
    clearFilters();
    setFavoritesOnly(!favoritesOnly);
    trackFp("filter_change", { metadata: { filter: "favorites", value: !favoritesOnly } });
    setShowAllResources(true);
    setCollectionScrollRequest(n => n + 1);
  };
  useEffect(() => {
    if (!sectionScrollRequest || !showCompleteCollection) return;
    const target = document.getElementById(sectionScrollRequest.id);
    if (!target) return;
    target.scrollIntoView?.({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "auto" : "smooth" });
    target.focus({ preventScroll: true });
  }, [sectionScrollRequest, showCompleteCollection]);

  const browseAllSelections = () => {
    clearFilters();
    setShowAllResources(true);
    setCollectionScrollRequest((n) => n + 1);
  };
  useEffect(() => {
    if (!isWeeklyCollectionHash(collectionHash)) return;
    const restored = restoreHomepageFilters(homeReturn, reminderWeekKey);
    if (restored) {
      expandPhoneList();
      setAudienceFilter(restored.audience);
      setLengthFilter(restored.length);
      setContentTypeFilter(restored.contentType);
      setPublicationFilter(restored.publication);
      setSelectedChooser(restored.guide);
      setFavoritesOnly(restored.favorites);
    } else clearFilters();
    setShowAllResources(true);
    setCollectionScrollRequest((n) => n + 1);
  }, [locationHref, homeReturn, reminderWeekKey]);
  useEffect(() => {
    document.addEventListener(WEEKLY_COLLECTION_REQUEST, browseAllSelections);
    return () => document.removeEventListener(WEEKLY_COLLECTION_REQUEST, browseAllSelections);
  }, []);
  useEffect(() => {
    if (collectionScrollRequest > 0 && showCompleteCollection) scrollToWeeklyCollection();
  }, [collectionScrollRequest, showCompleteCollection]);

  // Menu links open the table or favorites once saved choices have loaded.
  const [personalView, setPersonalView] = useState<PersonalView | null>(null);
  useEffect(() => {
    const view = personalViewFromHash(collectionHash);
    if (view) setPersonalView(view);
  }, [locationHref]);
  useEffect(() => {
    const onRequest = (event: Event) => setPersonalView((event as CustomEvent<PersonalView>).detail);
    document.addEventListener(PERSONAL_VIEW_REQUEST, onRequest);
    return () => document.removeEventListener(PERSONAL_VIEW_REQUEST, onRequest);
  }, []);
  useEffect(() => {
    if (!personalView) return;
    setPersonalView(null);
    if (personalView === MY_TABLE_ANCHOR) {
      table.setOpen(true, "menu");
      return;
    }
    clearFilters();
    setFavoritesOnly(true);
    setShowAllResources(true);
    setCollectionScrollRequest(n => n + 1);
    trackFp("filter_change", { metadata: { filter: "favorites", value: true, placement: "menu" } });
  }, [personalView]);

  const releaseAt = weeklyReleaseAt(readingDate);
  const releaseDateLabel = releaseAt ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" }).format(releaseAt) : "Thursday";
  const showWeeklyStatus = !isFallback && !postShabbos && !isYomTovCollection && !isPastReading(readingDate);
  const beforeRelease = (releaseAt?.getTime() ?? 0) > collectionCheckedAt;
  const expectedPublicationCount = new Set(missingPublications).size;

  return (
    <div className="min-h-screen bg-background">
      <AnnouncementBanner initialBanner={Route.useLoaderData().announcement} />
      <div className="mx-auto flex max-w-5xl flex-col gap-3 px-3 py-3 sm:block sm:space-y-4 sm:px-4 sm:py-4 md:space-y-5 md:px-8 md:py-5">
        <div className="flex flex-col gap-3 sm:block sm:space-y-4 md:space-y-5">
        {staleSince !== null && (
          <div role="status" className="order-1 rounded-lg border border-accent/40 bg-card px-4 pt-2 text-center text-sm text-muted-foreground sm:order-none">
            <p>
              We couldn’t refresh the list just now. You’re seeing the list loaded at{" "}
              {new Date(staleSince).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}.
            </p>
            <button type="button" onClick={retryList} disabled={retrying} className="min-h-11 px-4 font-semibold text-primary underline disabled:no-underline disabled:opacity-60">
              {retrying ? "Trying…" : "Try again"}
            </button>
          </div>
        )}
        <section className="order-1 border-b border-accent/30 sm:order-none">
          <div className="px-2 pb-2 pt-1 text-center sm:px-4 sm:pb-3 sm:pt-1">
            <PersonalWelcome
              readingDate={readingDate}
              readingKey={currentParshaKey}
              publishedIds={currentReadingIds(resources, currentParshaKey)}
              catalogueFresh={welcomeCatalogueValidation?.checkedAt === collectionCheckedAt &&
                welcomeCatalogueValidation.readingDate === readingDate &&
                welcomeCatalogueValidation.readingKey === currentParshaKey &&
                !isFallback && staleSince === null && !welcomeRefreshFailed && !loaderData.refreshFailed && !postShabbos && !!readingDate && !!currentParshaKey && !isYomTovCollection && !isPastReading(readingDate, new Date(collectionCheckedAt))}
              referenceTime={loaderData.renderedAt ?? null}
              holidayCollection={isYomTovCollection}
              yomKippur={isCurrentYomKippur}
              countPossible={!isFallback && !isYomTovCollection && !!readingDate && !!currentParshaKey}
            />
            <p className={`font-sans text-[13px] font-semibold uppercase tracking-[0.16em] text-accent-readable sm:text-xs ${hasAvailableFallback || isCurrentYomKippur || resources.length === 0 ? "" : "max-sm:sr-only"}`}>
              {hasAvailableFallback ? "Latest Available Collection" : isCurrentYomKippur ? "Yom Kippur Resources" : resources.length === 0 ? "Upcoming Parsha" : "This Week's Parsha"}
            </p>
            <h1 className="mt-1 text-balance font-serif text-xl font-bold leading-tight text-primary sm:text-3xl">
              {hasAvailableFallback
                ? <><span className="block">{availableEditionLabel}</span>{" "}<span className="sr-only">—</span>{" "}<span className="mt-0.5 block text-base max-sm:sr-only sm:text-xl">Weekly Divrei Torah</span></>
                : isCurrentYomKippur
                ? "Yom Kippur Divrei Torah"
                : isSukkosSeason
                  ? sukkosSeasonTitle
                  : isFallback
                    ? `${currentLabel} — This Week's Parsha`
                    : <><span className="block">{currentLabel}</span>{" "}<span className="sr-only">—</span>{" "}<span className="mt-0.5 block text-base max-sm:sr-only sm:text-xl">Weekly Divrei Torah</span></>}
            </h1>
            {resources.length > 0 && (
              <div className="mt-1 sm:mt-3">
                <p className="mb-1 text-sm font-semibold text-primary sm:hidden">{resources.length} free printable {resources.length === 1 ? "publication" : "publications"}</p>
                <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
                <Button onClick={browseAllSelections} className="h-auto min-h-11 max-w-full whitespace-normal rounded-full bg-primary px-3 py-2 font-serif text-base font-semibold text-primary-foreground hover:bg-primary/90 sm:px-5 sm:py-2.5">
                  {isFallback
                    ? `Browse Latest Collection: ${availableEditionLabel}`
                    : isCurrentYomKippur
                      ? "Browse Yom Kippur Printables"
                      : <span>Browse <span className="max-sm:sr-only">this week's {resources.length} {resources.length === 1 ? "publication" : "publications"}</span></span>}
                </Button>
                {featuredPick && (
                  // One tap from the hero to this week's one-page PDF, beside Browse.
                  <a
                    href={pdfActionHrefs(featuredPick.id).open}
                    target="_blank"
                    rel="nofollow noopener noreferrer"
                    aria-label={`Open the one-page pick (PDF): ${displayTitle(featuredPick)}`}
                    {...pdfLinkHandlers(pdfActionHrefs(featuredPick.id).open, event => recordPdfAction(event, "open_pdf", pdfActionHrefs(featuredPick.id).open, {
                      publicationId: featuredPick.id,
                      publicationName: displayPublicationName(featuredPick),
                      publicationTitle: displayTitle(featuredPick),
                      publicationSeries: featuredPick.publication,
                      publisher: featuredPick.publisher,
                      parsha: featuredPick.parsha_key ?? displayedParshaKey,
                      jewishYear: featuredPick.jewish_year ?? null,
                    }))}
                    data-hero-one-page-pick=""
                    className="inline-flex min-h-11 max-w-full items-center justify-center gap-1 rounded-full border-2 border-primary bg-background px-2.5 py-2 text-center text-xs font-semibold text-primary transition-colors hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:gap-1.5 sm:px-4 sm:text-sm"
                  >
                    <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                    One-page pick <span className="max-sm:sr-only">(PDF)</span>
                  </a>
                )}
                <HomepageTopShare onWhatsApp={() => {
                  trackEvent("share_whatsapp", { parsha: displayedParshaKey ?? displayedLabel, count: resources.length });
                  trackFp("share_click", { metadata: { placement: "homepage_top", share_method: "whatsapp" } });
                }} />
                {!isCurrentYomKippur && <div role="group" aria-label="Choose an audience" className="hidden flex-wrap justify-center gap-1.5 sm:flex">
                  {(["Children", "Families", "Adults"] as const).filter(choice => sortedResources.some(r => matchesAudience(r, choice))).map(choice => (
                    <Button key={choice} type="button" variant="ghost" aria-label={`Browse ${audienceLabel(choice)} selections`} aria-pressed={audienceFilter === choice} className={`min-h-11 rounded-full border px-3 text-xs font-semibold ${publicFilterTone(audienceFilter === choice)}`} onClick={() => {
                      clearFilters(); setAudienceFilter(choice); setCollectionFiltersOpen(true); setShowAllResources(true); setCollectionScrollRequest(n => n + 1);
                      trackFp("filter_change", { metadata: { filter: "audience", value: choice, placement: "hero" } });
                    }}>{audienceLabel(choice)}</Button>
                  ))}
                </div>}
                </div>
                <p className="mt-1.5 text-sm font-medium text-foreground">
                  <span className="hidden sm:inline">{resources.length} {resources.length === 1 ? "selection" : "selections"} available for {availableEditionLabel}</span>
                  <span className="hidden sm:inline" aria-hidden="true"> · </span>
                  <span className="block text-xs font-normal text-muted-foreground sm:hidden">No account required.</span><span className="hidden font-normal text-muted-foreground sm:inline">Free to read and print. No account required.</span>
                </p>
              </div>
            )}
            {(isFallback || postShabbos || resources.length === 0) && (
              <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                {isFallback
                  ? `Coming next: ${currentLabel}. Divrei Torah are being prepared and will appear as they are published.${beforeRelease ? ` Full collection targeted for ${releaseDateLabel} at 8 PM ET.` : ""}`
                  : postShabbos
                    ? "These Torah sheets remain available to read or print."
                    : "New Divrei Torah will appear here as soon as they are published."}
              </p>
            )}
            {heroDateLine && (
              <p className="mt-1 text-sm font-medium text-primary">{hasAvailableFallback ? `Upcoming reading: ${heroDateLine}` : heroDateLine}</p>
            )}
          </div>
        </section>
        {welcomeBackWeek && <div className="order-1"><WelcomeBackTable table={table} week={welcomeBackWeek} thisWeek={thisWeekSeries} /></div>}
        {(readySelection || featuredPick || starterSelections.length > 0) && (
          <section id="start-here" aria-labelledby="start-here-heading" className="order-1 scroll-mt-24 rounded-xl border border-accent/35 bg-card/60 px-3 py-2 sm:px-4 sm:py-3">
            <h2 id="start-here-heading" className="text-center font-serif text-base font-bold text-primary sm:text-xl">
              {readySelection ? "Your Shabbos Table, Ready in Minutes" : "Not Sure Where to Start?"}
            </h2>
            {readySelection ? (
              <ReadyInMinutes picks={readySelection} edition={availableEditionLabel} titleOf={displayTitle} />
            ) : (<>
            <p className="mt-1 hidden text-center text-xs text-muted-foreground sm:block sm:text-sm">
              Handpicked from {availableEditionLabel}. Open a PDF or browse the collection below.
            </p>
            {featuredPick && (
              <article aria-label="This week's one-page pick" className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-accent/40 bg-background px-3 py-1.5 text-left sm:mt-2 sm:py-2">
                <div className="min-w-0 flex-1 basis-32">
                  <p className="font-sans text-[13px] font-bold uppercase tracking-wide text-accent-readable">This week’s one-page pick</p>
                  <h3 className="mt-0.5 break-words font-serif text-base font-bold leading-snug text-primary">{displayTitle(featuredPick)}</h3>
                </div>
                  <a
                    href={pdfActionHrefs(featuredPick.id).open}
                    target="_blank"
                    rel="nofollow noopener noreferrer"
                    aria-label={`Read this week’s pick: ${displayTitle(featuredPick)}`}
                    {...pdfLinkHandlers(pdfActionHrefs(featuredPick.id).open, event => recordPdfAction(event, "open_pdf", pdfActionHrefs(featuredPick.id).open, {
                      publicationId: featuredPick.id,
                      publicationName: displayPublicationName(featuredPick),
                      publicationTitle: displayTitle(featuredPick),
                      publicationSeries: featuredPick.publication,
                      publisher: featuredPick.publisher,
                      parsha: featuredPick.parsha_key ?? displayedParshaKey,
                      jewishYear: featuredPick.jewish_year ?? null,
                    }))}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-primary px-3 py-2 text-center text-sm font-semibold text-primary-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    Read this week’s pick
                  </a>
              </article>
            )}
            {remainingStarterSelections.length > 0 && (
              <ul aria-label="More easy places to start" className={`mt-1.5 grid gap-1.5 sm:mt-2 ${remainingStarterSelections.length >= 4 ? "min-[360px]:grid-cols-2 lg:grid-cols-4" : remainingStarterSelections.length === 3 ? "min-[360px]:grid-cols-2 sm:grid-cols-3" : remainingStarterSelections.length === 2 ? "min-[360px]:grid-cols-2" : "mx-auto max-w-md"}`}>
                {remainingStarterSelections.map(({ key, label, seriesTitle, resource }) => {
                  const Icon = key === "story" ? BookOpen : key === "favorite" ? MessagesSquare : Lightbulb;
                  const href = pdfActionHrefs(resource.id).open;
                  return (
                    <li key={key} className="min-w-0">
                      <a
                        href={href}
                        target="_blank"
                        rel="nofollow noopener noreferrer"
                        aria-label={`${isFallback && key === "gem" ? "Hidden Gem" : label} ${seriesTitle} — open PDF`}
                        {...pdfLinkHandlers(href, event => recordPdfAction(event, "open_pdf", href, {
                          publicationId: resource.id,
                          publicationName: displayPublicationName(resource),
                          publicationTitle: displayTitle(resource),
                          publicationSeries: resource.publication,
                          publisher: resource.publisher,
                          parsha: resource.parsha_key ?? displayedParshaKey,
                          jewishYear: resource.jewish_year ?? null,
                        }))}
                        className="flex h-full min-h-11 min-w-0 items-center gap-2 rounded-md border border-accent/30 bg-background px-2.5 py-1.5 text-primary transition-colors sm:py-2 hover:border-accent hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent/15 text-accent-readable sm:flex" aria-hidden="true">
                          <Icon className="h-5 w-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold leading-snug">{isFallback && key === "gem" ? "Hidden Gem" : label}</span>{" "}
                          <span className="mt-0.5 block break-words text-[13px] leading-snug text-muted-foreground sm:text-xs">{seriesTitle}</span>
                        </span>
                        <ChevronRight className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
            </>)}
            {discussionQuestion && discussionResource && (
              <aside aria-label="A Question for Your Shabbos Table" className="mt-2 border-t border-accent/30 px-1 pt-2 text-center">
                <p className="text-xs font-semibold uppercase tracking-wide text-accent-readable">A Question for Your Shabbos Table</p>
                <p className="mt-1 font-serif text-sm font-semibold leading-snug text-primary sm:text-base">{discussionQuestion.question}</p>
                <p className="mt-1 text-xs text-muted-foreground">{discussionQuestion.sourceReference} · <Link to="/view/$id" params={{ id: discussionResource.id }} state={{ tfttReaderOrigin: readerOrigin(discussionResource.id) }} className="inline-block min-h-11 content-center font-semibold text-primary underline underline-offset-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2">From {discussionQuestion.sourceTitle}</Link></p>
              </aside>
            )}
          </section>
        )}

        {parshaIntro && (
          <div className="order-1"><ParshaIntroCard intro={parshaIntro} label={currentLabel} compactOnPhone placement="homepage" /></div>
        )}

        <section aria-label="More ways to use this collection" className="order-1 text-center px-2">
            <nav aria-label="Explore this collection" className={`mx-auto max-w-4xl items-center justify-center gap-1 sm:flex sm:flex-wrap sm:gap-1.5 ${resources.length > 0 && (hasSavableSeries || favoriteIds.length > 0) ? "grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)]" : "flex flex-wrap"}`}>
              <a
                href="#homepage-weekly-reminders"
                aria-label="Get Weekly Reminders"
                className="inline-flex min-h-11 items-center justify-center gap-1 rounded-full border border-accent/45 bg-background px-2 py-2 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:gap-1.5 sm:px-3"
              >
                <Bell className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
                <span className="max-sm:sr-only">Get Weekly</span>{" "}Reminders
              </a>
            {resources.length > 0 && (
              <>
                  {!isCurrentYomKippur && [
                    { id: "weekly-original-publications", label: "Our Originals", count: allOriginalCount },
                    { id: "weekly-seasonal-selections", label: allSeasonalTopics.length === 1 ? `${allSeasonalTopics[0]} selections` : "Yom Tov selections", count: allSeasonal.length },
                    { id: "weekly-additional-publications", label: "Other publications", count: allAdditionalCount },
                  ].filter(item => item.count > 0).map(item => (
                    <a key={item.id} href={`#${item.id}`} onClick={event => {
                      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                      event.preventDefault();
                      jumpToSection(item.id);
                    }} className="hidden min-h-11 items-center justify-center rounded-lg border border-accent/45 bg-background px-3 py-2 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 sm:inline-flex">
                      {item.label}
                    </a>
                  ))}
                  <div className="min-w-0" ref={myTableRef}><ShabbosTable table={table} edition={availableEditionLabel} showNew={showPersonalizationNew} compactOnPhone /></div>
                  {(hasSavableSeries || favoriteIds.length > 0) && (
                    <Button type="button" variant="ghost" aria-pressed={favoritesOnly} aria-label={`My Favorites${favoriteIds.length > 0 ? ` (${favoriteAvailableCount})` : ""}`} onClick={browseFavorites}
                      className={`min-h-11 min-w-0 flex-wrap gap-x-0.5 gap-y-0 whitespace-normal rounded-lg border px-1 text-xs font-semibold leading-tight sm:flex-nowrap sm:gap-1 sm:px-3 ${publicFilterTone(favoritesOnly)}`}>
                      <Heart className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" fill={favoritesOnly ? "currentColor" : "none"} /> <span className="max-sm:sr-only">My</span>{" "}Favorites {favoriteIds.length > 0 && <span className="tabular-nums">({favoriteAvailableCount})</span>}
                      {showPersonalizationNew && <span aria-hidden="true" className="hidden rounded-full bg-gold-decorative px-1.5 py-0.5 text-[13px] font-bold uppercase leading-none text-primary sm:inline">New</span>}
                    </Button>
                  )}
              </>
            )}
            </nav>
            {showWeeklyStatus && collectionComplete && (
              <p role="status" aria-label="Weekly collection status" className="mx-auto mt-1.5 max-w-xl text-xs font-semibold leading-relaxed text-primary sm:text-sm">
                This week's collection is complete.
              </p>
            )}
            {showWeeklyStatus && !collectionComplete && (beforeRelease || expectedPublicationCount > 0) && (
              <p role="status" aria-label="Upcoming Divrei Torah" className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {expectedPublicationCount > 0 && (
                  <><strong>{expectedPublicationCount} more {expectedPublicationCount === 1 ? "publication" : "publications"} expected.</strong>{" "}</>
                )}
                {beforeRelease ? (
                  <>Most selections are targeted for <strong className="font-semibold">{releaseDateLabel} at 8 PM ET</strong>.</>
                ) : (
                  <span className={expectedPublicationCount > 0 ? "hidden sm:inline" : undefined}>Updated throughout the week. Additional selections will appear as they become available.</span>
                )}
              </p>
            )}
        </section>
        <div className="order-3 flex flex-col gap-3 sm:block sm:space-y-4 md:space-y-5">
        {showPersonalizationNew && !personalizationDismissed && resources.length > 0 && (hasSavableSeries || favoriteIds.length > 0) && (
          <section aria-labelledby="personalization-announcement-heading" className="relative rounded-xl border border-accent/40 bg-card px-4 py-3 sm:px-5">
            <button type="button" aria-label="Dismiss new features announcement" onClick={dismissPersonalization} className="absolute right-1 top-1 grid h-11 w-11 place-items-center rounded-full text-muted-foreground hover:bg-muted focus-visible:outline-2"><span aria-hidden="true" className="text-xl">×</span></button>
            <p className="text-center text-[13px] font-bold uppercase tracking-wide text-accent-readable">New features</p>
            <h2 id="personalization-announcement-heading" className="px-8 text-center font-serif text-lg font-bold text-primary sm:text-xl">Make Our Table Your Table</h2>
            <div className="mx-auto mt-2 grid max-w-md gap-2">
              {(hasSavableSeries || favoriteIds.length > 0) && <div className="rounded-lg border border-accent/30 px-3 py-2">
                <h3 className="flex items-center gap-1 text-sm font-semibold text-primary"><Heart className="h-4 w-4" aria-hidden="true" /> My Favorites</h3>
                <p className="mt-1 text-sm text-muted-foreground">Tap a heart to save a favorite series and find its weekly editions again.</p>
                <button type="button" onClick={() => { if (favoriteIds.length > 0) { clearFilters(); setFavoritesOnly(true); setShowAllResources(true); setCollectionScrollRequest(n => n + 1); trackFp("filter_change", { metadata: { filter: "favorites", value: true, placement: "feature_announcement" } }); } else { browseAllSelections(); } }} className="min-h-11 text-sm font-semibold text-primary underline underline-offset-2">{favoriteIds.length > 0 ? "View my favorites" : "Find a favorite series"}</button>
              </div>}
            </div>
          </section>
        )}
        {(isFallback || resources.length === 0) && (
          <UpdateCountdown
            showCompactSignup={resources.length === 0}
            compact
            contentLive={false}
            liveParshaLabel={currentLabel}
            readingDate={readingDate}
            availableCount={0}
            collectionComplete={false}
            initialNow={loaderData.renderedAt}
          />
        )}

        {!isCurrentYomKippur && (
          <ReadyMadeSelections key={reminderWeekKey} resources={sortedResources} parsha={displayedParshaKey}
            edition={availableEditionLabel} table={table} />
        )}
        </div>

        {(resources.length === 0 || showCompleteCollection) && (
        <section id="this-weeks-collection" tabIndex={-1} className="order-2 scroll-mt-24 sm:order-none">
          <div className="px-1 sm:px-2">
            <h2 ref={weeklyHeadingRef} className="font-serif text-base sm:text-2xl md:text-3xl font-bold text-primary text-center">
              {isFallback
                ? `Latest Available Collection — ${availableEditionLabel}`
                : isCurrentYomKippur
                  ? "Yom Kippur Divrei Torah and preparation"
                  : <><span className="sm:hidden">This week’s publications</span><span className="hidden sm:inline">Choose a Publication</span></>}
            </h2>
            {(isFallback || !isCurrentYomKippur) && (
              <p className={`mx-auto mt-2 max-w-2xl text-center text-sm text-muted-foreground ${isFallback ? "" : "hidden sm:block"}`}>
                {isFallback
                  ? `These ${resources.length} selections are from ${displayedLabel}, not ${currentLabel}. This week's PDFs will appear once published. Choose a title to read or print an earlier edition.`
                  : "Open a PDF to read or print."}
              </p>
            )}
            <>
            {resources.length === 0 ? (
              <p className="mt-6 text-center text-muted-foreground max-w-md mx-auto">
                New Divrei Torah for {currentLabel} are being prepared. Check back soon!
              </p>
            ) : showCompleteCollection ? (
              <>
                <SharedTableNotice table={table} />
                <div className="mt-1 flex flex-wrap items-center gap-2 sm:mt-4 sm:flex-nowrap">
                  {(sortedResources.length >= 6 || favoritesOnly || shortReadingCount > 0) && (
                    <Button
                      variant="ghost"
                      type="button"
                      aria-expanded={collectionFiltersOpen}
                      aria-controls="weekly-quick-filters"
                      onClick={() => setCollectionFiltersOpen(open => !open)}
                      className="inline-flex min-h-11 min-w-0 items-center justify-start gap-1.5 justify-self-start rounded-full border border-accent/50 bg-background px-3 text-left text-sm font-semibold text-primary hover:bg-accent/10 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Filter</span>
                      {activeFilterCount > 0 && <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 tabular-nums">{activeFilterCount} active</span>}
                      <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${collectionFiltersOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                    </Button>
                  )}
                  <div className="relative order-first w-full min-w-0 sm:order-none sm:w-auto sm:flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <input
                      id="weekly-live-search"
                      type="search"
                      enterKeyHint="search"
                      autoComplete="off"
                      maxLength={WEEKLY_SEARCH_MAX_LENGTH}
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="Search this week's publications"
                      title="Search by title, author, parsha or topic"
                      aria-label="Search this week's publications by title, author, parsha or topic"
                      className={`h-11 w-full rounded-full border pl-9 text-base sm:text-sm sm:placeholder:text-transparent [&::-webkit-search-cancel-button]:appearance-none ${searchQuery ? "pr-11" : "pr-3"} ${PUBLIC_FILTER_FIELD_TONE}`}
                    />
                    {!searchQuery && <span aria-hidden="true" className="pointer-events-none absolute left-9 top-1/2 hidden -translate-y-1/2 truncate text-sm text-muted-foreground sm:block">Search by title, author, parsha or topic</span>}
                    {searchQuery && (
                      <button type="button" aria-label="Clear search" onClick={() => setSearchQuery("")} className="absolute right-0 top-0 grid h-11 w-11 place-items-center rounded-full text-primary hover:bg-accent/10">
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <div role="group" aria-label="Publication layout" className="ml-auto inline-flex shrink-0 sm:ml-0 rounded-full border border-accent/50 bg-background">
                    {([["card", "Card view", LayoutGrid], ["list", "List view", List]] as const).map(([view, label, Icon]) => (
                      <button key={view} type="button" aria-pressed={preferences.view === view} aria-label={label} title={label} onClick={() => chooseView(view)}
                        className={`inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ${preferences.view === view ? "bg-primary text-primary-foreground" : "text-primary hover:bg-accent/10"}`}>
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        {/* Visible words make the compact list easy to find; the name stays "Card view" / "List view". */}
                        <span>{view === "card" ? "Card" : "List"}</span>
                      </button>
                    ))}
                  </div>
                </div>
                {favoritesOnly && (
                  <p className="mt-2 flex flex-wrap items-center gap-x-3 px-1 text-sm font-semibold text-primary">
                    <span>Showing My Favorites only</span>
                    <button type="button" onClick={() => setFavoritesOnly(false)} className="min-h-11 underline underline-offset-2">Show all</button>
                    <span className="basis-full text-xs font-normal text-muted-foreground">{favoritesPersistent ? "Favorites are saved in this browser and do not sync across devices." : "Favorites can be saved for this visit only; browser storage is unavailable."}</span>
                  </p>
                )}
                <p className={`mt-1 flex flex-wrap items-center justify-between gap-x-2 px-1 text-xs text-muted-foreground ${searchText || !isDefaultWeeklyPreferences(preferences) || !collectionFiltersOpen ? "" : "sm:hidden"}`}>
                  <span className="min-w-0">
                    {searchText && <span role="status">{filteredResources.length} of {sortedResources.length} match “{searchText}”. </span>}
                    {!isDefaultWeeklyPreferences(preferences) && (
                      <span>
                        Saved on this device: {[listView ? "list view" : null, preferences.audience !== "All" ? `${audienceLabel(preferences.audience)}${preferences.audience === audienceFilter ? "" : " (not applied now)"}` : null].filter(Boolean).join(" · ")}.{" "}
                        <button type="button" onClick={resetPreferences} className="inline-flex min-h-11 items-center px-1 font-semibold text-primary underline underline-offset-2">Reset</button>
                      </span>
                    )}
                  </span>
                  <span role="status" className={`ml-auto tabular-nums ${collectionFiltersOpen ? "sm:hidden" : ""}`}>{filteredResources.length} {filteredResources.length === 1 ? "selection" : "selections"}</span>
                </p>
                {(sortedResources.length >= 6 || favoritesOnly || shortReadingCount > 0) && (
                  <>
                <div id="filters" role="group" aria-label="Weekly collection filters" className={`scroll-mt-24 ${collectionFiltersOpen ? "mt-3 rounded-xl border border-accent/45 bg-card/60 px-3 py-3 sm:mt-4 sm:px-4 sm:py-4" : ""}`}>
                  <div id="weekly-quick-filters" className={collectionFiltersOpen ? "block" : "hidden"}>
                  <h3 className="mb-2 mt-2 text-center font-serif text-lg font-bold text-primary sm:mt-0">What would you like for your Shabbos table?</h3>
                  <p className="mb-1.5 text-xs font-semibold text-primary">Filter by audience{selectedChooser ? ` — ${CHOOSERS.find(c => c.key === selectedChooser)?.label}` : audienceFilter !== "All" ? ` — ${audienceLabel(audienceFilter)}` : ""}</p>
                  <div className="space-y-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:space-y-0" role="group" aria-label="Quick filters">
                    {([["All", "Children", "Families"], ["Adults"]] as const).map((row, rowIndex) => {
                      const available = row.filter((choice) => choice === "All" || sortedResources.some((r) => matchesAudience(r, choice)));
                      if (available.length === 0) return null;
                      return (
                        <div key={rowIndex} className={`grid gap-1.5 sm:contents ${available.length === 3 ? "grid-cols-3" : available.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
                          {available.map((choice) => {
                            const active = choice === "All" ? activeFilterCount === 0 : audienceFilter === choice;
                            const label = audienceLabel(choice);
                            const count = choice === "All" ? sortedResources.length : sortedResources.filter((r) => matchesAudience(r, choice) && matchesLength(r) && matchesContentType(r) && matchesPublication(r) && matchesFavorite(r)).length;
                            return (
                              <Button variant="ghost" key={choice} type="button" disabled={count === 0 && !active} aria-pressed={active} aria-label={label ?? undefined} aria-description={`${count} ${count === 1 ? "selection" : "selections"} when this quick filter is chosen`} title={`${count} ${count === 1 ? "selection" : "selections"}`} onClick={() => {
                                if (choice === "All") clearFilters(); else setSelectedChooser(null);
                                const next = active ? "All" : choice;
                                setAudienceFilter(next);
                                savePreferences({ ...preferences, audience: next });
                                trackFp("filter_change", { metadata: { filter: "audience", value: next } });
                              }} className={`min-h-11 min-w-0 gap-1 whitespace-normal rounded-full border px-2 py-1.5 text-center text-xs font-semibold leading-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${publicFilterTone(active)}`}>{active && <Check aria-hidden="true" className="h-3 w-3 shrink-0" />}{label} <span aria-hidden="true" className="tabular-nums">({count})</span></Button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                    {lengthHasChoice && (
                      <div>
                        <p className="mb-1.5 mt-3 text-xs font-semibold text-primary">Filter by length</p>
                        <div role="group" aria-label="Filter by length" className="flex flex-wrap justify-start gap-2">
                          {(() => {
                            const options = WEEKLY_LENGTH_OPTIONS.map((option) => ({ ...option,
                              count: lengthScoped.filter((r) => matchesWeeklyLength(r.page_count, option.key)).length,
                            })).filter((o) => o.key === "All" || sortedResources.some((r) => matchesWeeklyLength(r.page_count, o.key)));
                            return options.map((o) => {
                              const active = lengthFilter === o.key;
                              return (
                                <Button variant="ghost"
                                  key={o.key}
                                  type="button"
                                  aria-pressed={active}
                                  aria-label={`Filter by length: ${o.label}`}
                                  disabled={o.key !== "All" && o.count === 0 && !active}
                                  title={`${o.count} matching ${o.count === 1 ? "selection" : "selections"}`}
                                  onClick={() => {
                                    setSelectedChooser(null);
                                    const next = active ? "All" : o.key;
                                    setLengthFilter(next);
                                    trackFp("filter_change", { metadata: { filter: "length", value: next } });
                                  }}
                                  className={`inline-flex min-h-11 items-center rounded-full border px-3 py-1.5 text-xs font-semibold transition-all duration-150 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                                    publicFilterTone(active)
                                  }`}
                                >
                                  {o.label} <span className="ml-1 tabular-nums">({o.count})</span>
                                </Button>
                              );
                            });
                          })()}
                        </div>
                      </div>
                    )}

                  <p className="mb-1 mt-3 text-xs font-semibold text-primary">Quick content and reading choices</p>
                  <div role="group" aria-label="Quick content and reading choices" className="mt-2 flex flex-wrap items-center gap-2">
                    {contentTypeOptions.includes("Brief Insights") && (
                      <Button type="button" variant="ghost" aria-label="Brief Insights" aria-pressed={contentTypeFilter === "Brief Insights"}
                        disabled={contentTypeFilter !== "Brief Insights" && !contentTypeScoped.some((r) => matchesContentType(r, "Brief Insights"))}
                        className={`min-h-11 gap-1 rounded-full border px-3 text-xs font-semibold sm:text-sm ${publicFilterTone(contentTypeFilter === "Brief Insights")}`}
                        onClick={() => {
                          const active = contentTypeFilter === "Brief Insights";
                          setSelectedChooser(null);
                          const next = active ? "All" : "Brief Insights";
                          setContentTypeFilter(next);
                          trackFp("filter_change", { metadata: { filter: "content_type", value: next } });
                        }}>
                        {contentTypeFilter === "Brief Insights" && <Check aria-hidden="true" className="h-3 w-3 shrink-0" />}
                        Brief Insights <span aria-hidden="true" className="tabular-nums">({contentTypeScoped.filter((r) => matchesContentType(r, "Brief Insights")).length})</span>
                      </Button>
                    )}
                    {CHOOSERS.filter(c => c.key === "quick" || c.key === "story").map(({ key, label, blurb }) => {
                      const recommendations = pickRecommendations(sortedResources, key);
                      if (!recommendations.length) return null;
                      const active = activeGuide === key;
                      if (key === "quick" && !active && contentTypeOptions.includes("Brief Insights")) {
                        const brief = sortedResources.filter(r => matchesContentType(r, "Brief Insights"));
                        if (brief.length === recommendations.length && recommendations.every(r => brief.includes(r))) return null;
                      }
                      return (
                        <Button key={key} type="button" variant="ghost" aria-label={`Guide: ${label}`} aria-pressed={active}
                          title={blurb} className={`min-h-11 gap-1 rounded-full border px-3 text-xs font-semibold sm:text-sm ${publicFilterTone(active)}`}
                          onClick={() => {
                            clearFilters();
                            if (active) return;
                            setSelectedChooser(key);
                            trackFp("chooser_select", { metadata: { chooser: key, label } });
                            trackFp("recommendation_view", { metadata: { chooser: key, count: recommendations.length, publication_ids: recommendations.map(r => r.id) } });
                          }}>
                          {active && <Check aria-hidden="true" className="h-3 w-3 shrink-0" />}
                          {label} <span aria-hidden="true" className="ml-1 tabular-nums">({recommendations.length})</span>
                        </Button>
                      );
                    })}
                  </div>
                  <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1 border-t border-accent/25 pt-1 sm:mt-2 sm:gap-x-2">
                    <Button variant="ghost"
                      type="button"
                      aria-expanded={filtersOpen}
                      aria-controls="weekly-filter-options"
                      onClick={() => setFiltersOpen((open) => !open)}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-semibold text-primary hover:bg-accent/10 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {filtersOpen ? "Fewer filters" : "More filters"}
                    </Button>
                    <span role="status" className="text-right text-xs tabular-nums text-muted-foreground">{favoritesOnly ? "Favorites: " : ""}{filteredResources.length === sortedResources.length ? `${filteredResources.length} ${filteredResources.length === 1 ? "selection" : "selections"}` : `${filteredResources.length} of ${sortedResources.length} selections`}</span>
                    {activeFilterCount > 0 && (
                      <Button
                        variant="ghost"
                        type="button"
                        onClick={() => { clearFilters(); if (preferences.audience !== "All") savePreferences({ ...preferences, audience: "All" }); }}
                        className="inline-flex min-h-11 items-center px-1 text-xs font-semibold text-primary underline underline-offset-2 hover:text-accent-readable focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        Clear filters
                      </Button>
                    )}
                  </div>


                  <div id="weekly-filter-options" hidden={!filtersOpen} className={`${filtersOpen ? "block sm:grid" : "hidden"} mt-3 space-y-3 sm:grid-cols-2 lg:grid-cols-3 sm:items-start sm:gap-4 sm:space-y-0`}>
                    {publicationOptions.length > 0 && (
                      <div>
                        <label htmlFor="weekly-publication-filter" className="block text-left text-[13px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">By publication</label>
                        <select
                          id="weekly-publication-filter"
                          value={publicationFilter}
                          onChange={(e) => {
                            setSelectedChooser(null);
                            setPublicationFilter(e.target.value);
                            trackFp("filter_change", { metadata: { filter: "publication", value: e.target.value } });
                          }}
                          className={`mt-1.5 w-full min-h-11 rounded-lg border px-3 py-2 text-sm ${PUBLIC_FILTER_FIELD_TONE}`}
                        >
                          <option value="All">All publications</option>
                          {publicationOptions.map((name) => (
                            <option key={name} value={name}>{name}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    {contentTypeHasChoice && (
                      <div>
                        <span className="block text-left text-[13px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">By content type</span>
                        <div className="mt-1.5 flex flex-wrap justify-start gap-2">
                          {[
                            { key: "All", label: "All types", count: contentTypeScoped.length },
                            ...contentTypeOptions.map((t) => ({
                              key: t,
                              label: t,
                              count: contentTypeScoped.filter((r) => resourceContentType(r) === t).length,
                            })),
                          ]
                            .map((o) => {
                              const active = contentTypeFilter === o.key;
                              return (
                                <Button variant="ghost"
                                  key={o.key}
                                  type="button"
                                  aria-pressed={active}
                                  aria-label={`Filter by content type: ${o.label}`}
                                  disabled={o.key !== "All" && o.count === 0 && !active}
                                  title={`${o.count} matching ${o.count === 1 ? "selection" : "selections"}`}
                                  onClick={() => {
                                    setSelectedChooser(null);
                                    const next = active ? "All" : o.key;
                                    setContentTypeFilter(next);
                                    trackFp("filter_change", { metadata: { filter: "content_type", value: next } });
                                  }}
                                  className={`inline-flex min-h-11 items-center rounded-full border px-3 py-1.5 text-xs font-semibold uppercase tracking-wide transition-all duration-150 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                                    publicFilterTone(active)
                                  }`}
                                >
                                  {o.label} <span className="ml-1 tabular-nums">({o.count})</span>
                                </Button>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                  </div>
                </div>

                  </>
                )}

                <p className="mt-2 text-center text-sm text-muted-foreground max-sm:sr-only">Tap “Add to My Shabbos Table” on your picks to print them together as one PDF.</p>

                <div id="weekly-publication-list" data-view={preferences.view} className={`mt-3 scroll-mt-24 grid grid-cols-1 gap-2 sm:mt-6 ${listView ? "" : "duo:grid-cols-2 sm:grid-cols-2 sm:gap-4"}`}>
                  {weeklyResourceGroups.map((group) => (
                    <Fragment key={group.key}>
                    {group.heading && (
                      <h3 tabIndex={-1} id={group.key === "seasonal" ? "weekly-seasonal-selections" : group.key === "originals" ? "weekly-original-publications" : "weekly-additional-publications"} className={`${group.items.every((r) => collapsedIds.has(r.id)) ? "max-sm:!hidden " : ""}scroll-mt-24 col-span-full mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b pb-2 font-serif text-lg font-bold sm:text-xl ${group.key === "seasonal" ? "border-accent/60 text-accent-readable" : "border-accent/40 text-primary"}`}>
                        {group.heading}
                        <span aria-hidden="true" className="font-sans text-xs font-medium text-muted-foreground">{group.items.length} {group.items.length === 1 ? "selection" : "selections"}</span>
                      </h3>
                    )}
                    {group.items.map((r, index) => (
                    <PublicationCardTracker
                      key={r.id}
                      className={`${collapsedIds.has(r.id) ? "max-sm:!hidden " : ""}flex h-full min-w-0 flex-col rounded-xl border border-accent/40 bg-white p-3 transition-[color,background-color,border-color,box-shadow] duration-150 hover:border-accent/70 hover:shadow-sm ${listView ? "sm:flex-row sm:items-center sm:gap-4 sm:px-4" : "duo:p-2 sm:p-4"}${!listView && group.key === "originals" && group.items.length % 2 === 1 && index === group.items.length - 1 ? " sm:col-span-2 sm:w-[calc(50%-0.5rem)] sm:justify-self-center" : ""}`}
                      publication_id={r.id}
                      publication_title={r.title}
                      publication_series={r.publication ?? null}
                      publisher={r.publisher ?? null}
                      parsha={(r as { parsha_key?: string | null }).parsha_key ?? displayedParshaKey ?? null}
                      jewish_year={r.jewish_year ?? null}
                      favoriteSeries={isFavorite(r)}
                      favoritesView={favoritesOnly}
                    >
                      <div className={`flex flex-1 items-start gap-2.5 sm:gap-3 ${listView ? "min-w-0 sm:items-center" : "duo:flex-col duo:items-center duo:gap-1.5"}`}>
                        {originalCover(r, true) ?? (
                          <div aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-sm border border-accent/30 bg-accent/10 text-primary ${listView ? LIST_COVER_FRAME : WEEKLY_COVER_FRAME}`}>
                            <FileText className="h-5 w-5" aria-hidden="true" />
                          </div>
                        )}
                        <div className={`min-w-0 flex-1 ${listView ? "max-sm:[&_ul]:mt-0.5 max-sm:[&_ul]:gap-x-1.5 max-sm:[&_ul]:gap-y-0 max-sm:[&_li]:border-0 max-sm:[&_li]:bg-transparent max-sm:[&_li]:p-0 max-sm:[&_li]:text-[13px] max-sm:[&_li]:font-normal max-sm:[&_li+li]:before:mr-1.5 max-sm:[&_li+li]:before:content-['·']" : "duo:w-full duo:flex-none duo:[&_ul]:mt-1 duo:[&_ul]:flex-col duo:[&_ul]:gap-0 duo:[&_li]:border-0 duo:[&_li]:bg-transparent duo:[&_li]:p-0 duo:[&_li]:text-[13px] duo:[&_li]:font-normal"}`}>
                          {(() => {
                            // The group heading already says these are our originals.
                            const badges = weeklyCardBadges(isTfttOriginal(r), r.badge)
                              .filter((b) => !(group.key === "originals" && b.label === "TFTT Original"));
                            return badges.length > 0 ? (
                              <p className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                {badges.map((b) => b.tone === "subtle" ? (
                                  <span key={b.label} className="font-sans text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">{b.label}</span>
                                ) : (
                                  <span key={b.label} className="inline-flex items-center rounded-full bg-gold-decorative px-2 py-0.5 font-sans text-xs font-bold uppercase leading-none tracking-wide text-primary">{b.label}</span>
                                ))}
                              </p>
                            ) : null;
                          })()}
                          <h4 className={`min-w-0 break-words font-serif text-base font-bold leading-snug text-primary ${listView ? "sm:text-lg" : "duo:text-[15px] sm:text-xl"}`}>
                            <Link to="/view/$id" params={{ id: r.id }} state={{ tfttReaderOrigin: readerOrigin(r.id) }} className="inline-flex min-h-11 items-center hover:text-accent hover:underline transition-colors duration-150">
                              <span className="line-clamp-3">{displayTitle(r)}</span>
                            </Link>
                          </h4>
                          {!isTfttOriginal(r) && homepageDisplayHeading(r.title, r.publisher).publisher && <p className="mt-0.5 text-xs sm:text-sm font-normal text-muted-foreground">By {homepageDisplayHeading(r.title, r.publisher).publisher}</p>}
                          <PublicationQuickFacts
                            audience={audienceDisplay(r.audience, displayTitle(r), r.publication_id)}
                            format={resourceContentType(r)}
                            length={withPdfSize(pageCountLabel(r), r.file_size)}
                          />
                          {(() => {
                            const summary = homepageCardDescription(r);
                            return summary ? (
                              <p className={listView ? "mt-1 hidden break-words text-base leading-snug text-muted-foreground sm:line-clamp-1" : "mt-1 line-clamp-2 break-words text-base leading-relaxed text-muted-foreground duo:line-clamp-3 duo:leading-snug sm:mt-2 sm:line-clamp-none"}>{summary}</p>
                            ) : null;
                          })()}
                        </div>
                      </div>

                      <div className={listView ? "mt-2 sm:mt-0 sm:w-72 sm:shrink-0 lg:w-[27rem]" : "mt-auto"}>
                      <div className={`flex flex-wrap items-center gap-2 ${listView ? "max-sm:gap-1" : "pt-2 duo:gap-1 sm:pt-4"}`}>
                        <DownloadAndPrintButtons
                          href={`/view/${r.id}/pdf`}
                          publicationId={r.id}
                          publicationName={displayPublicationName(r)}
                          publicationTitle={r.title}
                          publisher={r.publisher}
                          publicationSeries={r.publication}
                          parsha={(r as { parsha_key?: string | null }).parsha_key ?? displayedParshaKey}
                          jewishYear={r.jewish_year ?? null}
                          className={`min-w-0 grow-[3] basis-[7.5rem] [&_a]:whitespace-nowrap ${listView ? "max-sm:basis-[6.25rem] max-sm:[&_a]:gap-1.5 max-sm:[&_a]:px-2" : "duo:basis-[calc(100%-3rem)] duo:[&_a]:gap-1.5 duo:[&_a]:px-2"}`}
                        />
                        <SharePublicationButton
                          pdfId={r.id}
                          title={r.title}
                          parsha={(r as { parsha_key?: string | null }).parsha_key ?? displayedParshaKey}
                          jewishYear={r.jewish_year ?? null}
                          variant="menu"
                          placement="homepage_weekly"
                          className="w-11 px-0 [&>span]:sr-only"
                        />
                        {validFavoriteSeriesId(r.publication_id) && (
                          <Button type="button" variant="outline" size="icon" aria-pressed={isFavorite(r)}
                            aria-label={`Favorite series: ${displayTitle(r)}`}
                            title={isFavorite(r) ? "Remove series from favorites" : "Save series to favorites"}
                            onClick={() => toggleFavorite(r.publication_id!)}
                            className={`h-11 w-11 shrink-0 rounded-full border-accent/45 ${isFavorite(r) ? "bg-primary text-primary-foreground" : "bg-background text-primary"}`}>
                            <Heart className="h-4 w-4" fill={isFavorite(r) ? "currentColor" : "none"} aria-hidden="true" />
                          </Button>
                        )}
                        <TableChoice table={table} id={r.id} title={displayTitle(r)}
                          className={`grow basis-full whitespace-normal text-center ${listView ? "max-sm:px-1.5 max-sm:text-xs max-sm:[&>svg]:h-3.5 max-sm:[&>svg]:w-3.5" : "duo:min-w-0 duo:basis-0 duo:px-1 duo:text-xs duo:[&>svg]:h-3.5 duo:[&>svg]:w-3.5"}`} />
                      </div>
                      </div>
                    </PublicationCardTracker>
                    ))}
                    </Fragment>
                  ))}
                </div>

                {collapsedIds.size > 0 && (
                  <Button type="button" variant="outline" aria-controls="weekly-publication-list" onClick={expandPhoneList}
                    className="mt-3 min-h-11 w-full rounded-full border-accent/60 text-sm font-semibold text-primary sm:hidden">
                    Show more ({collapsedIds.size})
                  </Button>
                )}
                <TableReview table={table} />
                {filteredResources.length === 0 && searchText && (
                  <div role="status" className="mx-auto mt-8 max-w-md text-center text-muted-foreground">
                    <p>Nothing in this collection matches “{searchText}”{activeFilterCount > 0 ? " with your current filters" : ""}.</p>
                    <p className="mt-1 flex flex-wrap items-center justify-center gap-x-4">
                      <button type="button" onClick={() => setSearchQuery("")} className="min-h-11 font-semibold text-primary underline underline-offset-2">Clear search</button>
                      <Link to="/archive" search={{ q: searchText }} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">Search past editions</Link>
                    </p>
                  </div>
                )}
                {filteredResources.length === 0 && !searchText && (
                  <p className="mt-8 text-center text-muted-foreground max-w-md mx-auto">
                    {favoritesOnly && favoriteIds.length === 0
                      ? "No favorite series saved yet. Choose All, then tap a heart on a publication to save its series."
                      : favoritesOnly && favoriteAvailableCount === 0
                      ? "Your saved series do not have editions in this collection yet. Check back as new selections are added, or choose All."
                      : audienceFilter !== "All" && activeFilterCount === 1
                      ? `No selections for ${audienceLabel(audienceFilter)} in this collection yet — choose another audience or All.`
                      : "No Divrei Torah match this combination of filters — try clearing one."}
                  </p>
                )}
              </>
            ) : null}
            </>

          </div>
        </section>
        )}
        </div>

        <section id="homepage-weekly-reminders" aria-label="Stay connected" className="scroll-mt-24 mx-auto w-full max-w-2xl rounded-xl border border-accent/40 bg-card/60 px-3 py-3 sm:px-5">
          <h2 className="mb-3 text-center font-serif text-lg font-bold text-primary sm:text-xl">Never Miss a Week</h2>
          <WeeklyEmailSignup
            sourceId="homepage"
            variant="compact"
            ctaLabel="Email reminders — available now"
            description="Get a weekly email when the new collection is ready. Read and print the Divrei Torah on our website."
          />
          <AddToCalendarButton readingDate={readingDate} now={collectionCheckedAt} />
          <InstallAppButton />
          {!isFallback && !isYomTovCollection && loaderData.upcomingAfterYomTovKey && loaderData.nextReadingDate && (
            <aside aria-label="Coming Next Week" className="mt-3 rounded-lg border border-accent/30 bg-background/70 px-3 py-3 text-center">
              <p className="text-xs font-semibold uppercase tracking-wide text-accent-readable">Coming Next Week</p>
              <p className="mt-1 font-serif text-lg font-bold text-primary">{formatReadingLabel(loaderData.upcomingAfterYomTovKey)}</p>
              <p className="mt-1 text-sm text-muted-foreground">Look for new editions of The Illustrated Parsha, Parsha Questions &amp; Answers, and more as next week's collection is published.</p>
            </aside>
          )}
        </section>

        {hasOriginals && (
          <section
            ref={originalsRef}
            id="our-originals"
            tabIndex={-1}
            aria-labelledby="starter-selections-heading"
            className="relative scroll-mt-24 rounded-xl border border-accent/35 bg-card/60 px-4 py-3 text-center sm:px-5"
          >
            <h2 id="starter-selections-heading" className="font-serif text-lg font-bold text-primary sm:text-xl">Our Originals by Series</h2>
            <p className="mt-1 text-sm text-muted-foreground">{TFTT_ORIGINAL_EDITION_SERIES.length} original weekly publications for children, families, and deeper learning.</p>
            <Link
              to="/originals"
              className="mt-1 inline-flex min-h-11 items-center justify-center px-3 font-serif text-sm font-semibold text-primary underline decoration-accent/60 underline-offset-4 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              Explore Our Originals
            </Link>
            {!isFallback && canShowOriginalsLaunch(resources.flatMap((resource) => resource.publication_id ? [resource.publication_id] : [])) && (
              <aside aria-label="New original series" className="mx-auto mt-3 max-w-xl border-t border-accent/30 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-accent-readable">Introducing Three New Weekly Series</p>
                <p className="mt-1 font-serif text-lg font-bold">More Torah. More Discovery.</p>
                <p className="mt-1 text-sm text-primary">{NEW_ORIGINAL_SERIES.map((series) => series.title).join(" · ")}</p>
              </aside>
            )}
          </section>
        )}

        {missingPublications.length > 0 && !collectionComplete && !postShabbos && !isYomTovCollection && !isPastReading(readingDate) && (
          <section aria-labelledby="coming-this-week-heading" className="mx-auto w-full max-w-3xl rounded-xl border border-accent/30 bg-card/60 px-4 py-4 sm:px-6">
            <h2 id="coming-this-week-heading" className="font-serif text-lg font-bold text-primary">Coming this week</h2>
            <details className="mt-2">
              <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-primary">See expected publications</summary>
              <ul className="mt-1 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                {missingPublications.map((title) => (
                  <li key={title} className="border-t border-accent/20 py-1 text-sm text-foreground">{title}</li>
                ))}
              </ul>
            </details>
          </section>
        )}
        <ThursdayProgressMeter
          readingDate={readingDate}
          isFallback={isFallback}
          currentPublishedCount={currentPublishedCount}
          progressFillStep={progressFillStep}
          progressEta={progressEta}
          isYomTov={isYomTovCollection}
          initialNow={loaderData.renderedAt}
        />

        <HomepageShare onWhatsApp={() => {
          trackEvent("share_whatsapp", { parsha: displayedParshaKey ?? displayedLabel, count: resources.length });
          trackFp("share_click", { metadata: { placement: "homepage_veahavta", share_method: "whatsapp" } });
        }} />

            <HiddenGemTeaser
              edition={loaderData.hiddenGem}
              context={{ normalizedCollectionKey, activeParshaKey: currentParshaKey, isFallback: false, isYomTov: isYomTovCollection, readingDate }}
              initialNow={loaderData.renderedAt ?? Date.now()}
            />



        <section className="mx-auto max-w-2xl text-center">
          <Link
            to="/divrei-torah-parsha"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-accent/45 bg-background px-5 py-2.5 font-serif font-semibold text-primary transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            Browse by Parsha
          </Link>
          <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-muted-foreground">
            Permanent parsha pages with short vorts, printable Torah sheets, family material and archive selections.
          </p>
          {(
            <div id="past-collections" className="mt-6 border-t border-accent/25 pt-5">
              <h2 className="font-serif text-xl font-bold text-primary">Past Editions</h2>
              <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
                The archive of past weeks' Divrei Torah, from every available year, is open anytime.
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
                <Link
                  to="/archive"
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-accent/45 bg-background px-5 py-2.5 text-sm font-semibold text-primary transition-colors hover:border-accent hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  Search Past Editions
                </Link>
                {displayedParshaKey && !isYomTovReading(displayedParshaKey) && <Link
                  to="/parsha/$slug"
                  params={{ slug: readingSlug(displayedParshaKey) }}
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-accent/45 bg-background px-5 py-2.5 text-sm font-semibold text-primary transition-colors hover:border-accent hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  All {formatReadingLabel(displayedParshaKey)} Divrei Torah
                </Link>}
              </div>
            </div>
          )}
        </section>


        {/* P29: one About section near the end (mission, introduction video, link to the About page). */}
        <section id="about-torah-for-the-table" aria-labelledby="about-tftt-heading" className="mx-auto w-full max-w-2xl scroll-mt-24 px-2 text-center">
          <h2 id="about-tftt-heading" className="font-serif text-lg font-bold text-primary sm:text-xl">About Torah For The Table</h2>
          {!isCurrentYomKippur && (
            <p className="mx-auto mt-1 max-w-xl text-pretty text-base leading-relaxed text-foreground">
              Torah For The Table is a nonprofit online Torah library offering nine original weekly Torah series and printable Divrei Torah for children, families and deeper learning at the Shabbos table.
            </p>
          )}
          <IntroVideoCta placement="homepage" className="mx-auto mt-3 max-w-xl text-left" />
          <Link to="/about" onClick={() => trackCtaClick("more_about_us", "homepage", { target_path: "/about" })} className="mt-1 inline-flex min-h-11 items-center justify-center px-3 font-serif text-sm font-semibold text-primary underline decoration-accent/60 underline-offset-4 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">More about us</Link>
        </section>

        <section className="parchment-frame max-w-2xl mx-auto">
          <div
            className="parchment-panel text-center bg-card shadow-sm"
            dir="rtl"
            style={{ borderTop: "1px solid var(--gold-decorative)" }}
          >
            <div className="flex items-center justify-center gap-3 text-accent">
              <span aria-hidden className="h-px w-8 sm:w-12 bg-accent/60" />
              <span className="font-sans text-[13px] sm:text-xs uppercase tracking-[0.3em]" dir="ltr">Dedication</span>
              <span aria-hidden className="h-px w-8 sm:w-12 bg-accent/60" />
            </div>
            <h2 dir="rtl" lang="he" className="mt-5 font-serif font-semibold text-primary" style={{ fontSize: "1.25rem", letterSpacing: "0.04em" }}>
              לעילוי נשמת
            </h2>
            <div
              dir="rtl"
              lang="he"
              className="mt-5 space-y-2 font-serif"
              style={{
                fontSize: "1.05rem",
                fontWeight: 500,
                letterSpacing: "0.015em",
                color: "color-mix(in oklab, var(--primary) 85%, transparent)",
              }}
            >
              <p>קאפל דוב בן יצחק אייזיק ז"ל</p>
              <p>אסתר בת אליהו ע"ה</p>
              <p>גבריאל בן שלום ז"ל</p>
              <p>שמעון בן גבריאל ז"ל</p>
              <p>מסעוד בן שימחה ז"ל</p>
              <p>שרה סעדה בת אסתר ע"ה</p>
            </div>
          </div>
        </section>

        <BackToTop collectionId={showCompleteCollection || resources.length === 0 ? "this-weeks-collection" : "starter-selections-heading"} placement="homepage" />
        <WeeklyEngagementReminder weekKey={reminderWeekKey} readingDate={readingDate} />
        {/* Sponsorship block (P25; wording awaiting owner approval). Replaces the one-line footer note. */}
        <section aria-labelledby="sponsor-week-heading" className="mx-auto w-full max-w-2xl rounded-xl border border-accent/40 bg-card/70 px-4 py-4 text-center shadow-sm sm:px-6">
          <h2 id="sponsor-week-heading" className="font-serif text-lg font-bold text-primary sm:text-xl">Sponsor a Week</h2>
          <p className="mx-auto mt-1 max-w-prose text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">Dedicate a week of Divrei Torah in honor or in memory of someone dear, and help bring Torah to more Shabbos tables.</p>
          <Link to="/contact" hash="contact-form" onClick={() => trackCtaClick("sponsor_week", "homepage", { target_path: "/contact#contact-form" })} className="mt-3 inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Ask about sponsoring a week</Link>
        </section>
        <SiteFooter />
      </div>
    </div>
  );
}

