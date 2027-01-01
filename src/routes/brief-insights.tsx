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
import { currentBriefInsights } from "@/lib/collection-status";
import { briefInsightsWeekNote } from "@/lib/brief-insights-note";

type BriefInsightsPdf = {
  id: string;
  title: string;
  description: string | null;
  publisher: string | null;
  parsha_key: string | null;
  publication_name: string | null;
  jewish_year: number | null;
};

type LoaderData = {
  label: string;
  parshaKey: string | null;
  current: Vort[];
  publishedPdfs: BriefInsightsPdf[];
};

function previousInsights(parshaKey: string | null) {
  const normalizedCurrent = (parshaKey ?? "")
    .replace(/^parshas\s+/i, "")
    .trim()
    .toLowerCase();

  // Only show weeks that have already been read, never a future week that
  // happens to be authored ahead of time (same protection as the homepage
  // and Resources page: content should never leak before its release).
  const liveComparable = parshaKey ? toParshaComparableKey(parshaKey) : null;
  const liveIndex = liveComparable
    ? PARSHIYOS.findIndex((p) => toParshaComparableKey(p) === liveComparable)
    : -1;
  return VORTS.filter((p) => {
    if (p.parshaKey.toLowerCase() === normalizedCurrent) return false;
    if (liveIndex < 0) return false; // can't confirm this is a past week — omit rather than risk a leak
    const idx = PARSHIYOS.findIndex(
      (pp) => toParshaComparableKey(pp) === toParshaComparableKey(p.parshaKey),
    );
    return idx >= 0 && idx <= liveIndex;
  });

}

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

  // Reuse the year-scoped weekly collection and the same format filter as the homepage.
  // Historical fallback PDFs belong in the archive, not under a current-week heading.
  let publishedPdfs: BriefInsightsPdf[] = [];
  if (parshaKey) {
    try {
      const week = await listHomepageWeek({ data: { parshaKey } });
      publishedPdfs = currentBriefInsights(week).map(r => ({
        id: r.id,
        title: r.title,
        description: r.description || r.summary_quick || r.subtitle || null,
        publisher: r.publisher ?? null,
        parsha_key: r.parsha_key ?? null,
        publication_name: r.publication_name ?? r.publication ?? null,
        jewish_year: typeof r.jewish_year === "number" ? r.jewish_year : null,
      }));
    } catch {
      // Keep the archive link and existing authored HTML available on a failed load.
    }
  }

  return { label, parshaKey, current: getVortsForParsha(parshaKey), publishedPdfs };
}

/**
 * P40: a positive note for a week with no online vorts yet. Never tell a visitor
 * that nothing is available; point to what is there.
 */

export const Route = createFileRoute("/brief-insights")({
  component: ShortVortsPage,
  loader: () => loadVortsWeek(),
  head: ({ loaderData }) => {
    const title = "Brief Insights on the Parsha | Torah For The Table";
    const description =
      "Short Divrei Torah on the weekly parsha — one-minute insights from Rashi, Midrash and Chazal, ready to share at the Shabbos table.";
    const url = "https://torahforthetable.com/brief-insights";
    const image = "https://torahforthetable.com/brand/f3-v2/social-share.jpg";

    const all = loaderData ? [
      ...loaderData.current.map(v => ({ name: v.title, description: v.text })),
      ...loaderData.publishedPdfs.map(pdf => ({
        name: pdf.title, url: `https://torahforthetable.com/view/${pdf.id}`,
      })),
      ...previousInsights(loaderData.parshaKey).flatMap(p =>
        p.vorts.map(v => ({ name: v.title, description: v.text }))),
    ] : [];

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
                ...v,
              })),
            },
          }).replace(/</g, "\\u003c"),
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
        <p className="text-base leading-relaxed text-foreground">{vort.text}</p>
        <p className="mt-3 text-sm italic text-muted-foreground">{vort.sourceUrl ? <a href={vort.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{vort.source}</a> : vort.source}</p>
        {vort.discussion && <p className="mt-3 border-t border-accent/25 pt-3 text-base text-primary"><strong>Table discussion:</strong> {vort.discussion}</p>}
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
              {[vorts.length > 0 ? `${vorts.length} ${vorts.length === 1 ? "online vort" : "online vorts"}` : null,
                publishedPdfs.length > 0 ? `${publishedPdfs.length} ${publishedPdfs.length === 1 ? "printable PDF" : "printable PDFs"}` : null].filter(Boolean).join(" · ") || "Browse archive"}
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
          {vorts.length > 0 && (
            <div className="grid gap-5 pt-3 sm:grid-cols-2">
              <h3 className="font-serif text-base font-semibold text-primary sm:col-span-2">Read online</h3>
              {vorts.map(v => <VortCard key={v.id} vort={v} />)}
            </div>
          )}
          {publishedPdfs.length > 0 && (
            <div className="grid gap-3 pt-3 sm:grid-cols-2">
              <h3 className="font-serif text-base font-semibold text-primary sm:col-span-2">Printable Brief Insights editions</h3>
              {publishedPdfs.map(pdf => (
                <article key={pdf.id} className="flex flex-col gap-2 rounded-lg border border-border bg-background p-4">
                  <h3 className="font-serif text-lg font-bold text-primary"><Link to="/view/$id" params={{ id: pdf.id }} className="inline-flex min-h-11 items-center hover:underline">{pdf.title}</Link></h3>
                  {pdf.publisher && <p className="text-sm text-muted-foreground">By {pdf.publisher}</p>}
                  {pdf.description && <p className="text-base leading-relaxed text-muted-foreground">{pdf.description}</p>}
                  <div className="mt-auto pt-2">
                    <DownloadToPrintButton href={`/view/${pdf.id}/pdf`} publicationId={pdf.id} publicationTitle={pdf.title} publisher={pdf.publisher} parsha={pdf.parsha_key} jewishYear={pdf.jewish_year} publicationSeries={pdf.publication_name} />
                  </div>
                </article>
              ))}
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
  const { label, parshaKey, current, publishedPdfs } = Route.useLoaderData();
  const isYomTov =
    !!parshaKey && YOM_TOV_KEYS.includes(parshaKey.replace(/^parshas\s+/i, "").trim());
  const others = previousInsights(parshaKey);
  const sections = [
    {
      key: "current",
      heading:
        current.length > 0 || publishedPdfs.length > 0
          ? isYomTov
            ? label
            : `This Week — ${label}`
          : `${label} — Brief Insights`,
      publishedPdfs,
      vorts: current,
      defaultOpen: true,
      emptyLabel: label,
    },
    ...others.map((p) => ({
      key: p.parshaKey,
      heading: formatReadingLabel(p.parshaKey),
      vorts: p.vorts,
      defaultOpen: false,
      emptyLabel: formatReadingLabel(p.parshaKey),
      publishedPdfs: [] as BriefInsightsPdf[],
    })),
  ].filter(s => s.vorts.length > 0 || s.publishedPdfs.length > 0).map((s) => ({ ...s, id: sectionId(s.key) }));

  const jumpTo = (id: string) => {
    if (!id || typeof document === "undefined") return;
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-4xl px-4 py-3 sm:px-6 sm:py-6">
        <header className="text-center">
          <p className="inline-flex items-center gap-2 rounded-full border border-accent/40 px-3 py-1 text-xs font-medium uppercase tracking-widest text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Quick Insights for the Table
          </p>
          <h1 className="mt-2 font-serif text-2xl font-bold text-primary sm:text-3xl">
            {isYomTov ? `Brief Insights: Short Divrei Torah for ${label}` : "Brief Insights: Short Divrei Torah on Parshas Hashavua"}
          </h1>
          <p className="mx-auto mt-2 max-w-2xl text-base leading-relaxed text-muted-foreground">
            Short Divrei Torah to share at the Shabbos table. Read available insights here, or open a published printable edition.
          </p>
          {current.length === 0 && <p className="mt-2 text-sm text-muted-foreground">{briefInsightsWeekNote(label, publishedPdfs.length, sections.some((x) => x.vorts.length > 0))}</p>}
        </header>

        <div className="mt-4 text-center"><Link to="/archive" search={{ type: "Brief Insights" }} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline decoration-accent/60 underline-offset-4">Browse previously published printable Brief Insights</Link></div>
        {sections.length > 1 && <div className="mt-8 flex flex-col items-center gap-2 sm:flex-row sm:justify-center">
          <label
            htmlFor="parsha-jump"
            className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
          >
            Jump to a parsha
          </label>
          <select
            id="parsha-jump"
            defaultValue=""
            onChange={(e) => jumpTo(e.target.value)}
            className="w-full max-w-xs rounded-full border-2 border-accent/50 bg-background px-4 py-2 font-serif text-sm text-foreground transition-colors focus:border-primary focus:outline-none"
          >
            <option value="">Select a parsha…</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.heading}
              </option>
            ))}
          </select>
        </div>}

        <div className="mt-3 space-y-4">
          {sections.length === 0 && <p className="text-center text-sm text-muted-foreground">New Brief Insights are being prepared. Browse previously published editions above.</p>}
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

        <div className="mt-14">
          <WeeklyEmailSignup sourceId="short-vorts" />
        </div>

        <SiteFooter />
      </div>
    </div>
  );
}
