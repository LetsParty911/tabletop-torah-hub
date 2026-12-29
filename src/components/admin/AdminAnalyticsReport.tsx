import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import DownloadsDashboard from "@/components/DownloadsDashboard";
import Phase2ReturningAnalytics from "@/components/Phase2ReturningAnalytics";
import VisitorActivitySection from "@/components/admin/VisitorActivitySection";
import AdminReports from "@/components/admin/AdminReports";
import OwnerSummary from "@/components/admin/OwnerSummary";
import TrafficQualityPanel from "@/components/admin/TrafficQualityPanel";
import AnalyticsHealthPanel from "@/components/admin/AnalyticsHealthPanel";
import CampaignLinkBuilder from "@/components/admin/CampaignLinkBuilder";
import WhatsAppLinksPanel from "@/components/admin/WhatsAppLinksPanel";
import InternalDeviceControl from "@/components/admin/InternalDeviceControl";
import AnalyticsControlCenter, { Diagnostics } from "@/components/admin/AnalyticsControlCenter";
import VisitorInsights from "@/components/admin/VisitorInsights";
import ReadingJourneyPanel from "@/components/admin/ReadingJourneyPanel";
import AggregateEngagementPanel from "@/components/admin/AggregateEngagementPanel";
import BehavioralIntelligencePanel from "@/components/admin/BehavioralIntelligencePanel";
import OpenPdfClicksPanel, { scrollToOpenPdfPublications } from "@/components/admin/OpenPdfClicksPanel";
import { formatNyClockSeconds } from "@/lib/open-pdf-clicks";
import CountedPdfOpens from "@/components/admin/CountedPdfOpens";
import WeeklyOperationsReport from "@/components/admin/WeeklyOperationsReport";
import NoahideResourcesSection from "@/components/admin/NoahideResourcesSection";
import SongAnalyticsPanel from "@/components/admin/SongAnalyticsPanel";
import { adminAnalyticsReport, adminNewcomerCohorts, type AnalyticsReportRange } from "@/integrations/supabase/admin-analytics-canonical";
import { PDF_REPORTING, pdfEventLabel, pdfReasonLabel } from "@/lib/pdf-reporting";
import { buildTrackingUrl, formatCountRate } from "@/lib/admin-analytics-display";
import { comparisonUnavailableText } from "@/lib/collection-windows";

type ReportData = Awaited<ReturnType<typeof adminAnalyticsReport>>;
type Detail = ReportData["report"]["details"]["people"][number];
type DetailKey = keyof ReportData["report"]["details"];
const RANGES: Array<{ value: AnalyticsReportRange; label: string }> = [
  { value: "today", label: "Today" }, { value: "1h", label: "Last 1 Hour" }, { value: "4h", label: "Last 4 Hours" },
  { value: "24h", label: "Last 24 Hours" }, { value: "7d", label: "Last 7 Days" }, { value: "yesterday", label: "Yesterday" },
  { value: "collection", label: "This Collection" }, { value: "30d", label: "30 Days" }, { value: "custom", label: "Custom" },
];

function dateTime(value: string) {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(value));
}

function MetricButton({ label, value, note, onClick }: { label: string; value: number; note: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="min-h-32 rounded-md border border-border bg-background/50 p-4 text-left transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <span className="block text-xs font-semibold uppercase text-muted-foreground">{label}</span>
    <span className="mt-2 block font-serif text-3xl font-bold text-primary">{value}</span>
    <span className="mt-2 block text-xs text-muted-foreground">{note} · View details</span>
  </button>;
}

function DetailSheet({ title, description, rows, open, onOpenChange, preciseTime = false }: { title: string; description: string; rows: Detail[]; open: boolean; onOpenChange: (open: boolean) => void; preciseTime?: boolean }) {
  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
      <SheetHeader><SheetTitle>{title}</SheetTitle><SheetDescription>{description}</SheetDescription></SheetHeader>
      {rows.length === 0 ? <p className="mt-6 text-sm text-muted-foreground">No matching activity in this period.</p> : <ol className="mt-6 space-y-3">
        {rows.map((row, index) => <li key={`${row.sessionId}-${row.at}-${index}`} className="border-b border-border pb-3 text-sm">
          <div className="font-medium text-foreground">{row.publication ?? row.path ?? pdfEventLabel(row.event)}</div>
          <div className="mt-1 text-xs text-muted-foreground">{preciseTime ? formatNyClockSeconds(row.at) : dateTime(row.at)} ET · {row.source}</div>
          {(row.publicationId || row.path) && <div className="mt-1 text-xs text-muted-foreground">{row.path ? `Page ${row.path}` : ""}{row.publicationId ? ` · ID ${row.publicationId}` : ""}</div>}
          {(row.device || row.location || row.referrer) && <div className="mt-1 text-xs text-muted-foreground">{[row.device, row.referrer ? `via ${row.referrer}` : null, row.location ? `Approximate IP location: ${row.location}` : null].filter(Boolean).join(" · ")}</div>}
          {row.reason && <div className="mt-1 text-xs text-foreground/80">Recorded evidence: {pdfReasonLabel(row.reason)}</div>}
          <code className="mt-1 block break-all text-[11px] text-muted-foreground">Session {row.sessionId}{row.visitorId ? ` · Visitor ${row.visitorId}` : ""}</code>
        </li>)}
      </ol>}
    </SheetContent>
  </Sheet>;
}

function EmptyState() {
  return <div className="border-y border-border py-12 text-center"><h3 className="font-serif text-xl font-semibold text-primary">Not enough activity yet</h3><p className="mt-2 text-sm text-muted-foreground">Choose a longer period, or check back after more readers visit.</p></div>;
}

function ReportsSection({ accessToken }: { accessToken: string }) {
  return <details className="border-t border-border pt-4 print:open">
    <summary className="cursor-pointer font-serif text-lg font-semibold text-primary print:hidden">Reports · daily and collection</summary>
    <p className="mt-1 text-xs text-muted-foreground print:hidden">Plain-English, printable summaries built from the same canonical filtered analytics.</p>
    <div className="mt-5"><AdminReports accessToken={accessToken} /></div>
  </details>;
}


function Overview({ data, accessToken, openDetail }: { data: ReportData; accessToken: string; openDetail: (key: DetailKey, title: string, description: string) => void }) {
  const { report, comparison } = data;
  const m = report.metrics;
  const story = m.people === 0 ? "There has not been enough qualified reader activity to summarize this period." : `${m.people} qualified ${m.people === 1 ? "browser ID" : "browser IDs"} visited; ${m.usedTorah} had recorded Torah-use activity, with ${m.countedPdfOpens} counted PDF attempted opens across ${m.countedUniquePdfs} distinct PDFs (${m.openPdfClicks} Open PDF clicks; ${m.pdfOpens} Automatic desktop viewer loads not counted).`;
  if (m.sessions === 0) return <div className="space-y-8"><TrafficQualityPanel report={report} /><EmptyState /><BundleDownloadsSection data={data} /><OpenPdfClicksPanel data={data} /><ReportsSection accessToken={accessToken} /></div>;
  return <div className="space-y-8">
    <TrafficQualityPanel report={report} />
    <section><p className="font-serif text-xl leading-relaxed text-foreground">{story}</p><p className="mt-2 text-sm text-muted-foreground">{comparison ? <>Compared with the prior matching period: {comparison.people} qualified browser IDs and {comparison.countedPdfOpens} counted PDF attempted opens.</> : (comparisonUnavailableText(data.comparisonBasis) ?? "No earlier collection to compare with yet.")}</p></section>

    <section className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
      <MetricButton label="Qualified visitor IDs" value={m.people} note="Distinct browser IDs in qualified sessions" onClick={() => openDetail("people", "People", "The distinct browser visitors included in this report.")} />
      <MetricButton label="Counted PDF attempted opens" value={m.countedPdfOpens} note="Open PDF clicks + historical download requests; attempted opens, uncapped" onClick={() => openDetail("countedPdfOpens", "Counted PDF attempted opens", PDF_REPORTING.attemptedDefinition)} />
      <MetricButton label="Used Torah" value={m.usedTorah} note="Visitors with Open PDF clicks, viewer loads, download requests, shares or signups" onClick={() => openDetail("usedTorah", "Used Torah", PDF_REPORTING.usedTorahDefinition)} />
      <MetricButton label="Open PDF clicks" value={m.openPdfClicks} note="Button taps, not previews or downloads" onClick={() => openDetail("openPdfClicks", "Open PDF button clicks", "Every deliberate Open PDF button click from likely-human visits, newest first.")} />
      <MetricButton label="Distinct PDFs clicked" value={m.uniquePdfsOpened} note={PDF_REPORTING.clickedDefinition} onClick={scrollToOpenPdfPublications} />
      <MetricButton label="Automatic desktop viewer loads" value={m.pdfOpens} note="Embedded preview loads (automatic)" onClick={() => openDetail("pdfOpens", "Automatic desktop viewer loads", "Every embedded PDF-preview load in this period. Not a button click.")} />
    </section>
    <section className="grid gap-6 border-y border-border py-6 md:grid-cols-3">
      <div><h3 className="font-serif text-lg font-semibold text-primary">What happened</h3><dl className="mt-3 space-y-2 text-sm"><div className="flex justify-between"><dt>Sessions</dt><dd>{m.sessions}</dd></div><button className="flex w-full justify-between text-left hover:text-primary" onClick={() => openDetail("engaged", "Engaged Sessions", "Sessions with meaningful intent or at least two pageviews.")}><span>Engaged sessions</span><span>{m.engagedSessions}</span></button><button className="flex w-full justify-between text-left hover:text-primary" onClick={() => openDetail("returning", "Returning Readers", "Visitors with prior canonical history or an explicit non-first-session signal.")}><span>Returning readers</span><span>{m.returningReaders}</span></button><div className="flex justify-between"><dt>Signups</dt><dd>{m.signups}</dd></div></dl></div>
      <div><h3 className="font-serif text-lg font-semibold text-primary">How people arrived</h3><ul className="mt-3 space-y-2 text-sm">{report.sources.slice(0, 5).map((source) => <li key={source.label} className="flex justify-between"><span>{source.label}</span><span>{source.sessions} sessions</span></li>)}</ul></div>
      <div><h3 className="font-serif text-lg font-semibold text-primary">Top publication</h3>{report.pdfAccess.byPublication[0] ? <div className="mt-3 text-sm"><p className="font-medium">{report.pdfAccess.byPublication[0].title}</p><p className="mt-1 text-muted-foreground">{report.pdfAccess.byPublication[0].opens} counted PDF attempted opens · {report.pdfAccess.byPublication[0].uniqueVisitors} visitors</p></div> : <p className="mt-3 text-sm text-muted-foreground">No counted PDF attempted opens yet.</p>}</div>
    </section>
    <CountedPdfOpens data={data} showRanking={false} />
    <BundleDownloadsSection data={data} />
    <section aria-labelledby="single-download-heading" className="border-y border-border py-4"><h3 id="single-download-heading" className="font-serif text-lg font-semibold text-primary">Download button clicks</h3><p className="mt-1 text-xs text-muted-foreground">Taps on a reader page&apos;s Download PDF button, one per action. Separate from Read Now / Open PDF clicks and from audience bundle downloads; a saved or printed file cannot be observed. Already included once in Counted PDF attempted opens.</p><button type="button" className="mt-2 font-serif text-2xl font-bold text-primary underline-offset-4 hover:underline" onClick={() => openDetail("downloads", "Download button clicks", "User-initiated Download PDF button taps on reader pages. Included once in Counted PDF attempted opens, never added again.")}>{m.downloads}</button></section>
    <OpenPdfClicksPanel data={data} />
    <section><h3 className="font-serif text-lg font-semibold text-primary">Recent activity</h3><ul className="mt-3 divide-y divide-border text-sm">{report.recentActivity.slice(0, 8).map((row, index) => <li key={`${row.at}-${index}`} className="flex flex-col gap-1 py-2 sm:flex-row sm:justify-between"><span>{pdfEventLabel(row.event)}{row.publication ? ` · ${row.publication}` : row.path ? ` · ${row.path}` : ""}</span><span className="text-xs text-muted-foreground">{dateTime(row.at)} ET</span></li>)}</ul></section>
    <ReportsSection accessToken={accessToken} />
    <footer className="text-xs text-muted-foreground">Headline audience metrics are human-qualified: only high-confidence and likely human sessions count ({m.sessions} of {report.raw.sessions} raw sessions, {report.raw.visitors} raw visitors). Excluded but kept for diagnostics: {report.filteredUncertainSessions} uncertain · {report.filteredAutomationSessions} suspected automation · {report.filteredInternalSessions} internal/test. Scanner-like activity can be excluded despite simulated clicks; human qualification is not verified identity.</footer>
  </div>;
}

function SukkahSignDownloadsSection({ data }: { data: ReportData }) {
  const c = (data.report as { sukkahSignDownloads?: { letter: number; tabloid: number; total: number } }).sukkahSignDownloads ?? { letter: 0, tabloid: 0, total: 0 };
  return <section className="mt-6 border-y border-border py-5"><h3 className="font-serif text-lg font-semibold text-primary">Sukkah Sign Download Actions</h3><p className="mt-1 text-xs text-muted-foreground">Download actions for the Sukkos “Trust in Hashem” sign in the selected period ({data.rangeLabel}), after internal and suspected-automation filtering.</p><div className="mt-3 grid grid-cols-3 gap-3 text-sm"><div><b className="text-xl">{c.letter}</b><span className="block text-xs text-muted-foreground">8.5 × 11</span></div><div><b className="text-xl">{c.tabloid}</b><span className="block text-xs text-muted-foreground">11 × 17</span></div><div><b className="text-xl">{c.total}</b><span className="block text-xs text-muted-foreground">Total</span></div></div></section>;
}

function BundleDownloadsSection({ data }: { data: ReportData }) {
  const bundles = data.report.bundleDownloads;
  return <section className="border-y border-border py-5">
    <h3 className="font-serif text-lg font-semibold text-primary">Audience bundle download actions</h3>
    <p className="mt-1 text-xs text-muted-foreground">{data.rangeLabel} · Qualified sessions only. Clicks on a ready combined PDF, not preparation attempts or confirmed saving/printing. Separate from individual publication metrics.</p>
    <div className="mt-3 grid gap-4 sm:grid-cols-3">{bundles.bundles.map(bundle => <div key={bundle.key}>
      <h4 className="text-sm font-semibold">{bundle.name}</h4><p className="font-serif text-2xl font-bold text-primary">{bundle.count}</p>
      <ul className="mt-1 text-xs text-muted-foreground">{bundle.editions.map(edition => <li key={`${edition.parsha}:${edition.year}`}>{edition.parsha ?? 'Unrecorded parsha'} · {edition.year ?? 'Year not recorded'}: {edition.count}</li>)}</ul>
    </div>)}</div>
    <details className="mt-3 text-sm"><summary className="cursor-pointer text-primary">Bundle action details ({bundles.actions.length})</summary>
      <ul className="mt-2 divide-y divide-border">{bundles.actions.map((action, index) => <li key={`${action.at}:${index}`} className="py-2">
        <p>{action.name} · {action.parsha ?? 'Unrecorded parsha'} · {action.year ?? 'Year not recorded'}</p>
        <p className="text-xs text-muted-foreground">{formatNyClockSeconds(action.at)} ET · {action.source}</p>
        <code className="block break-all text-xs text-muted-foreground">Session {action.sessionId} · Visitor {action.visitorId}</code>
      </li>)}</ul>
    </details>
  </section>;
}


function OriginalsReadershipSection({ data }: { data: ReportData }) {
  const r = data.report.originalsReadership;
  const pct = (v: number | null) => v === null ? "Insufficient data" : `${Math.round(v * 1000) / 10}%`;
  return <section className="border-y border-border py-5">
    <h3 className="font-serif text-lg font-semibold text-primary">TFTT originals readership (Sunday review)</h3>
    <p className="mt-1 text-xs text-muted-foreground">{data.rangeLabel} · High-confidence or likely-human visitors only (internal and suspected automation excluded); likely-human is evidence, not certainty. Click-through = visitors who clicked after seeing that series ÷ visitors who saw it, in this same window; shown only with at least 20 exposed visitors. For a baseline, choose the previous complete Parsha week (Sunday–Shabbos) in Custom. Order is not changed automatically.</p>
    <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[1000px] text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-2">Series</th><th className="pr-2">Saw it (visitors)</th><th className="pr-2">Distinct clickers</th><th className="pr-2">Clicked after seeing</th><th className="pr-2">Click-through</th><th className="pr-2">High-confidence clickers</th><th className="pr-2">Open PDF requests</th><th className="pr-2">Viewer loads</th><th className="pr-2">Download requests</th><th className="pr-2">Legacy redirects</th><th className="pr-2">Unique visitor–PDF pairs</th><th>Editions seen</th></tr></thead>
      <tbody>{r.series.map(s => <tr key={s.title} className="border-t border-border"><td className="py-1 pr-2 font-medium">{s.title}</td><td className="pr-2">{s.exposedVisitors}</td><td className="pr-2">{s.distinctClickers}</td><td className="pr-2">{s.exposedClickers}</td><td className="pr-2">{pct(s.clickThrough)}</td><td className="pr-2">{s.highConfidenceClickers}</td><td className="pr-2">{s.openRequests}</td><td className="pr-2">{s.viewerLoads}</td><td className="pr-2">{s.downloadRequests}</td><td className="pr-2">{s.historicalRedirects}</td><td className="pr-2">{s.uniquePdfAccesses}</td><td>{s.editionsSeen}</td></tr>)}</tbody></table></div>
    <p className="mt-3 text-sm">Visitors accessing 2 or more different originals: <b>{r.multiOriginalReaders}</b> of {r.openingVisitors} visitors with any original PDF access activity.</p>
    <p className="mt-3 text-sm"><b>{r.totals.openRequests}</b> Open PDF requests · <b>{r.totals.viewerLoads}</b> viewer loads · <b>{r.totals.downloadRequests}</b> download requests · <b>{r.totals.historicalRedirects}</b> unpaired historical redirects.</p>
    <p className="mt-1 text-xs text-muted-foreground">Open PDF and download requests count each distinct action, not confirmed reads, saves or prints. Viewer loads are automatic embedded previews. Legacy redirects are not confirmed downloads. Unique visitor–PDF pairs count each visitor and edition once across these signals. Ordinary publication clicks and paired route redirects do not add PDF access. Excluded for a missing visitor or publication identifier: {r.excludedMissingIdentifiers}.</p>
  </section>;
}

function NewcomerCohorts({ accessToken }: { accessToken: string }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof adminNewcomerCohorts>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const refresh = useCallback(async () => {
    setLoading(true); setError(null);
    try { setResult(await adminNewcomerCohorts({ data: { accessToken } })); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load new visitor cohorts."); }
    finally { setLoading(false); }
  }, [accessToken]);
  useEffect(() => { void refresh(); }, [refresh]);
  return <section className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-serif text-2xl font-bold text-primary">New visitors · last three publishing weeks</h2>
        <p className="mt-1 text-sm text-muted-foreground">Thursday 6 p.m. ET through Thursday 6 p.m. ET; most recent week is partial. Only qualified sessions count toward readership.</p></div>
      <Button variant="outline" onClick={() => void refresh()} disabled={loading}>{loading ? "Loading…" : "Refresh cohorts"}</Button>
    </div>
    {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
    {!result && !error && <p className="text-sm text-muted-foreground">Preparing the three-week report…</p>}
    {result && <>
      <div className="grid gap-4 md:grid-cols-3">{result.weeks.map(w => <article key={w.weekStart} className="rounded-md border border-border p-4">
        <h3 className="font-semibold">{new Date(w.weekStart).toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"America/New_York"})}–{w.weekEnd ? new Date(w.weekEnd).toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"America/New_York"}) : "now"}</h3>
        <p className="mt-2 font-serif text-3xl font-bold text-primary">{w.qualifiedNew} <span className="text-sm font-normal">qualified newcomers</span></p>
        {w.rawNew === 0 ? <p className="mt-2 text-sm text-muted-foreground">No new visitors yet this week.</p> : <>
        <p className="mt-2 text-xs text-muted-foreground">{w.rawNew} raw new browser IDs · {w.excludedOrUncertain} without qualified first-week sessions</p>
        <dl className="mt-3 space-y-1 text-sm">
          <div className="flex justify-between"><dt>Opened PDF button</dt><dd>{w.withPdfClick}</dd></div>
          <div className="flex justify-between"><dt>Publication click</dt><dd>{w.withPublicationClick}</dd></div>
          <div className="flex justify-between"><dt>Download request</dt><dd>{w.withDownloadRequest}</dd></div>
          <div className="flex justify-between"><dt>Multiple sessions that week</dt><dd>{w.multipleFirstWeekSessions}</dd></div>
          <div className="flex justify-between"><dt>Returned in later week</dt><dd>{w.returningLater}</dd></div>
        </dl>
        <h4 className="mt-4 text-sm font-semibold">First observed source</h4>
        <ul className="mt-2 space-y-1 text-sm">{w.sources.slice(0,7).map(s => <li key={s.label} className="flex justify-between gap-2"><span className="break-all">{s.label}</span><b>{s.count}</b></li>)}</ul>
        <h4 className="mt-4 text-sm font-semibold">Device</h4>
        <ul className="mt-1 space-y-1 text-xs">{w.devices.map(d=><li key={d.label}>{d.label}: {d.count}</li>)}</ul>
        <h4 className="mt-3 text-sm font-semibold">Top locations (approximate)</h4>
        <ul className="mt-1 space-y-1 text-xs">{w.cities.slice(0,5).map(d=><li key={d.label}>{d.label}: {d.count}</li>)}</ul>
        </>}
      </article>)}</div>
      <p className="text-xs text-muted-foreground">{result.note}</p>
    </>}
  </section>;
}

function Publications({ data }: { data: ReportData }) {
  const publications = data.report.publications;
  return <div><h2 className="font-serif text-2xl font-bold text-primary">Publications</h2><p className="mt-1 text-sm text-muted-foreground">Ranked by counted PDF attempted opens. Shown/selected figures are context; download columns are historical audit.</p><div className="mt-6"><CountedPdfOpens data={data} /></div><SukkahSignDownloadsSection data={data} /><div className="mt-6"><OpenPdfClicksPanel data={data} /></div>{publications.length === 0 ? <div className="mt-6"><EmptyState /></div> : <div className="mt-6 space-y-4">{publications.map((p) => <article key={p.title} className="border-b border-border pb-5"><h3 className="font-serif text-lg font-semibold">{p.title}</h3><div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5"><div><b>{p.impressions}</b><span className="block text-xs text-muted-foreground">Shown</span></div><div><b>{p.clicks}</b><span className="block text-xs text-muted-foreground">Selected</span></div><div><b>{p.uniqueReaders}</b><span className="block text-xs text-muted-foreground">Readers</span></div><div><b>{p.pdfOpens}</b><span className="block text-xs text-muted-foreground">Automatic desktop viewer loads</span></div><div><b>{p.downloadActions}</b><span className="block text-xs text-muted-foreground">Download button clicks</span></div></div><div className="mt-3 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2"><p>Selection rate: {formatCountRate(p.clickNumerator, p.clickDenominator)}</p></div>{p.sources.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Sources: {p.sources.slice(0, 4).map((s) => `${s.label} (${s.sessions})`).join(" · ")}</p>}</article>)}</div>}
    <section className="mt-8"><h3 className="font-serif text-lg font-semibold text-primary">Search outcomes</h3>{data.report.searches.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No searches in this period.</p> : <ul className="mt-2 divide-y divide-border text-sm">{data.report.searches.map((search, index) => <li key={`${search.at}-${index}`} className="flex justify-between gap-3 py-2"><span>“{search.term}”</span><span className="text-xs text-muted-foreground">{search.ledToContent ? "Led to Torah" : "No later content action"}</span></li>)}</ul>}</section>
  </div>;
}

const CHANNEL_PRESETS: Array<{ label: string; source: string; medium: string }> = [
  { label: "WhatsApp", source: "whatsapp", medium: "message" },
  { label: "Email", source: "email", medium: "newsletter" },
  { label: "Sender.net", source: "sender", medium: "email" },
  { label: "Facebook", source: "facebook", medium: "social" },
  { label: "Instagram", source: "instagram", medium: "social" },
  { label: "QR / Print", source: "print", medium: "qr" },
];

function WebsiteSharing({ data }: { data: ReportData }) {
  const sharing = data.report.homepageSharing;
  const figures = [
    { label: "Homepage share clicks", value: sharing.buttonClicks, note: "WhatsApp sharing opened, not confirmed sent" },
    { label: "Browsers clicking Share", value: sharing.clickingBrowsers, note: "Distinct browser visitor IDs" },
    { label: "Tagged-link sessions", value: sharing.linkSessions, note: "Sessions with a page view attributed to the link" },
    { label: "Tagged-link visitors", value: sharing.linkVisitors, note: "Distinct browser IDs attributed to the link" },
    { label: "Counted PDF attempted opens", value: sharing.linkCountedPdfOpens, note: "Attempted opens in tagged-link sessions; human-qualified, uncapped" },
    { label: "Automatic desktop viewer loads", value: sharing.linkPdfOpens, note: "In tagged-link sessions; not deliberate" },
    { label: "Historical download actions", value: sharing.linkDownloads, note: "Audit only; already inside counted attempted opens" },
  ];

  return <div className="space-y-6">
    <header>
      <h2 className="font-serif text-2xl font-bold text-primary">Website Sharing · ואהבת לרעך כמוך</h2>
      <p className="mt-2 text-sm text-muted-foreground">Selected period: {data.rangeLabel}. These are separate, human-qualified measurements from the site's first-party analytics.</p>
    </header>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {figures.map((figure) => <div key={figure.label} className="rounded-lg border border-border bg-background/50 p-4">
        <p className="text-xs font-semibold text-muted-foreground">{figure.label}</p>
        <p className="mt-2 font-serif text-3xl font-bold text-primary">{figure.value}</p>
        <p className="mt-1 text-xs text-muted-foreground">{figure.note}</p>
      </div>)}
    </div>
    <div className="grid gap-3 border-y border-border py-4 text-sm sm:grid-cols-2">
      <p><b>Last tracked button click:</b> {sharing.lastClickAt ? `${dateTime(sharing.lastClickAt)} ET` : "None in this period"}</p>
      <p><b>Last tagged-link page view:</b> {sharing.lastLinkVisitAt ? `${dateTime(sharing.lastLinkVisitAt)} ET` : "None in this period"}</p>
    </div>
    <p className="text-sm text-muted-foreground">A click opens a prepared WhatsApp message; WhatsApp does not tell the website whether it was actually sent. Tagged-link activity shows the campaign attribution stored by the visitor's browser, not a verified count of messages delivered or recipients. First-party share-button click tracking began with this change; earlier individual-PDF shares are not counted as homepage clicks.</p>
  </div>;
}

function Reach({ data, accessToken }: { data: ReportData; accessToken: string }) {
  const [source, setSource] = useState("community"); const [medium, setMedium] = useState("whatsapp"); const [campaign, setCampaign] = useState(data.rangeLabel); const [copied, setCopied] = useState(false);
  const url = useMemo(() => buildTrackingUrl({ baseUrl: "https://torahforthetable.com/", source, medium, campaign }), [source, medium, campaign]);
  const copy = async () => { if (!url) return; await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 1500); };
  return <div className="space-y-10"><section><h2 className="font-serif text-2xl font-bold text-primary">Reach</h2><p className="mt-1 text-sm text-muted-foreground">Acquisition, named campaigns, and approximate network location are kept separate.</p></section><div className="grid gap-8 lg:grid-cols-2 xl:grid-cols-4"><section><h3 className="font-serif text-lg font-semibold text-primary">Acquisition sources</h3><ul className="mt-3 space-y-2 text-sm">{data.report.sources.map((item) => <li key={item.label} className="flex justify-between"><span>{item.label}</span><span>{item.sessions} sessions</span></li>)}</ul></section><section><h3 className="font-serif text-lg font-semibold text-primary">Exact link source</h3><p className="mt-1 text-xs text-muted-foreground">The utm_source on tagged links, kept separate from the grouped source.</p>{data.report.utmSources.length ? <ul className="mt-3 space-y-2 text-sm">{data.report.utmSources.map((item) => <li key={item.label} className="flex justify-between gap-3"><span className="break-all">{item.label}</span><span>{item.sessions}</span></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No tagged links in this period.</p>}</section><section><h3 className="font-serif text-lg font-semibold text-primary">Campaign attribution</h3>{data.report.campaigns.length ? <ul className="mt-3 space-y-2 text-sm">{data.report.campaigns.map((item) => <li key={item.label}><div className="flex justify-between gap-3"><span className="break-all">{item.label}</span><span>{item.sessions}</span></div>{item.variants.length > 0 && <ul className="mt-1 space-y-0.5 pl-3 text-xs text-muted-foreground">{item.variants.map((variant) => <li key={variant.content} className="flex justify-between gap-3"><span className="break-all">variant: {variant.content}</span><span>{variant.sessions}</span></li>)}</ul>}</li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No named campaigns in this period.</p>}</section><section><h3 className="font-serif text-lg font-semibold text-primary">Likely network location</h3><p className="mt-1 text-xs text-muted-foreground">Approximate and may reflect a carrier, VPN, or network exit.</p>{data.report.locations.length ? <ul className="mt-3 space-y-2 text-sm">{data.report.locations.map((item) => <li key={item.label} className="flex justify-between gap-3"><span>{item.label}</span><span>{item.sessions} sessions</span></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No location data in this period.</p>}</section></div><section className="border-t border-border pt-6"><CampaignLinkBuilder defaultCampaign={data.rangeLabel} /></section><section className="border-t border-border pt-6"><InternalDeviceControl accessToken={accessToken} /></section></div>;
}

function Settings({ accessToken }: { accessToken: string }) {
  const definitions = [["Likely human visitors", "Distinct first-party browser visitor IDs whose sessions are classified high-confidence or likely human. Uncertain, suspected automation and internal/test sessions are excluded from every headline count and rate."], ["Used Torah", PDF_REPORTING.usedTorahDefinition], ["Distinct PDFs clicked", PDF_REPORTING.clickedDefinition], [PDF_REPORTING.redirects, PDF_REPORTING.transferNote], [PDF_REPORTING.attempted, PDF_REPORTING.attemptedDefinition], ["PDF attempted-open rate", "Likely-human visits with at least one counted attempted PDF open, divided by likely-human visits."], ["Automatic desktop viewer loads", "The embedded viewer loaded on a PDF page. Automatic — never counted as a deliberate open."], ["Download button clicks", "A user-initiated tap on a reader page's Download PDF button, matched to its server redirect by a shared action ID. Included once in Counted PDF attempted opens; shown separately from Open PDF clicks and audience bundle downloads."], ["Engaged Session", "A canonical session with meaningful intent or at least two pageviews."], ["Returning Reader", "A visitor with earlier canonical history or explicit non-first-session evidence."], ["Campaign", "Explicit UTM attribution from a named link; never inferred from network location."], ["Campaign variant", "The utm_content label on a link. Variants group under the same source, medium and campaign."], ["Historical PDF redirects issued (not confirmed downloads)", "The application validated the publication and issued the redirect to the file. It does not prove the file finished transferring."], ["Internal / test", "A device an administrator marked with a signed, server-issued marker. Kept for diagnostics, excluded from reader counts."], ["Traffic confidence", "A reporting label — high-confidence human, likely human, uncertain, suspected automation or internal/test. It is recomputed from the raw rows every time and never stamped onto them."]];
  return <div className="space-y-8"><section><h2 className="font-serif text-2xl font-bold text-primary">Definitions &amp; Audit</h2><p className="mt-2 rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground"><b className="text-foreground">Reporting hierarchy:</b> canonical analytics are the source of truth for visitors, sessions, sources, engagement, publications, and conversions. Legacy tables are retained only for historical audit and diagnostics; never add legacy/raw totals to canonical totals or use them as headline metrics.</p><dl className="mt-4 divide-y divide-border">{definitions.map(([term, definition]) => <div key={term} className="py-3 sm:grid sm:grid-cols-4 sm:gap-4"><dt className="font-semibold text-foreground">{term}</dt><dd className="mt-1 text-sm text-muted-foreground sm:col-span-3 sm:mt-0">{definition}</dd></div>)}</dl></section><section><h3 className="font-serif text-lg font-semibold text-primary">How reports are built</h3><p className="mt-2 text-sm text-muted-foreground">The daily report covers one completed New York calendar day; the collection report covers a completed upload-derived collection window, not a generic Monday–Sunday week. Both read the same canonical filtered analytics used everywhere else, suppress percentages when the denominator is under 10, and describe observations with fixed deterministic rules, never AI opinions.</p></section><section><h3 className="font-serif text-lg font-semibold text-primary">Campaign naming</h3><p className="mt-2 text-sm text-muted-foreground">Use a stable community or channel for source, the delivery method for medium, and the collection or initiative for campaign. Generated names are lowercase and hyphenated.</p></section><section className="border-t border-border pt-6"><AnalyticsHealthPanel accessToken={accessToken} /></section><details className="border-t border-border pt-4"><summary className="cursor-pointer font-serif text-lg font-semibold text-primary">Advanced · returning behavior</summary><div className="mt-5"><Phase2ReturningAnalytics accessToken={accessToken} /></div></details><details className="border-t border-border pt-4"><summary className="cursor-pointer font-serif text-lg font-semibold text-primary">Legacy audit only · raw download events</summary><p className="mt-2 text-xs text-muted-foreground">Historical diagnostic data only. These rows are not the source for headline download, visitor, session, source, or conversion numbers.</p><div className="mt-5"><DownloadsDashboard accessToken={accessToken} /></div></details></div>;
}

export default function AdminAnalyticsReport({ accessToken }: { accessToken: string }) {
  const [range, setRange] = useState<AnalyticsReportRange>("today"); const [customStart, setCustomStart] = useState(""); const [customEnd, setCustomEnd] = useState(""); const [data, setData] = useState<ReportData | null>(null); const [loading, setLoading] = useState(false); const [error, setError] = useState<string | null>(null); const [detail, setDetail] = useState<{ key: DetailKey; title: string; description: string } | null>(null);
  const load = useCallback(async () => { setLoading(true); setError(null); try { if (range === "custom" && !customStart) { setLoading(false); return; } setData(await adminAnalyticsReport({ data: { accessToken, range, ...(range === "custom" ? { customStart: new Date(customStart).toISOString(), ...(customEnd ? { customEnd: new Date(customEnd).toISOString() } : {}) } : {}) } })); } catch (e) { setError(e instanceof Error ? e.message : "Could not load analytics."); } finally { setLoading(false); } }, [accessToken, range, customStart, customEnd]);
  useEffect(() => { void load(); }, [load]);
  return <><div className="flex flex-col gap-4 border-y border-border py-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex flex-col gap-2"><div className="flex flex-wrap gap-1">{RANGES.map((item) => <Button key={item.value} size="sm" variant={range === item.value ? "default" : "ghost"} onClick={() => setRange(item.value)}>{item.label}</Button>)}</div>{range === "custom" && <div className="flex flex-wrap items-center gap-2 text-xs"><label>From <input type="datetime-local" className="rounded border border-border bg-background px-2 py-1" value={customStart} onChange={(e) => setCustomStart(e.target.value)} /></label><label>To <input type="datetime-local" className="rounded border border-border bg-background px-2 py-1" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} /></label><span className="text-muted-foreground">Your local time; leave “To” empty for now. Up to 92 days.</span></div>}</div><Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={loading ? "animate-spin" : ""} />{loading ? "Loading…" : "Refresh"}</Button></div>{error && <p className="mt-5 text-sm text-destructive">{error}</p>}{!data && !error ? <p className="py-12 text-center text-muted-foreground">Preparing your report…</p> : data && <><p className="mt-5 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"><b className="text-foreground">Primary reporting:</b> all headline figures in these tabs come from the canonical analytics stream. Legacy/raw records are isolated under Definitions &amp; Audit for diagnostics only.</p><Tabs defaultValue="control" className="mt-4"><TabsList aria-label="Analytics sections" className="grid h-auto w-full grid-cols-2 gap-1 rounded-md bg-muted/60 p-2 sm:flex sm:flex-wrap sm:justify-start"><TabsTrigger value="control">Overview</TabsTrigger><TabsTrigger value="insights">Visitor Insights</TabsTrigger><TabsTrigger value="journey">Reading Journey</TabsTrigger><TabsTrigger value="visitors">Visitors &amp; Returning</TabsTrigger><TabsTrigger value="publications">PDFs &amp; Publications</TabsTrigger><TabsTrigger value="song">Parsha in Song</TabsTrigger><TabsTrigger value="reach">Sources &amp; Sharing</TabsTrigger><TabsTrigger value="weekly">Weekly Performance</TabsTrigger><TabsTrigger value="settings">Diagnostics &amp; More</TabsTrigger></TabsList><TabsContent value="control" className="mt-8"><AnalyticsControlCenter data={data} accessToken={accessToken} /><div className="mt-6"><BundleDownloadsSection data={data} /></div></TabsContent><TabsContent value="insights" className="mt-8"><VisitorInsights insights={data.report.visitorInsights} /></TabsContent><TabsContent value="journey" className="mt-8 space-y-8"><ReadingJourneyPanel data={data.report.readingJourney} rangeLabel={data.rangeLabel} /><AggregateEngagementPanel report={data.report.aggregateEngagement} rangeLabel={data.rangeLabel} /><BehavioralIntelligencePanel report={data.report.behavioralIntelligence} /></TabsContent><TabsContent value="weekly" className="mt-8"><WeeklyOperationsReport accessToken={accessToken} range={range} report={data} /></TabsContent><TabsContent value="publications" className="mt-8"><OriginalsReadershipSection data={data} /><div className="mt-6"><BundleDownloadsSection data={data} /></div><div className="mt-6"><Publications data={data} /></div></TabsContent><TabsContent value="song" className="mt-8"><SongAnalyticsPanel accessToken={accessToken} /></TabsContent><TabsContent value="reach" className="mt-8 space-y-10"><WhatsAppLinksPanel accessToken={accessToken} start={data.windowStart} end={data.windowEnd} /><Reach data={data} accessToken={accessToken} /><details className="rounded-md border border-border p-4"><summary className="cursor-pointer font-serif text-lg font-semibold text-primary">Website sharing details</summary><div className="mt-4"><WebsiteSharing data={data} /></div></details></TabsContent><TabsContent value="visitors" className="mt-8 space-y-8"><NewcomerCohorts accessToken={accessToken} /><OwnerSummary data={data} accessToken={accessToken} openDetail={(key, title, description) => setDetail({ key, title, description })} /><details className="rounded-md border border-border p-4"><summary className="cursor-pointer font-serif text-lg font-semibold text-primary">Individual visitor investigation (separate time filter)</summary><div className="mt-4"><VisitorActivitySection accessToken={accessToken} embedded /></div></details></TabsContent><TabsContent value="settings" className="mt-8 space-y-8"><Diagnostics data={data} accessToken={accessToken} /><details className="rounded-md border border-border p-4"><summary className="cursor-pointer font-serif text-lg font-semibold text-primary">Reports and technical definitions</summary><div className="mt-4"><Settings accessToken={accessToken} /></div></details><details className="rounded-md border border-border p-4"><summary className="cursor-pointer font-serif text-lg font-semibold text-primary">Noahide resource metrics</summary><div className="mt-4"><NoahideResourcesSection report={data.report.noahideResources} rangeLabel={data.rangeLabel} /></div></details><details className="rounded-md border border-border p-4"><summary className="cursor-pointer font-serif text-lg font-semibold text-primary">Additional overview and historical reporting</summary><div className="mt-4"><Overview data={data} accessToken={accessToken} openDetail={(key, title, description) => setDetail({ key, title, description })} /></div></details></TabsContent></Tabs></>}
    {data && detail && <DetailSheet title={detail.title} description={detail.description} rows={data.report.details[detail.key]} preciseTime={detail.key === "openPdfClicks"} open={Boolean(detail)} onOpenChange={(open) => { if (!open) setDetail(null); }} />}
  </>;
}