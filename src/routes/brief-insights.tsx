import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ChevronDown, FileText, Sparkles } from "lucide-react";
import { WeeklyEmailSignup } from "@/components/WeeklyEmailSignup";
import { SiteFooter } from "@/components/SiteFooter";
import { DownloadToPrintButton } from "@/components/DownloadToPrintButton";
import { resolveHebcalParsha } from "@/lib/hebcal";
import { getParshaOverride, listHomepageWeek } from "@/integrations/supabase/api.functions";
import { VORTS, getVortsForParsha, type Vort } from "@/data/vorts";
import { PARSHIYOS, formatReadingLabel, YOM_TOV_KEYS } from "@/lib/parshiyos";
import { toParshaComparableKey } from "@/lib/parsha-normalize";
import { isYomTovReading, readingSlug } from "@/lib/reading-page";
import { availableBriefInsights } from "@/lib/collection-status";
import { listArchiveAll } from "@/integrations/supabase/archive-all.functions";
import { parseArchiveSearch } from "@/lib/archive-search";

type BriefInsightsPdf = {
  id: string;
  title: string;
  description: string | null;
  publisher: string | null;
  parsha_key: string | null;
  publication_name: string | null;
};

type LoaderData = {
  label: string;
  parshaKey: string | null;
  current: Vort[];
  publishedPdfs: BriefInsightsPdf[];
  displayedParshaKey: string | null;
  displayedYear: number | null;
  isFallback: boolean;
  weeklyLoadFailed: boolean;
  authoredThroughParshaKey: string | null;
};

async function loadVortsWeek(): Promise<LoaderData> {
  let label = "Parshas Hashavua";
  let parshaKey: string | null = null;

  try {
    const o = await getParshaOverride();
    if (o.override && o.isActive) {
      parshaKey = o.override;
      label = formatReadingLabel(o.override);
    }
  } catch {
    // ignore
  }

  if (!parshaKey) {
    const resolved = await resolveHebcalParsha();
    parshaKey = resolved.parshaKey;
    label = resolved.label;
  }

  // The homepage loader already limits this data to published editions.
  // Keep its fallback identity instead of labeling those PDFs as the next parsha.
  let publishedPdfs: BriefInsightsPdf[] = [];
  let displayedParshaKey: string | null = parshaKey;
  let displayedYear: number | null = null;
  let isFallback = false;
  let weeklyLoadFailed = false;
  let authoredThroughParshaKey: string | null = null;
  let current: Vort[] = [];
  try {
    const week = await listHomepageWeek({ data: { parshaKey } });
    authoredThroughParshaKey = week.isFallback ? week.fallbackParshaKey : parshaKey;
    if (!week.isFallback) current = getVortsForParsha(parshaKey);
    const edition = availableBriefInsights(week, parshaKey);
    if (edition) {
      displayedParshaKey = edition.parshaKey;
      displayedYear = edition.year;
      isFallback = edition.isFallback;
      publishedPdfs = edition.resources.map(r => ({
        id: r.id,
        title: r.title,
        description: r.description || r.summary_quick || r.subtitle || null,
        publisher: r.publisher ?? null,
        parsha_key: r.parsha_key ?? null,
        publication_name: r.publication_name ?? r.publication ?? null,
      }));
    }
  } catch {
    weeklyLoadFailed = true;
  }

  // A weekly collection may legitimately have no short insights. In that
  // case, offer the first published reading group in the filtered archive,
  // already ordered newest Jewish year and reading first. Never call it current.
  if (!publishedPdfs.length && !current.length) {
    try {
      const archive = await listArchiveAll({ data: parseArchiveSearch({ type: "Brief Insights" }) });
      const year = archive.years.find(y => y.parshiyos.some(p => p.pdfs.length > 0));
      const group = year?.parshiyos.find(p => p.pdfs.length > 0);
      if (year && group) {
        displayedParshaKey = group.parshaKey;
        displayedYear = year.year;
        isFallback = true;
        publishedPdfs = group.pdfs.map(r => ({
          id: r.id,
          title: r.title,
          description: r.description || r.subtitle || null,
          publisher: r.publisher ?? null,
          parsha_key: group.parshaKey,
          publication_name: r.publication ?? null,
        }));
      }
    } catch {
      // The existing archive link remains a recovery path.
    }
  }

  return { label, parshaKey, current, publishedPdfs, displayedParshaKey, displayedYear, isFallback, weeklyLoadFailed, authoredThroughParshaKey };
}

export const Route = createFileRoute("/brief-insights")({
  component: ShortVortsPage,
  loader: () => loadVortsWeek(),
  head: ({ loaderData }) => {
    const title = "Brief Insights on the Weekly Parsha | Short Divrei Torah";
    const description =
      "Short Divrei Torah on the weekly parsha — one-minute insights from Rashi, Midrash and Chazal, ready to share at the Shabbos table.";
    const url = "https://torahforthetable.com/brief-insights";
    const image = "https://torahforthetable.com/og-image.png";

    const all = (loaderData?.current ?? []).slice(
      0,
      20,
    );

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
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: title,
            description,
            url,
            isPartOf: {
              "@type": "WebSite",
              name: "Torah For The Table",
              url: "https://torahforthetable.com",
            },
            mainEntity: {
              "@type": "ItemList",
              numberOfItems: all.length,
              itemListElement: all.map((v, i) => ({
                "@type": "ListItem",
                position: i + 1,
                name: v.title,
                description: v.text,
              })),
            },
          }),
        },
      ],
    };
  },
});

function VortCard({ vort }: { vort: Vort }) {
  return (
    <article className="parchment-frame">
      <div className="parchment-panel">
        <h3 className="font-serif text-lg font-bold text-primary">{vort.title}</h3>
        <div className="my-3 h-px w-16 bg-accent/60" aria-hidden="true" />
        <p className="text-sm leading-relaxed text-foreground">{vort.text}</p>
        <p className="mt-3 text-xs italic text-muted-foreground">{vort.source}</p>
      </div>
    </article>
  );
}

function ParshaSection({
  id,
  heading,
  vorts,
  defaultOpen,
  emptyLabel,
  publishedPdfs,
}: {
  publishedPdfs: BriefInsightsPdf[];
  id: string;
  heading: string;
  vorts: Vort[];
  defaultOpen: boolean;
  emptyLabel?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section id={id} className="scroll-mt-24 rounded-xl border border-border bg-card/40">
      <h2>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-4 text-left transition-colors hover:bg-accent/10"
        >
          <span className="font-serif text-lg font-bold text-primary sm:text-xl">{heading}</span>
          <span className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {publishedPdfs.length > 0 && <FileText className="h-4 w-4" aria-hidden="true" />}
              {[vorts.length > 0 ? `${vorts.length} ${vorts.length === 1 ? "vort" : "vorts"}` : null,
                publishedPdfs.length > 0 ? `${publishedPdfs.length} ${publishedPdfs.length === 1 ? "PDF" : "PDFs"}` : null].filter(Boolean).join(" · ") || "Browse archive"}
            </span>
            <ChevronDown
              className={`h-5 w-5 text-accent transition-transform ${open ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </span>
        </button>
      </h2>
      {(vorts.length > 0 || publishedPdfs.length > 0) && !isYomTovReading(emptyLabel ?? heading) && (
        <div className="px-4 pb-3 text-center">
          <Link
            to="/parsha/$slug"
            params={{ slug: readingSlug(emptyLabel ?? heading) }}
            className="text-sm font-semibold text-primary underline decoration-accent/60 underline-offset-4 hover:text-accent"
          >
            See all Divrei Torah for {emptyLabel ?? heading}
          </Link>
        </div>
      )}
      {open && (
        <div id={`${id}-panel`} className="px-4 pb-5">
          {publishedPdfs.length > 0 && (
            <div className="grid gap-3 pt-3 sm:grid-cols-2">
              {publishedPdfs.map(pdf => (
                <article key={pdf.id} className="flex flex-col gap-2 rounded-lg border border-border bg-background p-4">
                  <h3 className="font-serif text-lg font-bold text-primary"><Link to="/view/$id" params={{ id: pdf.id }} className="hover:underline">{pdf.title}</Link></h3>
                  {pdf.publisher && <p className="text-sm text-muted-foreground">By {pdf.publisher}</p>}
                  {pdf.description && <p className="text-sm leading-relaxed text-muted-foreground">{pdf.description}</p>}
                  <div className="mt-auto pt-2">
                    <DownloadToPrintButton href={`/view/${pdf.id}/pdf`} publicationId={pdf.id} publicationTitle={pdf.title} publisher={pdf.publisher} parsha={pdf.parsha_key} publicationSeries={pdf.publication_name} />
                  </div>
                </article>
              ))}
            </div>
          )}
          {vorts.length > 0 && (
            <div className="grid gap-5 pt-3 sm:grid-cols-2">
              {vorts.map(v => <VortCard key={v.id} vort={v} />)}
            </div>
          )}
          {vorts.length === 0 && publishedPdfs.length === 0 && (
            <div className="parchment-frame">
              <div className="parchment-panel text-center">
                <p className="text-sm text-muted-foreground">Explore previously published Brief Insights ready to read or print in the archive.</p>
                <Link to="/archive" search={{ type: "Brief Insights" }} className="mt-4 inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">Browse available Brief Insights</Link>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function sectionId(key: string): string {
  return `vorts-${key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;
}

function ShortVortsPage() {
  const { label, parshaKey, current, publishedPdfs, displayedParshaKey, displayedYear, isFallback, weeklyLoadFailed, authoredThroughParshaKey } = Route.useLoaderData();
  const hasAvailable = current.length > 0 || publishedPdfs.length > 0;
  const displayedLabel = displayedParshaKey ? formatReadingLabel(displayedParshaKey) : label;
  const isYomTov =
    !!parshaKey && YOM_TOV_KEYS.includes(parshaKey.replace(/^parshas\s+/i, "").trim());
  const normalizedCurrent = (displayedParshaKey ?? "")
    .replace(/^parshas\s+/i, "")
    .trim()
    .toLowerCase();

  // Only show weeks that have already been read, never a future week that
  // happens to be authored ahead of time (same protection as the homepage
  // and Resources page: content should never leak before its release).
  const liveComparable = authoredThroughParshaKey ? toParshaComparableKey(authoredThroughParshaKey) : null;
  const liveIndex = liveComparable
    ? PARSHIYOS.findIndex((p) => toParshaComparableKey(p) === liveComparable)
    : -1;
  const others = VORTS.filter((p) => {
    if (p.parshaKey.toLowerCase() === normalizedCurrent) return false;
    if (liveIndex < 0) return false; // can't confirm this is a past week — omit rather than risk a leak
    const idx = PARSHIYOS.findIndex(
      (pp) => toParshaComparableKey(pp) === toParshaComparableKey(p.parshaKey),
    );
    return idx >= 0 && idx <= liveIndex;
  });

  const sections = [
    {
      key: `available-${displayedParshaKey ?? "archive"}-${displayedYear ?? ""}`,
      heading: hasAvailable
        ? isFallback
          ? `Latest Available — ${displayedLabel}${displayedYear ? ` ${displayedYear}` : ""}`
          : isYomTov ? label : `This Week — ${label}`
        : "Browse published Brief Insights",
      publishedPdfs,
      vorts: current,
      defaultOpen: true,
      emptyLabel: displayedLabel,
    },
    ...others.map((p) => ({
      key: p.parshaKey,
      heading: formatReadingLabel(p.parshaKey),
      vorts: p.vorts,
      defaultOpen: false,
      emptyLabel: formatReadingLabel(p.parshaKey),
      publishedPdfs: [] as BriefInsightsPdf[],
    })),
  ].map((s) => ({ ...s, id: sectionId(s.key) }));

  const jumpTo = (id: string) => {
    if (!id || typeof document === "undefined") return;
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <header className="text-center">
          <p className="inline-flex items-center gap-2 rounded-full border border-accent/40 px-3 py-1 text-xs font-medium uppercase tracking-widest text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Quick Insights for the Table
          </p>
          <h1 className="mt-4 font-serif text-3xl font-bold text-primary sm:text-4xl">
            {isYomTov && !isFallback && hasAvailable ? `Brief Insights: Short Divrei Torah for ${label}` : "Brief Insights: Short Divrei Torah on Parshas Hashavua"}
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Short Divrei Torah to share at the Shabbos table. Read available insights here, or open a published printable edition.
          </p>
        </header>

        <div className="mt-4 text-center"><Link to="/archive" search={{ type: "Brief Insights" }} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline decoration-accent/60 underline-offset-4">Browse previously published Brief Insights</Link></div>
        {sections.length > 1 && <div className="mt-8 flex flex-col items-center gap-2 sm:flex-row sm:justify-center">
          <label
            htmlFor="parsha-jump"
            className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
          >
            Jump to Parshas
          </label>
          <select
            id="parsha-jump"
            defaultValue=""
            onChange={(e) => jumpTo(e.target.value)}
            className="w-full max-w-xs rounded-full border-2 border-accent/50 bg-background px-4 py-2 font-serif text-sm text-foreground transition-colors focus:border-primary focus:outline-none"
          >
            <option value="">Select a Parshas…</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.heading}
              </option>
            ))}
          </select>
        </div>}

        <div className="mt-8 space-y-4">
          {sections.map((s) => (
            <ParshaSection
              key={s.id}
              id={s.id}
              heading={s.heading}
              vorts={s.vorts}
              defaultOpen={s.defaultOpen}
              emptyLabel={s.emptyLabel}
              publishedPdfs={s.publishedPdfs}
            />
          ))}
        </div>

        {(isFallback || !hasAvailable || weeklyLoadFailed) && (
          <p className="mt-5 text-center text-sm text-muted-foreground">
            {weeklyLoadFailed ? "The weekly collection could not be confirmed. Browse published editions above." : `Brief Insights for ${label} will appear here once published.`}
          </p>
        )}
        <div className="mt-14">
          <WeeklyEmailSignup sourceId="short-vorts" />
        </div>

        <SiteFooter />
      </div>
    </div>
  );
}
